import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Schema from '@deepseek-ai/schemastery';

export interface Config {
  /** Path to the adb executable. Leave empty to use bundled/PATH/SDK detection. */
  adbPath: string;
  /** Serial (for example "192.168.1.10:5555") used when a tool call omits serial. */
  defaultDevice: string;
  /** Directory for screenshots, UI dumps, logs and plugin temporary files. */
  dataDir: string;
  /** Directory searched for YAML test cases. Empty means <dataDir>/cases. */
  casesDir: string;
  /** Directory for generated client delivery packages. Empty means <dataDir>/deliverables. */
  deliverablesDir: string;
  /** Directory searched for requirement files. Empty means <dataDir>/requirements. */
  requirementsDir: string;
  /** Timeout applied to each adb command. */
  commandTimeoutMs: number;
  /**
   * Allow Unicode text input through ADBKeyboard only when it is already the
   * active IME. The plugin never installs, enables, or switches the device IME.
   */
  allowUnicodeViaAdbKeyboard: boolean;
  /** Package name of an already-active ADBKeyboard-compatible IME. */
  adbKeyboardPackage: string;
  /** Reuse verified tapText coordinates when the foreground page still looks the same. */
  tapTextCache: boolean;
  /** Maximum age of a cached tap target in milliseconds. */
  tapTextCacheTtlMs: number;
  /** Base URL of an externally started WebDriverAgent server for iOS devices. */
  iosWdaBaseUrl: string;
  /** Timeout for WebDriverAgent HTTP requests in milliseconds. */
  iosWdaTimeoutMs: number;
  /** Path to the WeChat DevTools cli (cli.bat on Windows, cli on macOS). Empty means auto-detect. */
  devtoolsCliPath: string;
  /** Default WeChat DevTools automation port used by devtools_launch. */
  devtoolsAutoPort: number;
  /** Path to Chrome/Edge used for local web testing. Empty means auto-detect. */
  webBrowserPath: string;
  /** Run the web testing browser headless. */
  webHeadless: boolean;
}

export const Config: Schema<Config> = Schema.object({
  adbPath: Schema.string().default(''),
  defaultDevice: Schema.string().default(''),
  dataDir: Schema.string().default(''),
  casesDir: Schema.string().default(''),
  deliverablesDir: Schema.string().default(''),
  requirementsDir: Schema.string().default(''),
  commandTimeoutMs: Schema.number().default(20000),
  allowUnicodeViaAdbKeyboard: Schema.boolean().default(false),
  adbKeyboardPackage: Schema.string().default('com.android.adbkeyboard'),
  tapTextCache: Schema.boolean().default(true),
  tapTextCacheTtlMs: Schema.number().default(1800000),
  iosWdaBaseUrl: Schema.string().default('http://127.0.0.1:8100'),
  iosWdaTimeoutMs: Schema.number().default(30000),
  devtoolsCliPath: Schema.string().default(''),
  devtoolsAutoPort: Schema.number().default(9420),
  webBrowserPath: Schema.string().default(''),
  webHeadless: Schema.boolean().default(true),
});

export interface ResolvedPhoneConfig {
  adbPath: string;
  defaultDevice: string;
  dataDir: string;
  casesDir: string;
  deliverablesDir: string;
  requirementsDir: string;
  commandTimeoutMs: number;
  allowUnicodeViaAdbKeyboard: boolean;
  adbKeyboardPackage: string;
  tapTextCache: boolean;
  tapTextCacheTtlMs: number;
  iosWdaBaseUrl: string;
  iosWdaTimeoutMs: number;
  devtoolsCliPath: string;
  devtoolsAutoPort: number;
  webBrowserPath: string;
  webHeadless: boolean;
}

export function resolveDataDir(config: Partial<Config> = {}): string {
  const configured = config.dataDir?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), '.ai-phone-qa');
}

function adbBinaryName(): string {
  return process.platform === 'win32' ? 'adb.exe' : 'adb';
}

function commandLooksLikePath(value: string): boolean {
  return path.isAbsolute(value) || value.includes('/') || value.includes('\\');
}

export function resolveAdbPath(config: Partial<Config> = {}, dataDir = resolveDataDir(config)): string {
  const configured = config.adbPath?.trim();
  if (configured) {
    return commandLooksLikePath(configured) ? path.resolve(configured) : configured;
  }

  const candidates = [
    path.join(dataDir, 'tools', 'platform-tools', adbBinaryName()),
    path.join(dataDir, 'platform-tools', adbBinaryName()),
    path.join(process.env.ANDROID_HOME ?? '', 'platform-tools', adbBinaryName()),
    path.join(process.env.ANDROID_SDK_ROOT ?? '', 'platform-tools', adbBinaryName()),
  ];

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }

  return adbBinaryName();
}

export function resolveConfig(config: Partial<Config> = {}): ResolvedPhoneConfig {
  const dataDir = resolveDataDir(config);
  const timeout = config.commandTimeoutMs ?? 20000;

  return {
    adbPath: resolveAdbPath(config, dataDir),
    defaultDevice: config.defaultDevice?.trim() ?? '',
    dataDir,
    casesDir: config.casesDir?.trim() ? path.resolve(config.casesDir) : path.join(dataDir, 'cases'),
    deliverablesDir: config.deliverablesDir?.trim()
      ? path.resolve(config.deliverablesDir)
      : path.join(dataDir, 'deliverables'),
    requirementsDir: config.requirementsDir?.trim()
      ? path.resolve(config.requirementsDir)
      : path.join(dataDir, 'requirements'),
    commandTimeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 20000,
    allowUnicodeViaAdbKeyboard: config.allowUnicodeViaAdbKeyboard ?? false,
    adbKeyboardPackage: config.adbKeyboardPackage?.trim() || 'com.android.adbkeyboard',
    tapTextCache: config.tapTextCache ?? true,
    tapTextCacheTtlMs: Number.isFinite(config.tapTextCacheTtlMs) && (config.tapTextCacheTtlMs ?? 0) > 0
      ? Number(config.tapTextCacheTtlMs)
      : 1800000,
    iosWdaBaseUrl: config.iosWdaBaseUrl?.trim() || 'http://127.0.0.1:8100',
    iosWdaTimeoutMs: Number.isFinite(config.iosWdaTimeoutMs) && (config.iosWdaTimeoutMs ?? 0) > 0
      ? Number(config.iosWdaTimeoutMs)
      : 30000,
    devtoolsCliPath: config.devtoolsCliPath?.trim() ?? '',
    devtoolsAutoPort: Number.isInteger(config.devtoolsAutoPort) && (config.devtoolsAutoPort ?? 0) > 0
      ? Number(config.devtoolsAutoPort)
      : 9420,
    webBrowserPath: config.webBrowserPath?.trim() ?? '',
    webHeadless: config.webHeadless ?? true,
  };
}
