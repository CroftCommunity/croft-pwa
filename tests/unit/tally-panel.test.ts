// @vitest-environment jsdom
// The panel as an export (plan 2026-12-04, phase 3): an app mounts one element and gets the
// whole disclosure. Driven through the package path, in a DOM, with a transport that records.
import { describe, it, expect } from 'vitest';
import {
  ONCE_A_DAY_NOTE,
  RECEIVER_SCOPE,
  createSharing,
  createTally,
  renderPanel,
  type Report,
  type Sharing,
  type StoragePort,
  type Tally,
  type TallyRegistry,
} from 'croft-pwa/tally';

const REGISTRY = {
  v: 1,
  app: 'example',
  origins: ['https://example.test'],
  grain: 'day',
  metrics: {
    page_home: { type: 'page', expires: '2099-12-31', disclosure: 'That the home screen was opened' },
    page_old: { type: 'page', expires: '2020-01-01', disclosure: 'That the old screen was opened' },
    feature_theme: { type: 'feature', expires: '2099-12-31', disclosure: 'That the theme was switched' },
  },
} as const satisfies TallyRegistry;

const NOON = Date.UTC(2026, 11, 4, 12);
const D = '2026-12-04';

interface Stage {
  readonly root: HTMLElement;
  readonly tally: Tally<typeof REGISTRY>;
  readonly sharing: Sharing;
  readonly sent: Report[];
  readonly storage: StoragePort & { failWrites: boolean };
  readonly clock: { now: number };
  signal: boolean;
  redraw(): void;
  q(name: string): HTMLElement | null;
  need(name: string): HTMLElement;
  text(name: string): string;
}

function stage(options: { headingLevel?: 2 | 3 | 4; defaultOn?: boolean; delivers?: boolean; countersNote?: string } = {}): Stage {
  const data = new Map<string, string>();
  const storage = {
    failWrites: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storage.failWrites) throw new Error('full');
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
  const clock = { now: NOON };
  const tabData = new Map<string, string>();
  const tab: StoragePort = {
    getItem: (key) => tabData.get(key) ?? null,
    setItem: (key, value) => void tabData.set(key, value),
    removeItem: (key) => void tabData.delete(key),
  };
  const sent: Report[] = [];
  const state = { signal: false };
  const sharing = createSharing({
    app: 'example',
    storage,
    privacySignal: () => state.signal,
    ...(options.defaultOn === undefined ? {} : { defaultOn: options.defaultOn }),
  });
  let n = 0;
  const tally = createTally({
    registry: REGISTRY,
    storage,
    session: tab,
    sharing: sharing.on,
    now: () => clock.now,
    makeTicket: () => `T${String((n += 1)).padStart(21, '0')}`,
    lock: (_name, run) => run(),
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined },
    transport: (report) => {
      sent.push(report);
      return Promise.resolve({ action: 'mark-sent' });
    },
  });
  const panel = renderPanel({
    tally,
    sharing,
    registry: REGISTRY,
    destination: 'tally.example',
    requestNote: 'Here a report is one request to tally.example.',
    ...(options.headingLevel === undefined ? {} : { headingLevel: options.headingLevel }),
    ...(options.delivers === undefined ? {} : { delivers: options.delivers }),
    ...(options.countersNote === undefined ? {} : { countersNote: options.countersNote }),
  });
  document.body.replaceChildren(panel.element);
  const q = (name: string): HTMLElement | null => panel.element.querySelector<HTMLElement>(`[data-tally="${name}"]`);
  const need = (name: string): HTMLElement => {
    const found = q(name);
    if (found === null) throw new Error(`the panel has no [data-tally="${name}"]`);
    return found;
  };
  return {
    root: panel.element,
    tally,
    sharing,
    sent,
    storage,
    clock,
    get signal() {
      return state.signal;
    },
    set signal(on: boolean) {
      state.signal = on;
    },
    redraw: panel.redraw,
    q,
    need,
    text: (name) => need(name).textContent ?? '',
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the sharing section', () => {
  it('says sharing is on by default when the visitor has not chosen', () => {
    const s = stage();
    expect(s.text('sharing-state')).toBe('Sharing is on. This is the default; you can turn it off.');
    expect(s.text('sharing-toggle')).toBe('Turn sharing off');
  });

  it('says the privacy signal turned it off, and still offers to turn it on', () => {
    const s = stage();
    s.signal = true;
    s.redraw();
    expect(s.text('sharing-state')).toContain('Global Privacy Control');
    expect(s.text('sharing-toggle')).toBe('Turn sharing on');
  });

  it('says it is the visitor\'s own choice after the switch is pressed', () => {
    const s = stage();
    s.need('sharing-toggle').click();
    expect(s.text('sharing-state')).toBe('Sharing is off because you turned it off.');
    s.need('sharing-toggle').click();
    expect(s.text('sharing-state')).toBe('Sharing is on because you turned it on.');
  });

  it('says so when the choice could not be saved', () => {
    const s = stage();
    s.storage.failWrites = true;
    s.need('sharing-toggle').click();
    expect(s.text('sharing-state')).toContain('could not save that choice');
  });

  it('turning sharing off withdraws what was waiting; turning it on again sends only what is counted after', async () => {
    const s = stage();
    s.tally.record('page_home');
    s.redraw();
    expect(s.q('next-report')).not.toBeNull();
    s.need('sharing-toggle').click();
    expect(s.text('next-empty')).toBe('Sharing is off: nothing will be sent.');
    expect(s.text(`count:${D}:page_home`)).toContain('not shared 1');
    s.need('sharing-toggle').click();
    expect(s.text('next-empty')).toBe('Nothing is waiting to be sent.');
    s.tally.record('feature_theme');
    s.redraw();
    s.need('send-now').click();
    await settle();
    expect(s.sent.map((r) => r.counts)).toEqual([{ feature_theme: 1 }]);
  });
});

