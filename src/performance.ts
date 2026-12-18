import type { PhoneAdbApi } from './adb.js';
import { PluginError } from './errors.js';
import type { PerformanceSample, PerformanceSampleFilter, RunStore } from './store.js';

export interface PerformanceRunApi {
  getStore(): Promise<RunStore>;
}

export interface CapturePerformanceInput {
  packageName: string;
  serial?: string;
  runId?: string;
  caseId?: string;
  label?: string;
  signal?: AbortSignal;
}

export class PerformanceService {
  constructor(
    private readonly adb: Pick<PhoneAdbApi, 'collectPerformanceSnapshot'>,
    private readonly runApi: PerformanceRunApi,
  ) {}

  async capture(input: CapturePerformanceInput): Promise<PerformanceSample> {
    const packageName = input.packageName.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
      throw new PluginError('INVALID_PACKAGE_NAME', `Invalid Android package name: ${packageName}`);
    }
    const snapshot = await this.adb.collectPerformanceSnapshot(input.serial, packageName, input.signal);
    const store = await this.runApi.getStore();
    return await store.createPerformanceSample({
      ...snapshot,
      ...(input.runId ? { runId: input.runId } : {}),
      ...(input.caseId ? { caseId: input.caseId } : {}),
      ...(input.label ? { label: input.label } : {}),
    });
  }

  async list(filter: PerformanceSampleFilter = {}): Promise<PerformanceSample[]> {
    const store = await this.runApi.getStore();
    return await store.listPerformanceSamples(filter);
  }
}
