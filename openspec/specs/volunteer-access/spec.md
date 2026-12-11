# volunteer-access Specification

## Purpose
How people get into the app, by social login or invite link, and what organisers can do that volunteers cannot.

## Requirements

### Requirement: Social login
Users SHALL be able to sign in through the hosted sign-in page with any social provider the installer enabled at deploy time, chosen from Google, Microsoft and Apple. The sign-in page SHALL show only the enabled providers. Signed-in users in the organiser group SHALL be organisers. Everyone else SHALL be a volunteer, shown by the name from their identity provider.

#### Scenario: Provider not enabled
- **WHEN** an instance is deployed with only Google and Microsoft enabled
- **THEN** the sign-in page offers those two and no Apple option

#### Scenario: Volunteer signs in socially
- **WHEN** a user who is not an organiser completes sign-in with an enabled provider
- **THEN** they see the shift list as a volunteer, shown by the name from their provider account

### Requirement: Invite links
Organisers SHALL be able to create and revoke invite links. Each link SHALL contain an unguessable random token of at least 128 bits. A link MAY have an expiry date. The list of links SHALL show who created each one, by their current display name. Any organiser SHALL be able to revoke any link.

#### Scenario: Another organiser's link
- **WHEN** an organiser views the invite links after another organiser created one
- **THEN** they see that organiser's name next to it and can revoke it
- **AND** if that organiser has deleted their data, the link shows "Deleted volunteer"

#### Scenario: Revoked link
- **WHEN** someone opens an invite link that has been revoked or has expired
- **THEN** they are refused entry and no session is created

### Requirement: Invite sessions
Opening a valid invite link SHALL ask for a display name (1–40 characters). The app SHALL then create a volunteer and set a session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, lasting 90 days) that identifies that volunteer. The invite token SHALL NOT be the session credential. Volunteers SHALL be able to change their display name.

#### Scenario: Returning volunteer
- **WHEN** a volunteer who joined by invite link comes back in the same browser
- **THEN** they are recognised by name without opening the link again

### Requirement: Joining from a chat app
The join page SHALL tell people that the browser they join in is the one that remembers them, and that they should open the link in their main browser first. When the page recognises an in-app browser, it SHALL highlight that warning. On Android it SHALL also offer to open the link in Chrome.

#### Scenario: Opened inside a chat app's browser
- **WHEN** someone opens an invite link in Instagram's in-app browser on Android
- **THEN** the join page highlights the warning and offers to open the link in Chrome, before they enter a name

### Requirement: Delete my data
A volunteer SHALL be able to delete their own data. Doing so SHALL cancel their future sign-ups (freeing the places and sending calendar cancellations if they opted in), remove their name, email and sessions, and keep their past sign-ups only as "Deleted volunteer". Social-login volunteers SHALL also have their sign-in account removed.

#### Scenario: Volunteer deletes their data
- **WHEN** a volunteer with one past and one future sign-up confirms deletion
- **THEN** the future place is freed, the past sign-up shows as "Deleted volunteer", and the app no longer recognises their browser

### Requirement: People list
Organisers SHALL be able to see everyone who uses the app, organisers and volunteers in one list, with each person's display name, how they joined (which social provider, or which invite link), when they joined if known, whether they are an organiser, and how many upcoming sign-ups they have. The list SHALL NOT show email addresses. Volunteers SHALL NOT see it.

#### Scenario: Who joined through a link
- **WHEN** an organiser opens the people list after a volunteer joined through an invite link
- **THEN** that volunteer is listed with the link they used and when they joined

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

### Requirement: Privacy and terms pages
The app SHALL publish a privacy policy at `/privacy.html` and terms of use at `/terms.html`, readable without signing in and linked from the sign-in, join and settings pages. Both SHALL name the organisation running the instance and a contact email, set at deploy time.

#### Scenario: Reading the policy before joining
- **WHEN** someone opens `/privacy.html` without signing in
- **THEN** they see the policy, with the organisation's name and contact email

### Requirement: Privacy policy content
The privacy policy SHALL say what personal data is kept and where, why, the AWS region it is stored in, and how volunteers delete it. For social login it SHALL say that the sign-in account holds the provider's name and email, and that the app keeps the email itself only for volunteers who opt in to calendar invites.

#### Scenario: Social login volunteer reads the policy
- **WHEN** a volunteer who signed in with Google reads the privacy policy
- **THEN** it tells them their sign-in account holds their Google name and email, that the app's own data holds their email only if they opt in to invites, and the storage region

### Requirement: Theme
The app SHALL offer light and dark themes, and a choice that follows the device's setting. The installer SHALL set the default at deploy time; without a setting it SHALL be dark. Anyone SHALL be able to change the theme on any page, signed in or not, and the choice SHALL be remembered in that browser.

#### Scenario: Choosing light on a dark instance
- **WHEN** someone on an instance whose default is dark picks the light theme
- **THEN** the app and its privacy and terms pages show in light, and stay light when they come back in the same browser
