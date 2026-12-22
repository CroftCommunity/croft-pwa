// What croft-pwa counts: its registry in the tally contract's shape (docs/TALLY-CONTRACT.md § 3).
// Written `as const`, so recording a name that is not declared here is a compile error. Every
// counter carries the plain-language line shown on the Metrics page and the day it stops.
// A NEW NAME HERE goes to the receiver's copy first (croft-stack tally/deploy/registries/),
// converged before this site deploys: the receiver drops a name it does not know.
import type { TallyRegistry } from 'croft-pwa/tally';

export const REGISTRY = {
  v: 1,
  app: 'croft-pwa',
  origins: ['https://croftcommunity.github.io'],
  grain: 'day',
  metrics: {
    page_home: { type: 'page', expires: '2027-12-31', disclosure: 'That the home screen was opened' },
    page_guide: { type: 'page', expires: '2027-12-31', disclosure: 'That the guide was opened' },
    page_standards: { type: 'page', expires: '2027-12-31', disclosure: 'That the standards index was opened' },
    page_chassis: { type: 'page', expires: '2027-12-31', disclosure: 'That the chassis chapter was opened' },
    page_brand: { type: 'page', expires: '2027-12-31', disclosure: 'That the brand chapter was opened' },
    page_pwa: { type: 'page', expires: '2027-12-31', disclosure: 'That the PWA-mechanics chapter was opened' },
    page_agent_method: { type: 'page', expires: '2027-12-31', disclosure: 'That the agent-method chapter was opened' },
    page_settings: { type: 'page', expires: '2027-12-31', disclosure: 'That the settings screen was opened' },
    page_metrics: { type: 'page', expires: '2027-12-31', disclosure: 'That the metrics screen was opened' },
    page_atproto: { type: 'page', expires: '2027-12-31', disclosure: 'That the atproto (PDA) page was opened' },
    page_rings: { type: 'page', expires: '2027-12-31', disclosure: 'That the Rings page was opened' },
    page_content_fetch: { type: 'page', expires: '2027-12-31', disclosure: 'That the content-fetch chapter was opened' },
    page_reader: { type: 'page', expires: '2027-12-31', disclosure: 'That the atmosphere reader was opened' },
    feature_theme_toggle: { type: 'feature', expires: '2027-12-31', disclosure: 'That the light/dark theme was switched' },
    time_load: { type: 'timing', expires: '2027-12-31', disclosure: 'How long a page took to finish loading, as one of seven broad ranges' },
    time_fcp: { type: 'timing', expires: '2027-12-31', disclosure: 'How long until something first appeared on a page, as one of seven broad ranges' },
    time_lcp: { type: 'timing', expires: '2027-12-31', disclosure: 'How long until the largest part of a page appeared, as one of seven broad ranges' },
    nav_home__to__guide: { type: 'move', expires: '2027-12-31', disclosure: 'That someone went from the home screen to the guide' },
    nav_home__to__standards: { type: 'move', expires: '2027-12-31', disclosure: 'That someone went from the home screen to the standards index' },
    // The once-a-day kinds (contract § 2), last: the Metrics page puts its sentence about
    // them directly under the list. Their lines are the owner's words (plan
    // 2026-12-21-plan-tally-places-and-agents.md), without the final full stop, which the
    // panel adds to every line. `active_day` (six regions) was declared here until
    // 2026-12-22; the receiver's copy keeps it for counts devices still hold.
    active_place: { type: 'place', expires: '2027-12-31', disclosure: 'That the app was used on a given day, and in which of seventeen parts of the world, taken from this device\'s time zone setting (never from its address)' },
    active_browser: { type: 'browser', expires: '2027-12-31', disclosure: 'That the app was used on a given day, and in which kind of browser (Chrome, Safari, Firefox, Edge or another), with no version' },
    active_engine: { type: 'engine', expires: '2027-12-31', disclosure: 'That the app was used on a given day, and on which browser engine (Chromium, WebKit, Gecko or another), with no version' },
    active_system: { type: 'system', expires: '2027-12-31', disclosure: 'That the app was used on a given day, and on which kind of system (Android, iOS, Windows, macOS, Linux or another), with no version' },
    active_device: { type: 'device', expires: '2027-12-31', disclosure: 'That the app was used on a given day, and whether on a phone, a tablet or a desktop' },
  },
} as const satisfies TallyRegistry;