describe('the next report', () => {
  it('shows exactly what would be sent, with no ticket until it is made', () => {
    const s = stage();
    s.tally.record('page_home');
    s.tally.record('page_home');
    s.redraw();
    expect(JSON.parse(s.text('next-report'))).toEqual([
      { v: 2, app: 'example', period: D, ticket: null, counts: { page_home: 2 } },
    ]);
  });

  it('names where a report goes and what this build does about requests, in the app\'s words', () => {
    const s = stage();
    expect(s.text('send-now')).toBe('Send now (to tally.example)');
    expect(s.root.textContent).toContain('Here a report is one request to tally.example.');
  });

  it('sends on the button, then says when, and shows the count as sent', async () => {
    const s = stage();
    expect(s.text('last-attempt')).toBe('No report has been made yet.');
    s.tally.record('page_home');
    s.redraw();
    s.need('send-now').click();
    await settle();
    expect(s.sent).toHaveLength(1);
    expect(s.text('last-attempt')).toBe(`Last report: ${D}, sent ${new Date(NOON).toISOString()}.`);
    expect(s.text(`count:${D}:page_home`)).toContain('sent 1');
    expect(s.text('next-empty')).toBe('Nothing is waiting to be sent.');
  });
});

// The owner's rule (2026-12-22): every promise the panel makes is about what the usage
// receiver gets and keeps, and is true for an app that counts what the browser is as well as
// for one that does not (plan 2026-12-21-plan-tally-places-and-agents.md, pass 2, S2).
describe('what the panel promises about a report', () => {
  const WHOLE =
    'This is the whole of it: the app, the day (UTC), a one-time ticket made when the report ' +
    'is sent so a repeat is not counted twice, and counts not yet sent. No ordering, no ' +
    'times, and nothing that names you.';
  const REQUEST =
    'Any web request also carries things a page cannot remove: the address of your ' +
    'connection, your browser’s own description of itself and its language, and the site ' +
    'it came from. None of these is in the report. The usage receiver never reads or stores ' +
    'the browser’s description or its language. It checks the site against the app’s own ' +
    'and uses the address to limit how many reports one connection can send, and it stores ' +
    'neither.';

  it('says what a report holds, and promises that nothing in it names the visitor', () => {
    expect(stage().text('next-whole')).toBe(WHOLE);
  });

  it('says what travels with any request and what the usage receiver does with each, then the app’s own line', () => {
    expect(stage().text('request-note')).toBe(`${REQUEST} Here a report is one request to tally.example.`);
  });

  it('no longer says a report holds nothing about the device, or that a browser’s name is kept out of it', () => {
    const text = stage().root.textContent ?? '';
    expect(text).not.toContain('nothing about you or this device');
    expect(text).not.toContain('browser’s name');
    expect(text).not.toContain('a receiver built to this contract');
  });

  it('says the same for an app that counts what the browser is, and lists those counters in the app’s words', () => {
    const counted = {
      ...REGISTRY,
      metrics: {
        page_home: REGISTRY.metrics.page_home,
        active_browser: { type: 'browser', expires: '2099-12-31', disclosure: 'That the app was used on a given day, and in which kind of browser (Chrome, Safari, Firefox, Edge or another), with no version.' },
        active_device: { type: 'device', expires: '2099-12-31', disclosure: 'That the app was used on a given day, and whether on a phone, a tablet or a desktop.' },
      },
    } as const satisfies TallyRegistry;
    const data = new Map<string, string>();
    const storage: StoragePort = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    const sharing = createSharing({ app: 'example', storage, privacySignal: () => false });
    const tally = createTally({
      registry: counted,
      storage,
      sharing: sharing.on,
      now: () => NOON,
      agent: () => ({ userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 }),
      transport: () => Promise.resolve({ action: 'mark-sent' }),
      lock: (_n, run) => run(),
      log: { debug: () => undefined, info: () => undefined, warn: () => undefined },
    });
    tally.record('page_home');
    const { element } = renderPanel({ tally, sharing, registry: counted, destination: 'tally.example', requestNote: 'Here a report is one request to tally.example.' });
    const part = (name: string): string => element.querySelector(`[data-tally="${name}"]`)?.textContent ?? '';
    expect(part('next-whole')).toBe(WHOLE);
    expect(part('request-note')).toBe(`${REQUEST} Here a report is one request to tally.example.`);
    // The report it shows does hold a word about the browser and the device: the sentences
    // above must be true beside it.
    expect(JSON.parse(part('next-report'))).toMatchObject([{ counts: { page_home: 1, active_browser__chrome: 1, active_device__phone: 1 } }]);
    expect(part('next-report')).not.toContain('Mozilla');
    expect(part('registry:active_browser')).toContain('in which kind of browser');
    expect(part('registry:active_device')).toContain('whether on a phone, a tablet or a desktop');
  });
});

