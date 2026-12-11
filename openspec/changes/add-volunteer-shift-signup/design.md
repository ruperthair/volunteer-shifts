# Design

## Context

New project with nothing existing. The stack is fixed by `openspec/config.yaml`: AWS serverless and CDK (TypeScript).

## Goals / Non-Goals

**Goals:** cost close to nothing when idle, a single `cdk deploy`, and a codebase small enough to read in one sitting.

**Non-Goals:** multi-tenancy, offline support, a high-traffic design.

## Decisions

- **One origin.** CloudFront serves the SPA from S3 and sends `/api/*` to an API Gateway HTTP API. Because everything is first-party, the cookie works with `SameSite=Lax` and no CORS setup is needed.
- **One Lambda (Node 22, TS) with a small router.** For this size of app it is simpler than one function per route.
- **Frontend: Vite + React.** It is familiar, and the build output is static files.
- **Cognito user pool with Google as identity provider and managed login.** It is serverless and gives JWTs. The `organisers` group is assigned by hand with the CLI.
- **Two auth paths in the Lambda.** A request is authenticated either by a Cognito JWT in the `Authorization` header, verified with `aws-jwt-verify`, or by the `vs_session` cookie. One middleware turns either into `{volunteerId, name, isOrganiser}`. An API Gateway JWT authorizer cannot accept the cookie path, so the Lambda verifies both.
- **Invite and session tokens.** Both are 32 random bytes encoded as base64url. The database stores only their SHA-256 hashes, so leaked data cannot be replayed. Joining is a `POST` with the token and name. That way a link preview bot fetching the URL cannot create sessions.
- **One DynamoDB table, on-demand.** Items: `SHIFT#id`, `SIGNUP#shiftId#volunteerId`, `INVITE#hash`, `SESSION#hash` (with TTL), `VOLUNTEER#id`. Each shift item holds counters for its total and for each sub-option.
- **Capacity through `TransactWriteItems`.** The transaction puts the sign-up (condition: it does not already exist) and increments the counter (condition: the counter is below capacity). Cancelling reverses both. This meets the "never exceeded" requirement without locks.
- **Throttling.** HTTP API stage throttling plus a WAF rate-based rule on `/api/join`, which caps attempts to guess tokens.

## Risks / Trade-offs

- [Invite links get forwarded] → Anyone who has the link can join. This is accepted for low-stakes rotas. Organisers can revoke links or set expiry dates, and can remove volunteers.
- [The cookie is the whole identity] → If a volunteer clears cookies, they lose their identity and their sign-ups become orphaned. Organisers can still see and remove them. A "recovery link" for the session is a possible later change.
- [Display names are free text] → Names are rendered only as text, never as HTML, and are limited to 40 characters.
- [Google IdP needs OAuth client credentials] → These are kept in Secrets Manager and passed to CDK at deploy time. They never go into the repo.
