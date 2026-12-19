import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import type { PhoneAdbApi } from './adb.js';
import type { CaseStep } from './cases.js';
import { isAbortError, toToolError } from './errors.js';
import type { StepRecorder } from './recorder.js';
import { findTextMatches, type UiNode } from './ui-xml.js';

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

const deviceSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    serial: { type: 'string', required: true },
    state: { type: 'string', required: true },
    product: { type: 'string' },
    model: { type: 'string' },
    device: { type: 'string' },
    transportId: { type: 'string' },
    connection: { type: 'string' },
  },
} as const;

const boundsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    left: { type: 'number', required: true },
    top: { type: 'number', required: true },
    right: { type: 'number', required: true },
    bottom: { type: 'number', required: true },
  },
} as const;

const pointSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    x: { type: 'number', required: true },
    y: { type: 'number', required: true },
  },
} as const;

const elementSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    index: { type: 'number', required: true },
    text: { type: 'string' },
    description: { type: 'string' },
    resourceId: { type: 'string' },
    className: { type: 'string' },
    packageName: { type: 'string' },
    clickable: { type: 'boolean' },
    enabled: { type: 'boolean' },
    bounds: boundsSchema,
    center: pointSchema,
  },
} as const;

const serialParameter = {
  type: 'string',
  description: 'Android device serial, for example 192.168.1.20:5555 or USB serial. Omit to use defaultDevice or the only connected device.',
} as const;

type RenderBlock = { type: 'text'; text: string };

function renderResult(_args: unknown, value: unknown): RenderBlock[] {
  const object = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (object && object.ok === false) {
    const error = object.error && typeof object.error === 'object' ? (object.error as Record<string, unknown>) : null;
    const code = typeof error?.code === 'string' ? error.code : 'ERROR';
    const message = typeof error?.message === 'string' ? error.message : 'The operation failed.';
    const extra = object.error ? `\n${JSON.stringify(object.error, null, 2)}` : '';
    return [{ type: 'text', text: `${code}: ${message}${extra}` }];
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function compactElement(node: UiNode) {
  return {
    index: node.index,
    text: node.text,
    description: node.description,
    resourceId: node.resourceId,
    className: node.className,
    packageName: node.packageName,
    clickable: node.clickable,
    enabled: node.enabled,
    ...(node.bounds ? { bounds: node.bounds } : {}),
    ...(node.center ? { center: node.center } : {}),
  };
}

function requireNonNegativeInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new ToolArgsError([`${name} must be a non-negative integer.`]);
  }
}

function requirePositiveInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ToolArgsError([`${name} must be a positive integer.`]);
  }
}

function validatePackageName(packageName: string): void {
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
    throw new ToolArgsError(['packageName must be a valid Android package name such as com.tencent.mm.']);
  }
}

function validateActivity(activity: string): void {
  if (!/^[A-Za-z0-9_.]+\/[A-Za-z0-9_.$]+$/.test(activity)) {
    throw new ToolArgsError(['activity must be a full Android component such as com.example.app/.MainActivity.']);
  }
}

const STEP_DEFAULTS = { retry: 0, retryDelayMs: 250 } as const;

