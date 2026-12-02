/**
 * Canonical RFID UID normalization used identically across reader drivers,
 * local IndexedDB indexes, and backend PostgreSQL queries.
 * Strips colons, hyphens, and whitespace and uppercases cleanly.
 */
export function normalizeRfidUid(rawUid) {
    return String(rawUid || '')
        .trim()
        .replace(/[:\s-]+/g, '')
        .toUpperCase();
}
//# sourceMappingURL=rfid.js.map