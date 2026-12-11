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
}

export const loadConfig = (path = new URL('../../config/deploy.json', import.meta.url)): DeployConfig =>
  JSON.parse(readFileSync(path, 'utf8'));
