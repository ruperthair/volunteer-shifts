# shift-management Specification

## Purpose
How organisers set up the shifts that volunteers sign up for, including optional sub-options within a shift.

## Requirements

### Requirement: Shifts
Organisers SHALL be able to create, edit and delete shifts. A shift has a title, an optional description, a start and end time, and a capacity. A shift SHALL last at most 7 days.

#### Scenario: Create a shift
- **WHEN** an organiser creates "Saturday market" from 09:00 to 13:00 with capacity 4
- **THEN** volunteers can see it with 4 places free

### Requirement: Sub-options
A shift MAY have sub-options. Each sub-option has a name, its own capacity and an optional start and end time inside the shift's times. Without times, it lasts the whole shift. When a shift has sub-options, its capacity SHALL be the sum of their capacities.

#### Scenario: Shift with timed sub-options
- **WHEN** an organiser adds "Kitchen 09:00–11:00" (2) and "Front desk 11:00–13:00" (1) to a shift
- **THEN** the shift shows 3 places, and each sub-option shows its own times and free places

### Requirement: Time zone
Each instance SHALL have one time zone, set at deploy time. All shift and sub-option times SHALL be entered and shown in that zone, including across clock changes, and the zone SHALL be labelled where times are shown.

#### Scenario: Across a clock change
- **WHEN** an instance in `Europe/London` has shifts at 09:00 on the Saturdays before and after the clocks change
- **THEN** both are shown, and sent in invites, as 09:00 local time

### Requirement: Safe edits
An organiser SHALL NOT be able to reduce a capacity below the number already signed up, or delete a sub-option that has sign-ups, without first removing those sign-ups.

#### Scenario: Shrinking a full shift
- **WHEN** an organiser sets capacity 2 on a shift that has 3 sign-ups
- **THEN** the edit is rejected with a message saying how many sign-ups there are

### Requirement: View sign-ups
Organisers SHALL see who has signed up to each shift and sub-option, and SHALL be able to remove a sign-up.

#### Scenario: Remove a volunteer
- **WHEN** an organiser removes a sign-up
- **THEN** the place becomes free
