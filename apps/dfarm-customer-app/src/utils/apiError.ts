/**
 * Safely extracts a human-readable string message from API, Axios, or runtime errors.
 * Always returns a non-empty string so React Native <Text> components never receive
 * structured error objects such as `{ code, message }`.
 */
export function extractApiErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (err && typeof err === 'object') {
    const record = err as Record<string, any>;

    // Errors already normalized by api-client.ts include failureCategory and a string message.
    if (
      typeof record.failureCategory === 'string' &&
      typeof record.message === 'string' &&
      record.message.trim().length > 0
    ) {
      return record.message.trim();
    }

    const respData = record.response?.data;
    const candidates: unknown[] = [
      respData?.error?.message,
      typeof respData?.error === 'string' ? respData.error : undefined,
      respData?.message,
      record.error?.message,
      typeof record.error === 'string' ? record.error : undefined,
      record.message,
    ];

    for (const candidate of candidates) {
      if (typeof candidate === 'string') {
        const trimmed = candidate.trim();
        if (trimmed.length > 0) {
          return trimmed;
        }
      }
    }
  }

  return fallback;
}
