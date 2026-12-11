import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnStage, HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cf from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import { AttributeType, BillingMode, ProjectionType, StreamViewType, Table } from 'aws-cdk-lib/aws-dynamodb';
import { FilterCriteria, FilterRule, Runtime, StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource, SqsDlq } from 'aws-cdk-lib/aws-lambda-event-sources';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { AaaaRecord, ARecord, CnameRecord, type IHostedZone, MxRecord, PublicHostedZone, RecordTarget, TxtRecord } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { EmailIdentity, Identity, ReceiptRuleSet } from 'aws-cdk-lib/aws-ses';
import { Stop } from 'aws-cdk-lib/aws-ses-actions';
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId } from 'aws-cdk-lib/custom-resources';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import { fileURLToPath } from 'node:url';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';
import { Auth } from './auth.ts';
import type { DeployConfig } from './config.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** The app itself, in the configured region. */
export class ShiftsStack extends Stack {
  readonly distributionArn: string;

  constructor(scope: Construct, id: string, config: DeployConfig, webAclArn: string, certificateArn?: string, props?: StackProps) {
    super(scope, id, props);
    const zone = config.hostedZoneId
      ? PublicHostedZone.fromPublicHostedZoneAttributes(this, 'Zone', { hostedZoneId: config.hostedZoneId, zoneName: config.hostedZoneName! })
      : undefined;

    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      stream: StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: RemovalPolicy.RETAIN,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });
    table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: AttributeType.STRING },
      projectionType: ProjectionType.ALL,
    });

    const fn = new NodejsFunction(this, 'Api', {
      entry: `${root}api/src/handler.ts`,
      logGroup: new LogGroup(this, 'ApiLogs', { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      runtime: Runtime.NODEJS_26_X,
      memorySize: 512,
      timeout: Duration.seconds(10),
      environment: { TABLE_NAME: table.tableName, TIME_ZONE: config.timeZone },
    });
    table.grantReadWriteData(fn);

    const api = new HttpApi(this, 'HttpApi', {
      defaultIntegration: new HttpLambdaIntegration('ApiIntegration', fn),
    });

    (api.defaultStage!.node.defaultChild as CfnStage).defaultRouteSettings = { throttlingRateLimit: 50, throttlingBurstLimit: 100 };

    const bucket = new Bucket(this, 'Site', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const distribution = new cf.Distribution(this, 'Cdn', {
      defaultRootObject: 'index.html',
      ...(config.siteDomain && certificateArn && {
        domainNames: [config.siteDomain],
        certificate: Certificate.fromCertificateArn(this, 'Cert', certificateArn),
      }),
      webAclId: webAclArn,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cf.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cf.ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new HttpOrigin(Fn.select(2, Fn.split('/', api.apiEndpoint))),
          viewerProtocolPolicy: cf.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cf.AllowedMethods.ALLOW_ALL,
          cachePolicy: cf.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: cf.ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    });

    if (zone && config.siteDomain) {
      const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
      new ARecord(this, 'SiteA', { zone, recordName: config.siteDomain, target });
      new AaaaRecord(this, 'SiteAaaa', { zone, recordName: config.siteDomain, target });
    }
    const cloudfrontUrl = `https://${distribution.distributionDomainName}`;
    const siteUrl = config.siteDomain ? `https://${config.siteDomain}` : cloudfrontUrl;
    const auth = new Auth(this, 'Auth', config, [...new Set([siteUrl, cloudfrontUrl])]);
    fn.addEnvironment('USER_POOL_ID', auth.userPool.userPoolId);
    fn.addEnvironment('CLIENT_ID', auth.client.userPoolClientId);
    fn.addEnvironment('COGNITO_DOMAIN', auth.domainUrl);
    fn.addEnvironment('PROVIDERS', [...new Set(config.socialProviders)].join(','));
    auth.userPool.grant(fn, 'cognito-idp:AdminDeleteUser', 'cognito-idp:ListUsers', 'cognito-idp:ListUsersInGroup');


    new BucketDeployment(this, 'DeploySite', {
      sources: [Source.asset(`${root}web/dist`)],
      destinationBucket: bucket,
      distribution,
    });

    // Calendar invites: SES sends what the mailer builds from the table's stream.
    if (!config.emailFrom.endsWith(`@${config.emailDomain}`)) throw new Error('config/deploy.json: emailFrom must be an address at emailDomain');
    // With a hosted zone, SES's construct writes the DKIM CNAMEs and the MAIL FROM MX and SPF records itself.
    const identity = new EmailIdentity(this, 'MailDomain', zone
      ? { identity: Identity.publicHostedZone(zone), mailFromDomain: `bounce.${config.emailDomain}` }
      : { identity: Identity.domain(config.emailDomain) });
    // With a site domain below the zone apex, emails come from an address there that discards replies; otherwise from
    // emailFrom. At the apex, an MX record and catch-all rule would clash with, or swallow, the domain's own mail.
    const replyDomain = zone && config.siteDomain && config.siteDomain !== config.hostedZoneName ? config.siteDomain : undefined;
    const sender = zone && replyDomain ? this.discardReplies(zone, replyDomain) : config.emailFrom;
    const senderName = config.emailFromName ?? config.organisationName ?? '';
    const mailer = new NodejsFunction(this, 'Mailer', {
      entry: `${root}api/src/mailer-handler.ts`,
      logGroup: new LogGroup(this, 'MailerLogs', { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      runtime: Runtime.NODEJS_26_X,
      timeout: Duration.minutes(5), // a shift edit fans out to all its sign-ups in one record
      environment: {
        TABLE_NAME: table.tableName, TIME_ZONE: config.timeZone, EMAIL_FROM: sender, EMAIL_FROM_NAME: senderName,
      },
    });
    // Reads shifts and sign-ups, and bumps sign-ups on fan-out; nothing else.
    table.grant(mailer, 'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem');
    const failedMail = new Queue(this, 'FailedMail', { retentionPeriod: Duration.days(14), enforceSSL: true });
    // In the SES sandbox, sending also needs permission on the recipient's verified identity, so allow any identity
    // in this account, but only from the app's own address.
    mailer.addToRolePolicy(new PolicyStatement({
      actions: ['ses:SendEmail', 'ses:SendRawEmail'],
      resources: [this.formatArn({ service: 'ses', resource: 'identity', resourceName: '*' })],
      conditions: { StringEquals: { 'ses:FromAddress': sender } },
    }));
    mailer.addEventSource(new DynamoEventSource(table, {
      startingPosition: StartingPosition.LATEST,
      batchSize: 10,
      retryAttempts: 5,
      reportBatchItemFailures: true,
      onFailure: new SqsDlq(failedMail), // records that still fail are kept for 14 days, not dropped
      filters: [
        FilterCriteria.filter({ dynamodb: { Keys: { sk: { S: FilterRule.beginsWith('SIGNUP#') } } } }),
        FilterCriteria.filter({ dynamodb: { Keys: { sk: { S: FilterRule.isEqual('SHIFT') } } } }),
      ],
    }));
    if (!zone) identity.dkimRecords.forEach((r, i) => new CfnOutput(this, `Dkim${i + 1}`, { value: `${r.name} CNAME ${r.value}` }));

    this.distributionArn = distribution.distributionArn;
    new CfnOutput(this, 'UserPoolId', { value: auth.userPool.userPoolId });
    new CfnOutput(this, 'IdpRedirectUri', { value: `${auth.domainUrl}/oauth2/idpresponse` });
    new CfnOutput(this, 'Url', { value: siteUrl });
  }

  /**
   * Calendar apps reply to an invite's organiser even when told not to (RSVP=FALSE), so emails and invites come from an
   * address on the site's own domain whose mail SES accepts and discards: replies neither bounce nor reach anyone.
   * Returns that address.
   */
  private discardReplies(zone: IHostedZone, domain: string) {
    // A verified identity for sending and receiving: DKIM records, and a return path at bounce.<domain>.
    const bounce = `bounce.${domain}`;
    const id = new EmailIdentity(this, 'ReplyDomain', { identity: Identity.domain(domain), mailFromDomain: bounce });
    // The names are full domain names CDK can't see at synth time; the trailing dot stops it appending the zone again.
    id.dkimRecords.forEach((r, i) => new CnameRecord(this, `ReplyDkim${i}`, { zone, recordName: `${r.name}.`, domainName: r.value }));
    new MxRecord(this, 'ReplyBounceMx', { zone, recordName: bounce, values: [{ priority: 10, hostName: `feedback-smtp.${this.region}.amazonses.com` }] });
    new TxtRecord(this, 'ReplyBounceSpf', { zone, recordName: bounce, values: ['v=spf1 include:amazonses.com ~all'] });
    new MxRecord(this, 'ReplyMx', { zone, recordName: domain, values: [{ priority: 10, hostName: `inbound-smtp.${this.region}.amazonaws.com` }] });
    const rules = new ReceiptRuleSet(this, 'ReplyRules', {
      rules: [{ recipients: [domain], scanEnabled: false, actions: [new Stop()] }], // accept, store nothing, stop
    });
    // Only one rule set per region can be active; CloudFormation has no resource for that, so set it with an API call.
    const call = (RuleSetName?: string) => ({
      service: 'SES', action: 'setActiveReceiptRuleSet', parameters: RuleSetName ? { RuleSetName } : {},
      physicalResourceId: PhysicalResourceId.of('active-receipt-rule-set'),
    });
    const active = new AwsCustomResource(this, 'ActivateReplyRules', {
      onCreate: call(rules.receiptRuleSetName),
      onUpdate: call(rules.receiptRuleSetName),
      onDelete: call(), // deactivate first, so the rule set can be deleted
      policy: AwsCustomResourcePolicy.fromStatements([new PolicyStatement({ actions: ['ses:SetActiveReceiptRuleSet'], resources: ['*'] })]),
      installLatestAwsSdk: false,
    });
    active.node.addDependency(rules);
    return `no-reply@${domain}`;
  }
}
