import { PluginError, toToolError, type ToolError } from './errors.js';
import type { RunDetails } from './store.js';

export interface MultiDeviceRunApi {
  validateCase(casePath: string): Promise<Record<string, unknown>>;
  runCase(casePath: string, options: { serial?: string; signal?: AbortSignal }): Promise<RunDetails>;
}

export interface MultiDeviceRunResult {
  serial: string;
  testPassed: boolean;
  status?: RunDetails['status'];
  runId?: string;
  run?: RunDetails;
  error?: ToolError;
}

export interface MultiDeviceRunOutput {
  casePath: string;
  serials: string[];
  passed: number;
  failed: number;
  allPassed: boolean;
  results: MultiDeviceRunResult[];
}

export class MultiDeviceRunService {
  constructor(private readonly runApi: MultiDeviceRunApi) {}

  async runCase(
    casePathInput: string,
    serialsInput: string[],
    options: { signal?: AbortSignal } = {},
  ): Promise<MultiDeviceRunOutput> {
    const casePath = casePathInput.trim();
    if (!casePath) {
      throw new PluginError('MULTI_DEVICE_CASE_REQUIRED', 'casePath must not be empty.');
    }
    const serials = [...new Set(serialsInput.map((value) => value.trim()).filter(Boolean))];
    if (serials.length === 0) {
      throw new PluginError('MULTI_DEVICE_SERIALS_REQUIRED', 'Provide at least one Android device serial.');
    }
    if (serials.length > 8) {
      throw new PluginError('MULTI_DEVICE_TOO_MANY', 'At most 8 Android devices can be targeted at once.');
    }

    const validated = await this.runApi.validateCase(casePath);
    const resolvedCasePath = typeof validated.casePath === 'string' ? validated.casePath : casePath;
    const results = await Promise.all(serials.map(async (serial): Promise<MultiDeviceRunResult> => {
      try {
        const run = await this.runApi.runCase(resolvedCasePath, {
          serial,
          ...(options.signal ? { signal: options.signal } : {}),
        });
        return {
          serial,
          testPassed: run.status === 'passed',
          status: run.status,
          runId: run.id,
          run,
        };
      } catch (error) {
        return {
          serial,
          testPassed: false,
          error: toToolError(error),
        };
      }
    }));
    const passed = results.filter((result) => result.testPassed).length;
    return {
      casePath: resolvedCasePath,
      serials,
      passed,
      failed: results.length - passed,
      allPassed: passed === results.length,
      results,
    };
  }
}
