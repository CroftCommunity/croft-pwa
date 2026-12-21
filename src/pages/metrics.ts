// Metrics page: the library's panel (`renderPanel` from croft-pwa/tally), mounted. Everything
// usage counting holds is shown in full by it; this page adds the title, this site's look,
// and where this build's reports go.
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
  wrap.append(intro, panel.element);
  return wrap;
}

const app = document.getElementById('app');
if (!app) throw new Error('metrics: #app not found');
pageView('page_metrics');
mountShell(app, content());
registerServiceWorker();
log.info('shell mounted', 'metrics');
