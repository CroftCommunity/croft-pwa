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
    active_day: { type: 'region', expires: '2027-12-31', disclosure: 'That the site was used on a day, with one of six broad regions (such as Europe) taken from this device\'s time zone' },
    nav_home__to__guide: { type: 'move', expires: '2027-12-31', disclosure: 'That someone went from the home screen to the guide' },
    nav_home__to__standards: { type: 'move', expires: '2027-12-31', disclosure: 'That someone went from the home screen to the standards index' },
  },
} as const satisfies TallyRegistry;
