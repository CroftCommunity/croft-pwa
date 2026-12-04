// croft-pwa's one tally instance: its registry, this browser's storage, the sharing choice
// (on unless the visitor chose otherwise or the browser sends the privacy signal), and where
// reports go. That is fixed when the site is built (TALLY_ENDPOINT, read by build.mjs):
// with no receiver set, a report is written to the console and nothing leaves the device.
import { commonTimings, createSharing, createTally, destinationFor, watchPage, type PageName, type StoragePort } from 'croft-pwa/tally';
import { REGISTRY } from './tally-registry';
import { carryOldChoice } from './tally-carry-choice';

// Reaching for `localStorage` can itself throw when storage is blocked; inside the port the
// library sees the throw and counts in memory for the page instead.
const storage: StoragePort = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};
// This tab's own storage: where the previous page is remembered, for counting a declared
// move. It is gone when the tab closes and is never sent.
const session: StoragePort = {
  getItem: (key) => sessionStorage.getItem(key),
  setItem: (key, value) => sessionStorage.setItem(key, value),
  removeItem: (key) => sessionStorage.removeItem(key),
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

declare const __TALLY_ENDPOINT__: string;

/** The receiver's report address this build was made with, or '' for none. */
export const TALLY_ENDPOINT: string = typeof __TALLY_ENDPOINT__ === 'string' ? __TALLY_ENDPOINT__ : '';

/** Where this build's reports go, for the Metrics page to say in words. */
export const destination = destinationFor(TALLY_ENDPOINT, (line, report) => console.info(`${line} ${JSON.stringify(report)}`));

export const tally = createTally({
  registry: REGISTRY,
  storage,
  session,
  transport: destination.transport,
  sharing: sharing.on,
  page: () => location.pathname,
});

/** Resolves when this page's first send attempt has finished. */
export const firstFlush = tally.start(document);

/**
 * This site's pages all sit in one directory, on an origin shared with other project sites:
 * only a visit from inside that directory is a move within croft-pwa.
 */
const SCOPE = new URL('.', location.href).href;

/** Count this page view, and the move to it from the page before when that pair is declared. */
export function pageView(name: PageName<typeof REGISTRY>): void {
  watchPage(tally, name, window, { scope: SCOPE });
}

// The common timings the registry declares: load, first contentful paint, largest contentful paint.
commonTimings(tally, window);
