import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildAutoCliArgs,
  buildScreenRecordArgs,
  getDevtoolsCliCandidates,
  parseScreenRegion,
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

  it('builds ffmpeg screen capture arguments from a region', () => {
    expect(parseScreenRegion('1034,174,488,1057')).toEqual({ x: 1034, y: 174, w: 488, h: 1057 });
    expect(parseScreenRegion('')).toBeNull();
    expect(parseScreenRegion('1,2,3')).toBeNull();
    expect(parseScreenRegion('-1,2,300,400')).toBeNull();

    const args = buildScreenRecordArgs({ fps: 25, region: '10,20,488,1057', outputPath: 'D:/out/recording.mp4' });
    expect(args).toContain('gdigrab');
    expect(args).toContain('desktop');
    expect(args[args.indexOf('-offset_x') + 1]).toBe('10');
    expect(args[args.indexOf('-offset_y') + 1]).toBe('20');
    expect(args[args.indexOf('-video_size') + 1]).toBe('488x1057');
    expect(args[args.indexOf('-framerate') + 1]).toBe('25');
    expect(args[args.length - 1]).toBe('D:/out/recording.mp4');
    expect(() => buildScreenRecordArgs({ outputPath: 'D:/out/x.mp4' })).toThrow(/region/);
  });
});
