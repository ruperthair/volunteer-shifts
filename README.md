# volunteer-shifts

A small serverless web app for volunteer shift sign-ups, built spec-first with [OpenSpec](https://github.com/Fission-AI/OpenSpec). Organisers create shifts, optionally split into sub-options that each have their own places and times. Volunteers sign in with Google, Microsoft or Apple (you choose which when you install), or open an invite link and enter a display name that a cookie remembers. They pick shifts and sub-options, and the app never lets a shift go over capacity. Social-login volunteers can opt in to emailed calendar invites that stay up to date. It runs on CloudFront + S3, API Gateway, Lambda, DynamoDB, Cognito and SES, deployed with one `cdk deploy`. Behaviour is specified in [`openspec/`](openspec).

## Deploy

You need an AWS account on a paid plan (the CloudFront Free plan isn't available to accounts on the AWS Free Tier plan), Node 26, Docker (only for the tests) and the AWS CLI. If your credentials are in a named profile, run `export AWS_PROFILE=<name>` first; the `aws` and `cdk` commands below then use it. The app and all its data go in the region set in `config/deploy.json` (`eu-west-2`, London, by default). Two small stacks go in `us-east-1`, the only region that offers them: one holds the CloudFront web ACL, the other the Free plan subscription.

1. **Choose providers and settings.** Edit `config/deploy.json`:
   - `socialProviders`: any of `"google"`, `"microsoft"`, `"apple"`.
   - `region`: where the app and its data live.
   - `timeZone`: the IANA zone for all times, such as `Europe/London`.
   - `cognitoDomainPrefix`: a globally unique prefix. Sign-in runs at `https://<prefix>.auth.<region>.amazoncognito.com`.
   - `emailDomain` and `emailFrom`: the domain that sends calendar invites, and an address at that domain.
   - Optional `theme`: the default look, `"dark"` (the default), `"light"` or `"system"` (follows each device). Anyone can change it on any page, and their browser remembers the choice.
   - `organisationName` and `contactEmail`: shown on the privacy policy (`/privacy.html`) and terms of use (`/terms.html`), which the web build creates. The contact address should receive mail.
   - Optional, if the domain's Route 53 hosted zone is in the account you deploy to: `hostedZoneId` and `hostedZoneName`. The stack then creates every DNS record itself: SES's DKIM records, MX and SPF records for a `bounce.` MAIL FROM subdomain and, with `siteDomain`, the certificate and the site's address records. `emailDomain` must be the zone name. The Free plan then also covers the zone.
   - Optional, with a hosted zone: `siteDomain`, such as `shifts.example.org`, to serve the app at its own address instead of `*.cloudfront.net`. Emails then come from `no-reply@<siteDomain>`, which the invites also name as organiser, and the stack makes SES accept and discard mail sent there, so the replies calendar apps send when someone accepts don't bounce. `emailFrom` is then only used without a site domain. This uses the region's one active SES receipt rule set, so don't use this option alongside other SES receiving in that region. If `siteDomain` is the zone apex itself, the stack leaves the domain's mail alone and emails come from `emailFrom`, which then needs a mailbox or forward. Without `siteDomain`, replies go to `emailFrom`, which then needs a mailbox or forward.
   - Optional: `emailFromName`, the name emails and invites come from, such as `Example Volunteers shifts`. It defaults to `organisationName`.

   Each provider redirects back to Cognito at `https://<prefix>.auth.<region>.amazoncognito.com/oauth2/idpresponse`. You need this URL in the next step.
2. **Register OAuth apps.** Put each client id in `config/deploy.json`, and keep each secret for step 3.
   - **Google**: in the [Cloud console](https://console.cloud.google.com/), open **Google Auth Platform** (search for it, or go to *APIs & Services → OAuth consent screen*). The consent screen settings are there, separate from creating the client:
     - *Branding*: app name and support email. Under **Authorised domains**, enter bare registered domains only, with no `https://`, path or subdomain: `amazoncognito.com`, plus your own domain (e.g. `example.org`) if you add links below. One entry covers all its subdomains. The home page, privacy policy and terms of service links are optional for the basic scopes this app uses. If you set them, use `https://<siteDomain>/`, `https://<siteDomain>/privacy.html` and `https://<siteDomain>/terms.html`; they work once the site is deployed. Google may ask you to verify the domain in Search Console with a DNS TXT record.
     - *Audience*: user type **External**, then **Publish app** to put it *In production*. While it stays in *Testing*, only the test users you list can sign in. Publishing takes effect straight away, because `openid`, `email` and `profile` need no verification.
     - *Data access*: nothing to add; those three scopes are allowed by default.
     - *Clients* → **Create client**: type **Web application**. Add `https://<prefix>.auth.<region>.amazoncognito.com/oauth2/idpresponse` as the only **Authorised redirect URI**. Leave **Authorised JavaScript origins** empty: Cognito exchanges the code on its own servers, not in the browser.

     Set `googleClientId` to the client ID. The secret for step 3 is the client secret.
   - **Microsoft** ([Entra admin centre](https://entra.microsoft.com) → App registrations): choose *Personal Microsoft accounts only*, with a *Web* redirect URI set to the redirect URL. Under Certificates & secrets, create a client secret. Set `microsoftClientId` to the Application (client) ID. To accept only one organisation's work accounts instead, choose single tenant and set `microsoftTenantId`. Personal Microsoft accounts usually don't say their email address is verified, and the app emails only verified addresses, so those volunteers can sign up for shifts but usually can't opt in to calendar invites.
   - **Apple** (needs the $99 a year Apple Developer Program): create an App ID with Sign in with Apple, then a Services ID. Configure the Services ID with the domain `<prefix>.auth.<region>.amazoncognito.com` and the redirect URL as its return URL. Create a key with Sign in with Apple enabled and download the `.p8` file. Set `appleServicesId`, `appleTeamId` and `appleKeyId`. The secret is the contents of the `.p8` file.
3. **Store the provider secrets** in one Secrets Manager secret, keyed by provider, in the app's region. You can start with one provider and add others later. `socialProviders` must list only providers whose key is already in the secret, or the deploy fails. To create it with Google only:
   ```sh
   read -rs GOOGLE_SECRET   # paste the client secret; not echoed or kept in shell history
   aws secretsmanager create-secret --region eu-west-2 --name volunteer-shifts/providers \
     --secret-string "$(jq -n --arg g "$GOOGLE_SECRET" '{google:$g}')"
   unset GOOGLE_SECRET
   ```
   To add a provider later, merge its key into the existing secret, add it to `socialProviders` and redeploy:
   ```sh
   read -rs MS_SECRET
   CURRENT=$(aws secretsmanager get-secret-value --region eu-west-2 --secret-id volunteer-shifts/providers --query SecretString --output text)
   aws secretsmanager put-secret-value --region eu-west-2 --secret-id volunteer-shifts/providers \
     --secret-string "$(jq --arg m "$MS_SECRET" '. + {microsoft:$m}' <<<"$CURRENT")"
   unset MS_SECRET CURRENT
   ```
   For Apple, use `--rawfile a AuthKey_XXXX.p8 '. + {apple:$a}'`. Existing volunteers are unaffected by a new provider. The app doesn't link accounts, though: someone who signs in with two providers becomes two volunteers. CloudFormation reads the secret only when the template changes, so a redeploy won't pick up a new value for an existing provider. When you replace one (Microsoft client secrets expire after at most 24 months), update the secret and also paste the new value into that provider's settings in the Cognito console.

   The name must match `providerSecretName`. The secret never enters the repo or the CloudFormation template, which holds only a dynamic reference to it.
4. **Deploy:**
   ```sh
   npm ci
   npm run build
   cd infra
   npx cdk bootstrap aws://<account-id>/eu-west-2 aws://<account-id>/us-east-1
   npx cdk deploy --all
   ```
   This deploys `VolunteerShiftsEdge`, then `VolunteerShifts`, then `VolunteerShiftsPlan`. The `VolunteerShifts` outputs give the site `Url` and the `UserPoolId`. Without a hosted zone, they also give three `Dkim` CNAME records.
5. **CloudFront Free plan.** The `VolunteerShiftsPlan` stack subscribes the distribution and its web ACL to the Free flat-rate plan (`AWS::PricingPlanManager::Subscription`). Check that the CloudFront console shows the distribution on the Free plan. To keep it eligible, use only AWS-managed cache and origin request policies, add no WAF rule groups, keep to at most five WAF rules, don't make rules match on the URI path or headers, and keep the distribution on all edge locations (`PriceClass_All`, CDK's default). A cheaper price class makes the plan refuse the distribution as "not eligible", which the docs don't mention. A rate rule limited to one path makes the plan refuse the web ACL as "not eligible for this subscription tier". The web ACL's one rule blocks an IP address for a while after 2,000 requests in 5 minutes, across the whole site. That's generous enough for a room of volunteers on one shared Wi-Fi, and API Gateway throttling (50 requests a second) still applies behind it. If the plan stack fails, the rest of the app stays deployed; fix the cause and run `cdk deploy VolunteerShiftsEdge VolunteerShiftsPlan --exclusively`.
6. **SES.** Without a hosted zone, add the three `Dkim` CNAME records to your domain's DNS. Either way, wait until the identity shows as verified in the SES console. New accounts are in the SES sandbox, which only sends to verified addresses. Request production access in the SES console (Account dashboard → Request production access) and describe the use as transactional calendar invites to volunteers who opt in.
7. **Apple private relay** (only if Apple is enabled). Volunteers who hide their email get an `@privaterelay.appleid.com` address. That relay accepts mail only from registered senders. In the Apple developer portal, go to Certificates, Identifiers & Profiles → Services → Sign in with Apple for Email Communication. Register `emailDomain` and the `emailFrom` address there. SES's DKIM records meet Apple's SPF/DKIM check.
8. **Add an organiser.** The person signs in once. Then find their username and add them to the group:
   ```sh
   aws cognito-idp list-users --region eu-west-2 --user-pool-id <UserPoolId> --query 'Users[].[Username,Attributes[?Name==`email`].Value|[0]]'
   aws cognito-idp admin-add-user-to-group --region eu-west-2 --user-pool-id <UserPoolId> --username <Username> --group-name organisers
   ```
   They become an organiser the next time they sign in. Invite-link volunteers can never be organisers.

## Calendar reminders

Each invite has two alarms, 1 day and 2 hours before the start. Calendar apps treat embedded alarms differently:

- **Apple Calendar** and **Thunderbird** keep both.
- **Outlook** keeps only one.
- **Google Calendar** usually ignores them and applies the user's own default notifications.

Updates replace the existing entry because they keep the same `UID` with a higher `SEQUENCE`. A cancelled sign-up removes the entry.

## Develop

```sh
docker run -d --rm -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -inMemory
npm test   # API tests against DynamoDB Local, plus web and CDK synth tests
```

### Browser tests

`e2e/` drives the built app in headless Chromium with [Playwright](https://playwright.dev). `e2e/server.ts` serves `web/dist` and the real API on one origin, against DynamoDB Local. The real mailer reads the table's stream, and only SES is replaced, by an in-memory outbox the tests read. Test-only routes issue signed sign-in tokens in place of Cognito. The tests cover:

- an organiser creating shifts and invite links;
- a volunteer joining by link, signing up and cancelling;
- the overlap and capacity rules;
- the people list;
- calendar invites and cancellations;
- themes, and the privacy and terms pages.

```sh
npm run build -w web
npx -w e2e playwright install --with-deps chromium   # once; needs sudo for system libraries
npm run e2e
```

To avoid installing Chromium's system libraries, use the browser in Microsoft's Playwright image instead (keep its version in step with `@playwright/test`):

```sh
docker run -d --rm --name pw --network host --init mcr.microsoft.com/playwright:v1.66.0-noble \
  npx -y playwright@1.66.0 run-server --port 3333 --host 127.0.0.1
PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3333/ npm run e2e
```

Real SES isn't exercised here. After a deploy, signing up with invites on, from an address you can read, checks it end to end.

### CI

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `main`:

- the build;
- `npm test` against a DynamoDB Local service;
- `openspec validate --all --strict`;
- the browser tests.

It uses the committed `config/deploy.json` placeholders and needs no AWS access. Deploys stay manual. Dependabot opens weekly grouped npm updates and monthly GitHub Actions updates.
