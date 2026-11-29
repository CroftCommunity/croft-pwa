// A receiver for hermetic tests, built on `judgeReport` — the same function every contract
// case is run through — so it drops and refuses exactly what the contract says. It is shaped
// like `fetch`. It can also fail the way a network does: lose the request, lose the reply,
// answer with an error status, or be absent.
import { judgeReport, type TallyRegistry } from 'croft-pwa/tally';

export interface Faults {
  /** The request never arrives; the caller sees a network error. */
  loseRequest: boolean;
  /** The request arrives and is judged; the reply never comes back. */
  loseReply: boolean;
  /** Answer with this status and no judgement (a gateway error), or null. */
  status: number | null;
  /** Nothing is listening. */
  down: boolean;
  /** Answer with this body instead of the receiver's JSON (a captive portal), or null. */
  body: string | null;
  /** False: the app's accept switch is off; reports are answered and discarded. */
  accept: boolean;
}

export interface SeenRequest {
  readonly url: string;
  readonly init: RequestInit;
}

export interface FakeReceiver {
  readonly fetch: typeof fetch;
  readonly faults: Faults;
  readonly requests: SeenRequest[];
  /** `app|period|name` → total added. */
  readonly totals: Map<string, number>;
  readonly tickets: Set<string>;
  total(app: string, period: string, name: string): number;
}

export function createFakeReceiver(opts: {
  readonly registries: Readonly<Record<string, TallyRegistry>>;
  readonly today: () => string;
  readonly origin?: string | null;
}): FakeReceiver {
  const faults: Faults = { loseRequest: false, loseReply: false, status: null, down: false, body: null, accept: true };
  const requests: SeenRequest[] = [];
  const totals = new Map<string, number>();
  const tickets = new Set<string>();

  const fakeFetch = (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (faults.down || faults.loseRequest) return Promise.reject(new TypeError('Failed to fetch'));
    requests.push({ url, init });
    if (faults.status !== null) return Promise.resolve(new Response('upstream error', { status: faults.status }));
    if (typeof init.body !== 'string') return Promise.reject(new TypeError('the fake receiver takes a string body'));
    const judged = judgeReport({
      today: opts.today(),
      origin: opts.origin ?? null,
      raw: init.body,
      registries: opts.registries,
      state: { seenTickets: [...tickets], accept: faults.accept, rateLimited: false },
    });
    for (const [app, period, name, n] of judged.totals) {
      const key = `${app}|${period}|${name}`;
      totals.set(key, (totals.get(key) ?? 0) + n);
    }
    // Step 17 remembers the ticket whenever the report reached the adding step.
    if ('added' in judged.reply) {
      const ticket = (JSON.parse(init.body) as { ticket: string }).ticket;
      tickets.add(ticket);
    }
    if (faults.loseReply) return Promise.reject(new TypeError('Failed to fetch'));
    const body = faults.body ?? JSON.stringify(judged.reply);
    return Promise.resolve(
      new Response(body, { status: judged.status, headers: { 'Access-Control-Allow-Origin': '*' } }),
    );
  };

  return {
    fetch: fakeFetch,
    faults,
    requests,
    totals,
    tickets,
    total: (app, period, name) => totals.get(`${app}|${period}|${name}`) ?? 0,
  };
}
