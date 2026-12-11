# volunteer-shifts

A small serverless web app for volunteer shift sign-ups, built spec-first with [OpenSpec](https://github.com/Fission-AI/OpenSpec) and AI.

- Organisers create shifts, optionally with sub-options that each have their own capacity.
- Volunteers sign in with Google, Microsoft or Apple (chosen when you install), or with an invite link plus a display name that is remembered by a cookie.
- Social-login volunteers can opt in to emailed calendar invites, with reminders 1 day and 2 hours before.
- AWS serverless: CloudFront + S3, API Gateway, Lambda, DynamoDB, Cognito, SES, deployed with CDK.

The current change is in [`openspec/changes/add-volunteer-shift-signup`](openspec/changes/add-volunteer-shift-signup).
