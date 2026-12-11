import { readFileSync } from 'node:fs';

export type Provider = 'google' | 'microsoft' | 'apple';

export interface DeployConfig {
  region: string;
  timeZone: string;
  socialProviders: Provider[];
  googleClientId?: string;
  microsoftClientId?: string;
  microsoftTenantId?: string;
  appleServicesId?: string;
  appleTeamId?: string;
  appleKeyId?: string;
  providerSecretName: string;
  cognitoDomainPrefix: string;
  emailDomain: string;
  emailFrom: string;
  /** Optional Route 53 zone in the deploy account; the stack then creates every DNS record. */
  hostedZoneId?: string;
  hostedZoneName?: string;
  /** Optional own domain for the site, inside the hosted zone. */
  siteDomain?: string;
  /** Shown on the privacy and terms pages. */
  organisationName?: string;
  /** Name the emails and invites come from; defaults to organisationName. */
  emailFromName?: string;
}

const fail = (m: string): never => { throw new Error(`config/deploy.json: ${m}`); };

/** Checks values that would otherwise only fail at run time: the region and the time zone. */
export function checkBasics(c: DeployConfig) {
  if (!/^[a-z]{2}(-gov)?-[a-z]+-\d$/.test(c.region ?? '')) fail(`"${c.region}" is not an AWS region name, like eu-west-2`);
  try { new Intl.DateTimeFormat('en', { timeZone: c.timeZone }); }
  catch { fail(`"${c.timeZone}" is not a time zone name, like Europe/London`); }
  if (!c.timeZone?.includes('/') && c.timeZone !== 'UTC') fail(`"${c.timeZone}" is not a time zone name, like Europe/London`);
}

/** Checks the optional DNS settings fit together. */
export function checkDns(c: DeployConfig) {
  if (!!c.hostedZoneId !== !!c.hostedZoneName) fail('hostedZoneId and hostedZoneName go together');
  if (c.siteDomain && !c.hostedZoneName) fail('siteDomain needs hostedZoneId and hostedZoneName');
  const zone = c.hostedZoneName;
  if (zone && c.emailDomain !== zone) fail('with a hosted zone, emailDomain must be the zone name');
  if (zone && c.siteDomain && c.siteDomain !== zone && !c.siteDomain.endsWith(`.${zone}`)) fail('siteDomain must be inside the hosted zone');
}

export const loadConfig = (path = new URL('../../config/deploy.json', import.meta.url)): DeployConfig =>
  JSON.parse(readFileSync(path, 'utf8'));
