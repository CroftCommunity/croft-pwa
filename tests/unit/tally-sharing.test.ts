// The sharing choice (plan 2026-12-04, phase 1): the visitor's stored choice wins, then the
// browser's privacy signal, then the app's default; and the state says which is in force.
import { afterEach, describe, it, expect, vi } from 'vitest';
import { browserPrivacySignal, createSharing, sharingSentence, type StoragePort } from 'croft-pwa/tally';

interface TestStorage extends StoragePort {
  readonly data: Map<string, string>;
  failReads: boolean;
  failWrites: boolean;
}

function storageOf(initial: Record<string, string> = {}): TestStorage {
  const data = new Map(Object.entries(initial));
  const storage: TestStorage = {
    data,
    failReads: false,
    failWrites: false,
    getItem(key) {
      if (storage.failReads) throw new Error('blocked');
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (storage.failWrites) throw new Error('full');
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
  };
  return storage;
}

const KEY = 'tally:example:sharing';
const quiet = () => false;

describe('the sharing choice', () => {
  it('with no choice and no signal is on, because that is the default', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf(), privacySignal: quiet });
    expect(sharing.state()).toEqual({ on: true, because: 'default', saved: true });
    expect(sharing.on()).toBe(true);
  });

  it('an app may ship with the default off', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf(), privacySignal: quiet, defaultOn: false });
    expect(sharing.state()).toEqual({ on: false, because: 'default', saved: true });
  });

  it('with the privacy signal and no choice is off, because of the signal', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf(), privacySignal: () => true });
    expect(sharing.state()).toEqual({ on: false, because: 'privacy-signal', saved: true });
  });

  it('the privacy signal leaves a default of off as it is, and says the signal', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf(), privacySignal: () => true, defaultOn: false });
    expect(sharing.state()).toEqual({ on: false, because: 'privacy-signal', saved: true });
  });

  it('a stored "on" beats the privacy signal', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf({ [KEY]: 'on' }), privacySignal: () => true });
    expect(sharing.state()).toEqual({ on: true, because: 'you', saved: true });
  });

  it('a stored "off" beats a default of on', () => {
    const sharing = createSharing({ app: 'example', storage: storageOf({ [KEY]: 'off' }), privacySignal: quiet });
    expect(sharing.state()).toEqual({ on: false, because: 'you', saved: true });
  });

  it('a stored value that is neither on nor off is no choice', () => {
    for (const junk of ['', 'true', 'ON', '1', 'null']) {
      const sharing = createSharing({ app: 'example', storage: storageOf({ [KEY]: junk }), privacySignal: quiet });
      expect(sharing.state().because).toBe('default');
    }
  });

  it('choosing stores the choice as a value, and choosing on after off never removes the key', () => {
    const storage = storageOf();
    const sharing = createSharing({ app: 'example', storage, privacySignal: () => true });
    expect(sharing.choose(false)).toEqual({ on: false, because: 'you', saved: true });
    expect(storage.data.get(KEY)).toBe('off');
    expect(sharing.choose(true)).toEqual({ on: true, because: 'you', saved: true });
    expect(storage.data.get(KEY)).toBe('on');
    expect(sharing.state()).toEqual({ on: true, because: 'you', saved: true });
  });

  it('keeps the choice under a key of the app, so two apps on one origin do not share it', () => {
    const storage = storageOf();
    createSharing({ app: 'one', storage, privacySignal: quiet }).choose(false);
    expect([...storage.data.keys()]).toEqual(['tally:one:sharing']);
    expect(createSharing({ app: 'two', storage, privacySignal: quiet }).state().because).toBe('default');
  });

  it('reads the privacy signal at each ask', () => {
    let signal = false;
    const sharing = createSharing({ app: 'example', storage: storageOf(), privacySignal: () => signal });
    expect(sharing.on()).toBe(true);
    signal = true;
    expect(sharing.state()).toEqual({ on: false, because: 'privacy-signal', saved: true });
  });

  it('reads the stored choice at each ask: a choice made in another tab is seen', () => {
    const storage = storageOf();
    const here = createSharing({ app: 'example', storage, privacySignal: quiet });
    const there = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(here.on()).toBe(true);
    there.choose(false);
    expect(here.state()).toEqual({ on: false, because: 'you', saved: true });
  });

  it('when storage cannot be read, the default applies', () => {
    const storage = storageOf({ [KEY]: 'off' });
    storage.failReads = true;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(sharing.state()).toEqual({ on: true, because: 'default', saved: true });
  });

  it('a choice that cannot be stored holds for this page and says it was not saved', () => {
    const storage = storageOf({ [KEY]: 'on' });
    storage.failWrites = true;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(sharing.choose(false)).toEqual({ on: false, because: 'you', saved: false });
    // The stale stored "on" does not win over what was just chosen on this page.
    expect(sharing.state()).toEqual({ on: false, because: 'you', saved: false });
    // A fresh page has only what was stored.
    expect(createSharing({ app: 'example', storage, privacySignal: quiet }).state().on).toBe(true);
  });

  it('a choice made while storage cannot be read at all also holds for the page', () => {
    const storage = storageOf();
    storage.failReads = true;
    storage.failWrites = true;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(sharing.choose(false)).toEqual({ on: false, because: 'you', saved: false });
  });

  it('a later choice that does store replaces the unsaved one', () => {
    const storage = storageOf();
    storage.failWrites = true;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    sharing.choose(false);
    storage.failWrites = false;
    expect(sharing.choose(true)).toEqual({ on: true, because: 'you', saved: true });
    expect(sharing.state()).toEqual({ on: true, because: 'you', saved: true });
  });

  it('storage that quietly ignores a write counts as not saved', () => {
    const storage = storageOf();
    storage.setItem = () => undefined;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(sharing.choose(false)).toEqual({ on: false, because: 'you', saved: false });
  });

  it('without a signal function, a runtime with no navigator reads as no signal', () => {
    expect(createSharing({ app: 'example', storage: storageOf() }).state().because).toBe('default');
  });
});

