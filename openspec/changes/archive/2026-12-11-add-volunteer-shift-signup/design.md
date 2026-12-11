# Design

## Context

New project with nothing existing. The stack is fixed by `openspec/config.yaml`: AWS serverless and CDK (TypeScript).

## Goals / Non-Goals

**Goals:** cost close to nothing when idle, a single `cdk deploy`, and a codebase small enough to read in one sitting.

**Non-Goals:** multi-tenancy, offline support, a high-traffic design, Bluesky login (AT Protocol OAuth has no OIDC ID token, so Cognito cannot use it).

## Architecture

```mermaid
flowchart LR
    U(["Browser"])
    G(["Google / Microsoft / Apple"])
    CAL(["Volunteer's inbox / calendar"])

    subgraph AWS
        CF["CloudFront"]
        S3["S3<br/>React SPA"]
        API["API Gateway<br/>HTTP API"]
        L["API Lambda<br/>Node 26"]
        DB[("DynamoDB<br/>single table")]
        COG["Cognito<br/>user pool + managed login"]
        M["Mailer Lambda"]
        SES["SES"]
        WAF["WAF<br/>per-IP rate limit"]
    end

    U --> CF
    WAF -.- CF
    CF -- "/*" --> S3
    CF -- "/api/*" --> API --> L
    L <--> DB
    U -- "social login" --> COG <--> G
    L -. "verify JWT" .-> COG
    DB -- "stream" --> M --> SES -- ".ics invite" --> CAL
```

Requests carry either a Cognito JWT or the `vs_session` cookie. Both reach the same API Lambda.

## Decisions

