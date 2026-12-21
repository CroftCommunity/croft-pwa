// The sharing choice: whether this app may send reports, and why. Three things can decide
// it, in this order: what the visitor chose (stored as a value), the browser's privacy
// signal, the app's default. Storage and the signal are read at every ask, so a choice made
// in another tab is seen at once and nothing here needs a lifecycle
// (plan 2026-12-04-plan-tally-panel-and-controls.md).
import type { StoragePort } from './tally.js';
import { storagePrefix } from './keys.js';

export type SharingReason = 'you' | 'privacy-signal' | 'default';

export interface SharingState {
  readonly on: boolean;
  /** Which of the three decided it. */
  readonly because: SharingReason;
  /** False when a choice made on this page could not be stored, so it ends with the page. */
  readonly saved: boolean;
}

export interface SharingOptions {
  /** The app's name in its registry; the stored choice is kept under it. */
  readonly app: string;
  readonly storage: StoragePort;
  /** What applies when the visitor has not chosen and the browser sends no signal. Default: on. */
  readonly defaultOn?: boolean;
  /** Whether the browser asks sites not to share data. Default: Global Privacy Control. */
  readonly privacySignal?: () => boolean;
  /** As `createTally`'s `storageName`: this build's choice is kept apart under it. Default: none. */
  readonly storageName?: string;
}

/** Its members are plain functions, safe to hand over on their own (`sharing: sharing.on`). */
export interface Sharing {
  readonly state: () => SharingState;
  /** `state().on`, in the shape `createTally` asks for. */
  readonly on: () => boolean;
  /** Record the visitor's own choice. It is stored as a value; choosing on never removes it. */
  readonly choose: (on: boolean) => SharingState;
}

/** `navigator.globalPrivacyControl === true`; false where there is no navigator or no such property. */
export function browserPrivacySignal(): boolean {
  const nav = (globalThis as { navigator?: { globalPrivacyControl?: unknown } }).navigator;
  return nav?.globalPrivacyControl === true;
}

type Choice = 'on' | 'off';
const asChoice = (value: string | null): Choice | null => (value === 'on' || value === 'off' ? value : null);

export function createSharing(options: SharingOptions): Sharing {
  const key = `${storagePrefix(options.app, options.storageName)}:sharing`;
  const defaultOn = options.defaultOn ?? true;
  const privacySignal = options.privacySignal ?? browserPrivacySignal;
  // Set only when a choice could not be stored: it then outranks whatever older value
  // storage still holds, for as long as this page lives.
  let unsaved: Choice | null = null;

  const stored = (): Choice | null => {
    try {
      return asChoice(options.storage.getItem(key));
    } catch {
      return null;
    }
  };

  const state = (): SharingState => {
    if (unsaved !== null) return { on: unsaved === 'on', because: 'you', saved: false };
    const chosen = stored();
    if (chosen !== null) return { on: chosen === 'on', because: 'you', saved: true };
    if (privacySignal()) return { on: false, because: 'privacy-signal', saved: true };
    return { on: defaultOn, because: 'default', saved: true };
  };

  return {
    state,
    on: () => state().on,
    choose(on) {
      const choice: Choice = on ? 'on' : 'off';
      try {
        options.storage.setItem(key, choice);
      } catch {
        /* judged by the read-back below */
      }
      // Stored only if it reads back: storage that is full, blocked or quietly ignoring
      // writes must not leave the page believing a choice will outlast it.
      unsaved = stored() === choice ? null : choice;
      return state();
    },
  };
}

const UNSAVED = ' This browser could not save that choice, so it lasts only until you leave this page.';

/** The one sentence every app shows for the state, so they all say the same thing. */
export function sharingSentence(state: SharingState): string {
  const onOff = state.on ? 'on' : 'off';
  if (state.because === 'you') return `Sharing is ${onOff} because you turned it ${onOff}.${state.saved ? '' : UNSAVED}`;
  if (state.because === 'privacy-signal') {
    return 'Sharing is off because your browser asks sites not to share your data (Global Privacy Control). You can still turn it on.';
  }
  return `Sharing is ${onOff}. This is the default; you can turn it ${state.on ? 'off' : 'on'}.`;
}
