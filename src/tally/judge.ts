// What a receiver does with one report: docs/TALLY-CONTRACT.md § 4 as a pure function, the
// seventeen checks in table order. It is the reference the cases are run through (version 2's
// and version 3's), and the brain of the fake receiver the client's hermetic tests use. The
// real receiver is the Rust `tally` crate in croft-stack, held to its own copy of the cases.
import {
  LIMITS,
  checkContents,
  checkEnvelope,
  expandRegistry,
  parsePeriod,
  periodOf,
  type RefusalReason,
  type Report,
  type TallyRegistry,
} from './contract.js';

export interface JudgeInput {
  /** The receiver's UTC date, `YYYY-MM-DD`. */
  readonly today: string;
  /** The request's `Origin` header, or null when it has none. */
  readonly origin: string | null;
  /** The request body exactly as it arrived. */
  readonly raw: string;
  /** The pinned registries, keyed by app name. */
  readonly registries: Readonly<Record<string, TallyRegistry>>;
  readonly state: {
    /** Tickets of reports already added. */
    readonly seenTickets: readonly string[];
    /** False when this app's accept switch is off. */
    readonly accept: boolean;
    /** True when this address is over its rate limit. */
    readonly rateLimited: boolean;
  };
}

export type Total = readonly [app: string, period: string, name: string, n: number];

export interface Judgement {
  readonly status: number;
  readonly reply: Readonly<Record<string, unknown>>;
  /** Every amount to add to `(app, period, name)`; empty when nothing is added. */
  readonly totals: readonly Total[];
}

const STATUS_OF: Readonly<Record<RefusalReason, number>> = {
  too_large: 413,
  rate: 429,
  malformed: 400,
  unknown_app: 400,
  origin: 403,
  ticket: 400,
  period: 400,
  too_old: 410,
  future: 400,
  names: 400,
  count_or_name: 400,
};

const refused = (reason: RefusalReason): Judgement => ({
  status: STATUS_OF[reason],
  reply: { ok: false, reason },
  totals: [],
});

const answered = (reply: Readonly<Record<string, unknown>>, totals: readonly Total[] = []): Judgement => ({
  status: 200,
  reply: { ok: true, ...reply },
  totals,
});

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // Not JSON: `undefined` is not an object, so the envelope check names it malformed.
    return undefined;
  }
}

/** Step 16: a day folds into the app's week or month; a week or month is stored as sent. */
function storedAs(report: Report, registry: TallyRegistry): string {
  return parsePeriod(report.period)?.kind === 'day'
    ? periodOf(report.period, registry.grain)
    : report.period;
}

/** Steps 14 to 17: drop what is undeclared or expired, add the rest. */
function add(report: Report, registry: TallyRegistry, today: string): Judgement {
  const declared = expandRegistry(registry);
  const names = Object.keys(report.counts);
  const undeclared = names.filter((name) => !declared.has(name)).sort();
  const expired = names.filter((name) => (declared.get(name) ?? today) < today).sort();
  const period = storedAs(report, registry);
  const totals = names
    .filter((name) => !undeclared.includes(name) && !expired.includes(name))
    .map((name): Total => [registry.app, period, name, report.counts[name] ?? 0]);
  return answered(
    { added: totals.length, stored_as: period, dropped: { undeclared, expired } },
    totals,
  );
}

export function judgeReport(input: JudgeInput): Judgement {
  const { today, origin, raw, registries, state } = input;
  if (new TextEncoder().encode(raw).length > LIMITS.bodyBytes) return refused('too_large');
  if (state.rateLimited) return refused('rate');
  const envelope = checkEnvelope(parseJson(raw));
  if (!envelope.ok) return refused(envelope.reason);
  // An app is known only if it has a registry of its own: `constructor` and `__proto__` are
  // names every object answers to.
  const registry = Object.hasOwn(registries, envelope.report.app) ? registries[envelope.report.app] : undefined;
  if (registry === undefined) return refused('unknown_app');
  if (origin !== null && !registry.origins.includes(origin)) return refused('origin');
  if (!state.accept) return answered({ discarded: true });
  const contents = checkContents(envelope.report, today);
  if (!contents.ok) return refused(contents.reason);
  if (state.seenTickets.includes(contents.report.ticket)) return answered({ repeat: true });
  return add(contents.report, registry, today);
}
