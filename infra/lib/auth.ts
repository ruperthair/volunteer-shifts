import { SecretValue } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';
import type { DeployConfig, Provider } from './config.ts';

/** Cognito names of the identity providers, as the web app passes them to `/oauth2/authorize`. */
export const IDP_NAMES: Record<Provider, string> = { google: 'Google', microsoft: 'Microsoft', apple: 'SignInWithApple' };

// The personal-accounts ("consumers") tenant. Cognito cannot validate the multi-tenant `common` issuer.
const MS_CONSUMERS = '9188040d-6c67-4c5b-b112-36a304b66dad';

export class Auth extends Construct {
  readonly userPool: cognito.UserPool;
  readonly client: cognito.UserPoolClient;
  readonly domainUrl: string;

  constructor(scope: Construct, id: string, config: DeployConfig, siteUrls: string[]) {
    super(scope, id);
    const required = (key: keyof DeployConfig, p: Provider) => {
      const v = config[key];
      if (typeof v !== 'string' || !v) throw new Error(`config/deploy.json: "${key}" is needed for ${p}`);
      return v;
    };
    const secret = (p: Provider) => SecretValue.secretsManager(config.providerSecretName, { jsonField: p });

    this.userPool = new cognito.UserPool(this, 'Pool', {
      selfSignUpEnabled: false,
      standardAttributes: { fullname: { mutable: true }, email: { mutable: true } },
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
    });
    new cognito.CfnUserPoolGroup(this, 'Organisers', { userPoolId: this.userPool.userPoolId, groupName: 'organisers' });

    const providers = [...new Set(config.socialProviders)];
    if (!providers.length) throw new Error('config/deploy.json: socialProviders must list at least one provider');
    const idps = providers.map((p) => {
      const userPool = this.userPool;
      switch (p) {
        case 'google':
          return new cognito.UserPoolIdentityProviderGoogle(this, 'Google', {
            userPool, clientId: required('googleClientId', p), clientSecretValue: secret(p),
            scopes: ['openid', 'email', 'profile'],
            attributeMapping: {
              email: cognito.ProviderAttribute.GOOGLE_EMAIL,
              emailVerified: cognito.ProviderAttribute.GOOGLE_EMAIL_VERIFIED,
              fullname: cognito.ProviderAttribute.GOOGLE_NAME,
            },
          });
        case 'microsoft':
          return new cognito.UserPoolIdentityProviderOidc(this, 'Microsoft', {
            userPool, name: IDP_NAMES.microsoft, clientId: required('microsoftClientId', p),
            clientSecret: secret(p).unsafeUnwrap(), // a dynamic reference: the value never enters the template
            issuerUrl: `https://login.microsoftonline.com/${config.microsoftTenantId || MS_CONSUMERS}/v2.0`,
            scopes: ['openid', 'email', 'profile'],
            attributeMapping: {
              email: cognito.ProviderAttribute.other('email'),
              emailVerified: cognito.ProviderAttribute.other('email_verified'),
              fullname: cognito.ProviderAttribute.other('name'),
            },
          });
        case 'apple':
          return new cognito.UserPoolIdentityProviderApple(this, 'Apple', {
            userPool, clientId: required('appleServicesId', p), teamId: required('appleTeamId', p),
            keyId: required('appleKeyId', p), privateKeyValue: secret(p), scopes: ['name', 'email'],
            attributeMapping: {
              email: cognito.ProviderAttribute.APPLE_EMAIL,
              emailVerified: cognito.ProviderAttribute.APPLE_EMAIL_VERIFIED,
              fullname: cognito.ProviderAttribute.APPLE_NAME,
            },
          });
        default:
          throw new Error(`config/deploy.json: unknown provider "${p}"`);
      }
    });

    this.client = this.userPool.addClient('Web', {
      generateSecret: false,
      supportedIdentityProviders: providers.map((p) => cognito.UserPoolClientIdentityProvider.custom(IDP_NAMES[p])),
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: siteUrls.map((u) => `${u}/`),
        logoutUrls: siteUrls.map((u) => `${u}/`),
      },
    });
    idps.forEach((idp) => this.client.node.addDependency(idp));

    const domain = this.userPool.addDomain('Domain', {
      cognitoDomain: { domainPrefix: config.cognitoDomainPrefix },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });
    new cognito.CfnManagedLoginBranding(this, 'Branding', {
      userPoolId: this.userPool.userPoolId,
      clientId: this.client.userPoolClientId,
      useCognitoProvidedValues: true,
    });
    this.domainUrl = domain.baseUrl();
  }
}
