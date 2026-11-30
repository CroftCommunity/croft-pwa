// The TALLY_ENDPOINT build setting: where this build sends usage reports. Unset or empty
// means no receiver (reports go to the console and nothing leaves the device). A value that
// is not a usable receiver address fails the build here, so a typo cannot ship as a page
// that quietly sends nowhere, or somewhere unintended.
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * @param {string | undefined} value The TALLY_ENDPOINT environment variable.
 * @returns {{ endpoint: string, origin: string }} Both empty when no receiver is set.
 */
export function readTallyEndpoint(value) {
  if (value === undefined || value === '') return { endpoint: '', origin: '' };
  let url;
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
  if (url.search !== '' || url.hash !== '' || value.includes('?') || value.includes('#')) {
    throw new Error(`TALLY_ENDPOINT must not carry a query or fragment: ${value}`);
  }
  if (url.pathname !== '/v1/report') throw new Error(`TALLY_ENDPOINT must end in /v1/report: ${value}`);
  return { endpoint: url.href, origin: url.origin };
}
