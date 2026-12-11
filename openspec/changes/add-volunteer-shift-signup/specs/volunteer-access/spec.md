# Spec Delta

## Purpose
How people get into the app, by social login or invite link, and what organisers can do that volunteers cannot.

## ADDED Requirements

### Requirement: Social login
Users SHALL be able to sign in through the hosted sign-in page with any social provider the installer enabled at deploy time, chosen from Google, Microsoft and Apple. The sign-in page SHALL show only the enabled providers. Signed-in users in the organiser group SHALL be organisers. Everyone else SHALL be a volunteer, shown by the name from their identity provider.

#### Scenario: Provider not enabled
- **WHEN** an instance is deployed with only Google and Microsoft enabled
- **THEN** the sign-in page offers those two and no Apple option

#### Scenario: Volunteer signs in socially
- **WHEN** a user who is not an organiser completes sign-in with an enabled provider
- **THEN** they see the shift list as a volunteer, shown by the name from their provider account

### Requirement: Invite links
Organisers SHALL be able to create and revoke invite links. Each link SHALL contain an unguessable random token of at least 128 bits. A link MAY have an expiry date.

#### Scenario: Revoked link
- **WHEN** someone opens an invite link that has been revoked or has expired
- **THEN** they are refused entry and no session is created

### Requirement: Invite sessions
Opening a valid invite link SHALL ask for a display name (1–40 characters). The app SHALL then create a volunteer and set a session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, lasting 90 days) that identifies that volunteer. The invite token SHALL NOT be the session credential. Volunteers SHALL be able to change their display name.

#### Scenario: Returning volunteer
- **WHEN** a volunteer who joined by invite link comes back in the same browser
- **THEN** they are recognised by name without opening the link again

### Requirement: Delete my data
A volunteer SHALL be able to delete their own data. Doing so SHALL cancel their future sign-ups (freeing the places and sending calendar cancellations if they opted in), remove their name, email and sessions, and keep their past sign-ups only as "Deleted volunteer". Social-login volunteers SHALL also have their sign-in account removed.

#### Scenario: Volunteer deletes their data
- **WHEN** a volunteer with one past and one future sign-up confirms deletion
- **THEN** the future place is freed, the past sign-up shows as "Deleted volunteer", and the app no longer recognises their browser

### Requirement: Organiser-only actions
Only organisers SHALL be able to manage shifts, invite links and other people's sign-ups. Invite-link volunteers SHALL NOT be able to become organisers.

#### Scenario: Volunteer tries an organiser action
- **WHEN** a volunteer calls an organiser API
- **THEN** the request is rejected with 403

### Requirement: Site address
The installer MAY give the instance its own domain at deploy time. The app SHALL then be served over HTTPS at that domain, and social sign-in SHALL return there. Without one, the app SHALL be served at its CloudFront address.

#### Scenario: Own domain
- **WHEN** an instance is deployed with its own domain
- **THEN** volunteers open the app at that domain and come back to it after social sign-in