- **Regions.** The app runs in `region` from `config/deploy.json` (default `eu-west-2`, London), so all data stays there. CloudFront-scope web ACLs and the plan subscription API exist only in `us-east-1`. Two small stacks there hold them: one with the web ACL, deployed before the app, and one with the plan subscription, deployed after it. They are linked with CDK cross-region references, so there is no dependency cycle.
- **DNS from the stack.** An optional `hostedZoneId` and `hostedZoneName` in `config/deploy.json` name a Route 53 zone in the same account. The stack then creates every record: DKIM CNAMEs, MX and SPF for a `bounce.` MAIL FROM subdomain (Apple's relay checks SPF), and, with an optional `siteDomain`, the certificate validation and alias records. The certificate lives in the `us-east-1` edge stack, because CloudFront needs it there. The plan subscription also covers the zone. Without a zone, the stack outputs the DKIM records to add by hand.
- **One origin.** CloudFront serves the SPA from S3 and sends `/api/*` to an API Gateway HTTP API. Because everything is first-party, the cookie works with `SameSite=Lax` and no CORS setup is needed.
- **CloudFront Free flat-rate plan.** It costs $0 a month and covers the WAF web ACL, its rules and the Route 53 hosted zone. That brings running costs to about $6 a year (Secrets Manager) instead of about $83. To stay eligible, `/api/*` uses only AWS-managed policies (`CachingDisabled` and `AllViewerExceptHostHeader`, which forwards cookies and `Authorization`), the distribution uses origin access control for S3, and no WAF rule groups are used.
- **One Lambda (Node 26, TS) with a small router.** For this size of app it is simpler than one function per route. Pin `Runtime.NODEJS_26_X` (aws-cdk-lib 2.278 or later) rather than `NODEJS_LATEST`, which still points to Node 24. The runtime is supported until April 2029.
- **Frontend: Vite + React.** It is familiar, and the build output is static files.
- **Cognito user pool with managed login.** It is serverless and gives JWTs. The `organisers` group is assigned by hand with the CLI.
- **Providers chosen at deploy time.** `config/deploy.json` lists `socialProviders` (any of `google`, `microsoft`, `apple`), and CDK creates only those identity providers. The web app reads the enabled list from `/api/config` to draw its buttons.
  - Google and Apple use Cognito's built-in providers.
  - Microsoft is an OIDC provider on the personal-accounts endpoint (`consumers` tenant), because Cognito cannot validate the multi-tenant `common` issuer. An optional `microsoftTenantId` switches it to a single organisation's tenant.
  - The email claim is treated as verified only when the provider's `email_verified` claim says so. That decides who is offered calendar invites.
- **All provider credentials in one Secrets Manager secret** (a JSON object keyed by provider), to keep the cost at one secret.
- **Two auth paths in the Lambda.** A request is authenticated either by a Cognito JWT in the `Authorization` header, verified with `aws-jwt-verify`, or by the `vs_session` cookie. One middleware turns either into `{volunteerId, name, isOrganiser}`. An API Gateway JWT authorizer cannot accept the cookie path, so the Lambda verifies both.
- **In-app browsers.** Chat apps often open links in their own browser, whose cookies are separate from the phone's main browser. A page can't force the main browser, and on iOS it often can't tell. The join page always shows a short note, and highlights it when the user agent matches a known in-app browser. On Android, an `intent://` link opens Chrome. That link can't carry a `#` fragment, so for that one hop the token travels as `?join=`, and the app moves it back into the fragment at once. No access logs are enabled, so it isn't recorded.
- **Invite and session tokens.** Both are 32 random bytes encoded as base64url. The database stores only their SHA-256 hashes, so leaked data cannot be replayed. Joining is a `POST` with the token and name. That way a link preview bot fetching the URL cannot create sessions.
- **One DynamoDB table, on-demand.** Items: `SHIFT#id`, `SIGNUP#shiftId#volunteerId`, `INVITE#hash`, `SESSION#hash` (with TTL), `VOLUNTEER#id`. Each shift item holds counters for its total and for each sub-option.
- **Time zone.** `timeZone` (an IANA name such as `Europe/London`) is set in `config/deploy.json` and served by `/api/config`. Times are stored as UTC instants. The web app converts to and from the instance zone with `Intl`, so clock changes are handled. `.ics` files use UTC (`Z`) times, which every calendar converts to its own zone, so no `VTIMEZONE` block is needed.
- **Theme without a flash.** The web build writes a tiny `theme.js` with the installer's `theme` (`dark`, `light` or `system`; default `dark`). Every page loads it first, and it sets `data-theme` before anything renders, from the browser's saved choice or that default. Colours are CSS variables per theme. The choice is kept in `localStorage`, not on the server.
- **Privacy and terms as static pages.** The web build fills two HTML templates from `config/deploy.json` (`organisationName`, `contactEmail`, `region`), so the repo stays generic and the pages load without the SPA or the API. Google's OAuth consent screen can link to them.
- **Deleting data reuses the cancel path.** `DELETE /api/me` runs the normal cancel transaction for each future sign-up, so the counters stay correct and the mailer sends cancellations. It then clears the name from past sign-ups and deletes the volunteer and session items. For social-login users it also calls Cognito `AdminDeleteUser`.
- **Invite replies.** Gmail and Apple Calendar reply to the organiser even with `RSVP=FALSE`, and the From address may have no mailbox. With a site domain, emails come from `no-reply@<siteDomain>`, which invites also name as organiser, shown as `emailFromName` (default `organisationName`). The stack gives that domain an SES identity with DKIM and a `bounce.<siteDomain>` return path, an MX record to SES receiving, and an active receipt rule set that accepts and stops, storing nothing. Only one rule set per region can be active, so a custom resource activates it and deactivates it on delete. Without a site domain, emails come from `emailFrom`. `METHOD:PUBLISH` would avoid replies, but clients handle updates to published events unreliably.
- **People list.** Social-login users come from the Cognito pool (`ListUsers`, with `organisers` from `ListUsersInGroup`), so everyone appears even before they change a setting. Their display name comes from their volunteer record if they changed it. Invite-link volunteers are listed from their records, which now hold the link and join time. Older ones are added on their next visit, with no join time. Becoming an organiser stays a CLI step, so a hijacked organiser account can't create more.
- **Upcoming shifts read a bounded range.** Shifts last at most 7 days, so the list queries only shifts that started within the last 7 days or later, and filters out ended ones. Old shifts are never read, however many pile up.
- **Mailer failures are kept.** The stream reports partial batch failures, so a retry resumes at the failed record. Records still failing after 5 retries go to an SQS queue (kept 14 days) instead of being dropped. A sign-up anonymised by "delete my data" while its shift is under way keeps its place and sends no cancellation.
- **Capacity through `TransactWriteItems`.** One transaction writes the sign-up (which stores the set of chosen sub-option ids) and adjusts the counter of each sub-option that was added or removed, each with the condition that the counter is below capacity. Cancelling reverses all of it. This meets the "never exceeded" requirement without locks. The overlap check runs in the Lambda before the transaction.
- **Calendar invites as an iCalendar `METHOD:REQUEST` attachment, sent by SES.** Each invite is one `VEVENT` for the whole shift, with two `VALARM`s (`-P1D`, `-PT2H`) and the chosen sub-options in `DESCRIPTION`. Its `UID` is stable per sign-up, and a `SEQUENCE` is stored on the sign-up and incremented on every update, so calendars replace the entry rather than adding another. Cancellations use `METHOD:CANCEL` with the same `UID`.
- **Invites are sent from DynamoDB Streams, not the API.** A mailer Lambda reacts to changed sign-up and shift items. A shift change fans out to that shift's opted-in sign-ups. Lambda retries the stream on failure, and API latency is unaffected. The email address comes from the verified `email` claim in the ID token It is stored only while they are opted in: on the volunteer, and copied onto their future sign-ups so that cancellations can still be sent after the volunteer is deleted.
- **Throttling.** HTTP API stage throttling plus one plain per-IP WAF rate-based rule (2,000 requests in 5 minutes) across the site, high enough for many volunteers behind one shared address. Responses carry the AWS-managed security headers policy (HSTS, nosniff, frame and referrer limits). The Free plan refuses a web ACL whose rules match on the URI path, so the rule can't be limited to `/api/join`. It still caps scripted joins from one IP, and tokens can't be guessed anyway.

## Risks / Trade-offs

- [Invite links get forwarded] → Anyone who has the link can join. This is accepted for low-stakes rotas. Organisers can revoke links or set expiry dates, and can remove volunteers.
- [The cookie is the whole identity] → If a volunteer clears cookies, they lose their identity and their sign-ups become orphaned. Organisers can still see and remove them. A "recovery link" for the session is a possible later change.
- [Display names are free text] → Names are rendered only as text, never as HTML, and are limited to 40 characters.
- [Calendar apps treat embedded reminders differently] → Apple Calendar and Thunderbird honour both alarms. Outlook keeps only one, and Google Calendar usually applies the user's own defaults. The README documents this. A test fixture checks that the `.ics` file itself contains both alarms.
- [Free plan eligibility] → It needs an AWS account on a paid plan, not the AWS Free Tier plan, and it limits the distribution's features (see the item above). If the plan is ever dropped, the same setup runs on standard pricing for about $83 a year.
- [SES starts in sandbox mode] → Deploying needs a verified sending domain (DKIM) and a request for production access. The README covers both.
- [Providers need OAuth client credentials] → These are kept in Secrets Manager and passed to CDK at deploy time. They never go into the repo.
- [Apple costs $99 a year] → Sign in with Apple needs an Apple Developer Program membership. That's why the installer chooses providers.
- [Apple private relay email] → Users who hide their email get a relay address, which accepts mail only from domains registered with Apple. The README covers registering the SES sending domain with Apple's private email relay service.
