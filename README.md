# volunteer-shifts

A small serverless web app for volunteer shift sign-ups, built spec-first with [OpenSpec](https://github.com/Fission-AI/OpenSpec) and AI.

- Organisers create shifts, optionally with sub-options that each have their own capacity.
- Volunteers sign in with Google, or with an invite link plus a display name that is remembered by a cookie.
- AWS serverless: CloudFront + S3, API Gateway, Lambda, DynamoDB, Cognito, deployed with CDK.

The current change is in [`openspec/changes/add-volunteer-shift-signup`](openspec/changes/add-volunteer-shift-signup).
