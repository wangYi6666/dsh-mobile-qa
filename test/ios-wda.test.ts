import os from 'node:os';
import path from 'node:path';
import { existsSync, mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IosWdaClient } from '../src/ios-wda.js';

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fakeFetch(elements: unknown[] = [{ ELEMENT: 'el-1', label: '登录' }]) {
  const calls: Array<{ url: string; method?: string; body?: string }> = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    if (url.endsWith('/status')) return json({ value: { ready: true, message: 'ok' } });
    if (url.endsWith('/session')) return json({ sessionId: 'session-1' });
    if (url.endsWith('/session/session-1/elements')) return json({ value: elements });
    if (url.includes('/element/') && url.endsWith('/click')) return json({ value: null });
    if (url.endsWith('/session/session-1/screenshot')) {
      return json({ value: Buffer.from('fake-png').toString('base64') });
    }
    return json({ value: { error: 'unexpected endpoint' } }, 404);
  };
  return { calls, fetchImpl: fetchImpl as typeof fetch };
}

describe('IosWdaClient', () => {
  it('reads WDA status, creates one session and taps an exact element', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const client = new IosWdaClient({
      baseUrl: 'http://127.0.0.1:8100',
      dataDir: mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ios-')),
      fetchImpl,
    });

    await expect(client.status()).resolves.toMatchObject({ value: { ready: true } });
    await expect(client.tapText('登录', { exact: true })).resolves.toMatchObject({
      sessionId: 'session-1',
      matchedCount: 1,
      index: 0,
      label: '登录',
    });
    await client.ensureSession();
    expect(calls.map((call) => call.method).slice(0, 4)).toEqual(['GET', 'POST', 'POST', 'POST']);
    const elementsCall = calls.find((call) => call.url.endsWith('/elements'));
    expect(elementsCall?.body).toContain('using');
    expect(elementsCall?.body).toContain('predicate string');
    expect(elementsCall?.body).toContain('label == \\"登录\\"');
    expect(calls.filter((call) => call.url.endsWith('/session'))).toHaveLength(1);
  });

  it('reports missing elements and captures screenshots to evidence', async () => {
    const empty = fakeFetch([]);
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ios-empty-'));
    const client = new IosWdaClient({ baseUrl: 'http://127.0.0.1:8100', dataDir, fetchImpl: empty.fetchImpl });
    await expect(client.tapText('不存在')).rejects.toThrow(/No iOS element/);

    const capture = fakeFetch();
    const screenshot = await new IosWdaClient({
      baseUrl: 'http://127.0.0.1:8100',
      dataDir,
      fetchImpl: capture.fetchImpl,
    }).screenshot();
    expect(screenshot.bytes).toBeGreaterThan(0);
    expect(screenshot.path).toContain(path.join('evidence', 'ios'));
    expect(existsSync(screenshot.path)).toBe(true);
  });

  it('reports WDA command errors and unreachable endpoints', async () => {
    const commandError = async () => json({ value: { error: 'no such element', message: 'missing' } }, 200);
    const client = new IosWdaClient({
      baseUrl: 'http://127.0.0.1:8100',
      dataDir: mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ios-error-')),
      fetchImpl: commandError as typeof fetch,
    });
    await expect(client.status()).rejects.toThrow(/missing/);

    const unreachable = async () => {
      throw new Error('connect ECONNREFUSED');
    };
    await expect(new IosWdaClient({
      baseUrl: 'http://127.0.0.1:8100',
      dataDir: mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ios-unreachable-')),
      fetchImpl: unreachable as typeof fetch,
    }).status()).rejects.toThrow(/not reachable/);
  });
});
