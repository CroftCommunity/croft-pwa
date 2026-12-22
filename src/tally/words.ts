// The owner's sentences about the usage receiver (2026-12-22), kept in one place so that every
// app's usage page says them word for word. Both are about what the receiver gets and keeps,
// never about the host that serves the pages.

/** For the top of an app's usage page, above the panel. */
export const RECEIVER_SCOPE =
  'This page is about what the usage receiver gets and keeps. The host that serves these ' +
  'pages is separate, and sees what any web host sees.';

/**
 * How the once-a-day counters are made. For `renderPanel`'s `countersNote`, in an app that
 * lists those counters last in its registry: "each of these" is the lines just above it.
 */
export const ONCE_A_DAY_NOTE =
  'Each of these is worked out on this device and reaches the usage receiver as a single ' +
  "word. The receiver never reads or stores the time zone or the browser's full description.";
