import { AsyncLocalStorage } from 'node:async_hooks';

export type ClockInput = Date | string | number | null | undefined;

const testClockStorage = new AsyncLocalStorage<number | null>();
let processTestClockMs: number | null = null;

function isTestRuntime(): boolean {
  return process.env['NODE_ENV'] === 'test';
}

function parseClockInputMs(value: ClockInput): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = new Date(String(value).trim()).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Returns the authoritative current server instant.
 * Production runtimes ignore test overrides and always rely on explicit timestamps or `new Date()`.
 */
export function getServerNow(explicitNow?: ClockInput): Date {
  const explicitMs = parseClockInputMs(explicitNow);
  if (explicitMs !== null) {
    return new Date(explicitMs);
  }

  if (isTestRuntime()) {
    const asyncScopedMs = testClockStorage.getStore();
    if (typeof asyncScopedMs === 'number' && Number.isFinite(asyncScopedMs)) {
      return new Date(asyncScopedMs);
    }
    if (processTestClockMs !== null) {
      return new Date(processTestClockMs);
    }
    const envClockMs = parseClockInputMs(process.env['DFARM_TEST_CLOCK_NOW']);
    if (envClockMs !== null) {
      return new Date(envClockMs);
    }
  }

  return new Date();
}

/**
 * Overrides the process-level test clock under `NODE_ENV=test`.
 * Passing `null` or `undefined` clears the override and restores ambient env or wall-clock resolution.
 */
export function setTestClockNow(value?: ClockInput): Date | null {
  if (!isTestRuntime()) {
    throw new Error('setTestClockNow is restricted to NODE_ENV=test.');
  }
  if (value === null || value === undefined || value === '') {
    processTestClockMs = null;
    return null;
  }
  const parsedMs = parseClockInputMs(value);
  if (parsedMs === null) {
    throw new Error(`Invalid test clock timestamp: ${String(value)}`);
  }
  processTestClockMs = parsedMs;
  return new Date(parsedMs);
}

/** Clears any process-level test clock override. */
export function clearTestClockNow(): void {
  processTestClockMs = null;
}

/**
 * Executes `fn` with a deterministic test clock across both AsyncLocalStorage and
 * a reversible process-level override so in-process HTTP handlers observe the same instant.
 */
export async function withTestClock<T>(
  value: ClockInput,
  fn: () => Promise<T> | T
): Promise<T> {
  if (!isTestRuntime()) {
    throw new Error('withTestClock is restricted to NODE_ENV=test.');
  }
  const parsedMs = parseClockInputMs(value);
  if (parsedMs === null) {
    throw new Error(`Invalid test clock timestamp for withTestClock: ${String(value)}`);
  }
  const previousProcessMs = processTestClockMs;
  processTestClockMs = parsedMs;
  try {
    return await testClockStorage.run(parsedMs, async () => await fn());
  } finally {
    processTestClockMs = previousProcessMs;
  }
}
