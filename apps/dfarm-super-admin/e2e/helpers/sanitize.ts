/**
 * Strips secrets, credentials, query strings, tokens, OTP codes, phone numbers,
 * emails, and connection strings from URLs, error codes, and console messages.
 */

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[JWT_REDACTED]'],
  [/postgres(?:ql)?:\/\/[^\s"'`]+/gi, 'postgresql://[REDACTED]'],
  [/(cookie|authorization|x-api-key|authkey|token|secret|password)\s*[:=]\s*[^\s,;'"&]+/gi, '$1=[REDACTED]'],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_REDACTED]'],
  [/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, '[PHONE_REDACTED]'],
  [/\b(otp|code|pin)\b(\s*[:=]\s*["']?)\d{4,8}/gi, '$1$2[OTP_REDACTED]'],
]

export function sanitizeUrlPath(rawUrl: string): string {
  if (!rawUrl) return ''
  try {
    const parsed = new URL(rawUrl)
    // Drop query string and hash to avoid leaking ?token=, ?phone=, ?email=, etc.
    const cleanPath = parsed.pathname.replace(
      /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      '/:uuid'
    )
    return `${parsed.origin}${cleanPath}`
  } catch {
    return sanitizeText(rawUrl.split('?')[0].split('#')[0]).slice(0, 200)
  }
}

export function sanitizeText(raw: string, maxLength = 260): string {
  let out = String(raw || '')
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  out = out.replace(/\s+/g, ' ').trim()
  if (out.length > maxLength) {
    return `${out.slice(0, maxLength)}…`
  }
  return out
}

export function extractSafeErrorCode(rawText: string): string | null {
  const match = rawText.match(/\b([A-Z][A-Z0-9_]{2,48})\b/)
  return match ? match[1] : null
}
