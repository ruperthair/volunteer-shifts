# Proposal

## Why

A second review of the first release found an opt-out that kept emails on past sign-ups, contrary to the privacy page, and a reply setup that would take over a whole domain's mail if the site were served at the domain apex.

## What Changes

- Switching calendar invites off removes the email from all of the volunteer's sign-ups, past ones included.
- Replies are discarded only when the site domain is below the zone apex; an apex site sends from `emailFrom`.
- A cancellation that keeps conflicting returns a friendly 409 instead of a 500.
- The mailer reads shifts with consistent reads.
- `addStackDependency` replaces the deprecated `addDependency`.

Out of scope: a Content-Security-Policy header, blocking the direct API Gateway address, and de-duplicating fan-out update emails.

## Capabilities

### New Capabilities

### Modified Capabilities
- `calendar-invites`: opting out removes the email from past sign-ups too; reply discarding needs a site domain below the apex.

## Impact

`api/src/me.ts`, `api/src/signups.ts`, `api/src/mailer.ts`, `infra/lib/stack.ts`, `infra/lib/app.ts`, README.
