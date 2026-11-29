// What croft-pwa counts: its registry in the tally contract's shape (docs/TALLY-CONTRACT.md § 3).
// Written `as const`, so recording a name that is not declared here is a compile error. Every
// counter carries the plain-language line shown on the Metrics page and the day it stops.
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
  },
} as const satisfies TallyRegistry;
