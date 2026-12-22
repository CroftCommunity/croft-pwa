// agentOf: what the browser is, as four words with no version, from the user-agent string
// and the number of touch points (docs/TALLY-CONTRACT.md § 2). Every case is in
// tests/fixtures/tally/v3/agents.json with where its string came from.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BROWSERS, DEVICES, ENGINES, SYSTEMS, agentOf } from 'croft-pwa/tally';
import { fixturesDir } from './tally-fixtures';

interface AgentCase {
  readonly id: string;
  readonly ua: string;
  readonly touch: number;
  readonly expect: { readonly browser: string; readonly engine: string; readonly system: string; readonly device: string };
  readonly evidence: 'observed' | 'documentation' | 'constructed';
  readonly source: string;
  readonly note?: string;
}
interface AgentFixtures {
  readonly sources: Record<string, { readonly url?: string; readonly retrieved?: string; readonly observed?: string }>;
  readonly cases: readonly AgentCase[];
}
const fx = JSON.parse(readFileSync(`${fixturesDir('v3')}/agents.json`, 'utf8')) as AgentFixtures;
const run = (c: AgentCase): ReturnType<typeof agentOf> => agentOf({ userAgent: c.ua, maxTouchPoints: c.touch });
const byId = (id: string): AgentCase => {
  const found = fx.cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
};

