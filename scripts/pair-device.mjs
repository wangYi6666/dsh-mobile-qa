#!/usr/bin/env node
/**
 * Pair an Android device locally without sending the pairing code through the AI model.
 * Usage: node scripts/pair-device.mjs [--adb <path>]
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node scripts/pair-device.mjs [--adb <path>]');
  console.log('Prompts locally for the wireless-debugging endpoint and 6-digit pairing code.');
  process.exit(0);
}
const adbIndex = args.indexOf('--adb');
const configuredAdb = adbIndex >= 0 ? args[adbIndex + 1] : undefined;
const defaultAdb = path.join(root, '.tools', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const adb = configuredAdb ?? process.env.ADB_PATH ?? (existsSync(defaultAdb) ? defaultAdb : 'adb');

const terminal = readline.createInterface({ input, output });
try {
  const address = (await terminal.question('Wireless debugging endpoint (for example 192.168.1.20:37125): ')).trim();
  const code = (await terminal.question('6-digit pairing code (kept local, not sent to the model): ')).trim();
  if (!/^\S+:\d+$/.test(address)) throw new Error('Endpoint must be host:port.');
  if (!/^\d{6}$/.test(code)) throw new Error('Pairing code must be 6 digits.');

  const result = spawnSync(adb, ['pair', address, code], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  terminal.close();
}
