import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildAutoCliArgs,
  getDevtoolsCliCandidates,
  resolveDevtoolsCli,
  resolveDevtoolsProjectPath,
} from '../src/devtools.js';

describe('WeChat DevTools integration helpers', () => {
  it('lists CLI candidates per platform', () => {
    const windowsCandidates = getDevtoolsCliCandidates({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32');
    expect(windowsCandidates).toContain('E:\\微信web开发者工具\\cli.bat');
    expect(windowsCandidates).toContain('C:\\Users\\me\\AppData\\Local\\Programs\\微信开发者工具\\cli.bat');

    const macCandidates = getDevtoolsCliCandidates({}, 'darwin');
    expect(macCandidates).toEqual(['/Applications/wechatwebdevtools.app/Contents/MacOS/cli']);
    expect(getDevtoolsCliCandidates({}, 'linux')).toEqual([]);
  });

  it('resolves the CLI path from config, env or detection', () => {
    expect(resolveDevtoolsCli('D:\\custom\\cli.bat', {}, 'win32', () => false)).toMatchObject({
      cliPath: 'D:\\custom\\cli.bat',
      source: 'config',
    });
    expect(resolveDevtoolsCli('', { WECHAT_DEVTOOLS_CLI: 'D:\\env\\cli.bat' }, 'win32', () => false)).toMatchObject({
      cliPath: 'D:\\env\\cli.bat',
      source: 'env',
    });
    expect(resolveDevtoolsCli('', {}, 'win32', (candidate) => candidate === 'E:\\微信web开发者工具\\cli.bat')).toMatchObject({
      cliPath: 'E:\\微信web开发者工具\\cli.bat',
      source: 'detected',
    });
    expect(resolveDevtoolsCli('', {}, 'win32', () => false)).toMatchObject({ cliPath: '', source: 'none' });
  });

  it('builds automation CLI arguments', () => {
    expect(buildAutoCliArgs('D:\\mini-YiDao', 9420)).toEqual([
      'auto',
      '--project',
      'D:\\mini-YiDao',
      '--auto-port',
      '9420',
      '--trust-project',
    ]);
    expect(buildAutoCliArgs('D:\\mini-YiDao', 9421, { trustProject: false, account: 'acc', ticket: 't' })).toEqual([
      'auto',
      '--project',
      'D:\\mini-YiDao',
      '--auto-port',
      '9421',
      '--auto-account',
      'acc',
      '--ticket',
      't',
    ]);
  });

  it('validates mini program project directories', async () => {
    const projectDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-devtools-'));
    writeFileSync(path.join(projectDir, 'project.config.json'), '{"appid":"wxtest"}');
    await expect(resolveDevtoolsProjectPath(projectDir)).resolves.toBe(path.resolve(projectDir));

    const emptyDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-devtools-empty-'));
    await expect(resolveDevtoolsProjectPath(emptyDir)).rejects.toThrow(/project\.config\.json/);
    await expect(resolveDevtoolsProjectPath(path.join(projectDir, 'missing'))).rejects.toThrow(/not found/i);
    await expect(resolveDevtoolsProjectPath('')).rejects.toThrow(/must not be empty/);
  });
});
