// The TALLY_ENDPOINT build setting: where a build sends usage reports. Unset or empty means
// no receiver (reports go to the console and nothing leaves the device). A value that is
// not a usable receiver address throws, so an app's build fails on a typo and cannot ship
// a page that quietly sends nowhere, or somewhere unintended. Pure, and loadable in plain
// Node: an app's build script calls it.
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** A receiver address a build may use, and the origin its pages must be allowed to reach. */
export interface TallyEndpoint {
  /** The report address, or '' when no receiver is set. */
  readonly endpoint: string;
  /** The receiver's origin, for a connect-src allowance; '' when no receiver is set. */
  readonly origin: string;
}

/** Read and check the TALLY_ENDPOINT setting. Throws on a value that is not a receiver address. */
export function readTallyEndpoint(value: string | undefined): TallyEndpoint {
  if (value === undefined || value === '') return { endpoint: '', origin: '' };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`TALLY_ENDPOINT is not a URL: ${value}`);
  }
  const local = url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    throw new Error(`TALLY_ENDPOINT must be https (plain http only for localhost or 127.0.0.1): ${value}`);
  }
  if (url.username !== '' || url.password !== '') throw new Error('TALLY_ENDPOINT must not carry credentials');
  // The text, not the parsed parts: a bare `?` or `#` parses to an empty query or fragment.
  if (value.includes('?') || value.includes('#')) {
    throw new Error(`TALLY_ENDPOINT must not carry a query or fragment: ${value}`);
  }
  if (url.pathname !== '/v1/report') throw new Error(`TALLY_ENDPOINT must end in /v1/report: ${value}`);
  return { endpoint: url.href, origin: url.origin };
}