describe('the agent cases file', () => {
  it('holds every case it was written with, each with its own id', () => {
    expect(fx.cases.length).toBe(58);
    expect(new Set(fx.cases.map((c) => c.id)).size).toBe(58);
  });
  it('names a source for every case: a page with the day it was read, or the engines it was observed in', () => {
    for (const c of fx.cases) {
      const source = fx.sources[c.source];
      expect(source, c.id).toBeDefined();
      if (c.evidence === 'observed') expect(source?.observed, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      else {
        expect(source?.url, c.id).toMatch(/^https:\/\/([a-z0-9]+\.)?(developer\.mozilla\.org|developer\.chrome\.com|webkit\.org)\//);
        expect(source?.retrieved, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      if (c.evidence === 'constructed') expect(c.note?.length ?? 0, `${c.id} says what was changed`).toBeGreaterThan(10);
    }
  });
  it('marks no iPhone or iPad case as observed: no iOS device is registered', () => {
    const apple = fx.cases.filter((c) => c.expect.system === 'ios');
    expect(apple.length).toBeGreaterThanOrEqual(12);
    for (const c of apple) expect(c.evidence, c.id).not.toBe('observed');
    expect(apple.filter((c) => c.evidence === 'documentation').length).toBeGreaterThanOrEqual(9);
  });
  it('reaches every word of every list with a string that was observed or documented', () => {
    const real = fx.cases.filter((c) => c.evidence !== 'constructed');
    const seen = (kind: 'browser' | 'engine' | 'system' | 'device'): Set<string> => new Set(real.map((c) => c.expect[kind]));
    expect(seen('browser')).toEqual(new Set(BROWSERS));
    expect(seen('engine')).toEqual(new Set(ENGINES));
    expect(seen('system')).toEqual(new Set(SYSTEMS));
    expect(seen('device')).toEqual(new Set(DEVICES));
  });
  it('expects only words from the four lists', () => {
    for (const c of fx.cases) {
      expect(BROWSERS, c.id).toContain(c.expect.browser);
      expect(ENGINES, c.id).toContain(c.expect.engine);
      expect(SYSTEMS, c.id).toContain(c.expect.system);
      expect(DEVICES, c.id).toContain(c.expect.device);
    }
  });
});

describe('agentOf gives every case its four words', () => {
  it.each(fx.cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    expect(run(c)).toEqual(c.expect);
  });
});

describe('agentOf, where the order of the rules decides', () => {
  it('reads Edge before Chrome, and Chrome when Edge’s token is absent', () => {
    expect(run(byId('edge-on-windows-names-chrome-too')).browser).toBe('edge');
    expect(run(byId('chrome-on-windows')).browser).toBe('chrome');
  });
  it('reads Opera, Samsung Internet and an in-app web view before Chrome', () => {
    for (const id of ['opera-on-android-is-other', 'samsung-internet-is-other', 'an-android-webview-is-other']) {
      const c = byId(id);
      expect(c.ua).toContain('Chrome/');
      expect(run(c).browser, id).toBe('other');
      expect(run(c).engine, id).toBe('chromium');
    }
    expect(run(byId('chrome-on-an-android-phone')).browser).toBe('chrome');
  });
  it('counts Chrome and Firefox on an iPhone by their names, on WebKit, on iOS', () => {
    expect(run(byId('chrome-on-an-iphone-is-webkit'))).toEqual({ browser: 'chrome', engine: 'webkit', system: 'ios', device: 'phone' });
    expect(run(byId('firefox-on-an-iphone-is-webkit'))).toEqual({ browser: 'firefox', engine: 'webkit', system: 'ios', device: 'phone' });
  });
  it('reads Android before Linux, and Linux when Android is absent', () => {
    expect(byId('chrome-on-an-android-phone').ua).toContain('Linux');
    expect(run(byId('chrome-on-an-android-phone')).system).toBe('android');
    expect(run(byId('chrome-on-linux')).system).toBe('linux');
  });
  it('knows Firefox on Android, whose string has no Linux in it', () => {
    const c = byId('firefox-on-an-android-phone-says-no-linux');
    expect(c.ua).not.toContain('Linux');
    expect(run(c)).toEqual({ browser: 'firefox', engine: 'gecko', system: 'android', device: 'phone' });
  });
  it('counts ChromeOS as system other, not as Linux', () => {
    const c = byId('chromeos-is-system-other');
    expect(c.ua).toContain('X11');
    expect(run(c).system).toBe('other');
  });
  it('tells an iPad from a Mac by touch points alone: the same string, five and none', () => {
    const ua = byId('safari-on-a-mac').ua;
    expect(byId('safari-on-an-ipad-says-macintosh').ua).toBe(ua);
    expect(agentOf({ userAgent: ua, maxTouchPoints: 5 })).toEqual({ browser: 'safari', engine: 'webkit', system: 'ios', device: 'tablet' });
    expect(agentOf({ userAgent: ua, maxTouchPoints: 0 })).toEqual({ browser: 'safari', engine: 'webkit', system: 'macos', device: 'desktop' });
  });
  it('counts Android with Mobile as a phone and without it as a tablet', () => {
    expect(run(byId('chrome-on-an-android-phone')).device).toBe('phone');
    expect(run(byId('chrome-on-an-android-tablet-has-no-mobile')).device).toBe('tablet');
    expect(run(byId('firefox-on-an-android-tablet')).device).toBe('tablet');
  });
  it('answers other, other, other, desktop for an empty string and for nonsense', () => {
    const nothing = { browser: 'other', engine: 'other', system: 'other', device: 'desktop' };
    expect(agentOf({ userAgent: '', maxTouchPoints: 0 })).toEqual(nothing);
    expect(agentOf({ userAgent: 'not a browser at all', maxTouchPoints: 0 })).toEqual(nothing);
  });
  it('takes a touch count that is not a number as none', () => {
    const ua = byId('safari-on-a-mac').ua;
    for (const odd of [undefined, null, Number.NaN, '5'] as unknown as number[]) {
      expect(agentOf({ userAgent: ua, maxTouchPoints: odd }).system, String(odd)).toBe('macos');
    }
  });
  it('answers for a user agent that is not a string as for an empty one, and does not throw', () => {
    for (const odd of [undefined, null, 5] as unknown as string[]) {
      expect(agentOf({ userAgent: odd, maxTouchPoints: 0 })).toEqual({ browser: 'other', engine: 'other', system: 'other', device: 'desktop' });
    }
  });
  it('reads nothing but its two arguments: the same answer whatever the page around it is', () => {
    const c = byId('chrome-on-an-android-phone');
    const before = run(c);
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: byId('firefox-on-a-mac').ua, maxTouchPoints: 0 } });
    try {
      expect(run(c)).toEqual(before);
    } finally {
      if (saved === undefined) Reflect.deleteProperty(globalThis, 'navigator');
      else Object.defineProperty(globalThis, 'navigator', saved);
    }
  });
});