describe('a build with no receiver, where a report is only written to the console', () => {
  const SENT_CLEAR = 'the counts, what was sent, and the list above.';
  const LOGGED_CLEAR = 'the counts, what was logged, and the list above.';

  async function afterOneReport(options: { delivers?: boolean }): Promise<Stage> {
    const s = stage(options);
    s.tally.record('page_home');
    s.redraw();
    s.need('send-now').click();
    await settle();
    expect(s.sent).toHaveLength(1);
    return s;
  }

  it('says a count was logged, never that it was sent', async () => {
    const s = await afterOneReport({ delivers: false });
    expect(s.text(`count:${D}:page_home`)).toBe('page_home  logged 1');
  });

  it('says the last report was logged to the console, and when', async () => {
    const s = await afterOneReport({ delivers: false });
    expect(s.text('last-attempt')).toBe(`Last report: ${D}, logged to the console at ${new Date(NOON).toISOString()}.`);
  });

  it('says clear removes what was logged', async () => {
    const s = await afterOneReport({ delivers: false });
    expect(s.root.textContent).toContain(LOGGED_CLEAR);
    expect(s.root.textContent).not.toContain(SENT_CLEAR);
  });

  it('keeps the other states\' words: what is not shared is still "not shared"', () => {
    const s = stage({ delivers: false, defaultOn: false });
    s.tally.record('page_home');
    s.redraw();
    expect(s.text(`count:${D}:page_home`)).toBe('page_home  not shared 1');
  });

  it.each([
    ['not told whether it delivers', {}],
    ['told it delivers', { delivers: true }],
  ] as const)('a build with a receiver keeps every word (%s)', async (_name, options) => {
    const s = await afterOneReport(options);
    expect(s.text(`count:${D}:page_home`)).toBe('page_home  sent 1');
    expect(s.text('last-attempt')).toBe(`Last report: ${D}, sent ${new Date(NOON).toISOString()}.`);
    expect(s.root.textContent).toContain(SENT_CLEAR);
    expect(s.root.textContent).not.toContain('logged');
  });
});

describe('what is counted, and what was counted', () => {
  it('lists every registered counter with its plain line, its kind, and when it stops', () => {
    const s = stage();
    expect(s.text('registry:page_home')).toBe('page_home — That the home screen was opened. page · expires 2099-12-31');
    expect(s.text('registry:page_old')).toContain('expires 2020-01-01 · EXPIRED');
    expect(s.root.querySelectorAll('[data-tally^="registry:"]')).toHaveLength(3);
  });

  it('puts the app\'s note about its counters directly under the list, once, through a redraw', () => {
    const s = stage({ countersNote: ONCE_A_DAY_NOTE });
    const directlyUnder = (): boolean => s.need('registry:page_home').parentElement?.nextElementSibling === s.need('counters-note');
    expect(s.text('counters-note')).toBe(ONCE_A_DAY_NOTE);
    expect(directlyUnder()).toBe(true);
    s.redraw();
    expect(directlyUnder()).toBe(true);
    expect(s.root.querySelectorAll('[data-tally="counters-note"]')).toHaveLength(1);
  });

  it('has no such note when the app gives none', () => {
    expect(stage().q('counters-note')).toBeNull();
  });

  it('exports the owner\'s two sentences about the receiver, word for word', () => {
    expect(RECEIVER_SCOPE).toBe('This page is about what the usage receiver gets and keeps. The host that serves these pages is separate, and sees what any web host sees.');
    expect(ONCE_A_DAY_NOTE).toBe("Each of these is worked out on this device and reaches the usage receiver as a single word. The receiver never reads or stores the time zone or the browser's full description.");
  });

  it('says nothing is counted yet on a first visit', () => {
    expect(stage().text('counts-empty')).toBe('Nothing counted yet.');
  });

  it('shows the recent local events, newest first, and says they are never sent', () => {
    const s = stage();
    s.tally.record('page_home');
    s.clock.now += 1000;
    s.tally.record('feature_theme');
    s.redraw();
    const events = [...s.root.querySelectorAll('[data-tally="event"]')].map((li) => li.textContent ?? '');
    expect(events.map((line) => line.split(' ')[1])).toEqual(['feature_theme', 'page_home']);
    expect(s.root.textContent).toContain('never part of a report');
  });

  it('shows the page it remembers for counting moves, and says it is never sent', () => {
    const s = stage();
    expect(s.q('previous-page')).toBeNull();
    s.tally.arrive('page_home', { type: 'navigate', fromSameSite: true });
    s.redraw();
    expect(s.text('previous-page')).toContain('home');
    expect(s.text('previous-page')).toContain('never sent');
    s.need('clear').click();
    expect(s.q('previous-page')).toBeNull();
  });
});

