# Proposal

## Why

Small groups often run volunteer rotas in spreadsheets or chat threads. People double-book and nobody can see which slots are free. A tiny web app can fix that: organisers publish shifts and volunteers claim them, with as little friction as possible.

## What Changes

- Organisers sign in and create shifts. Each shift has a time, a capacity and optional sub-options, each with its own capacity and optional times (for example "Kitchen 09:00–11:00 ×2").
- Volunteers see the shifts, sign up (choosing one or more sub-options that don't overlap, if the shift has any), and can change their picks or cancel.
- There are two ways to get in:
  - **Social login** through Amazon Cognito, for organisers and volunteers. The installer chooses any of Google, Microsoft and Apple at deploy time.
  - **Invite link**: an organiser shares a link that contains a random token. The volunteer opens it, enters a display name and is remembered by a cookie.
- Social-login volunteers with an email address can opt in to emailed calendar invites. Each invite covers the whole shift, lists the chosen sub-options, has reminders 1 day and 2 hours before, and is updated or cancelled when things change.
- Each instance has one time zone, set at deploy time, for entering and showing all times.
- Volunteers can delete their own data, and a public privacy policy and terms page explain what is kept.
- Optionally, the instance's own domain. When its Route 53 zone is in the same account, the deploy creates every DNS record needed.
- Serverless AWS deployment with CDK.

Out of scope: Bluesky and other non-OIDC logins (a possible later change), email other than calendar invites, SMS, recurring shifts, multiple organisations, and personal data beyond a display name (plus email, for volunteers who opt in to invites).

## Capabilities

### New Capabilities
- `volunteer-access`: signing in by social login or invite link, and organiser vs volunteer roles.
- `shift-management`: organisers create, edit and delete shifts and their sub-options.
- `shift-signup`: volunteers sign up for and cancel shifts, and the app enforces capacity.
- `calendar-invites`: opt-in calendar invites by email, kept in step with sign-ups and shifts.

### Modified Capabilities
None.

## Impact

New repo: CDK app, one API Lambda, a DynamoDB table, a Cognito user pool, and an S3 + CloudFront static frontend. Amazon SES for sending invites.
