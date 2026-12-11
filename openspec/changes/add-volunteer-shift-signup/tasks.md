# Tasks

## 1. Scaffold

- [x] 1.1 Create an npm workspace with `infra` (CDK), `api` (Lambda) and `web` (Vite React). Verify that `npm run build` succeeds for all three.
- [x] 1.2 CDK stack: DynamoDB table, Lambda, HTTP API, S3 (origin access control) + CloudFront with an `/api/*` behaviour that uses only AWS-managed policies. Subscribe the distribution to the CloudFront Free plan. Verify that `cdk synth` passes, that a deployed `/api/health` returns 200 through CloudFront, and that the console shows the distribution on the Free plan.

## 2. Access

- [ ] 2.1 Cognito user pool, managed login domain and `organisers` group in CDK, plus identity providers created from `socialProviders` in `config/deploy.json` (Google, Microsoft via OIDC, Apple). Verify with a synth test that only the configured providers appear, and that sign-in with each enabled provider on the deployed site returns a JWT.
- [x] 2.2 Auth middleware (JWT or `vs_session` cookie gives the caller identity). Verify with unit tests for valid JWT, valid cookie, expired session and no credentials.
- [x] 2.3 Invite API: create, list and revoke links (organiser only), plus `POST /api/join` and `PATCH /api/me` for the name. Verify with tests for revoked or expired links, the cookie attributes and a 403 for volunteers.
- [ ] 2.4 Web: one sign-in button per enabled provider (from `/api/config`), join page and name editor. Verify by hand on the deployed site, using both entry paths.

## 3. Shifts

- [x] 3.1 Shift CRUD API with sub-options (including optional times inside the shift) and the safe-edit checks, plus `timeZone` from `config/deploy.json` exposed on `/api/config`. Verify with unit tests for each `shift-management` scenario, including the clock-change one.
- [ ] 3.2 Organiser web pages: shift editor, sign-up list with remove, invite link manager. Verify by creating the example shift from the spec on the deployed site.

## 4. Sign-up

- [x] 4.1 Sign-up, change-picks and cancel API using `TransactWriteItems`, plus the overlap check. Verify with tests against DynamoDB Local, including an overlap rejection and 20 simultaneous sign-ups for 1 place (exactly one succeeds).
- [ ] 4.2 Volunteer web pages: shift list, multi-select sub-option picker, my sign-ups, cancel. Verify by hand for each `shift-signup` scenario.
- [x] 4.3 `DELETE /api/me` and a confirm-to-delete button in settings. Verify with a test for the "Volunteer deletes their data" scenario, covering freed places, the anonymised past sign-up, the session that no longer works, and Cognito `AdminDeleteUser` being called for a social user.

## 5. Calendar invites

- [x] 5.1 `.ics` builder (request, update, cancel). Verify with snapshot tests checking `UID`, `SEQUENCE`, both `VALARM`s and the sub-option list in `DESCRIPTION`, and that the output parses with `ical.js`.
- [x] 5.2 SES identity in CDK, stream-triggered mailer Lambda, and fan-out on shift changes. Verify that sign-up, change, shift edit and cancel each send the right email (tests with a mocked SES).
- [ ] 5.3 Opt-in toggle in settings, shown only to social-login users with a verified email. Verify on the deployed site that the invite arrives and updates in Apple Calendar or Thunderbird.

## 6. Ship

- [x] 6.1 Per-IP WAF rate rule (no path match, so the Free plan accepts it) and API throttling. Verify that the rule appears in the synthesised template.
- [ ] 6.2 README: one-paragraph overview, deploy steps (choosing providers, registering OAuth apps with Google, Microsoft and Apple, the shared provider secret, registering the Apple private relay domain, SES domain and production access, subscribing to the CloudFront Free plan, the optional hosted zone and site domain, `cdk deploy`, adding an organiser), and notes on how calendar apps handle reminders. Verify by deploying fresh in a clean account by following it.
- [ ] 6.3 Optional hosted zone and site domain: certificate in the edge stack, alias records, SES DKIM and MAIL FROM records, and the zone added to the plan. Verify with synth tests with and without a zone, and on the deployed site that it loads at its own domain, sign-in returns there and SES shows the domain verified.
- [ ] 6.4 Privacy and terms pages built from templates with `organisationName`, `contactEmail` and `region`, linked from sign-in, join and settings. Verify with a build test that the values are filled in and no placeholder is left, and that both pages load without signing in on the deployed site.
- [ ] 6.5 Light, dark and system themes: `theme` default from `config/deploy.json` via a built `theme.js`, a picker on every page, CSS variables, and the privacy and terms pages themed too. Verify with a build test for the default and an invalid value, and by hand on the deployed site that a choice persists across pages and visits.
- [ ] 6.6 Join page note about in-app browsers, highlighted when one is detected, with an Android *Open in Chrome* link (`?join=` moved back into the fragment). Verify with unit tests for detection and the intent URL, and by hand from an Instagram or Facebook link on Android.
