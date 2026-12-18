import { PluginError } from './errors.js';
import type { CancelRunResult } from './runner.js';

export type TaskActionRequest = { type: 'cancel'; runId: string };

export interface TaskActionResult extends CancelRunResult {
  type: 'cancel';
}

export interface TaskActionRunApi {
  cancelRun(runId: string): Promise<CancelRunResult>;
}

export class TaskActionService {
  constructor(private readonly runApi: TaskActionRunApi) {}

  async run(input: unknown): Promise<TaskActionResult> {
    if (!input || typeof input !== 'object') {
      throw new PluginError('TASK_ACTION_INVALID', 'Task action body must be a JSON object.');
    }
    const action = input as Record<string, unknown>;
    if (action.type !== 'cancel') {
      throw new PluginError('TASK_ACTION_UNSUPPORTED', 'Supported action is cancel.');
    }
    const runId = typeof action.runId === 'string' ? action.runId.trim() : '';
    if (!runId) {
      throw new PluginError('TASK_ACTION_INVALID_RUN_ID', 'runId must not be empty.');
    }
    const result = await this.runApi.cancelRun(runId);
    return { type: 'cancel', ...result };
  }
}
