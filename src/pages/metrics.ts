// Metrics page: everything usage counting holds, shown in full. What is counted (each
// counter's plain-language line and the day it stops), this device's counts by day and what
// became of each, the EXACT report that would be sent next, and the sharing switch. No
// receiver is configured: a report is written to the console and nothing leaves the device.
import { mountShell } from '../nav';
import { registerServiceWorker } from '../sw-register';
import { log } from '../log';
import type { PeriodView, TallyView } from 'croft-pwa/tally';
import { REGISTRY } from '../tally-registry';
import { tally, firstFlush } from '../tally-app';
import { getConsent, setConsent } from '../tally-consent';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sharingPanel(redraw: () => void): HTMLElement {
  const panel = el('section', 'panel');
  panel.append(
    el('h2', undefined, 'Sharing'),
    el(
      'p',
      undefined,
      'Counting happens on this device and is always shown below. Nothing is put in a report ' +
        'unless sharing is on, and what was counted while it was off is never sent, even if ' +
        'you turn it on later. Turning it off also withdraws anything still waiting.',
    ),
  );
  const btn = el('button', 'btn btn-secondary');
  btn.setAttribute('data-testid', 'consent-toggle');
  btn.textContent = `Sharing: ${getConsent() ? 'on' : 'off'} (tap to change)`;
  btn.setAttribute('aria-pressed', String(getConsent()));
  btn.addEventListener('click', () => {
    const on = !getConsent();
    setConsent(on);
    if (!on) tally.stopSharing();
    redraw();
  });
  panel.append(btn);
  return panel;
}

function lastAttempt(view: TallyView): string {
  const { last } = view;
  if (last === null) return 'No report has been made yet.';
  const when = new Date(last.at).toISOString();
  if (last.outcome === 'sent') return `Last report: ${last.period}, sent ${when}.`;
  if (last.outcome === 'refused') return `Last report: ${last.period}, not added (${last.reason ?? 'refused'}) ${when}.`;
  return `Last report: ${last.period}, still waiting for an answer (${last.reason ?? 'no reply'}) ${when}.`;
}

function nextPanel(view: TallyView, redraw: () => void): HTMLElement {
  const panel = el('section', 'panel');
  panel.append(
    el('h2', undefined, 'The next report'),
    el(
      'p',
      undefined,
      'This is the whole of it: the app, the day (UTC), a one-time ticket made when the report ' +
        'is sent so a repeat is not counted twice, and counts not yet sent. No ordering, no ' +
        'times, nothing about you or this device.',
    ),
  );
  if (view.next.length === 0) {
    const empty = el('p', 'mono', view.sharing ? 'Nothing is waiting to be sent.' : 'Sharing is off: nothing will be sent.');
    empty.setAttribute('data-testid', 'next-empty');
    panel.append(empty);
  } else {
    const block = el('pre');
    const code = el('code', undefined, JSON.stringify(view.next, null, 2));
    code.setAttribute('data-testid', 'next-report');
    block.append(code);
    panel.append(block);
  }
  if (view.storage === 'unavailable') {
    panel.append(el('p', 'guide-note', 'This browser is not letting the page store anything, so counts last only for this page and nothing is sent.'));
  }

  const btn = el('button', 'btn btn-primary');
  btn.setAttribute('data-testid', 'flush-now');
  btn.textContent = 'Send now (to the console: no receiver is configured)';
  btn.addEventListener('click', () => {
    void tally.flushNow().then(redraw);
  });
  const status = el('p', 'mono', lastAttempt(view));
  status.setAttribute('data-testid', 'last-attempt');
  panel.append(btn, status);

  panel.append(
    el(
      'p',
      'guide-note',
      'Any web request also carries things a page cannot remove: the address of your ' +
        'connection, your browser’s name and language, and the site it came from. They are not ' +
        'in the report, and a receiver built to this contract does not keep them. Here no ' +
        'request is made at all.',
    ),
  );
  return panel;
}

const PARTS: readonly (readonly [keyof Omit<PeriodView, 'period'>, string])[] = [
  ['sent', 'sent'],
  ['waiting', 'waiting'],
  ['inFlight', 'awaiting an answer'],
  ['refused', 'not added'],
  ['local', 'not shared'],
];

