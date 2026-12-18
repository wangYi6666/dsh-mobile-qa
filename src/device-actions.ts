import type { PhoneAdbApi } from './adb.js';
import { PluginError, type ToolError } from './errors.js';

export type DeviceActionRequest =
  | { type: 'pair'; address: string; code: string }
  | { type: 'connect'; address: string }
  | { type: 'disconnect'; address?: string };

export interface DeviceActionResult {
  type: DeviceActionRequest['type'];
  ok: boolean;
  address?: string;
  message?: string;
  error?: ToolError;
}

export interface DeviceActionAdbApi {
  pairDevice: PhoneAdbApi['pairDevice'];
  connect: PhoneAdbApi['connect'];
  disconnect: PhoneAdbApi['disconnect'];
}

function validAddress(value: unknown): string {
  if (typeof value !== 'string') {
    throw new PluginError('DEVICE_ACTION_INVALID_ADDRESS', 'address must be a string in host:port format.');
  }
  const address = value.trim();
  if (!/^\S+:\d+$/.test(address)) {
    throw new PluginError('DEVICE_ACTION_INVALID_ADDRESS', 'address must be in host:port format.');
  }
  const port = Number(address.slice(address.lastIndexOf(':') + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PluginError('DEVICE_ACTION_INVALID_ADDRESS', 'address port must be between 1 and 65535.');
  }
  return address;
}

export class DeviceActionService {
  constructor(private readonly adb: DeviceActionAdbApi) {}

  async run(input: unknown): Promise<DeviceActionResult> {
    if (!input || typeof input !== 'object') {
      throw new PluginError('DEVICE_ACTION_INVALID', 'Device action body must be a JSON object.');
    }
    const action = input as Record<string, unknown>;
    if (action.type === 'pair') {
      const address = validAddress(action.address);
      const code = typeof action.code === 'string' ? action.code.trim() : '';
      if (!/^\d{6}$/.test(code)) {
        throw new PluginError('DEVICE_ACTION_INVALID_CODE', 'Pairing code must be exactly six digits.');
      }
      const result = await this.adb.pairDevice(address, code);
      return { type: 'pair', ...result };
    }
    if (action.type === 'connect') {
      const address = validAddress(action.address);
      const result = await this.adb.connect(address);
      return { type: 'connect', ...result };
    }
    if (action.type === 'disconnect') {
      const address = action.address === undefined || action.address === ''
        ? undefined
        : validAddress(action.address);
      const result = await this.adb.disconnect(address);
      return { type: 'disconnect', ...result };
    }
    throw new PluginError('DEVICE_ACTION_UNSUPPORTED', 'Supported actions are pair, connect and disconnect.');
  }
}
