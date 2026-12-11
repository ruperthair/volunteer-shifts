import { Match, Template } from 'aws-cdk-lib/assertions';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeployConfig } from '../lib/config.ts';
import { buildApp } from '../lib/app.ts';

// Example values only, so tests never depend on (or print) an installer's own config/deploy.json.
const base: DeployConfig = {
  region: 'eu-west-2', timeZone: 'Europe/London', socialProviders: ['google', 'microsoft'],
  providerSecretName: 'volunteer-shifts/providers', cognitoDomainPrefix: 'shifts-test',
  emailDomain: 'example.org', emailFrom: 'shifts@example.org', googleClientId: 'g', microsoftClientId: 'm', appleServicesId: 'a', appleTeamId: 't', appleKeyId: 'k',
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
  t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs26.x', Environment: { Variables: Match.objectLike({ EMAIL_FROM: base.emailFrom, EMAIL_FROM_NAME: '' }) } });
  // Any identity in the account (the SES sandbox checks the recipient's too), but only from the app's address.
  t.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
      Action: ['ses:SendEmail', 'ses:SendRawEmail'],
      Resource: { 'Fn::Join': ['', Match.arrayWith([Match.stringLikeRegexp(':identity/\\*$')])] },
      Condition: { StringEquals: { 'ses:FromAddress': base.emailFrom } },
    })]) },
  });
});

test('WAF per-IP rate rule, at most 5 rules, no rule groups; API stage throttled', () => {
  const { edge, main } = stacks();
  const t = Template.fromStack(main);
  const [acl] = Object.values(Template.fromStack(edge).findResources('AWS::WAFv2::WebACL')) as any[];
  assert.equal(acl.Properties.Scope, 'CLOUDFRONT');
  assert.ok(acl.Properties.Rules.length <= 5);
  assert.ok(!JSON.stringify(acl).includes('RuleGroup'));
  const rate = acl.Properties.Rules[0].Statement.RateBasedStatement;
  assert.deepEqual(rate, { Limit: 2000, EvaluationWindowSec: 300, AggregateKeyType: 'IP' }); // no scope-down: the Free plan refuses path matching
  assert.deepEqual(acl.Properties.Rules[0].Action, { Block: {} });
  t.hasResourceProperties('AWS::ApiGatewayV2::Stage', { DefaultRouteSettings: { ThrottlingRateLimit: 50, ThrottlingBurstLimit: 100 } });
});

const zoned = { hostedZoneId: 'Z0EXAMPLE', hostedZoneName: 'example.org', siteDomain: 'shifts.example.org' };

test('with a hosted zone: certificate, alias records, DKIM and MAIL FROM records, zone on the plan', () => {
  const { edge, main, plan } = stacks(zoned);
  Template.fromStack(edge).hasResourceProperties('AWS::CertificateManager::Certificate', {
    DomainName: 'shifts.example.org',
    DomainValidationOptions: [{ DomainName: 'shifts.example.org', HostedZoneId: 'Z0EXAMPLE' }],
  });
  const t = Template.fromStack(main);
  t.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({ Aliases: ['shifts.example.org'] }) });
  for (const type of ['A', 'AAAA']) t.hasResourceProperties('AWS::Route53::RecordSet', { Name: 'shifts.example.org.', Type: type, HostedZoneId: 'Z0EXAMPLE' });
  assert.equal(Object.values(t.findResources('AWS::Route53::RecordSet', { Properties: { Type: 'CNAME' } })).length, 6); // DKIM for the mail domain and the reply domain
  t.hasResourceProperties('AWS::Route53::RecordSet', { Name: 'bounce.example.org.', Type: 'MX' });
  t.hasResourceProperties('AWS::Route53::RecordSet', { Name: 'bounce.example.org.', Type: 'TXT', ResourceRecords: ['"v=spf1 include:amazonses.com ~all"'] });
  t.hasResourceProperties('AWS::SES::EmailIdentity', { MailFromAttributes: { MailFromDomain: 'bounce.example.org' } });
  t.hasResourceProperties('AWS::Cognito::UserPoolClient', { CallbackURLs: Match.arrayWith(['https://shifts.example.org/']) });
  assert.deepEqual(Object.keys(t.toJSON().Outputs).filter((k) => k.startsWith('Dkim')), []);
  const [sub] = Object.values(Template.fromStack(plan).findResources('AWS::PricingPlanManager::Subscription')) as any[];
  assert.equal(sub.Properties.ResourceArns.length, 3);
  assert.match(JSON.stringify(sub.Properties.ResourceArns[2]), /route53:::hostedzone\/Z0EXAMPLE/);
});

