# Spec Delta

## Purpose
How volunteers find free places on upcoming shifts, sign up and cancel, without any shift going over capacity.

## ADDED Requirements

### Requirement: Browse shifts
Volunteers SHALL see upcoming shifts in time order, with the free places for each shift and sub-option and the volunteer's own sign-ups highlighted. Other volunteers' names SHALL be visible only to organisers.

#### Scenario: List upcoming shifts
- **WHEN** a volunteer opens the app
- **THEN** future shifts are listed soonest first, with free places shown

### Requirement: Sign up
A volunteer SHALL be able to sign up for a shift that has free places. If the shift has sub-options, the volunteer SHALL pick one that has free places. A volunteer SHALL have at most one sign-up per shift.

#### Scenario: Sign up with a sub-option
- **WHEN** a volunteer signs up for a shift and picks "Kitchen", which has a free place
- **THEN** the sign-up is confirmed and Kitchen has one fewer free place

### Requirement: Capacity is never exceeded
The number of sign-ups SHALL NOT exceed the capacity of a shift or sub-option, even when people sign up at the same moment.

#### Scenario: Last place race
- **WHEN** two volunteers try to take the last place at the same time
- **THEN** exactly one succeeds, and the other is told the shift is full

### Requirement: Cancel
A volunteer SHALL be able to cancel their own sign-up until the shift starts.

#### Scenario: Cancel before start
- **WHEN** a volunteer cancels a sign-up for a future shift
- **THEN** the sign-up is removed and the place becomes free
