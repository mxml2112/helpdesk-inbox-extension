/**
 * Shared fixtures for the pure cases. No browser globals.
 */

/** The fixed "now" used by every pure test: 18 Nov 2026, 14:00 UTC. */
export const NOW = Date.UTC(2026, 10, 18, 14, 0, 0);

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** ISO time at `offsetMs` from NOW (negative is the past). */
export const at = (offsetMs) => new Date(NOW + offsetMs).toISOString();

/**
 * A raw row as an adapter would return it: strings and nulls only. The
 * baseline is a quiet conversation where the agent replied an hour ago.
 */
export function row(overrides = {}) {
  return {
    id: 'ND-1',
    customer: 'MXML Snoopy Company',
    subject: 'Example subject',
    priority: 'normal',
    state: 'open',
    lastAuthorRole: 'agent',
    lastAuthorName: 'Velma D.',
    lastMessageAt: at(-HOUR),
    followUpAt: null,
    slaDueAt: null,
    escalationKey: null,
    escalationUpdatedAt: null,
    assignee: 'Velma D.',
    ...overrides,
  };
}
