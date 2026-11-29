// Sharing consent (opt-in/out). LOCAL counting is always on and always visible on
// the Metrics page — it never leaves the device. This toggle governs only whether
// a report is made at all (here it would go to the console: no receiver is configured).
// Default OFF: nothing is shared until the user opts in. The default, the privacy signal
// and the clear control are the library's in increment 1.3.
const KEY = 'croft-measure-consent';

export function getConsent(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function setConsent(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage denied (private mode) — the choice does not persist, but transmission
    // stays off by default, which is the safe direction to fail.
  }
}