test('without a zone: no DNS records or certificate, DKIM records are outputs', () => {
  const { edge, main } = stacks();
  Template.fromStack(edge).resourceCountIs('AWS::CertificateManager::Certificate', 0);
  const t = Template.fromStack(main);
  t.resourceCountIs('AWS::Route53::RecordSet', 0);
  assert.equal(Object.keys(t.toJSON().Outputs).filter((k) => k.startsWith('Dkim')).length, 3);
});

test('DNS settings must fit together', () => {
  assert.throws(() => stacks({ siteDomain: 'shifts.example.org' }), /siteDomain needs/);
  assert.throws(() => stacks({ ...zoned, siteDomain: 'shifts.example.com' }), /inside the hosted zone/);
  assert.throws(() => stacks({ ...zoned, emailDomain: 'mail.example.org' }), /emailDomain must be the zone name/);
});

test('Lambda logs are kept for one month, as the privacy policy says', () => {
  const t = synth();
  const groups = Object.values(t.findResources('AWS::Logs::LogGroup')) as any[];
  assert.ok(groups.length >= 2);
  assert.ok(groups.every((g) => g.Properties.RetentionInDays === 30));
});

test('mailer: failed records go to a queue, partial batch failures, narrow table access; table has PITR', () => {
  const t = synth();
  t.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    FunctionResponseTypes: ['ReportBatchItemFailures'],
    MaximumRetryAttempts: 5,
    DestinationConfig: { OnFailure: { Destination: Match.anyValue() } },
  });
  t.hasResourceProperties('AWS::SQS::Queue', { MessageRetentionPeriod: 14 * 86400 });
  t.hasResourceProperties('AWS::DynamoDB::Table', { PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true } });
  const policies = Object.entries(t.findResources('AWS::IAM::Policy')).filter(([k]) => k.startsWith('Mailer'));
  const actions = JSON.stringify(policies.map(([, p]: any) => p.Properties.PolicyDocument.Statement.map((x: any) => x.Action)));
  for (const a of ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem']) assert.ok(actions.includes(a), a);
  for (const a of ['dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:BatchWriteItem', 'dynamodb:Scan']) assert.ok(!actions.includes(a), a);
});

test('both behaviours send the AWS-managed security headers', () => {
  const dist = synth().findResources('AWS::CloudFront::Distribution');
  const cfg: any = Object.values(dist)[0];
  const behaviours = [cfg.Properties.DistributionConfig.DefaultCacheBehavior, ...cfg.Properties.DistributionConfig.CacheBehaviors];
  for (const b of behaviours) assert.equal(b.ResponseHeadersPolicyId, '67f7725c-6f97-4210-82d7-5512b31e9d03'); // Managed-SecurityHeadersPolicy
});

test('a bad region or time zone fails at synth, not at run time', () => {
  for (const bad of [{ region: 'london' }, { timeZone: 'Europe/Lundon' }, { timeZone: 'GMT+1' }])
    assert.throws(() => buildApp({ ...base, ...bad }), /not an? (AWS region|time zone)/);
  assert.doesNotThrow(() => buildApp({ ...base, timeZone: 'UTC' }));
});

test('the API may list the user pool for the people list, and nothing broader', () => {
  const policies = Object.values(synth().findResources('AWS::IAM::Policy')) as any[];
  const cognito = policies.flatMap((p) => p.Properties.PolicyDocument.Statement).filter((s: any) => JSON.stringify(s.Action).includes('cognito-idp'));
  assert.equal(cognito.length, 1);
  assert.deepEqual([cognito[0].Action].flat().sort(), ['cognito-idp:AdminDeleteUser', 'cognito-idp:ListUsers', 'cognito-idp:ListUsersInGroup']);
  assert.ok(!JSON.stringify(cognito[0].Resource).includes('"*"'));
});

