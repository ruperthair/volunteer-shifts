import { Stack, type StackProps } from 'aws-cdk-lib';
import { CfnSubscription } from 'aws-cdk-lib/aws-pricingplanmanager';
import { CfnWebACL } from 'aws-cdk-lib/aws-wafv2';
import type { Construct } from 'constructs';

/** us-east-1, deployed first: the CloudFront-scope web ACL, which can only live there. */
export class EdgeStack extends Stack {
  readonly webAcl: CfnWebACL;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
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
  constructor(scope: Construct, id: string, distributionArn: string, webAclArn: string, props?: StackProps) {
    super(scope, id, props);
    new CfnSubscription(this, 'FreePlan', {
      planFamily: 'CloudFront',
      planTier: 'FREE',
      usageLevel: 'DEFAULT',
      resourceArns: [distributionArn, webAclArn],
    });
  }
}
