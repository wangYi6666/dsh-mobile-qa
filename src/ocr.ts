import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { PhoneAdbApi, TapTextFallback } from './adb.js';
import { PluginError } from './errors.js';

export interface OcrWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrLine {
  text: string;
  words: OcrWord[];
}

export interface OcrResult {
  engine: string;
  language: string;
  text: string;
  lines: OcrLine[];
}

export interface OcrMatch {
  lineIndex: number;
  lineText: string;
  bounds: { x: number; y: number; width: number; height: number };
  center: { x: number; y: number };
  wordStart: number;
  wordEnd: number;
}

interface ProcessOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function runPowerShell(args: string[], signal?: AbortSignal): Promise<ProcessOutput> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new PluginError('OCR_ABORTED', 'OCR was aborted.'));
      return;
    }
    const child = spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const maxChars = 400_000;
    const append = (current: string, chunk: unknown) => {
      const next = current + String(chunk);
      return next.length > maxChars ? next.slice(-maxChars) : next;
    };
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ exitCode, stdout, stderr });
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    };
    const kill = () => {
      try {
        if (!child.killed) child.kill();
      } catch {
        // The process may already have exited.
      }
    };
    const onAbort = () => {
      kill();
      fail(new PluginError('OCR_ABORTED', 'OCR was aborted.'));
    };
    const timer = setTimeout(() => {
      kill();
      fail(new PluginError('OCR_TIMEOUT', 'Windows OCR exceeded 30000ms and was terminated.'));
    }, 30_000);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', (chunk) => {
      stdout = append(stdout, chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => fail(new PluginError('OCR_ENGINE_FAILED', 'Failed to start Windows OCR.', error.message)));
    child.on('close', (code) => finish(code));
  });
}

export function normalizeOcrText(value: string): string {
  return value.replace(/\s+/g, '').toLocaleLowerCase();
}

export function findOcrMatches(result: OcrResult, text: string, exact = false): OcrMatch[] {
  const query = normalizeOcrText(text);
  if (!query) return [];
  const matches: OcrMatch[] = [];

  result.lines.forEach((line, lineIndex) => {
    let normalized = '';
    const owners: number[] = [];
    line.words.forEach((word, wordIndex) => {
      for (const character of normalizeOcrText(word.text)) {
        normalized += character;
        owners.push(wordIndex);
      }
    });
    if (!normalized) {
      const fallback = normalizeOcrText(line.text);
      if (!fallback) return;
      normalized = fallback;
    }

    const starts: number[] = [];
    if (exact) {
      if (normalized === query) starts.push(0);
    } else {
      let search = 0;
      while (search <= normalized.length - query.length) {
        const at = normalized.indexOf(query, search);
        if (at === -1) break;
        starts.push(at);
        search = at + 1;
      }
    }

    for (const start of starts) {
      const end = start + query.length - 1;
      const isExactLine = exact || (start === 0 && end === normalized.length - 1 && owners.length === 0);
      const wordStart = owners[start] ?? (isExactLine ? 0 : -1);
      const wordEnd = owners[end] ?? (isExactLine ? line.words.length - 1 : -1);
      const words = wordStart >= 0 && wordEnd >= wordStart
        ? line.words.slice(wordStart, wordEnd + 1)
        : (isExactLine ? line.words : []);
      const usable = words.filter((word) => word.width > 0 && word.height > 0);
      if (usable.length === 0) continue;
      const left = Math.min(...usable.map((word) => word.x));
      const top = Math.min(...usable.map((word) => word.y));
      const right = Math.max(...usable.map((word) => word.x + word.width));
      const bottom = Math.max(...usable.map((word) => word.y + word.height));
      matches.push({
        lineIndex,
        lineText: line.text,
        bounds: { x: left, y: top, width: right - left, height: bottom - top },
        center: { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) },
        wordStart,
        wordEnd,
      });
    }
  });

  return matches;
}

export class OcrService {
  private readonly scriptPath: string;
  private readonly language: string;

  constructor(options: { language?: string; scriptPath?: string } = {}) {
    this.scriptPath = options.scriptPath ?? fileURLToPath(new URL('../scripts/ocr-windows.ps1', import.meta.url));
    this.language = options.language?.trim() ?? '';
  }

  async recognize(imagePath: string, signal?: AbortSignal): Promise<OcrResult> {
    if (process.platform !== 'win32') {
      throw new PluginError('OCR_UNSUPPORTED', 'Windows OCR is only supported on Windows with a language pack installed.');
    }
    if (!imagePath.trim()) {
      throw new PluginError('OCR_IMAGE_REQUIRED', 'imagePath must not be empty.');
    }
    try {
      await access(this.scriptPath);
    } catch {
      throw new PluginError('OCR_SCRIPT_MISSING', `Windows OCR script was not found: ${this.scriptPath}`);
    }
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath, '-ImagePath', imagePath];
    if (this.language) args.push('-Language', this.language);
    const output = await runPowerShell(args, signal);
    if (output.exitCode !== 0) {
      throw new PluginError(
        'OCR_ENGINE_FAILED',
        'Windows OCR failed.',
        (output.stderr || output.stdout).trim().slice(0, 2000),
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(output.stdout.trim());
    } catch (error) {
      throw new PluginError('OCR_PARSE_FAILED', 'Windows OCR returned invalid JSON.', (error as Error).message);
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as OcrResult).lines)) {
      throw new PluginError('OCR_PARSE_FAILED', 'Windows OCR returned an unexpected result shape.');
    }
    return parsed as OcrResult;
  }
}

export function createOcrTapFallback(
  adb: Pick<PhoneAdbApi, 'screenshot'>,
  ocr: OcrService,
): TapTextFallback {
  return async (serial, text, options, signal) => {
    try {
      const screenshot = await adb.screenshot(serial, signal);
      const result = await ocr.recognize(screenshot.path, signal);
      const matches = findOcrMatches(result, text, options.exact ?? false);
      const match = matches[options.index ?? 0];
      if (!match) return undefined;
      return {
        x: match.center.x,
        y: match.center.y,
        bounds: {
          left: match.bounds.x,
          top: match.bounds.y,
          right: match.bounds.x + match.bounds.width,
          bottom: match.bounds.y + match.bounds.height,
        },
        matchedCount: matches.length,
        lineText: match.lineText,
        screenshotPath: screenshot.path,
        ocrEngine: result.engine,
        ocrLanguage: result.language,
      };
    } catch {
      return undefined;
    }
  };
}
