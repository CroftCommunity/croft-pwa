import { mountChapter } from './chapter';
import { CHASSIS } from './standards-content';
import { pageView } from '../tally-app';

pageView('page_chassis');
mountChapter('chassis', {
  title: 'Chassis',
  lede: 'The frame every Croft PWA is built on: pages, one build, and a service worker.',
}, CHASSIS);
