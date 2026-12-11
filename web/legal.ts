import { readFileSync } from 'node:fs';

const REGIONS: Record<string, string> = {
  'eu-west-2': 'London (UK)', 'eu-west-1': 'Ireland', 'eu-central-1': 'Frankfurt (Germany)',
  'us-east-1': 'North Virginia (US)', 'us-west-2': 'Oregon (US)', 'ap-southeast-2': 'Sydney (Australia)',
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Fills a page template from config/deploy.json, refusing to leave any placeholder or empty value. */
export function fill(template: string, config: Record<string, unknown>) {
  for (const k of ['organisationName', 'contactEmail', 'region'])
    if (typeof config[k] !== 'string' || !config[k].trim()) throw new Error(`config/deploy.json: "${k}" is needed for the privacy and terms pages`);
  const region = config.region as string;
  const values: Record<string, string> = {
    organisationName: config.organisationName as string,
    contactEmail: config.contactEmail as string,
    regionName: REGIONS[region] ?? `AWS region ${region}`,
  };
  const out = template.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in values ? escape(values[k]) : m));
  const left = out.match(/\{\{\w+\}\}/);
  if (left) throw new Error(`Unknown placeholder ${left[0]}`);
  return out;
}

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

/** The two static pages, ready to serve. */
export const legalPages = (config = JSON.parse(read('../config/deploy.json'))) => ({
  'privacy.html': fill(read('legal/privacy.html'), config),
  'terms.html': fill(read('legal/terms.html'), config),
});