function countsPanel(view: TallyView): HTMLElement {
  const panel = el('section', 'panel');
  panel.append(el('h2', undefined, 'Your counts on this device'));
  if (view.periods.length === 0) {
    const empty = el('div', 'empty');
    empty.append(el('p', undefined, 'Nothing counted yet. Move around the site and come back.'));
    panel.append(empty);
  }
  for (const period of [...view.periods].reverse()) {
    panel.append(el('h3', undefined, period.period));
    const names = [...new Set(PARTS.flatMap(([part]) => Object.keys(period[part])))].sort();
    const list = el('ul', 'measure-list');
    for (const name of names) {
      const li = el('li');
      li.setAttribute('data-count', name);
      const parts = PARTS.filter(([part]) => (period[part][name] ?? 0) > 0).map(
        ([part, label]) => `${label} ${period[part][name] ?? 0}`,
      );
      li.append(el('span', 'mono', name), el('span', undefined, `  ${parts.join(' · ')}`));
      list.append(li);
    }
    panel.append(list);
    const reasons = Object.entries(period.why).map(([reason, n]) => `${n} ${reason}`);
    if (reasons.length > 0) panel.append(el('p', 'guide-note', `Not added: ${reasons.join(', ')}.`));
  }
  if (view.lost > 0) {
    panel.append(el('p', 'guide-note', `${view.lost} counts were dropped unsent because they were more than 35 days old.`));
  }
  return panel;
}

function registryPanel(view: TallyView): HTMLElement {
  const panel = el('section', 'panel');
  panel.append(
    el('h2', undefined, 'What is counted'),
    el(
      'p',
      undefined,
      'Every counter is declared once, with a plain-language line describing exactly what it ' +
        'records and a date after which it stops on its own. Nothing else can be counted.',
    ),
  );
  const list = el('ul', 'measure-list');
  for (const [name, meta] of Object.entries(REGISTRY.metrics)) {
    const li = el('li');
    li.append(el('span', 'mono', name));
    li.append(el('span', undefined, ` — ${meta.disclosure}. `));
    const active = meta.expires >= view.today;
    li.append(el('span', 'mono', `${meta.type} · expires ${meta.expires}${active ? '' : ' · EXPIRED'}`));
    list.append(li);
  }
  panel.append(list);
  return panel;
}

function eventsPanel(view: TallyView): HTMLElement {
  const panel = el('section', 'panel');
  panel.append(
    el('h2', undefined, 'Recent local events'),
    el('p', 'guide-note', 'The last 50 things counted, with their order and times. They stay on this device and are never part of a report.'),
  );
  const list = el('ul', 'measure-list');
  for (const ev of [...view.events].slice(-10).reverse()) {
    const li = el('li');
    li.append(el('span', 'mono', `${new Date(ev.at).toISOString()} ${ev.name} ${ev.page}`));
    list.append(li);
  }
  panel.append(list);
  return panel;
}

function content(): HTMLElement {
  const wrap = el('div');
  const intro = el('section', 'panel');
  intro.append(
    el('h1', undefined, 'Metrics'),
    el(
      'p',
      undefined,
      'Usage counting, shown in full. This is the counter-based, privacy-preserving design ' +
        'Croft apps share: totals of what was used, never who used it. Everything below is on ' +
        'this device, and you can see exactly what a report would carry.',
    ),
  );
  const body = el('div');
  const redraw = (): void => {
    const view = tally.view();
    body.replaceChildren(
      sharingPanel(redraw),
      nextPanel(view, redraw),
      countsPanel(view),
      registryPanel(view),
      eventsPanel(view),
    );
  };
  redraw();
  // The page's first send attempt runs as it loads; show its result when it is in.
  void firstFlush.then(redraw);
  wrap.append(intro, body);
  return wrap;
}

const app = document.getElementById('app');
if (!app) throw new Error('metrics: #app not found');
tally.record('page_metrics');
mountShell(app, content());
registerServiceWorker();
log.info('shell mounted', 'metrics');
