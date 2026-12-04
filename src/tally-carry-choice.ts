// croft-pwa's first sharing switch stored its choice under its own key. Sharing is now the
// library's (`croft-pwa/tally`, key `tally:croft-pwa:sharing`) and on by default, so a
// choice made with the old switch must be carried over or the default would overrule it.
// Called on every page before anything is counted. There is no "done" marker: a tab still
// open from before the release runs the old code and can write the old key again.
import type { Sharing, StoragePort } from 'croft-pwa/tally';

export const OLD_CHOICE_KEY = 'croft-measure-consent';

export function carryOldChoice(storage: StoragePort, sharing: Sharing): void {
  let old: string | null;
  try {
    old = storage.getItem(OLD_CHOICE_KEY);
  } catch {
    return; // storage is blocked: there is nothing to read, and the library sends nothing
  }
  if (old === null) return;
  // An old "off" always wins. An old "on" yields to a choice already made under the new key.
  const carry = old === 'off' || (old === 'on' && sharing.state().because !== 'you');
  // The old key goes only once the choice is safely under the new one; if it could not be
  // stored it holds for this page, and the old key stays to be carried next time.
  if (carry && !sharing.choose(old === 'on').saved) return;
  try {
    storage.removeItem(OLD_CHOICE_KEY);
  } catch {
    /* it will be met again on the next page */
  }
}
