// Where this build sends reports. The address is fixed at build time (TALLY_ENDPOINT, read
// and checked by tools/tally-endpoint.mjs); with none, a report is written to the console
// and nothing leaves the device. The label is what the Metrics page tells the reader.
import { consoleTransport, httpTransport, type Report, type Transport } from 'croft-pwa/tally';

declare const __TALLY_ENDPOINT__: string;

/** The receiver's report address this build was made with, or '' for none. */
export const TALLY_ENDPOINT: string = typeof __TALLY_ENDPOINT__ === 'string' ? __TALLY_ENDPOINT__ : '';

export const NO_RECEIVER_LABEL = 'the console: no receiver is configured';

export interface Destination {
  readonly transport: Transport;
  /** Where a report goes, in words for the page: the receiver's host, or the console. */
  readonly label: string;
  /** What the page says about requests this build makes; it must be true of this build. */
  readonly requestNote: string;
}

export function destinationFor(endpoint: string, write: (line: string, report: Report) => void): Destination {
  if (endpoint === '') {
    return { transport: consoleTransport(write), label: NO_RECEIVER_LABEL, requestNote: 'Here no request is made at all.' };
  }
  const { host } = new URL(endpoint);
  return {
    transport: httpTransport({ endpoint }),
    label: host,
    requestNote: `Here a report is one request to ${host}, and nothing else is sent with it.`,
  };
}
