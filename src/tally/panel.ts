// The panel: everything usage counting holds, shown in full, as one element an app mounts.
// What is counted (each counter's plain line and the day it stops), whether sharing is on
// and what decided that, the exact next report, this device's counts and what became of
// each, the recent local events, and the clear control. Nothing here runs at import, sets
// an inline style or creates a style element: the stylesheet is the file beside this one
// (`croft-pwa/tally/panel.css`), because a Croft app's policy is `style-src 'self'`
// (plan 2026-12-04-plan-tally-panel-and-controls.md).
import type { TallyRegistry } from './contract.js';
import { sharingSentence, type Sharing } from './sharing.js';
import type { PeriodView, Tally, TallyView } from './tally.js';

/** Class names the host adds to the panel's own (`tally-…`), to give its parts the host's look. */
export interface PanelClasses {
  readonly section: string;
  readonly button: string;
  /** For the one button that stands out: "Turn sharing off", while sharing is on. */
  readonly primaryButton: string;
  readonly note: string;
}

export interface PanelOptions<R extends TallyRegistry> {
  readonly tally: Tally<R>;
  readonly sharing: Sharing;
  readonly registry: R;
  /** Where a report goes, in the app's words: the receiver's host, or that there is none. */
  readonly destination: string;
  /** One sentence, true of this build, about the requests it makes. */
  readonly requestNote: string;
  /**
   * Whether a report leaves the device (`destinationFor(…).delivers`). False for a build with
   * no receiver, whose reports are only written to the console: the panel then says "logged"
   * wherever it would say a count or a report was "sent". Default true.
   */
  readonly delivers?: boolean;
  /** One sentence of the app's, shown directly under the list of counters. */
  readonly countersNote?: string;
  /** The level of the panel's section headings. Default 2; their parts are one below. */
  readonly headingLevel?: 2 | 3 | 4;
  readonly classes?: Partial<PanelClasses>;
  /** Defaults to the page's own document. */
  readonly document?: Document;
}

export interface Panel {
  readonly element: HTMLElement;
  /** Draw again from what is stored now (after the app's own first send, say). */
  readonly redraw: () => void;
}

// The stored ledger calls a report that needs no retry `sent`, wherever it went. The words
// below are what the page says of it: "sent" only where a receiver got it.
const PARTS: readonly (readonly [keyof Omit<PeriodView, 'period' | 'why'>, string])[] = [
  ['sent', 'sent'],
  ['waiting', 'waiting'],
  ['inFlight', 'awaiting an answer'],
  ['refused', 'not added'],
  ['local', 'not shared'],
];

function lastAttempt(view: TallyView, delivers: boolean): string {
  const { last } = view;
  if (last === null) return 'No report has been made yet.';
  const when = new Date(last.at).toISOString();
  if (last.outcome === 'sent') return `Last report: ${last.period}, ${delivers ? 'sent' : 'logged to the console at'} ${when}.`;
  if (last.outcome === 'refused') return `Last report: ${last.period}, not added (${last.reason ?? 'refused'}) ${when}.`;
  return `Last report: ${last.period}, still waiting for an answer (${last.reason ?? 'no reply'}) ${when}.`;
}

