import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DeviceInfo } from './adb.js';
import type { DefectRecord, RunRecord, RunStore } from './store.js';

export interface DashboardRun {
  id: string;
  caseId: string;
  caseName: string;
  status: RunRecord['status'];
  serial?: string;
  startedAt: string;
  endedAt?: string;
  totalSteps: number;
  passedSteps: number;
  failedSteps: number;
}

export interface DashboardDefect {
  id: string;
  title: string;
  severity: DefectRecord['severity'];
  status: DefectRecord['status'];
  caseId?: string;
  updatedAt: string;
}

export interface DashboardDeliverable {
  name: string;
  modifiedAt: string;
}

export interface DashboardDevice {
  serial: string;
  state: string;
  connection: string;
  model?: string;
  product?: string;
}

export interface DashboardDiscovery {
  name: string;
  service: string;
  address: string;
}

export interface DashboardDeviceApi {
  listDevices(signal?: AbortSignal): Promise<DeviceInfo[]>;
  mdnsServices(signal?: AbortSignal): Promise<Array<{ name: string; service: string; address: string }>>;
}

export interface DashboardSummary {
  generatedAt: string;
  plugin: { name: string; version: string };
  dataDir: string;
  counts: {
    cases: number;
    runs: number;
    defects: number;
    requirements: number;
    performanceSamples: number;
    coverageSnapshots: number;
    projectTestRuns: number;
  };
  recentRuns: DashboardRun[];
  recentDefects: DashboardDefect[];
  latestDeliverables: DashboardDeliverable[];
  devices: DashboardDevice[];
  discoveredServices: DashboardDiscovery[];
  deviceWarnings: string[];
}

export interface DashboardRunApi {
  getStore(): Promise<RunStore>;
}

export interface DashboardConfig {
  dataDir: string;
  casesDir: string;
  deliverablesDir: string;
  requirementsDir: string;
}

async function countCaseFiles(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += await countCaseFiles(full);
    } else if (entry.isFile() && /\.(ya?ml)$/i.test(entry.name)) {
      count += 1;
    }
  }
  return count;
}

async function listDeliverables(dir: string): Promise<DashboardDeliverable[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const deliverables: DashboardDeliverable[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const details = await stat(path.join(dir, entry.name));
      deliverables.push({ name: entry.name, modifiedAt: details.mtime.toISOString() });
    } catch {
      // Ignore a directory that disappeared while the dashboard was read.
    }
  }
  return deliverables.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt)).slice(0, 5);
}

async function readPluginInfo(): Promise<{ name: string; version: string }> {
  try {
    const raw = await readFile(new URL('../package.json', import.meta.url), 'utf8');
    const packageJson = JSON.parse(raw) as { name?: unknown; version?: unknown };
    return {
      name: typeof packageJson.name === 'string' ? packageJson.name : 'dsh-plugin-ai-phone-qa',
      version: typeof packageJson.version === 'string' ? packageJson.version : 'unknown',
    };
  } catch {
    return { name: 'dsh-plugin-ai-phone-qa', version: 'unknown' };
  }
}

export class DashboardService {
  constructor(
    private readonly runApi: DashboardRunApi,
    private readonly config: DashboardConfig,
    private readonly deviceApi?: DashboardDeviceApi,
  ) {}

  async summary(): Promise<DashboardSummary> {
    const store = await this.runApi.getStore();
    const [
      runs,
      defects,
      runCount,
      defectCount,
      requirementCount,
      performanceSampleCount,
      coverageSnapshotCount,
      projectTestRunCount,
      caseCount,
      latestDeliverables,
      plugin,
    ] = await Promise.all([
      store.listRuns(10),
      store.listDefects({ limit: 10 }),
      store.countTable('runs'),
      store.countTable('defects'),
      store.countTable('requirements'),
      store.countTable('performance_samples'),
      store.countTable('coverage_snapshots'),
      store.countTable('project_test_runs'),
      countCaseFiles(this.config.casesDir),
      listDeliverables(this.config.deliverablesDir),
      readPluginInfo(),
    ]);

    const deviceWarnings: string[] = [];
    let devices: DashboardDevice[] = [];
    let discoveredServices: DashboardDiscovery[] = [];
    if (this.deviceApi) {
      try {
        devices = (await this.deviceApi.listDevices()).map((device) => ({
          serial: device.serial,
          state: device.state,
          connection: device.connection,
          ...(device.model ? { model: device.model } : {}),
          ...(device.product ? { product: device.product } : {}),
        }));
      } catch (error) {
        deviceWarnings.push(`ADB device list failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        discoveredServices = (await this.deviceApi.mdnsServices()).map((service) => ({
          name: service.name,
          service: service.service,
          address: service.address,
        }));
      } catch (error) {
        deviceWarnings.push(`ADB mDNS discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      plugin,
      dataDir: this.config.dataDir,
      counts: {
        cases: caseCount,
        runs: runCount,
        defects: defectCount,
        requirements: requirementCount,
        performanceSamples: performanceSampleCount,
        coverageSnapshots: coverageSnapshotCount,
        projectTestRuns: projectTestRunCount,
      },
      recentRuns: runs.map((run) => ({
        id: run.id,
        caseId: run.caseId,
        caseName: run.caseName,
        status: run.status,
        ...(run.serial ? { serial: run.serial } : {}),
        startedAt: run.startedAt,
        ...(run.endedAt ? { endedAt: run.endedAt } : {}),
        totalSteps: run.totalSteps,
        passedSteps: run.passedSteps,
        failedSteps: run.failedSteps,
      })),
      recentDefects: defects.map((defect) => ({
        id: defect.id,
        title: defect.title,
        severity: defect.severity,
        status: defect.status,
        ...(defect.caseId ? { caseId: defect.caseId } : {}),
        updatedAt: defect.updatedAt,
      })),
      latestDeliverables,
      devices,
      discoveredServices,
      deviceWarnings,
    };
  }
}
