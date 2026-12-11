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
}

/** Checks the optional DNS settings fit together. */
export function checkDns(c: DeployConfig) {
  const fail = (m: string) => { throw new Error(`config/deploy.json: ${m}`); };
  if (!!c.hostedZoneId !== !!c.hostedZoneName) fail('hostedZoneId and hostedZoneName go together');
  if (c.siteDomain && !c.hostedZoneName) fail('siteDomain needs hostedZoneId and hostedZoneName');
  const zone = c.hostedZoneName;
  if (zone && c.emailDomain !== zone) fail('with a hosted zone, emailDomain must be the zone name');
  if (zone && c.siteDomain && c.siteDomain !== zone && !c.siteDomain.endsWith(`.${zone}`)) fail('siteDomain must be inside the hosted zone');
}

export const loadConfig = (path = new URL('../../config/deploy.json', import.meta.url)): DeployConfig =>
  JSON.parse(readFileSync(path, 'utf8'));
