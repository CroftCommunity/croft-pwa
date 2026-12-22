// What the browser is, as four words with no version: the browser as it names itself, the
// engine underneath, the system, and the type of device (docs/TALLY-CONTRACT.md § 2). Pure:
// the two values are passed in, and nothing else is read. `userAgentData` is not used: one
// engine has it, it needs a secure context, and it would make two answers that can disagree.
import { BROWSERS, DEVICES, ENGINES, SYSTEMS } from './contract.js';

export type Browser = (typeof BROWSERS)[number];
export type Engine = (typeof ENGINES)[number];
export type System = (typeof SYSTEMS)[number];
export type Device = (typeof DEVICES)[number];

export interface AgentInput {
  /** `navigator.userAgent`. */
  readonly userAgent: string;
  /** `navigator.maxTouchPoints`. */
  readonly maxTouchPoints: number;
}

export interface Agent {
  readonly browser: Browser;
  readonly engine: Engine;
  readonly system: System;
  readonly device: Device;
}

/** The string and the one fact about it that is not in it. */
interface Seen {
  /** Whether the string contains this text, in exactly this letter case. */
  readonly has: (text: string) => boolean;
  /** `Macintosh` on a device with more than one touch point: an iPad, which says it is a Mac. */
  readonly touchMac: boolean;
}

type Rule<T> = readonly [word: T, when: (seen: Seen) => boolean];

/** The first rule that matches decides; the last word is for a string no rule matches. */
function first<T>(rules: readonly Rule<T>[], otherwise: T, seen: Seen): T {
  return rules.find(([, when]) => when(seen))?.[0] ?? otherwise;
}

// Most browsers name others in their own string, so the order below is the rule.

const SYSTEM_RULES: readonly Rule<System>[] = [
  // An Android string says Linux too.
  ['android', ({ has }) => has('Android')],
  ['ios', ({ has, touchMac }) => has('iPhone') || has('iPad') || has('iPod') || touchMac],
  ['windows', ({ has }) => has('Windows')],
  ['macos', ({ has }) => has('Macintosh')],
  // ChromeOS says X11; it is counted as `other` (the owner's decision, 2026-12-22).
  ['other', ({ has }) => has('CrOS')],
  ['linux', ({ has }) => has('Linux') || has('X11')],
];

const BROWSER_RULES: readonly Rule<Browser>[] = [
  ['edge', ({ has }) => has('EdgA') || has('EdgiOS') || has('Edg/')],
  // Opera, Samsung Internet and a browser inside another app all say Chrome or Safari.
  // `OPR/` and `OPT/` carry their slash: an Android 8 build number starts `OPR`.
  [
    'other',
    ({ has }) =>
      has('OPR/') || has('OPT/') || has('SamsungBrowser') || has('; wv)') || has('FBAN') || has('FBAV') || has('Instagram'),
  ],
  ['firefox', ({ has }) => has('FxiOS') || has('Firefox/')],
  ['chrome', ({ has }) => has('CriOS') || has('Chrome/')],
  ['safari', ({ has }) => has('Safari/') && has('Version/')],
];

/** After the system: every browser on iOS runs on WebKit, whatever its string says. */
const ENGINE_RULES: readonly Rule<Engine>[] = [
  ['gecko', ({ has }) => has('Gecko/') && has('Firefox/')],
  ['chromium', ({ has }) => has('Chrome/') || has('Chromium/')],
  ['webkit', ({ has }) => has('AppleWebKit/')],
];

const DEVICE_RULES: readonly Rule<Device>[] = [
  ['phone', ({ has }) => has('iPhone') || has('iPod') || (has('Android') && has('Mobile'))],
  ['tablet', ({ has, touchMac }) => has('iPad') || touchMac || has('Android')],
];

/**
 * The four words for one browser. A string no rule knows, an empty one, and a value that is
 * not a string all give `other`, `other`, `other`, `desktop`. A phone asking for the desktop
 * site says it is a desktop and is counted as one.
 */
export function agentOf(input: AgentInput): Agent {
  const ua = typeof input.userAgent === 'string' ? input.userAgent : '';
  const has = (text: string): boolean => ua.includes(text);
  const seen: Seen = { has, touchMac: has('Macintosh') && typeof input.maxTouchPoints === 'number' && input.maxTouchPoints > 1 };
  const system = first(SYSTEM_RULES, 'other', seen);
  return {
    browser: first(BROWSER_RULES, 'other', seen),
    engine: system === 'ios' ? 'webkit' : first(ENGINE_RULES, 'other', seen),
    system,
    device: first(DEVICE_RULES, 'desktop', seen),
  };
}