export function renderPanel<R extends TallyRegistry>(options: PanelOptions<R>): Panel {
  const { tally, sharing, registry } = options;
  const doc = options.document ?? document;
  const level = options.headingLevel ?? 2;
  const extra = options.classes ?? {};
  const delivers = options.delivers ?? true;
  const done = delivers ? 'sent' : 'logged';

  const classOf = (own: string, more: string | undefined): string => (more === undefined || more === '' ? own : `${own} ${more}`);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className !== undefined) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const named = <T extends HTMLElement>(node: T, name: string): T => {
    node.setAttribute('data-tally', name);
    return node;
  };
  const heading = (depth: 0 | 1, text: string): HTMLElement => el(`h${level + depth}` as 'h2', 'tally-heading', text);
  const section = (title: string): HTMLElement => {
    const node = el('section', classOf('tally-section', extra.section));
    node.append(heading(0, title));
    return node;
  };
  const note = (text: string): HTMLElement => el('p', classOf('tally-note', extra.note), text);
  const button = (name: string, text: string, primary: boolean, press: () => void): HTMLButtonElement => {
    const node = named(el('button', classOf('tally-button', primary ? extra.primaryButton : extra.button), text), name);
    node.setAttribute('type', 'button');
    node.addEventListener('click', press);
    return node;
  };

  const root = el('div', 'tally-panel');

  const sharingSection = (redraw: () => void): HTMLElement => {
    const node = section('Sharing');
    const state = sharing.state();
    node.append(
      el(
        'p',
        undefined,
        'Counting happens on this device and is always shown below. A report carries only totals. ' +
          'What is counted while sharing is off is never sent, even if you turn it on later, and ' +
          'turning it off withdraws anything still waiting.',
      ),
      named(el('p', 'tally-state', sharingSentence(state)), 'sharing-state'),
      button('sharing-toggle', state.on ? 'Turn sharing off' : 'Turn sharing on', state.on, () => {
        const on = !sharing.state().on;
        sharing.choose(on);
        // The library withdraws by itself when it next finds sharing off; doing it here
        // means the page already shows it.
        if (!on) tally.stopSharing();
        redraw();
      }),
    );
    return node;
  };

  const nextSection = (view: TallyView, redraw: () => void): HTMLElement => {
    const node = section('The next report');
    // What is promised here is promised of the report and of the usage receiver, and holds
    // for an app that counts what the browser is as well as for one that does not: a report
    // may carry one word about the device (a count's name), and never anything that names
    // the visitor.
    node.append(
      named(
        el(
          'p',
          undefined,
          'This is the whole of it: the app, the day (UTC), a one-time ticket made when the report ' +
            'is sent so a repeat is not counted twice, and counts not yet sent. No ordering, no ' +
            'times, and nothing that names you.',
        ),
        'next-whole',
      ),
    );
    if (view.next.length === 0) {
      node.append(
        named(el('p', 'tally-mono', view.sharing ? 'Nothing is waiting to be sent.' : 'Sharing is off: nothing will be sent.'), 'next-empty'),
      );
    } else {
      const block = el('pre', 'tally-report');
      block.append(named(el('code', undefined, JSON.stringify(view.next, null, 2)), 'next-report'));
      node.append(block);
    }
    if (view.storage === 'unavailable') {
      node.append(note('This browser is not letting the page store anything, so counts last only for this page and nothing is sent.'));
    }
    node.append(
      button('send-now', `Send now (to ${options.destination})`, false, () => {
        void tally.flushNow().then(redraw);
      }),
      named(el('p', 'tally-mono', lastAttempt(view, delivers)), 'last-attempt'),
      named(
        note(
          'Any web request also carries things a page cannot remove: the address of your ' +
            'connection, your browser’s own description of itself and its language, and the site ' +
            'it came from. None of these is in the report. The usage receiver never reads or stores ' +
            'the browser’s description or its language. It checks the site against the app’s own ' +
            'and uses the address to limit how many reports one connection can send, and it stores ' +
            `neither. ${options.requestNote}`,
        ),
        'request-note',
      ),
    );
    return node;
  };

  const countsSection = (view: TallyView): HTMLElement => {
    const node = section('Your counts on this device');
    if (view.periods.length === 0) node.append(named(el('p', undefined, 'Nothing counted yet.'), 'counts-empty'));
    for (const period of [...view.periods].reverse()) {
      node.append(heading(1, period.period));
      const names = [...new Set(PARTS.flatMap(([part]) => Object.keys(period[part])))].sort();
      const list = el('ul', 'tally-list');
      for (const name of names) {
        const parts = PARTS.filter(([part]) => (period[part][name] ?? 0) > 0).map(([part, label]) => `${part === 'sent' && !delivers ? 'logged' : label} ${period[part][name] ?? 0}`);
        const li = named(el('li'), `count:${period.period}:${name}`);
        li.append(el('span', 'tally-mono', name), el('span', undefined, `  ${parts.join(' · ')}`));
        list.append(li);
      }
      node.append(list);
      const reasons = Object.entries(period.why).map(([reason, n]) => `${n} ${reason}`);
      if (reasons.length > 0) node.append(note(`Not added: ${reasons.join(', ')}.`));
    }
    if (view.lost > 0) node.append(note(`${view.lost} counts were dropped unsent because they were more than 35 days old.`));
    return node;
  };

  const registrySection = (view: TallyView): HTMLElement => {
    const node = section('What is counted');
    node.append(
      el(
        'p',
        undefined,
        'Every counter is declared once, with a plain-language line describing exactly what it ' +
          'records and a date after which it stops on its own. Nothing else can be counted.',
      ),
    );
    const list = el('ul', 'tally-list');
    for (const [name, meta] of Object.entries(registry.metrics)) {
      const li = named(el('li'), `registry:${name}`);
      const active = meta.expires >= view.today;
      li.append(
        el('span', 'tally-mono', name),
        el('span', undefined, ` — ${meta.disclosure}. `),
        el('span', 'tally-mono', `${meta.type} · expires ${meta.expires}${active ? '' : ' · EXPIRED'}`),
      );
      list.append(li);
    }
    node.append(list);
    if (options.countersNote !== undefined) node.append(named(note(options.countersNote), 'counters-note'));
    return node;
  };

  const eventsSection = (view: TallyView): HTMLElement => {
    const node = section('Recent local events');
    node.append(note('The last 50 things counted, with their order and times. They stay on this device and are never part of a report.'));
    const list = el('ul', 'tally-list');
    for (const event of [...view.events].slice(-10).reverse()) {
      list.append(named(el('li', 'tally-mono', `${new Date(event.at).toISOString()} ${event.name} ${event.page}`), 'event'));
    }
    node.append(list);
    if (view.previousPage !== null) {
      node.append(
        named(
          note(
            `The last page you opened in this tab was "${view.previousPage}". It is remembered in this tab ` +
              'only, to count a move from one page to the next, and is never sent.',
          ),
          'previous-page',
        ),
      );
    }
    return node;
  };

  const clearSection = (redraw: () => void): HTMLElement => {
    const node = section('Clear');
    node.append(
      el(
        'p',
        undefined,
        'Clear removes everything this page has stored on this device about what you used: the ' +
          `counts, what was ${done}, and the list above. Your sharing choice is kept. Anything already ` +
          'sent stays with the receiver, which holds only totals.',
      ),
      button('clear', 'Clear what is stored here', false, () => {
        tally.clear();
        redraw();
      }),
    );
    return node;
  };

  const redraw = (): void => {
    // The pressed button is replaced by the redraw; hand focus to the one that took its place.
    const active = doc.activeElement;
    const focused = active !== null && root.contains(active) ? active.getAttribute('data-tally') : null;
    const view = tally.view();
    root.replaceChildren(
      sharingSection(redraw),
      nextSection(view, redraw),
      countsSection(view),
      registrySection(view),
      eventsSection(view),
      clearSection(redraw),
    );
    if (focused !== null) root.querySelector<HTMLElement>(`[data-tally="${focused}"]`)?.focus();
  };
  redraw();
  return { element: root, redraw };
}