describe('an unsaved choice of on', () => {
  it('holds as on for the page, over a stored off', () => {
    const storage = storageOf({ [KEY]: 'off' });
    storage.failWrites = true;
    const sharing = createSharing({ app: 'example', storage, privacySignal: quiet });
    expect(sharing.choose(true)).toEqual({ on: true, because: 'you', saved: false });
    expect(sharing.on()).toBe(true);
  });
});

describe('the browser\'s privacy signal', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is on only when navigator.globalPrivacyControl is exactly true', () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    expect(browserPrivacySignal()).toBe(true);
    expect(createSharing({ app: 'example', storage: storageOf() }).state()).toEqual({ on: false, because: 'privacy-signal', saved: true });
    for (const value of [false, undefined, 1, 'true']) {
      vi.stubGlobal('navigator', { globalPrivacyControl: value });
      expect(browserPrivacySignal(), String(value)).toBe(false);
    }
  });

  it('is off where the browser has no such property, or there is no navigator at all', () => {
    vi.stubGlobal('navigator', {});
    expect(browserPrivacySignal()).toBe(false);
    vi.stubGlobal('navigator', undefined);
    expect(browserPrivacySignal()).toBe(false);
  });
});

describe('the sentence a page shows', () => {
  it.each([
    [{ on: true, because: 'you', saved: true }, 'Sharing is on because you turned it on.'],
    [{ on: false, because: 'you', saved: true }, 'Sharing is off because you turned it off.'],
    [
      { on: false, because: 'privacy-signal', saved: true },
      'Sharing is off because your browser asks sites not to share your data (Global Privacy Control). You can still turn it on.',
    ],
    [{ on: true, because: 'default', saved: true }, 'Sharing is on. This is the default; you can turn it off.'],
    [{ on: false, because: 'default', saved: true }, 'Sharing is off. This is the default; you can turn it on.'],
    [
      { on: false, because: 'you', saved: false },
      'Sharing is off because you turned it off. This browser could not save that choice, so it lasts only until you leave this page.',
    ],
  ] as const)('%j', (state, sentence) => {
    expect(sharingSentence(state)).toBe(sentence);
  });
});
