# calendar-invites Specification

## Purpose
Volunteers who signed in socially and have an email address can get calendar invites for their shifts, which stay up to date as things change.

## Requirements

### Requirement: Opt in
A volunteer who signed in by social login, where the provider supplied a verified email address, SHALL be able to switch calendar invites on or off. It SHALL be off by default. Invite-link volunteers SHALL NOT be offered the option. Switching invites off SHALL remove the volunteer's email from all their sign-ups, past and future.

#### Scenario: Invite-link volunteer
- **WHEN** a volunteer who joined by invite link views their settings
- **THEN** no calendar invite option is shown

#### Scenario: Opting out
- **WHEN** a volunteer with one past and one future sign-up switches invites off
- **THEN** the future shift's invite is cancelled and neither sign-up keeps their email

### Requirement: Invite content
For each sign-up of an opted-in volunteer, the app SHALL email one calendar invite. The invite SHALL span the whole shift, and its description SHALL list the chosen sub-options, with their own times if they have them. It SHALL include reminders one day and two hours before the start. Its times SHALL appear correctly in the recipient's calendar, whatever time zone that calendar uses.

#### Scenario: Invite after sign-up
- **WHEN** an opted-in volunteer signs up for "Saturday market" (09:00–13:00), picking Kitchen and Front desk
- **THEN** they receive one invite for 09:00–13:00 that lists both sub-options and has reminders 1 day and 2 hours before

### Requirement: Invite replies
Emails SHALL come from the same address that invites name as their organiser, with a display name taken only from the installer's configuration. When the site has its own domain below the zone apex, that address SHALL be on it, and replies sent to it (such as a calendar app's accept or decline) SHALL be accepted and discarded, never bounced or kept. A site at the zone apex SHALL NOT change how the domain receives mail.

#### Scenario: Volunteer accepts in Gmail
- **WHEN** a volunteer clicks Yes on an invite in Gmail
- **THEN** Gmail's reply is accepted and discarded, and the volunteer gets no bounce

### Requirement: Invite stays current
When the chosen sub-options or the shift's details change, the app SHALL send an updated invite that replaces the earlier one in the volunteer's calendar. When the sign-up is cancelled or removed, or the shift is deleted, the app SHALL send a cancellation.

#### Scenario: Shift time moves
- **WHEN** an organiser moves a shift to start an hour later
- **THEN** each opted-in volunteer's calendar entry moves to the new time instead of a second one being added

#### Scenario: Cancellation
- **WHEN** an opted-in volunteer cancels their sign-up
- **THEN** the entry is removed from their calendar
