import { describe, expect, it } from 'vitest';
import { DeviceActionService } from '../src/device-actions.js';

function fakeAdb() {
  const calls: unknown[] = [];
  return {
    calls,
    adb: {
      async pairDevice(address: string, code: string) {
        calls.push(['pair', address, code]);
        return { ok: true, address, message: 'Successfully paired' };
      },
      async connect(address: string) {
        calls.push(['connect', address]);
        return { ok: true, address, message: 'connected' };
      },
      async disconnect(address: string | undefined) {
        calls.push(['disconnect', address]);
        return { ok: true, address: address ?? 'default', message: 'disconnected' };
      },
    },
  };
}

describe('DeviceActionService', () => {
  it('routes pair, connect and disconnect actions to ADB', async () => {
    const { adb, calls } = fakeAdb();
    const service = new DeviceActionService(adb);

    await expect(service.run({
      type: 'pair',
      address: '192.168.1.20:37123',
      code: '123456',
    })).resolves.toMatchObject({ type: 'pair', ok: true, address: '192.168.1.20:37123' });
    await expect(service.run({
      type: 'connect',
      address: '192.168.1.20:5555',
    })).resolves.toMatchObject({ type: 'connect', ok: true, address: '192.168.1.20:5555' });
    await expect(service.run({
      type: 'disconnect',
      address: '192.168.1.20:5555',
    })).resolves.toMatchObject({ type: 'disconnect', ok: true });
    expect(calls).toEqual([
      ['pair', '192.168.1.20:37123', '123456'],
      ['connect', '192.168.1.20:5555'],
      ['disconnect', '192.168.1.20:5555'],
    ]);
  });

  it('rejects invalid pairing input before touching ADB and never echoes the code', async () => {
    const { adb, calls } = fakeAdb();
    const service = new DeviceActionService(adb);
    const bad = await service.run({
      type: 'pair',
      address: 'not-an-address',
      code: '123456',
    }).catch((error) => error as Error);
    expect(String(bad)).toContain('host:port');
    expect(calls).toHaveLength(0);

    const badCode = await service.run({
      type: 'pair',
      address: '192.168.1.20:37123',
      code: '123',
    }).catch((error) => error as Error);
    expect(String(badCode)).toContain('Pairing code');
    expect(String(badCode)).not.toContain('123');
    expect(calls).toHaveLength(0);
    await expect(service.run({ type: 'unknown' })).rejects.toThrow(/Supported actions/);
  });
});
