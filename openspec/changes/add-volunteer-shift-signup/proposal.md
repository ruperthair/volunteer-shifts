# Proposal

## Why

Small groups often run volunteer rotas in spreadsheets or chat threads. People double-book and nobody can see which slots are free. A tiny web app can fix that: organisers publish shifts and volunteers claim them, with as little friction as possible.

## What Changes

- Organisers sign in and create shifts. Each shift has a time, a capacity and optional sub-options, each with its own capacity (for example "Kitchen ×2" or "Front desk ×1").
- Volunteers see the shifts, sign up for one (choosing a sub-option if the shift has any), and can cancel.
- There are two ways to get in:
  - **Social login** through Amazon Cognito (Google), for organisers and volunteers.
  - **Invite link**: an organiser shares a link that contains a random token. The volunteer opens it, enters a display name and is remembered by a cookie.
- Serverless AWS deployment with CDK.

Out of scope: email or SMS sending, reminders, recurring shifts, multiple organisations, and personal data beyond a display name.

## Capabilities

### New Capabilities
- `volunteer-access`: signing in by social login or invite link, and organiser vs volunteer roles.
- `shift-management`: organisers create, edit and delete shifts and their sub-options.
- `shift-signup`: volunteers sign up for and cancel shifts, and the app enforces capacity.

### Modified Capabilities
None.

## Impact

New repo: CDK app, one API Lambda, a DynamoDB table, a Cognito user pool, and an S3 + CloudFront static frontend.
