// How a report leaves, behind one port. Two adapters: the console (nothing leaves the device)
// and HTTP per docs/TALLY-CONTRACT.md § 5. Either way the answer is one of the contract's
// three client actions (§ 4, "What the client does with each reply").
import type { Report } from './contract.js';

export type ClientAction = 'mark-sent' | 'drop-and-show' | 'keep-and-retry';

export interface Outcome {
  readonly action: ClientAction;
  /** Why, in the receiver's word for a refusal or the transport's for a retry. */
  readonly reason?: string;
  /** With `mark-sent`: names the receiver answered for but did not add. */
  readonly dropped?: { readonly undeclared: readonly string[]; readonly expired: readonly string[] };
  /** With `mark-sent`: the receiver is not collecting for this app and added nothing. */
  readonly discarded?: true;
}

export type Transport = (report: Report) => Promise<Outcome>;

const REFUSED_FOR_GOOD: readonly number[] = [400, 403, 410, 413];

/**
 * What a status means when it comes from the receiver. Only the statuses the contract lists
 * as verdicts are verdicts; anything else (a redirect, a 404 from a wrong address, a gateway
 * error) keeps the report for a later try.
 */
export function actionForStatus(status: number): ClientAction {
  if (status === 200) return 'mark-sent';
  return REFUSED_FOR_GOOD.includes(status) ? 'drop-and-show' : 'keep-and-retry';
}

const retry = (reason: string): Outcome => ({ action: 'keep-and-retry', reason });

const names = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : [];

/** What an accepted reply says was answered for but not added (§ 4, steps 6, 14 and 15). */
function notAdded(reply: object): Pick<Outcome, 'dropped' | 'discarded'> {
  const { dropped, discarded } = reply as { dropped?: { undeclared?: unknown; expired?: unknown }; discarded?: unknown };
  if (discarded === true) return { discarded: true };
  const lists = { undeclared: names(dropped?.undeclared), expired: names(dropped?.expired) };
  return lists.undeclared.length + lists.expired.length > 0 ? { dropped: lists } : {};
}

/**
 * A verdict counts only when the reply is the receiver's own JSON and agrees with its status.
 * A captive portal answers 200 or 403 with its own page; that must neither mark a report sent
 * nor destroy it.
 */
function verdict(status: number, body: string): Outcome {
  const action = actionForStatus(status);
  if (action === 'keep-and-retry') return retry(`status ${status}`);
  let reply: unknown;
  try {
    reply = JSON.parse(body);
  } catch {
    return retry('unreadable reply');
  }
  if (typeof reply !== 'object' || reply === null) return retry('unreadable reply');
  const { ok, reason } = reply as { ok?: unknown; reason?: unknown };
  if (action === 'mark-sent') return ok === true ? { action, ...notAdded(reply) } : retry('unreadable reply');
  return ok === false && typeof reason === 'string' ? { action, reason } : retry('unreadable reply');
}

export interface HttpTransportOptions {
  /** The receiver's report address, e.g. `https://tally.croft.ing/v1/report`. */
  readonly endpoint: string;
  /** Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
  /** A request with no answer after this long is abandoned and retried later. */
  readonly timeoutMs?: number;
}

/** Posts one report as the contract describes and reads the receiver's verdict. */
export function httpTransport(options: HttpTransportOptions): Transport {
  const send = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return async (report) => {
    try {
      const response = await send(options.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(report),
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return verdict(response.status, await response.text());
    } catch {
      return retry('no reply');
    }
  };
}

/** Sends nothing: writes the exact report to the console and acknowledges it. */
export function consoleTransport(
  write: (line: string, report: Report) => void = (line, report) => console.info(line, report),
): Transport {
  return (report) => {
    write('[tally] report (console transport: nothing leaves this device)', report);
    return Promise.resolve({ action: 'mark-sent' });
  };
}
