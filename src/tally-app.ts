// croft-pwa's one tally instance: its registry, this browser's storage, the sharing choice
// (on unless the visitor chose otherwise or the browser sends the privacy signal), and where
// reports go. That is fixed when the site is built (src/tally-destination.ts):
// with no receiver set, a report is written to the console and nothing leaves the device.
import { createSharing, createTally, type StoragePort } from 'croft-pwa/tally';
import { REGISTRY } from './tally-registry';
import { carryOldChoice } from './tally-carry-choice';
import { TALLY_ENDPOINT, destinationFor } from './tally-destination';

// Reaching for `localStorage` can itself throw when storage is blocked; inside the port the
// library sees the throw and counts in memory for the page instead.
const storage: StoragePort = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

/**
 * The trial kept running monthly totals and a device and session identifier under these
 * keys. None was ever sent anywhere, and a running total cannot honestly become per-day
 * differences, so they are removed, not converted. The sharing choice is carried over
 * (`carryOldChoice`).
 */
function forgetTrialData(): void {
  try {
    for (const key of ['croft-measure-state', 'croft-measure-device', 'croft-measure-lastflush']) {
      localStorage.removeItem(key);
    }
    sessionStorage.removeItem('croft-measure-session');
  } catch {
    /* storage blocked: there is nothing to remove */
  }
}

forgetTrialData();

export const sharing = createSharing({ app: REGISTRY.app, storage });
// Before anything is counted: this page's first count must fall under the carried choice.
carryOldChoice(storage, sharing);

/** Where this build's reports go, for the Metrics page to say in words. */
export const destination = destinationFor(TALLY_ENDPOINT, (line, report) => console.info(`${line} ${JSON.stringify(report)}`));

export const tally = createTally({
  registry: REGISTRY,
  storage,
  transport: destination.transport,
  sharing: sharing.on,
  page: () => location.pathname,
});

/** Resolves when this page's first send attempt has finished. */
export const firstFlush = tally.start(document);
