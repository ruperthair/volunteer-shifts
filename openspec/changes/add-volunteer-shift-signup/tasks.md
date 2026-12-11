# Tasks

## 1. Scaffold

- [ ] 1.1 Create an npm workspace with `infra` (CDK), `api` (Lambda) and `web` (Vite React). Verify that `npm run build` succeeds for all three.
- [ ] 1.2 CDK stack: DynamoDB table, Lambda, HTTP API, S3 + CloudFront with `/api/*` behaviour. Verify that `cdk synth` passes and that a deployed `/api/health` returns 200 through CloudFront.

## 2. Access

- [ ] 2.1 Cognito user pool, Google IdP, managed login domain and `organisers` group in CDK. Verify that Google sign-in on the deployed site returns a JWT.
- [ ] 2.2 Auth middleware (JWT or `vs_session` cookie gives the caller identity). Verify with unit tests for valid JWT, valid cookie, expired session and no credentials.
- [ ] 2.3 Invite API: create, list and revoke links (organiser only), plus `POST /api/join` and `PATCH /api/me` for the name. Verify with tests for revoked or expired links, the cookie attributes and a 403 for volunteers.
- [ ] 2.4 Web: sign-in button, join page and name editor. Verify by hand on the deployed site, using both entry paths.

## 3. Shifts

- [ ] 3.1 Shift CRUD API with sub-options and the safe-edit checks. Verify with unit tests for each `shift-management` scenario.
- [ ] 3.2 Organiser web pages: shift editor, sign-up list with remove, invite link manager. Verify by creating the example shift from the spec on the deployed site.

## 4. Sign-up

- [ ] 4.1 Sign-up and cancel API using `TransactWriteItems`. Verify with tests against DynamoDB Local, including 20 simultaneous sign-ups for 1 place (exactly one succeeds).
- [ ] 4.2 Volunteer web pages: shift list, sub-option picker, my sign-ups, cancel. Verify by hand for each `shift-signup` scenario.

## 5. Ship

- [ ] 5.1 WAF rate rule on `/api/join` and API throttling. Verify that the rule appears in the synthesised template.
- [ ] 5.2 README: one-paragraph overview, deploy steps (Google OAuth secret, `cdk deploy`, adding an organiser). Verify by deploying fresh in a clean account by following it.
