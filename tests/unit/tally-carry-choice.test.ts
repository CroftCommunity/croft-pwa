// A visitor who pressed croft-pwa's old sharing switch has that choice under the old key.
// It must win over the new default, on every page, however the two keys came to disagree
// (plan 2026-12-04, Pass 2 finding 2).
import { describe, it, expect } from 'vitest';
import { createSharing, type StoragePort } from 'croft-pwa/tally';
import { carryOldChoice, OLD_CHOICE_KEY } from '../../src/tally-carry-choice';

const NEW_KEY = 'tally:croft-pwa:sharing';

function setup(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  const storage: StoragePort & { failWrites: boolean; failReads: boolean } = {
    failWrites: false,
    failReads: false,
    getItem: (key) => {
      if (storage.failReads) throw new Error('blocked');
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (storage.failWrites) throw new Error('full');
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
  const sharing = createSharing({ app: 'croft-pwa', storage, privacySignal: () => false });
  return { data, storage, sharing };
}

describe('carrying the old sharing choice over', () => {
  it('an old "off" becomes the visitor\'s choice, and the old key is removed', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'off' });
    carryOldChoice(storage, sharing);
    expect(sharing.state()).toEqual({ on: false, because: 'you', saved: true });
    expect(Object.fromEntries(data)).toEqual({ [NEW_KEY]: 'off' });
  });

  it('an old "on" becomes the visitor\'s choice, and the old key is removed', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'on' });
    carryOldChoice(storage, sharing);
    expect(sharing.state()).toEqual({ on: true, because: 'you', saved: true });
    expect(Object.fromEntries(data)).toEqual({ [NEW_KEY]: 'on' });
  });

  it('an old "off" beats a newer "on": a tab still running the old code may have written it since', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'off', [NEW_KEY]: 'on' });
    carryOldChoice(storage, sharing);
    expect(Object.fromEntries(data)).toEqual({ [NEW_KEY]: 'off' });
  });

  it('an old "on" does not replace a choice already made under the new key', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'on', [NEW_KEY]: 'off' });
    carryOldChoice(storage, sharing);
    expect(Object.fromEntries(data)).toEqual({ [NEW_KEY]: 'off' });
  });

  it('runs again whenever the old key is back: there is no "done" marker', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'on' });
    carryOldChoice(storage, sharing);
    data.set(OLD_CHOICE_KEY, 'off'); // an old tab's switch
    carryOldChoice(storage, sharing);
    expect(Object.fromEntries(data)).toEqual({ [NEW_KEY]: 'off' });
  });

  it('keeps the old key when the choice cannot be stored, and still honours it on this page', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'off' });
    storage.failWrites = true;
    carryOldChoice(storage, sharing);
    expect(sharing.state()).toEqual({ on: false, because: 'you', saved: false });
    expect(Object.fromEntries(data)).toEqual({ [OLD_CHOICE_KEY]: 'off' });
  });

  it('with no old key, changes nothing', () => {
    const { data, storage, sharing } = setup({});
    carryOldChoice(storage, sharing);
    expect(sharing.state().because).toBe('default');
    expect(data.size).toBe(0);
  });

  it('an old value that is neither on nor off is not a choice; it is removed', () => {
    const { data, storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'maybe' });
    carryOldChoice(storage, sharing);
    expect(sharing.state().because).toBe('default');
    expect(data.size).toBe(0);
  });

  it('does not throw when storage cannot be read', () => {
    const { storage, sharing } = setup({ [OLD_CHOICE_KEY]: 'off' });
    storage.failReads = true;
    expect(() => carryOldChoice(storage, sharing)).not.toThrow();
  });
});
