// The hand-written contract cases must be readable by a program, in any language, without
// interpreting prose. This suite checks the FILE, not the code: the receiver in croft-stack
// reads the same file, so a condition that exists only as a sentence would be implemented
// twice by guesswork. docs/TALLY-CONTRACT.md § 7 describes the fields asserted here.
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { loadFixtures, FIXTURES_DIR } from './tally-fixtures';

const STATE_KEYS = ['seen_tickets', 'accept', 'rate_limited'] as const;
const CONTRACT_STATUSES = [200, 400, 403, 410, 413, 429];
const CONTRACT_REASONS = [
  'too_large', 'rate', 'malformed', 'unknown_app', 'origin', 'ticket', 'period', 'too_old',
  'future', 'names', 'count_or_name',
];
// client_cases keys: each is run by a suite, or deferred to the increment that adds its
// caller. A new key that is neither fails here.
const EXERCISED = ['iso_week_of_day', 'client_action_for_status'];
const DEFERRED: Record<string, string> = {
  timing_bucket_ms: 'increment 1.4 (timings)',
  region_of_zone: 'increment 1.4 (region)',
};

const fx = loadFixtures();

describe('tally v2 fixtures file', () => {
  it('holds the cases the contract was accepted with, and more', () => {
    expect(fx.cases.length).toBeGreaterThanOrEqual(36);
  });

  it('gives every case a unique id', () => {
    const ids = fx.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('states every registry as data: a file, or a base plus what differs', () => {
    for (const [name, r] of Object.entries(fx.registries)) {
      if ('file' in r) {
        expect(existsSync(`${FIXTURES_DIR}/${r.file}`), `${name} file`).toBe(true);
      } else {
        expect(Object.keys(fx.registries), `${name} base`).toContain(r.base);
        expect(r.app, `${name} app`).toBe(name);
        expect(r.origins.length, `${name} origins`).toBeGreaterThan(0);
        expect(['day', 'week', 'month']).toContain(r.grain);
      }
    }
  });

  it('gives every case exactly one way to make its request body', () => {
    for (const c of fx.cases) {
      const ways = [c.body !== undefined, c.raw !== undefined, c.raw_bytes !== undefined];
      expect(ways.filter(Boolean).length, c.id).toBe(1);
      if (c.counts_generated) {
        expect(c.body, `${c.id} generated counts need a body`).toBeDefined();
        expect(c.counts_generated.count, c.id).toBeGreaterThan(0);
      }
    }
  });

  it('backs every prose "given" with a structured condition', () => {
    for (const c of fx.cases) {
      const structured =
        c.state !== undefined ||
        c.raw_bytes !== undefined ||
        c.counts_generated !== undefined ||
        c.pad_to_bytes !== undefined;
      if (c.given !== undefined) expect(structured, `${c.id}: given without state`).toBe(true);
      for (const k of Object.keys(c.state ?? {})) {
        expect(STATE_KEYS as readonly string[], `${c.id} state key ${k}`).toContain(k);
      }
    }
  });

  it('never reuses a ticket except where a case says it was seen before', () => {
    const seen = new Map<string, string>();
    for (const c of fx.cases) {
      const t = (c.body as { ticket?: unknown } | undefined)?.ticket;
      if (typeof t !== 'string') continue;
      if (c.state?.seen_tickets?.includes(t)) continue;
      expect(seen.get(t), `${c.id} reuses the ticket of ${seen.get(t)}`).toBeUndefined();
      seen.set(t, c.id);
    }
  });

  it('expects only statuses and reasons the contract lists, and says what is added', () => {
    for (const c of fx.cases) {
      expect(CONTRACT_STATUSES, c.id).toContain(c.expect.status);
      expect(Array.isArray(c.expect.totals), `${c.id} totals`).toBe(true);
      const reply = c.expect.reply ?? c.expect.reply_includes;
      expect(reply, `${c.id} reply`).toBeDefined();
      if (c.expect.status === 200) {
        expect(reply?.ok, c.id).toBe(true);
      } else {
        expect(reply?.ok, c.id).toBe(false);
        expect(CONTRACT_REASONS, c.id).toContain(reply?.reason);
        expect(c.expect.totals, `${c.id} a refusal adds nothing`).toEqual([]);
      }
    }
  });

  it('covers every status and every refusal reason at least once', () => {
    const statuses = new Set(fx.cases.map((c) => c.expect.status));
    expect([...statuses].sort()).toEqual([...CONTRACT_STATUSES].sort());
    const reasons = new Set(
      fx.cases.map((c) => (c.expect.reply ?? c.expect.reply_includes)?.reason).filter(Boolean),
    );
    expect([...reasons].sort()).toEqual([...CONTRACT_REASONS].sort());
  });

  it('accounts for every client_cases table: run now, or deferred by name', () => {
    const keys = Object.keys(fx.client_cases).filter((k) => k !== 'note');
    expect(keys.sort()).toEqual([...EXERCISED, ...Object.keys(DEFERRED)].sort());
  });
});
