import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnStage, HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cf from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { AttributeType, BillingMode, ProjectionType, StreamViewType, Table } from 'aws-cdk-lib/aws-dynamodb';
import { FilterCriteria, FilterRule, Runtime, StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { BlockPublicAccess, Bucket } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { EmailIdentity, Identity } from 'aws-cdk-lib/aws-ses';
import type { Construct } from 'constructs';
import { Auth } from './auth.ts';
import type { DeployConfig } from './config.ts';

const root = new URL('../../', import.meta.url).pathname;

/** The app itself, in the configured region. */
export class ShiftsStack extends Stack {
  readonly distributionArn: string;

  constructor(scope: Construct, id: string, config: DeployConfig, webAclArn: string, props?: StackProps) {
    super(scope, id, props);

    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      stream: StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: AttributeType.STRING },
      projectionType: ProjectionType.ALL,
    });

    const fn = new NodejsFunction(this, 'Api', {
      entry: `${root}api/src/handler.ts`,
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
      webAclId: webAclArn,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cf.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new HttpOrigin(Fn.select(2, Fn.split('/', api.apiEndpoint))),
          viewerProtocolPolicy: cf.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cf.AllowedMethods.ALLOW_ALL,
          cachePolicy: cf.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    const auth = new Auth(this, 'Auth', config, `https://${distribution.distributionDomainName}`);
    fn.addEnvironment('USER_POOL_ID', auth.userPool.userPoolId);
    fn.addEnvironment('CLIENT_ID', auth.client.userPoolClientId);
    fn.addEnvironment('COGNITO_DOMAIN', auth.domainUrl);
    fn.addEnvironment('PROVIDERS', [...new Set(config.socialProviders)].join(','));
    auth.userPool.grant(fn, 'cognito-idp:AdminDeleteUser');


    new BucketDeployment(this, 'DeploySite', {
      sources: [Source.asset(`${root}web/dist`)],
      destinationBucket: bucket,
      distribution,
    });

    // Calendar invites: SES sends what the mailer builds from the table's stream.
    if (!config.emailFrom.endsWith(`@${config.emailDomain}`)) throw new Error('config/deploy.json: emailFrom must be an address at emailDomain');
    const identity = new EmailIdentity(this, 'MailDomain', { identity: Identity.domain(config.emailDomain) });
    const mailer = new NodejsFunction(this, 'Mailer', {
      entry: `${root}api/src/mailer-handler.ts`,
      runtime: Runtime.NODEJS_26_X,
      timeout: Duration.seconds(60),
      environment: { TABLE_NAME: table.tableName, TIME_ZONE: config.timeZone, EMAIL_FROM: config.emailFrom },
    });
    table.grantReadWriteData(mailer);
    identity.grantSendEmail(mailer);
    mailer.addEventSource(new DynamoEventSource(table, {
      startingPosition: StartingPosition.LATEST,
      batchSize: 25,
      retryAttempts: 5,
      bisectBatchOnError: true,
      filters: [
        FilterCriteria.filter({ dynamodb: { Keys: { sk: { S: FilterRule.beginsWith('SIGNUP#') } } } }),
        FilterCriteria.filter({ dynamodb: { Keys: { sk: { S: FilterRule.isEqual('SHIFT') } } } }),
      ],
    }));
    identity.dkimRecords.forEach((r, i) => new CfnOutput(this, `Dkim${i + 1}`, { value: `${r.name} CNAME ${r.value}` }));

    this.distributionArn = distribution.distributionArn;
    new CfnOutput(this, 'UserPoolId', { value: auth.userPool.userPoolId });
    new CfnOutput(this, 'IdpRedirectUri', { value: `${auth.domainUrl}/oauth2/idpresponse` });
    new CfnOutput(this, 'Url', { value: `https://${distribution.distributionDomainName}` });
  }
}