describe('clear', () => {
  it('empties the panel and storage, and keeps the sharing choice', async () => {
    const s = stage();
    s.need('sharing-toggle').click();
    s.need('sharing-toggle').click();
    s.tally.record('page_home');
    s.redraw();
    s.need('send-now').click();
    await settle();
    s.need('clear').click();
    expect(s.text('counts-empty')).toBe('Nothing counted yet.');
    expect(s.root.querySelectorAll('[data-tally="event"]')).toHaveLength(0);
    expect(s.text('last-attempt')).toBe('No report has been made yet.');
    expect(s.text('sharing-state')).toBe('Sharing is on because you turned it on.');
  });
});

describe('as an element in someone else\'s page', () => {
  it('sets no inline style and creates no style element (the host\'s policy is style-src self)', () => {
    const s = stage();
    s.tally.record('page_home');
    s.redraw();
    expect(document.querySelectorAll('style')).toHaveLength(0);
    expect(document.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('starts its headings at h2, never h1, and one level below for the parts', () => {
    const s = stage();
    s.tally.record('page_home');
    s.redraw();
    const levels = [...new Set([...s.root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => h.tagName))].sort();
    expect(levels).toEqual(['H2', 'H3']);
  });

  it('moves its headings down for a host that mounts it under its own h2', () => {
    const s = stage({ headingLevel: 3 });
    s.tally.record('page_home');
    s.redraw();
    const levels = [...new Set([...s.root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => h.tagName))].sort();
    expect(levels).toEqual(['H3', 'H4']);
  });

  it('gives every button a name and the button type', () => {
    const buttons = [...stage().root.querySelectorAll('button')];
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const button of buttons) {
      expect((button.textContent ?? '').trim()).not.toBe('');
      expect(button.getAttribute('type')).toBe('button');
    }
  });

  it('keeps focus on the button that was pressed, across the redraw', () => {
    const s = stage();
    const toggle = s.need('sharing-toggle');
    toggle.focus();
    toggle.click();
    expect(document.activeElement).toBe(s.need('sharing-toggle'));
    expect(document.activeElement).not.toBe(toggle);
  });

  it('carries its own class on every part, and adds the host\'s where given', () => {
    const data = new Map<string, string>();
    const storage: StoragePort = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    const sharing = createSharing({ app: 'example', storage, privacySignal: () => false });
    const tally = createTally({ registry: REGISTRY, storage, sharing: sharing.on, transport: () => Promise.resolve({ action: 'mark-sent' }), lock: (_n, run) => run() });
    const { element } = renderPanel({
      tally,
      sharing,
      registry: REGISTRY,
      destination: 'x',
      requestNote: 'y',
      classes: { section: 'panel', button: 'btn btn-secondary', primaryButton: 'btn btn-primary' },
    });
    expect(element.className).toBe('tally-panel');
    expect(element.querySelector('section')?.className).toBe('tally-section panel');
    const classOf = (name: string): string | undefined => element.querySelector(`[data-tally="${name}"]`)?.className;
    expect(classOf('clear')).toBe('tally-button btn btn-secondary');
    // The way out is the one button that stands out. Neither sending nor turning sharing
    // back on is urged on anybody.
    expect(classOf('sharing-toggle')).toBe('tally-button btn btn-primary');
    expect(classOf('send-now')).toBe('tally-button btn btn-secondary');
    element.querySelector<HTMLButtonElement>('[data-tally="sharing-toggle"]')?.click();
    expect(element.querySelector('[data-tally="sharing-toggle"]')?.textContent).toBe('Turn sharing on');
    expect(classOf('sharing-toggle')).toBe('tally-button btn btn-secondary');
  });
});
