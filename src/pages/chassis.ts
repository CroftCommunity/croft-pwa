import { mountChapter } from './chapter';
import { CHASSIS } from './standards-content';
import { tally } from '../tally-app';

tally.record('page_chassis');
mountChapter('chassis', {
  title: 'Chassis',
  lede: 'The frame every Croft PWA is built on: pages, one build, and a service worker.',
}, CHASSIS);
