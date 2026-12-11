# volunteer-shifts

A small serverless web app for volunteer shift sign-ups, built spec-first with [OpenSpec](https://github.com/Fission-AI/OpenSpec). Organisers create shifts, optionally split into sub-options that each have their own places and times. Volunteers sign in with Google, Microsoft or Apple (you choose which when you install), or open an invite link and enter a display name that a cookie remembers. They pick shifts and sub-options, and the app never lets a shift go over capacity. Social-login volunteers can opt in to emailed calendar invites that stay up to date. It runs on CloudFront + S3, API Gateway, Lambda, DynamoDB, Cognito and SES, deployed with one `cdk deploy`. Behaviour is specified in [`openspec/`](openspec).

## Deploy

You need an AWS account on a paid plan (the CloudFront Free plan isn't available to accounts on the AWS Free Tier plan), Node 26, Docker (only for the tests) and the AWS CLI. The app and all its data go in the region set in `config/deploy.json` (`eu-west-2`, London, by default). Two small stacks go in `us-east-1`, the only region that offers them: one holds the CloudFront web ACL, the other the Free plan subscription.

1. **Choose providers and settings.** Edit `config/deploy.json`:
   - `socialProviders`: any of `"google"`, `"microsoft"`, `"apple"`.
   - `region`: where the app and its data live.
   - `timeZone`: the IANA zone for all times, such as `Europe/London`.
   - `cognitoDomainPrefix`: a globally unique prefix. Sign-in runs at `https://<prefix>.auth.<region>.amazoncognito.com`.
   - `emailDomain` and `emailFrom`: the domain that sends calendar invites, and an address at that domain.
   - `organisationName` and `contactEmail`: shown on the privacy policy (`/privacy.html`) and terms of use (`/terms.html`), which the web build creates. The contact address should receive mail.
   - Optional, if the domain's Route 53 hosted zone is in the account you deploy to: `hostedZoneId` and `hostedZoneName`. The stack then creates every DNS record itself: SES's DKIM records, MX and SPF records for a `bounce.` MAIL FROM subdomain and, with `siteDomain`, the certificate and the site's address records. `emailDomain` must be the zone name. The Free plan then also covers the zone.
   - Optional, with a hosted zone: `siteDomain`, such as `shifts.example.org`, to serve the app at its own address instead of `*.cloudfront.net`.

   Each provider redirects back to Cognito at `https://<prefix>.auth.<region>.amazoncognito.com/oauth2/idpresponse`. You need this URL in the next step.
2. **Register OAuth apps.** Put each client id in `config/deploy.json`, and keep each secret for step 3.
   - **Google** ([Cloud console](https://console.cloud.google.com/apis/credentials)): create an OAuth client ID of type *Web application*. Add the redirect URL above as an authorised redirect URI. Leave the JavaScript origins empty. Under Google Auth Platform: on *Branding*, add `amazoncognito.com` (and your own domain, if you link to it) as authorised domains. The home page, privacy policy and terms links can point at the site's `/`, `/privacy.html` and `/terms.html`. On *Audience*, choose External and publish the app, or only listed test users can sign in. Set `googleClientId`. The secret is the client secret.
   - **Microsoft** ([Entra admin centre](https://entra.microsoft.com) → App registrations): choose *Personal Microsoft accounts only*, with a *Web* redirect URI set to the redirect URL. Under Certificates & secrets, create a client secret. Set `microsoftClientId` to the Application (client) ID. To accept only one organisation's work accounts instead, choose single tenant and set `microsoftTenantId`.
   - **Apple** (needs the $99 a year Apple Developer Program): create an App ID with Sign in with Apple, then a Services ID. Configure the Services ID with the domain `<prefix>.auth.<region>.amazoncognito.com` and the redirect URL as its return URL. Create a key with Sign in with Apple enabled and download the `.p8` file. Set `appleServicesId`, `appleTeamId` and `appleKeyId`. The secret is the contents of the `.p8` file.
3. **Store the provider secrets** in one Secrets Manager secret, keyed by provider, in the app's region. Include only the providers you enabled:
   ```sh
   aws secretsmanager create-secret --region eu-west-2 --name volunteer-shifts/providers \
     --secret-string "$(jq -n --arg g "$GOOGLE_SECRET" --arg m "$MS_SECRET" --rawfile a AuthKey_XXXX.p8 '{google:$g, microsoft:$m, apple:$a}')"
   ```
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
5. **CloudFront Free plan.** The `VolunteerShiftsPlan` stack subscribes the distribution and its web ACL to the Free flat-rate plan (`AWS::PricingPlanManager::Subscription`). Check that the CloudFront console shows the distribution on the Free plan. To keep it eligible, use only AWS-managed cache and origin request policies, add no WAF rule groups and keep to at most five WAF rules.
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
