# Spec Delta

## MODIFIED Requirements

### Requirement: Opt in
A volunteer who signed in by social login, where the provider supplied a verified email address, SHALL be able to switch calendar invites on or off. It SHALL be off by default. Invite-link volunteers SHALL NOT be offered the option. Switching invites off SHALL remove the volunteer's email from all their sign-ups, past and future.

#### Scenario: Invite-link volunteer
- **WHEN** a volunteer who joined by invite link views their settings
- **THEN** no calendar invite option is shown

#### Scenario: Opting out
- **WHEN** a volunteer with one past and one future sign-up switches invites off
- **THEN** the future shift's invite is cancelled and neither sign-up keeps their email

### Requirement: Invite replies
Emails SHALL come from the same address that invites name as their organiser, with a display name taken only from the installer's configuration. When the site has its own domain below the zone apex, that address SHALL be on it, and replies sent to it (such as a calendar app's accept or decline) SHALL be accepted and discarded, never bounced or kept. A site at the zone apex SHALL NOT change how the domain receives mail.

#### Scenario: Volunteer accepts in Gmail
- **WHEN** a volunteer clicks Yes on an invite in Gmail
- **THEN** Gmail's reply is accepted and discarded, and the volunteer gets no bounce
