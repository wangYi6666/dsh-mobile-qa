#!/usr/bin/env node
/**
 * Download Google's official Android Platform Tools into this workspace.
 * Usage: node scripts/bootstrap-adb.mjs [--dest <dir>] [--force]
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);

function optionValue(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node scripts/bootstrap-adb.mjs [--dest <directory>] [--force]');
  process.exit(0);
}

const dest = path.resolve(optionValue('--dest') ?? path.join(root, '.tools'));
const force = args.includes('--force');
const adbName = process.platform === 'win32' ? 'adb.exe' : 'adb';
const adbPath = path.join(dest, 'platform-tools', adbName);

if (existsSync(adbPath) && !force) {
  console.log(`ADB already exists: ${adbPath}`);
  process.exit(0);
}

const downloads = {
  win32: 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip',
  darwin: 'https://dl.google.com/android/repository/platform-tools-latest-darwin.zip',
  linux: 'https://dl.google.com/android/repository/platform-tools-latest-linux.zip',
};
const url = downloads[process.platform];
if (!url) {
  console.error(`Unsupported platform: ${process.platform}`);
  process.exit(1);
}

function download(targetUrl, output, redirects = 0) {
  return new Promise((resolve, reject) => {
    https
      .get(targetUrl, { headers: { 'User-Agent': 'dsh-mobile-qa-adb-bootstrap' } }, (response) => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location && redirects < 5) {
          response.resume();
          resolve(download(new URL(response.headers.location, targetUrl).href, output, redirects + 1));
          return;
        }
        if (status !== 200) {
          response.resume();
          reject(new Error(`HTTP ${status} while downloading ${targetUrl}`));
          return;
        }
        const stream = createWriteStream(output);
        pipeline(response, stream).then(resolve, reject);
      })
      .on('error', reject);
  });
}

mkdirSync(dest, { recursive: true });
const zipPath = path.join(dest, 'platform-tools-latest.zip');

console.log(`Downloading ${url}`);
await download(url, zipPath);
const digest = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
console.log(`Downloaded ${zipPath}`);
console.log(`SHA256 ${digest}`);

if (process.platform === 'win32') {
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(dest)} -Force`,
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
} else {
  const result = spawnSync('unzip', ['-oq', zipPath, '-d', dest], { stdio: 'inherit' });
  if (result.status !== 0) {
    console.error('unzip is required to extract Android Platform Tools on this platform.');
    process.exit(result.status ?? 1);
  }
}

rmSync(zipPath, { force: true });
if (!existsSync(adbPath)) {
  console.error(`ADB was not found after extraction: ${adbPath}`);
  process.exit(1);
}
console.log(`ADB ready: ${adbPath}`);
console.log(`Set adbPath to this value in the dsh-mobile-qa plugin config if ADB is not on PATH.`);
