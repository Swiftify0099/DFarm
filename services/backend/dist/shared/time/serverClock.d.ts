export type ClockInput = Date | string | number | null | undefined;
/**
 * Returns the authoritative current server instant.
 * Production runtimes ignore test overrides and always rely on explicit timestamps or `new Date()`.
 */
export declare function getServerNow(explicitNow?: ClockInput): Date;
/**
 * Overrides the process-level test clock under `NODE_ENV=test`.
 * Passing `null` or `undefined` clears the override and restores ambient env or wall-clock resolution.
 */
export declare function setTestClockNow(value?: ClockInput): Date | null;
/** Clears any process-level test clock override. */
export declare function clearTestClockNow(): void;
/**
 * Executes `fn` with a deterministic test clock across both AsyncLocalStorage and
 * a reversible process-level override so in-process HTTP handlers observe the same instant.
 */
export declare function withTestClock<T>(value: ClockInput, fn: () => Promise<T> | T): Promise<T>;
//# sourceMappingURL=serverClock.d.ts.map