import { describe, expect, it } from 'vitest';
import { TaskActionService } from '../src/task-actions.js';

describe('TaskActionService', () => {
  it('requests cancellation for an active run', async () => {
    const calls: string[] = [];
    const service = new TaskActionService({
      async cancelRun(runId: string) {
        calls.push(runId);
        return {
          ok: true,
          runId,
          active: true,
          message: 'Cancellation requested.',
        };
      },
    });

    await expect(service.run({ type: 'cancel', runId: 'run-1' })).resolves.toMatchObject({
      type: 'cancel',
      ok: true,
      runId: 'run-1',
      active: true,
    });
    expect(calls).toEqual(['run-1']);
  });

  it('validates task action input', async () => {
    const service = new TaskActionService({
      async cancelRun(runId) {
        return { ok: false, runId, active: false, message: 'not active' };
      },
    });
    await expect(service.run(null)).rejects.toThrow(/body must be a JSON object/);
    await expect(service.run({ type: 'start' })).rejects.toThrow(/Supported action is cancel/);
    await expect(service.run({ type: 'cancel', runId: '   ' })).rejects.toThrow(/runId/);
  });
});
