// Loader for the hand-written tally contract cases (tests/fixtures/tally/v2/). Shared by the
// suite that checks the file's own structure and the suite that runs the cases. It turns a
// case into the exact request the contract describes and nothing more: no expected value is
// ever computed here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = fileURLToPath(new URL('../fixtures/tally/v2', import.meta.url));

export interface RegistryFile {
  readonly v: number;
  readonly app: string;
  readonly origins: readonly string[];
  readonly grain: 'day' | 'week' | 'month';
  readonly metrics: Record<string, { type: string; expires: string; disclosure: string }>;
}

type RegistryRef =
  | { readonly file: string }
  | {
      readonly base: string;
      readonly app: string;
      readonly origins: readonly string[];
      readonly grain: 'day' | 'week' | 'month';
    };

export interface CaseReply {
  readonly ok: boolean;
  readonly reason?: string;
  readonly [k: string]: unknown;
}

export interface FixtureCase {
  readonly id: string;
  readonly today: string;
  readonly origin: string | null;
  readonly given?: string;
  readonly state?: {
    readonly seen_tickets?: readonly string[];
    readonly accept?: boolean;
    readonly rate_limited?: boolean;
  };
  readonly body?: unknown;
  readonly raw?: string;
  readonly raw_bytes?: number;
  readonly counts_generated?: { readonly prefix: string; readonly count: number };
  /** With `body`: the JSON text followed by spaces up to exactly this many bytes. */
  readonly pad_to_bytes?: number;
  readonly expect: {
    readonly status: number;
    readonly reply?: CaseReply;
    readonly reply_includes?: CaseReply;
    readonly dropped_undeclared_count?: number;
    readonly totals: readonly (readonly [string, string, string, number])[];
    readonly why?: string;
  };
}

export interface Fixtures {
  readonly registries: Record<string, RegistryRef>;
  readonly cases: readonly FixtureCase[];
  readonly client_cases: Record<string, unknown>;
}

export function loadFixtures(): Fixtures {
  return JSON.parse(readFileSync(`${FIXTURES_DIR}/fixtures.json`, 'utf8')) as Fixtures;
}

/** Every registry the cases name, resolved to a full registry object keyed by app. */
export function loadRegistries(fx: Fixtures): Record<string, RegistryFile> {
  const read = (file: string): RegistryFile =>
    JSON.parse(readFileSync(`${FIXTURES_DIR}/${file}`, 'utf8')) as RegistryFile;
  const resolve = (name: string): RegistryFile => {
    const ref = fx.registries[name];
    if (ref === undefined) throw new Error(`fixtures name no registry \`${name}\``);
    if ('file' in ref) return read(ref.file);
    return { ...resolve(ref.base), app: ref.app, origins: ref.origins, grain: ref.grain };
  };
  return Object.fromEntries(
    Object.keys(fx.registries).map((name) => {
      const reg = resolve(name);
      return [reg.app, reg];
    }),
  );
}

/** The request body exactly as it would arrive: a literal, N filler bytes, or the JSON. */
export function rawBodyOf(c: FixtureCase): string {
  if (c.raw !== undefined) return c.raw;
  if (c.raw_bytes !== undefined) return 'x'.repeat(c.raw_bytes);
  if (c.pad_to_bytes !== undefined) return JSON.stringify(c.body).padEnd(c.pad_to_bytes, ' ');
  if (c.counts_generated === undefined) return JSON.stringify(c.body);
  const { prefix, count } = c.counts_generated;
  const counts = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`${prefix}${i + 1}`, 1]),
  );
  return JSON.stringify({ ...(c.body as Record<string, unknown>), counts });
}
