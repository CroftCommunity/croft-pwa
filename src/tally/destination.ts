// Where a build's reports go, and the words an app's usage page uses to say so. With no
// receiver address a report is written by the app's own writer (its console) and nothing
// leaves the device. What the page says must be true of the build it is in, so the label
// and the note come from the same value the transport does.
import { consoleTransport, httpTransport, type Transport } from './transport.js';
import type { Report } from './contract.js';

export const NO_RECEIVER_LABEL = 'the console: no receiver is configured';

export interface Destination {
  readonly transport: Transport;
  /** Where a report goes, in words for the page: the receiver's host, or the console. */
  readonly label: string;
  /** What the page says about requests this build makes; it must be true of this build. */
  readonly requestNote: string;
  /**
   * True only when there is a receiver, so a report leaves the device. False when it is
   * written to the console: the page then says "logged", never "sent" (`renderPanel`'s `delivers`).
   */
  readonly delivers: boolean;
}

/**
 * @param endpoint The receiver's report address (as `readTallyEndpoint` returns it), or '' for none.
 * @param write Where a report is written when there is no receiver.
 */
export function destinationFor(endpoint: string, write: (line: string, report: Report) => void): Destination {
  if (endpoint === '') {
    return { transport: consoleTransport(write), label: NO_RECEIVER_LABEL, requestNote: 'Here no request is made at all.', delivers: false };
  }
  const { host } = new URL(endpoint);
  return {
    transport: httpTransport({ endpoint }),
    label: host,
    requestNote: `Here a report is one request to ${host}, and nothing else is sent with it.`,
    delivers: true,
  };
}
