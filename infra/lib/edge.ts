import { Stack, type StackProps } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { PublicHostedZone } from 'aws-cdk-lib/aws-route53';
import { CfnSubscription } from 'aws-cdk-lib/aws-pricingplanmanager';
import { CfnWebACL } from 'aws-cdk-lib/aws-wafv2';
import type { Construct } from 'constructs';
import type { DeployConfig } from './config.ts';

/** us-east-1, deployed first: the CloudFront-scope web ACL and the site certificate, which can only live there. */
export class EdgeStack extends Stack {
  readonly webAcl: CfnWebACL;
  readonly certificate?: Certificate;

  constructor(scope: Construct, id: string, config: DeployConfig, props?: StackProps) {
    super(scope, id, props);
    if (config.siteDomain) {
      const zone = PublicHostedZone.fromPublicHostedZoneAttributes(this, 'Zone', { hostedZoneId: config.hostedZoneId!, zoneName: config.hostedZoneName! });
      this.certificate = new Certificate(this, 'Cert', { domainName: config.siteDomain, validation: CertificateValidation.fromDns(zone) });
    }
    this.webAcl = new CfnWebACL(this, 'WebAcl', {
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'shifts', sampledRequestsEnabled: true },
      // One rule (the Free plan allows five, and no rule groups): limits scripted joins from one IP.
      rules: [{
        name: 'RateLimitJoin',
        priority: 0,
        action: { block: {} },
        statement: {
          rateBasedStatement: {
            limit: 20,
            evaluationWindowSec: 300,
            aggregateKeyType: 'IP',
            scopeDownStatement: {
              byteMatchStatement: {
                fieldToMatch: { uriPath: {} },
                positionalConstraint: 'EXACTLY',
                searchString: '/api/join',
                textTransformations: [{ priority: 0, type: 'NONE' }],
              },
            },
          },
        },
        visibilityConfig: { cloudWatchMetricsEnabled: true, metricName: 'rateLimitJoin', sampledRequestsEnabled: true },
      }],
    });
  }
}

/** us-east-1, deployed last: the CloudFront Free plan, whose API exists only there. */
export class PlanStack extends Stack {
  constructor(scope: Construct, id: string, distributionArn: string, webAclArn: string, config: DeployConfig, props?: StackProps) {
    super(scope, id, props);
    const zoneArn = config.hostedZoneId ? [`arn:${this.partition}:route53:::hostedzone/${config.hostedZoneId}`] : [];
    new CfnSubscription(this, 'FreePlan', {
      planFamily: 'CloudFront',
      planTier: 'FREE',
      usageLevel: 'DEFAULT',
      resourceArns: [distributionArn, webAclArn, ...zoneArn],
    });
  }
}
