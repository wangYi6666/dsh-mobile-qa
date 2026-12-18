import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import type { PhoneAdbApi } from './adb.js';
import { isAbortError, toToolError } from './errors.js';
import { findOcrMatches, type OcrService } from './ocr.js';

const errorSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    code: { type: 'string', required: true },
    message: { type: 'string', required: true },
    details: { type: 'string' },
  },
} as const;

const baseOutput = {
  ok: { type: 'boolean', required: true },
  error: errorSchema,
} as const;

type RenderBlock = { type: 'text'; text: string };
type JsonCompatible = string | number | boolean | null | JsonCompatible[] | { [key: string]: JsonCompatible };

function toJsonValue<T>(value: T): JsonCompatible {
  return JSON.parse(JSON.stringify(value)) as JsonCompatible;
}

function renderResult(_args: unknown, value: unknown): RenderBlock[] {
  const object = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (object && object.ok === false) {
    const error = object.error && typeof object.error === 'object' ? (object.error as Record<string, unknown>) : null;
    const code = typeof error?.code === 'string' ? error.code : 'ERROR';
    const message = typeof error?.message === 'string' ? error.message : 'The operation failed.';
    return [{ type: 'text', text: `${code}: ${message}${object.error ? `\n${JSON.stringify(object.error, null, 2)}` : ''}` }];
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

export function createOcrTools(adb: Pick<PhoneAdbApi, 'screenshot' | 'tap'>, ocr: OcrService) {
  return [
    defineTool({
      name: 'phone_ocr_image',
      description: 'Recognize text and bounding boxes from an existing PNG image using the Windows built-in OCR engine (language pack required).',
      parameters: {
        imagePath: { type: 'string', required: true, description: 'Absolute path to a PNG image on this Windows host.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            ocr: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.imagePath.trim()) throw new ToolArgsError(['imagePath must not be empty.']);
        try {
          return { ok: true, ocr: toJsonValue(await ocr.recognize(args.imagePath, exec.signal)) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_ocr_screenshot',
      description: 'Capture an Android screenshot and recognize its text and bounding boxes using Windows built-in OCR.',
      parameters: {
        serial: { type: 'string', description: 'Android device serial. Omit to use defaultDevice or the only connected device.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            screenshot: { type: 'json' },
            ocr: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          const screenshot = await adb.screenshot(args.serial, exec.signal);
          const result = await ocr.recognize(screenshot.path, exec.signal);
          return { ok: true, screenshot: toJsonValue(screenshot), ocr: toJsonValue(result) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_ocr_tap_text',
      description: 'Capture a screenshot, recognize text with Windows OCR, and tap the center of the matching OCR word/line. Useful when the Android UI hierarchy is unavailable or unstable.',
      parameters: {
        text: { type: 'string', required: true, description: 'Text to find in OCR output. Whitespace is ignored during matching.' },
        exact: { type: 'boolean', description: 'Require the normalized OCR line to equal the query exactly. Defaults to false.' },
        index: { type: 'integer', description: 'Which OCR match to tap, zero-based. Defaults to 0.' },
        serial: { type: 'string', description: 'Android device serial. Omit to use defaultDevice or the only connected device.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            screenshot: { type: 'json' },
            ocr: { type: 'json' },
            matchedCount: { type: 'number' },
            match: { type: 'json' },
            tapped: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.text.trim()) throw new ToolArgsError(['text must not be empty.']);
        if (args.index !== undefined && (!Number.isInteger(args.index) || args.index < 0)) {
          throw new ToolArgsError(['index must be a non-negative integer.']);
        }
        try {
          const screenshot = await adb.screenshot(args.serial, exec.signal);
          const ocrResult = await ocr.recognize(screenshot.path, exec.signal);
          const matches = findOcrMatches(ocrResult, args.text, args.exact ?? false);
          const chosen = matches[args.index ?? 0];
          if (!chosen) {
            return {
              ok: false,
              screenshot: toJsonValue(screenshot),
              ocr: toJsonValue(ocrResult),
              matchedCount: matches.length,
              error: {
                code: 'OCR_TEXT_NOT_FOUND',
                message: `No OCR text match for "${args.text}" was found.`,
              },
            };
          }
          const tapped = await adb.tap(screenshot.serial, chosen.center.x, chosen.center.y, exec.signal);
          return {
            ok: true,
            screenshot: toJsonValue(screenshot),
            ocr: toJsonValue(ocrResult),
            matchedCount: matches.length,
            match: toJsonValue(chosen),
            tapped: toJsonValue(tapped),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