function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    let timer: NodeJS.Timeout;
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createPhoneTools(adb: PhoneAdbApi, recorder?: StepRecorder) {
  return [
    defineTool({
      name: 'phone_health_check',
      description: 'Check whether Android Platform Tools (adb) is available, start the ADB server, and list connected devices.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            adbPath: { type: 'string' },
            adbVersion: { type: 'string' },
            deviceCount: { type: 'number' },
            devices: { type: 'array', items: deviceSchema },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        render: renderResult,
      },
      async execute(_args, exec) {
        return await adb.healthCheck(exec.signal);
      },
    }),

    defineTool({
      name: 'phone_list_devices',
      description: 'List Android devices currently visible to adb, including device state, model, connection type, and serial.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            devices: { type: 'array', items: deviceSchema },
          },
        },
        render: renderResult,
      },
      async execute(_args, exec) {
        try {
          const devices = await adb.listDevices(exec.signal);
          return { ok: true, count: devices.length, devices };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_discover_services',
      description: 'Discover Android wireless debugging connection endpoints advertised through adb mDNS. This does not contain pairing secrets.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            services: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  service: { type: 'string', required: true },
                  address: { type: 'string', required: true },
                },
              },
            },
          },
        },
        render: renderResult,
      },
      async execute(_args, exec) {
        try {
          const services = await adb.mdnsServices(exec.signal);
          return { ok: true, count: services.length, services };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_connect_device',
      description: 'Connect to an Android wireless debugging endpoint (host:port). Pairing must already be completed on the device.',
      parameters: {
        address: { type: 'string', required: true, description: 'Wireless debugging endpoint, for example 192.168.1.20:5555.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            address: { type: 'string' },
            message: { type: 'string' },
            devices: { type: 'array', items: deviceSchema },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        const address = args.address.trim();
        if (!/^\S+:\d+$/.test(address)) {
          throw new ToolArgsError(['address must be in host:port format, such as 192.168.1.20:5555.']);
        }
        const port = Number(address.slice(address.lastIndexOf(':') + 1));
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          throw new ToolArgsError(['address port must be between 1 and 65535.']);
        }

        try {
          return await adb.connect(address, exec.signal);
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_disconnect_device',
      description: 'Disconnect an Android wireless debugging endpoint. Omit address to disconnect the selected/default wireless device.',
      parameters: {
        address: { type: 'string', description: 'Wireless endpoint to disconnect.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            address: { type: 'string' },
            message: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          return await adb.disconnect(args.address, exec.signal);
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_get_device_info',
      description: 'Read Android device identity, OS version, SDK, effective screen dimensions, and density.',
      parameters: { serial: serialParameter },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            manufacturer: { type: 'string' },
            model: { type: 'string' },
            brand: { type: 'string' },
            device: { type: 'string' },
            androidVersion: { type: 'string' },
            sdk: { type: 'string' },
            buildId: { type: 'string' },
            density: { type: 'number' },
            screen: {
              type: 'object',
              additionalProperties: false,
              properties: {
                physical: { type: 'string' },
                override: { type: 'string' },
                width: { type: 'number' },
                height: { type: 'number' },
              },
            },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          const details = await adb.getDeviceInfo(args.serial, exec.signal);
          const { density, ...rest } = details;
          return { ok: true, ...rest, ...(density === null ? {} : { density }) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_screenshot',
      description: 'Capture the current Android screen and save it as a PNG evidence file. The returned path can be opened with an image-reading tool.',
      parameters: { serial: serialParameter },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            path: { type: 'string' },
            width: { type: 'number' },
            height: { type: 'number' },
            bytes: { type: 'number' },
            capturedAt: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          const result = await adb.screenshot(args.serial, exec.signal);
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_dump_ui',
      description: 'Dump the current Android UI hierarchy, save the XML evidence, and return useful visible elements with bounds and centers.',
      parameters: { serial: serialParameter },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            xmlPath: { type: 'string' },
            xmlBytes: { type: 'number' },
            elementCount: { type: 'number' },
            truncated: { type: 'boolean' },
            elements: { type: 'array', items: elementSchema },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          const dump = await adb.dumpUi(args.serial, exec.signal);
          return {
            ok: true,
            serial: dump.serial,
            xmlPath: dump.xmlPath,
            xmlBytes: dump.xmlBytes,
            elementCount: dump.elementCount,
            truncated: dump.truncated,
            elements: dump.elements.map(compactElement),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_tap',
      description: 'Tap an exact screen coordinate on the Android device. Coordinates are in the screenshot/effective screen pixel space.',
      parameters: {
        x: { type: 'integer', required: true, description: 'Horizontal pixel coordinate.' },
        y: { type: 'integer', required: true, description: 'Vertical pixel coordinate.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        requireNonNegativeInteger(args.x, 'x');
        requireNonNegativeInteger(args.y, 'y');
        try {
          const result = await adb.tap(args.serial, args.x, args.y, exec.signal);
          recorder?.record({ ...STEP_DEFAULTS, action: 'tap', x: args.x, y: args.y });
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_tap_text',
      description: 'Find an element by visible text/content-description in the current UI dump and tap its center. Prefer clickable, smallest matching elements. A cached target is reused only after foreground activity and screenshot fingerprint checks pass; a unique cached resource id can heal a missing label; when the UI dump fails or text is still missing, an attached OCR fallback may locate the text in a screenshot.',
      parameters: {
        text: { type: 'string', required: true, description: 'Text or content-description to find.' },
        exact: { type: 'boolean', description: 'Require an exact match. Defaults to false (substring match).' },
        index: { type: 'integer', description: 'Which matching element to tap, zero-based. Defaults to 0.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            text: { type: 'string' },
            xmlPath: { type: 'string' },
            matchedCount: { type: 'number' },
            tapped: {
              type: 'object',
              additionalProperties: false,
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
                matchedBy: { type: 'string' },
                resourceId: { type: 'string' },
                className: { type: 'string' },
                bounds: boundsSchema,
              },
            },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.text.trim()) throw new ToolArgsError(['text must not be empty.']);
        if (args.index !== undefined) requireNonNegativeInteger(args.index, 'index');
        try {
          const result = await adb.tapText(
            args.serial,
            args.text,
            { exact: args.exact ?? false, ...(args.index !== undefined ? { index: args.index } : {}) },
            exec.signal,
          );
          if (result.ok) {
            recorder?.record({
              ...STEP_DEFAULTS,
              action: 'tapText',
              text: args.text,
              ...(args.exact !== undefined ? { exact: args.exact } : {}),
              ...(args.index !== undefined ? { index: args.index } : {}),
            });
          }
          return result;
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_swipe',
      description: 'Swipe from one screen coordinate to another on the Android device.',
      parameters: {
        x1: { type: 'integer', required: true, description: 'Start x.' },
        y1: { type: 'integer', required: true, description: 'Start y.' },
        x2: { type: 'integer', required: true, description: 'End x.' },
        y2: { type: 'integer', required: true, description: 'End y.' },
        durationMs: { type: 'integer', description: 'Swipe duration in milliseconds. Defaults to 300.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            x1: { type: 'number' },
            y1: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' },
            durationMs: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        for (const [name, value] of [
          ['x1', args.x1],
          ['y1', args.y1],
          ['x2', args.x2],
          ['y2', args.y2],
        ] as const) {
          requireNonNegativeInteger(value, name);
        }
        const durationMs = args.durationMs ?? 300;
        if (!Number.isInteger(durationMs) || durationMs < 50 || durationMs > 10000) {
          throw new ToolArgsError(['durationMs must be an integer between 50 and 10000.']);
        }
        try {
          const result = await adb.swipe(
            args.serial,
            { x1: args.x1, y1: args.y1, x2: args.x2, y2: args.y2, durationMs },
            exec.signal,
          );
          recorder?.record({
            ...STEP_DEFAULTS,
            action: 'swipe',
            x1: args.x1,
            y1: args.y1,
            x2: args.x2,
            y2: args.y2,
            durationMs,
          });
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_input_text',
      description: 'Enter printable ASCII text into the focused Android input. This tool never installs or changes the device input method. Use the currently active IME directly; for 9-key (九键) or full-pinyin (全拼) Chinese input, tap the visible keyboard keys and candidates with the tap/keyevent tools. If ADBKeyboard is already the active IME and allowUnicodeViaAdbKeyboard is enabled, Unicode may be sent through it.',
      parameters: {
        text: { type: 'string', required: true, description: 'Text to enter.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            text: { type: 'string' },
            mode: { type: 'string' },
            characters: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.text.length) throw new ToolArgsError(['text must not be empty.']);
        try {
          const result = await adb.inputText(args.serial, args.text, exec.signal);
          recorder?.record({ ...STEP_DEFAULTS, action: 'inputText', text: args.text });
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_keyevent',
      description: 'Send a common Android key such as HOME, BACK, ENTER, DEL, APP_SWITCH, or a numeric keycode.',
      parameters: {
        key: { type: 'string', required: true, description: 'Key name (HOME, BACK, ENTER, DEL, etc.) or numeric keycode.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            key: { type: 'string' },
            keyCode: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.key.trim()) throw new ToolArgsError(['key must not be empty.']);
        try {
          const result = await adb.keyEvent(args.serial, args.key, exec.signal);
          recorder?.record({ ...STEP_DEFAULTS, action: 'keyEvent', key: args.key });
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_start_app',
      description: 'Launch an Android app by package name, optionally with a full activity component.',
      parameters: {
        packageName: { type: 'string', required: true, description: 'Android package name, for example com.miui.calculator.' },
        activity: { type: 'string', description: 'Optional full activity component, for example com.example.app/.MainActivity.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            packageName: { type: 'string' },
            activity: { type: 'string' },
            output: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        validatePackageName(args.packageName);
        if (args.activity) validateActivity(args.activity);
        try {
          const result = await adb.startApp(args.serial, args.packageName, args.activity, exec.signal);
          recorder?.record({
            ...STEP_DEFAULTS,
            action: 'startApp',
            packageName: args.packageName,
            ...(args.activity ? { activity: args.activity } : {}),
          });
          const { activity, ...rest } = result;
          return { ok: true, ...rest, ...(activity === null ? {} : { activity }) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_current_app',
      description: 'Identify the foreground Android app and activity using dumpsys.',
      parameters: { serial: serialParameter },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            packageName: { type: 'string' },
            activity: { type: 'string' },
            component: { type: 'string' },
            raw: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        try {
          const result = await adb.currentApp(args.serial, exec.signal);
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_collect_logcat',
      description: 'Collect recent Android logcat lines and save them as an evidence log file.',
      parameters: {
        lines: { type: 'integer', description: 'Number of recent log lines to collect. Defaults to 200, maximum 5000.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            path: { type: 'string' },
            bytes: { type: 'number' },
            lineCount: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        const lines = args.lines ?? 200;
        requirePositiveInteger(lines, 'lines');
        if (lines > 5000) throw new ToolArgsError(['lines must be at most 5000.']);
        try {
          const result = await adb.collectLogcat(args.serial, lines, exec.signal);
          return { ok: true, ...result };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_assert_text',
      description: 'Wait until visible text/content-description appears, or fail after a timeout. When a case draft is recording, the successful assertion is appended to the draft.',
      parameters: {
        text: { type: 'string', required: true, description: 'Visible text or content-description to assert.' },
        exact: { type: 'boolean', description: 'Require an exact match. Defaults to false.' },
        timeoutMs: { type: 'integer', description: 'How long to poll in milliseconds. Defaults to 5000.' },
        pollMs: { type: 'integer', description: 'Polling interval in milliseconds. Defaults to 300.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            text: { type: 'string' },
            matchedCount: { type: 'number' },
            polls: { type: 'number' },
            xmlPath: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.text.trim()) throw new ToolArgsError(['text must not be empty.']);
        const timeoutMs = args.timeoutMs ?? 5000;
        const pollMs = args.pollMs ?? 300;
        requirePositiveInteger(timeoutMs, 'timeoutMs');
        if (!Number.isInteger(pollMs) || pollMs < 50 || pollMs > 5000) {
          throw new ToolArgsError(['pollMs must be an integer between 50 and 5000.']);
        }
        try {
          const serial = await adb.resolveSerial(args.serial, exec.signal);
          const deadline = Date.now() + timeoutMs;
          let polls = 0;
          let xmlPath = '';
          for (;;) {
            if (exec.signal.aborted) throw createAbortError();
            const dump = await adb.dumpUi(serial, exec.signal);
            polls += 1;
            xmlPath = dump.xmlPath;
            const matches = findTextMatches(dump.nodes, args.text, args.exact ?? false);
            if (matches.length > 0) {
              recorder?.record({
                ...STEP_DEFAULTS,
                action: 'assertText',
                text: args.text,
                exact: args.exact ?? false,
                timeoutMs,
                pollMs,
              });
              return {
                ok: true,
                serial,
                text: args.text,
                matchedCount: matches.length,
                polls,
                xmlPath: dump.xmlPath,
              };
            }
            if (Date.now() >= deadline) {
              return {
                ok: false,
                serial,
                text: args.text,
                matchedCount: 0,
                polls,
                xmlPath,
                error: {
                  code: 'TEXT_NOT_FOUND',
                  message: `Text "${args.text}" was not found within ${timeoutMs}ms.`,
                  details: `Polls: ${polls}. Last UI dump: ${xmlPath}`,
                },
              };
            }
            await delay(pollMs, exec.signal);
          }
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_assert_app',
      description: 'Wait until the specified package is the foreground Android app, or fail after a timeout. When a case draft is recording, the successful assertion is appended to the draft.',
      parameters: {
        packageName: { type: 'string', required: true, description: 'Expected foreground Android package name.' },
        timeoutMs: { type: 'integer', description: 'How long to poll in milliseconds. Defaults to 5000.' },
        pollMs: { type: 'integer', description: 'Polling interval in milliseconds. Defaults to 300.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            serial: { type: 'string' },
            packageName: { type: 'string' },
            activity: { type: 'string' },
            component: { type: 'string' },
            polls: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        validatePackageName(args.packageName);
        const timeoutMs = args.timeoutMs ?? 5000;
        const pollMs = args.pollMs ?? 300;
        requirePositiveInteger(timeoutMs, 'timeoutMs');
        if (!Number.isInteger(pollMs) || pollMs < 50 || pollMs > 5000) {
          throw new ToolArgsError(['pollMs must be an integer between 50 and 5000.']);
        }
        try {
          const serial = await adb.resolveSerial(args.serial, exec.signal);
          const deadline = Date.now() + timeoutMs;
          let polls = 0;
          let lastComponent = '';
          for (;;) {
            if (exec.signal.aborted) throw createAbortError();
            const current = await adb.currentApp(serial, exec.signal);
            polls += 1;
            lastComponent = current.component;
            if (current.packageName === args.packageName) {
              recorder?.record({
                ...STEP_DEFAULTS,
                action: 'assertApp',
                packageName: args.packageName,
                timeoutMs,
                pollMs,
              });
              return {
                ok: true,
                serial,
                packageName: current.packageName,
                activity: current.activity,
                component: current.component,
                polls,
              };
            }
            if (Date.now() >= deadline) {
              return {
                ok: false,
                serial,
                packageName: args.packageName,
                polls,
                error: {
                  code: 'APP_NOT_FOREGROUND',
                  message: `App ${args.packageName} was not in the foreground within ${timeoutMs}ms.`,
                  details: `Last observed activity: ${lastComponent}`,
                },
              };
            }
            await delay(pollMs, exec.signal);
          }
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_wait',
      description: 'Wait for a number of milliseconds. When a case draft is recording, this is appended as a sleep step.',
      parameters: {
        ms: { type: 'integer', required: true, description: 'Wait duration in milliseconds, 0..120000.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            ms: { type: 'number' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!Number.isInteger(args.ms) || args.ms < 0 || args.ms > 120000) {
          throw new ToolArgsError(['ms must be an integer between 0 and 120000.']);
        }
        try {
          await delay(args.ms, exec.signal);
          recorder?.record({ ...STEP_DEFAULTS, action: 'sleep', ms: args.ms });
          return { ok: true, ms: args.ms };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
