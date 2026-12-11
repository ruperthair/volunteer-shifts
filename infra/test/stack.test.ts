import { Match, Template } from 'aws-cdk-lib/assertions';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig, type DeployConfig } from '../lib/config.ts';
import { buildApp } from '../lib/app.ts';

const base: DeployConfig = {
  ...loadConfig(),
  googleClientId: 'g', microsoftClientId: 'm', appleServicesId: 'a', appleTeamId: 't', appleKeyId: 'k',
};
const stacks = (over: Partial<DeployConfig> = {}) => buildApp({ ...base, ...over });
const synth = (over: Partial<DeployConfig> = {}) => Template.fromStack(stacks(over).main);

const idpNames = (t: Template) =>
  Object.values(t.findResources('AWS::Cognito::UserPoolIdentityProvider')).map((r: any) => r.Properties.ProviderName).sort();

test('only the configured providers are created', () => {
  const t = synth({ socialProviders: ['google', 'microsoft'] });
  assert.deepEqual(idpNames(t), ['Google', 'Microsoft']);
  t.hasResourceProperties('AWS::Cognito::UserPoolClient', { SupportedIdentityProviders: ['Google', 'Microsoft'] });
  t.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
    ProviderName: 'Microsoft',
    ProviderDetails: Match.objectLike({ oidc_issuer: 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0' }),
  });
  assert.deepEqual(idpNames(synth({ socialProviders: ['apple'] })), ['SignInWithApple']);
  assert.deepEqual(idpNames(synth({ socialProviders: ['google', 'microsoft', 'apple'] })), ['Google', 'Microsoft', 'SignInWithApple']);
});

test('provider secrets are dynamic references, never literals', () => {
  const json = JSON.stringify(synth({ socialProviders: ['google', 'microsoft', 'apple'] }).toJSON());
  assert.equal(json.match(/resolve:secretsmanager:volunteer-shifts\/providers:SecretString:(google|microsoft|apple)/g)?.length, 3);
});

test('a missing client id is a synth error', () => {
  assert.throws(() => synth({ socialProviders: ['google'], googleClientId: '' }), /googleClientId/);
});

test('organisers group, managed login domain and Node 26 Lambda', () => {
  const t = synth();
  t.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'organisers' });
  t.hasResourceProperties('AWS::Cognito::UserPoolDomain', { ManagedLoginVersion: 2 });
  t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs26.x', Environment: { Variables: Match.objectLike({ TIME_ZONE: 'Europe/London' }) } });
});

test('Free plan eligibility: managed policies on /api/*, OAC, web ACL attached', () => {
  const t = synth();
  t.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({
      CacheBehaviors: [Match.objectLike({
        PathPattern: '/api/*',
        CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad', // CachingDisabled
        OriginRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac', // AllViewerExceptHostHeader
      })],
    }),
  });
  t.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
  t.resourceCountIs('AWS::CloudFront::CachePolicy', 0);
  t.resourceCountIs('AWS::CloudFront::OriginRequestPolicy', 0);
  t.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({ WebACLId: Match.anyValue() }) });
});

test('regions: app in London; web ACL and Free plan in us-east-1, linked without a cycle', () => {
  const { app, edge, main, plan } = stacks();
  assert.deepEqual([edge.region, main.region, plan.region], ['us-east-1', 'eu-west-2', 'us-east-1']);
  app.synth(); // throws on a dependency cycle
  const p = Template.fromStack(plan);
  p.hasResourceProperties('AWS::PricingPlanManager::Subscription', { PlanFamily: 'CloudFront', PlanTier: 'FREE' });
  const [sub] = Object.values(p.findResources('AWS::PricingPlanManager::Subscription')) as any[];
  assert.equal(sub.Properties.ResourceArns.length, 2); // the distribution and the web ACL
  Template.fromStack(main).resourceCountIs('AWS::WAFv2::WebACL', 0);
  Template.fromStack(main).resourceCountIs('AWS::PricingPlanManager::Subscription', 0);
});

test('mailer: Node 26, stream filtered to sign-ups and shifts, may send from the SES domain', () => {
  const t = synth();
  t.hasResourceProperties('AWS::SES::EmailIdentity', { EmailIdentity: base.emailDomain });
  t.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    FilterCriteria: { Filters: [
      { Pattern: JSON.stringify({ dynamodb: { Keys: { sk: { S: [{ prefix: 'SIGNUP#' }] } } } }) },
      { Pattern: JSON.stringify({ dynamodb: { Keys: { sk: { S: ['SHIFT'] } } } }) },
    ] },
  });
  t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs26.x', Environment: { Variables: Match.objectLike({ EMAIL_FROM: base.emailFrom }) } });
  t.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: ['ses:SendEmail', 'ses:SendRawEmail'] })]) },
  });
});

test('WAF rate rule on /api/join, at most 5 rules, no rule groups; API stage throttled', () => {
  const { edge, main } = stacks();
  const t = Template.fromStack(main);
  const [acl] = Object.values(Template.fromStack(edge).findResources('AWS::WAFv2::WebACL')) as any[];
  assert.equal(acl.Properties.Scope, 'CLOUDFRONT');
  assert.ok(acl.Properties.Rules.length <= 5);
  assert.ok(!JSON.stringify(acl).includes('RuleGroup'));
  const rate = acl.Properties.Rules[0].Statement.RateBasedStatement;
  assert.equal(rate.ScopeDownStatement.ByteMatchStatement.SearchString, '/api/join');
  assert.deepEqual(acl.Properties.Rules[0].Action, { Block: {} });
  t.hasResourceProperties('AWS::ApiGatewayV2::Stage', { DefaultRouteSettings: { ThrottlingRateLimit: 50, ThrottlingBurstLimit: 100 } });
});
