// croft-pwa's one tally instance: its registry, this browser's storage, the sharing switch,
// and the console transport — no receiver is configured, so a report is written to the
// console and nothing leaves the device.
import { createTally, consoleTransport, type StoragePort } from 'croft-pwa/tally';
import { REGISTRY } from './tally-registry';
import { getConsent } from './tally-consent';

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
 * differences, so they are removed, not converted. The sharing choice is kept.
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

export const tally = createTally({
  registry: REGISTRY,
  storage,
  transport: consoleTransport((line, report) => console.info(`${line} ${JSON.stringify(report)}`)),
  sharing: getConsent,
  page: () => location.pathname,
});

/** Resolves when this page's first send attempt has finished. */
export const firstFlush = tally.start(document);
