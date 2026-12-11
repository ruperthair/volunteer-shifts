# Design

## Decisions

- **Opt-out clears every sign-up.** Remove `email` from past sign-ups too, without bumping `seq`: the mailer ignores ended shifts, so no email results.
- **Apex sites skip reply discarding.** An MX record and catch-all rule at the apex would clash with, or swallow, the domain's existing mail. Apex installs send from `emailFrom`, as installs without a site domain do.
- **Persistent cancel conflict is a 409.** Same as sign-up and shift edits.
- **Consistent shift reads in the mailer.** A stale read would send old times that nothing later corrects.
