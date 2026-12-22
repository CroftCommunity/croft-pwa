// Metrics page: the library's panel (`renderPanel` from croft-pwa/tally), mounted. Everything
// usage counting holds is shown in full by it; this page adds the title, this site's look,
// where this build's reports go, and two sentences of its own (the owner's words, plan
// 2026-12-21-plan-tally-places-and-agents.md): what the page is about, above the panel, and
// how the once-a-day counts are made, directly under the panel's list of counters.
import { mountShell } from '../nav';
import { registerServiceWorker } from '../sw-register';
import { log } from '../log';
import { renderPanel } from 'croft-pwa/tally';
import { REGISTRY } from '../tally-registry';
import { tally, sharing, firstFlush, destination, pageView } from '../tally-app';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SCOPE =
  'This page is about what the usage receiver gets and keeps. The host that serves these ' +
  'pages is separate, and sees what any web host sees.';
const SINGLE_WORD =
  'Each of these is worked out on this device and reaches the usage receiver as a single ' +
  "word. The receiver never reads or stores the time zone or the browser's full description.";

/**
 * Put the page's sentence directly under the panel's list of counters. The list is the one
 * holding the panel's `data-tally="registry:…"` items, and the once-a-day counters are the
 * last in it (src/tally-registry.ts). The panel replaces all of its sections whenever it
 * draws itself again, so this runs after each drawing.
 */
function placeUnderCounters(panel: HTMLElement): void {
  const list = panel.querySelector('[data-tally^="registry:"]')?.parentElement;
  if (!list || list.nextElementSibling?.getAttribute('data-metrics') === 'single-word') return;
  const sentence = el('p', 'guide-note', SINGLE_WORD);
  sentence.setAttribute('data-metrics', 'single-word');
  list.after(sentence);
}

function content(): HTMLElement {
  const wrap = el('div');
  const intro = el('section', 'panel');
  intro.append(
    el('h1', undefined, 'Metrics'),
    el(
      'p',
      undefined,
      'Usage counting, shown in full. This is the counter-based, privacy-preserving design ' +
        'Croft apps share: totals of what was used, never who used it. Everything below is on ' +
        'this device, and you can see exactly what a report would carry.',
    ),
  );
  const scope = el('p', undefined, SCOPE);
  scope.setAttribute('data-metrics', 'scope');
  intro.append(scope);
  const panel = renderPanel({
    tally,
    sharing,
    registry: REGISTRY,
    destination: destination.label,
    requestNote: destination.requestNote,
    delivers: destination.delivers,
    // The library's parts take this site's look; its own classes carry the layout.
    classes: { section: 'panel', button: 'btn btn-secondary', primaryButton: 'btn btn-primary', note: 'guide-note' },
  });
  // The page's first send attempt runs as it loads; show its result when it is in.
  void firstFlush.then(panel.redraw);
  placeUnderCounters(panel.element);
  // Only the panel's own children are watched, so the sentence going in does not call this again.
  new MutationObserver(() => placeUnderCounters(panel.element)).observe(panel.element, { childList: true });
  wrap.append(intro, panel.element);
  return wrap;
}

const app = document.getElementById('app');
if (!app) throw new Error('metrics: #app not found');
pageView('page_metrics');
mountShell(app, content());
registerServiceWorker();
log.info('shell mounted', 'metrics');
