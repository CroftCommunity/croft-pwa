// The kinds of counter beyond pages and features, as pure rules: which bucket a timing
// falls in, which region a time zone belongs to, and whether arriving at a page is a move
// from the one before (docs/TALLY-CONTRACT.md § 2). No clock, storage or browser here.
import { TIMING_BUCKETS, REGIONS } from './contract.js';

export type TimingBucket = (typeof TIMING_BUCKETS)[number];
export type Region = (typeof REGIONS)[number];

/** Upper edges in milliseconds, in order; anything above the last is `gt_8000`. */
const EDGES = [250, 500, 1000, 2000, 4000, 8000] as const;

/**
 * The bucket a duration belongs to: the first it does not exceed. Null when the value is not
 * a duration at all (negative, infinite, not a number): a failed measurement is not counted.
 */
export function timingBucket(ms: number): TimingBucket | null {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const edge = EDGES.find((e) => ms <= e);
  return edge === undefined ? 'gt_8000' : `le_${edge}`;
}

const REGION_OF_WORD: ReadonlyMap<string, Region> = new Map([
  ['Africa', 'africa'],
  ['America', 'americas'],
  ['Asia', 'asia'],
  ['Europe', 'europe'],
  ['Australia', 'pacific'],
  ['Pacific', 'pacific'],
]);

/** The broad region of a browser time zone such as `Europe/Lisbon`; anything unlisted is `other`. */
export function regionOf(timeZone: string): Region {
  const word = /^([^/]+)\/./.exec(timeZone)?.[1];
  return (word === undefined ? undefined : REGION_OF_WORD.get(word)) ?? 'other';
}

/** How the browser says a page was reached (the navigation entry's `type`). */
export type ArrivalType = 'navigate' | 'reload' | 'back_forward' | 'prerender';

export interface Arrival {
  readonly type: ArrivalType;
  /** Whether a fresh navigation came from one of this app's own pages. */
  readonly fromSameSite: boolean;
}

export interface MoveInput extends Arrival {
  /** The last page of this app shown in this tab, as a page id; null on the first. */
  readonly previous: string | null;
  readonly current: string;
}

/**
 * The move to count for arriving at `current`, or null. A reload counts nothing; arriving
 * at the page already remembered counts nothing (a return from another site looks like
 * this); a fresh navigation counts only when it came from this app. A back or forward
 * step needs no such evidence: the remembered page is the last one this tab showed.
 */
export function moveFor(input: MoveInput): string | null {
  const { previous, current, type, fromSameSite } = input;
  if (type === 'reload' || previous === null || previous === current) return null;
  if (type !== 'back_forward' && !fromSameSite) return null;
  return `nav_${previous}__to__${current}`;
}
