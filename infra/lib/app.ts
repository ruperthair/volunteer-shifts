import { App } from 'aws-cdk-lib';
import { checkBasics, checkDns, type DeployConfig } from './config.ts';
import { EdgeStack, PlanStack } from './edge.ts';
import { ShiftsStack } from './stack.ts';

/** Edge (us-east-1) → app (configured region) → plan (us-east-1), linked by cross-region references. */
export function buildApp(config: DeployConfig, app = new App()) {
  checkBasics(config);
  checkDns(config);
  const account = process.env.CDK_DEFAULT_ACCOUNT;
  const useast1 = { account, region: 'us-east-1' };
  const edge = new EdgeStack(app, 'VolunteerShiftsEdge', config, { env: useast1, crossRegionReferences: true });
  const main = new ShiftsStack(app, 'VolunteerShifts', config, edge.webAcl.attrArn, edge.certificate?.certificateArn, {
    env: { account, region: config.region }, crossRegionReferences: true,
  });
  const plan = new PlanStack(app, 'VolunteerShiftsPlan', main.distributionArn, edge.webAcl.attrArn, config, { env: useast1, crossRegionReferences: true });
  plan.addStackDependency(main);
  return { app, edge, main, plan };
}