test('with a site domain, emails and invites come from an address there that SES accepts and discards', () => {
  const t = synth({ ...zoned, organisationName: 'Example Food Bank' });
  t.hasResourceProperties('AWS::Route53::RecordSet', {
    Type: 'MX', Name: 'shifts.example.org.', ResourceRecords: ['10 inbound-smtp.eu-west-2.amazonaws.com'],
  });
  t.hasResourceProperties('AWS::SES::EmailIdentity', { EmailIdentity: 'shifts.example.org' });
  assert.equal(Object.values(t.findResources('AWS::Route53::RecordSet')).filter((r: any) => r.Properties.Type === 'CNAME').length, 6); // DKIM: 3 per identity
  // The reply domain's DKIM names come from SES at deploy time; the zone name must not be appended to them again.
  const replyDkim = Object.entries(t.findResources('AWS::Route53::RecordSet')).filter(([k]) => k.startsWith('ReplyDkim')).map(([, r]: any) => r.Properties.Name);
  assert.equal(replyDkim.length, 3);
  for (const n of replyDkim) assert.deepEqual(n['Fn::Join'][1].at(-1), '.', JSON.stringify(n));
  t.hasResourceProperties('AWS::SES::ReceiptRule', {
    Rule: { Recipients: ['shifts.example.org'], ScanEnabled: false, Enabled: true, Actions: [{ StopAction: { Scope: 'RuleSet' } }] },
  });
  const [cr]: any[] = Object.values(t.findResources('Custom::AWS'));
  assert.match(JSON.stringify(cr.Properties.Create), /setActiveReceiptRuleSet.*RuleSetName/);
  assert.equal(JSON.parse(cr.Properties.Delete).parameters?.RuleSetName, undefined); // deactivates on delete
  t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({
    EMAIL_FROM: 'no-reply@shifts.example.org', EMAIL_FROM_NAME: 'Example Food Bank',
  }) } });
  t.hasResourceProperties('AWS::SES::EmailIdentity', { EmailIdentity: 'shifts.example.org', MailFromAttributes: { MailFromDomain: 'bounce.shifts.example.org' } });
  t.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'MX', Name: 'bounce.shifts.example.org.', ResourceRecords: ['10 feedback-smtp.eu-west-2.amazonses.com'] });
  t.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'TXT', Name: 'bounce.shifts.example.org.', ResourceRecords: ['"v=spf1 include:amazonses.com ~all"'] });
  // The mailer may send only from that address.
  t.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Condition: { StringEquals: { 'ses:FromAddress': 'no-reply@shifts.example.org' } } })]) } });
  synth({ ...zoned, organisationName: 'Example Food Bank', emailFromName: 'Shifts desk' })
    .hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ EMAIL_FROM_NAME: 'Shifts desk' }) } });
});

test('without a site domain, emails come from emailFrom and nothing receives mail', () => {
  const t = synth();
  t.resourceCountIs('AWS::SES::ReceiptRuleSet', 0);
  t.resourceCountIs('Custom::AWS', 0);
  t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ EMAIL_FROM: base.emailFrom, EMAIL_FROM_NAME: '' }) } });
});

test('a site at the zone apex leaves the domain mail alone and sends from emailFrom', () => {
  const t = synth({ ...zoned, siteDomain: 'example.org' });
  t.resourceCountIs('AWS::SES::ReceiptRuleSet', 0);
  t.resourceCountIs('Custom::AWS', 0);
  const mx = Object.values(t.findResources('AWS::Route53::RecordSet', { Properties: { Type: 'MX' } })).map((r: any) => r.Properties.Name);
  assert.ok(!mx.includes('example.org.'), JSON.stringify(mx));
  t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ EMAIL_FROM: base.emailFrom }) } });
});
