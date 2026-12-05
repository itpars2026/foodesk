# Organizational Holiday Management

## Permissions

Holiday management is available to authorized HR Food managers
and Super Admin users.

Employee accounts cannot create or revoke organizational holidays.

Permissions are enforced by the Backend.

## Business rules

- A holiday may be registered for today or a past date.
- Future holiday registration is rejected by the management API.
- Holiday revocation is allowed only for past dates.
- Thursday is a working day unless declared a holiday.
- Friday is a non-working day.
- Active holidays prevent new reservations.
- Reservation deadlines use the last preceding working day.

## Holiday creation

Creating an organizational holiday automatically cancels
active reservations for all menu categories on that date.

Cancellation includes:

- Main meals.
- Side items.
- Drinks.
- Multiple optional selections.

Cancelled reservations have zero payable cost.

Original reservation prices, quantities and historical revisions
are preserved.

## Holiday revocation

Revocation restores only reservations automatically cancelled
by that specific holiday.

Manually cancelled reservations are not restored.

Restoration preserves:

- Original food price.
- Original side and drink prices.
- Original quantities.
- Building information.
- Reservation history.

Restoration and holiday deactivation execute in one transaction.

## Holiday recreation

An inactive holiday cannot be reactivated.

A new holiday record may be created for the same date
after the previous holiday has been revoked.

PostgreSQL permits at most one active holiday per date.

Historical holiday records remain stored.

## Database safeguards

| Migration | Purpose |
|---|---|
| 0015 | Protect holiday date and creator |
| 0016 | Add holiday cancellation state and audit fields |
| 0017 | Record holiday attribution on reservation revisions |
| 0018 | Prevent physical holiday deletion |
| 0019 | Protect cancellation state transitions |
| 0020 | Enforce unique active holiday per date |
| 0021 | Protect insertion state and financial restoration |

Database safeguards reject deactivation while current
holiday-cancelled reservation revisions remain.

These safeguards do not replace the Django business services
or protect against every possible direct database modification.

## Notifications

Holiday creation publishes an organizational holiday notification.

Revocation publishes a notification explaining that affected
reservations have been restored.

Recreation deactivates conflicting previous notifications.

Notification reconciliation uses a PostgreSQL transaction-level
advisory lock keyed by holiday date.

Delayed callbacks reconcile against the current holiday state
rather than blindly publishing an outdated event.

## Frontend

Holiday management is available within the menu and notifications
section of the React application.

The management interface includes:

- Affected reservation preview.
- Financial impact preview.
- Explicit confirmation.
- Active and revoked holiday history.
- Creator and cancellation audit information.
- Holiday revocation preview.

Successful changes trigger reservation data refresh
within the current browser context.

## Known limitations

- Cross-device immediate refresh is not guaranteed.
- Post-commit notification delivery is not durable across
  an application crash.
- Transactional Outbox is a future improvement.
- Concurrent notification callbacks have deterministic
  ordering tests, but real multi-connection notification
  concurrency tests remain pending.
- Reversing migration 0020 can fail after historical
  duplicate holiday dates exist.

## Verification

Local regression results recorded on 2026-12-05:

- Backend: 284 passed.
- Frontend: 163 passed.
- CI/CD integration and simulated E2E: 8 passed.
- Strict OpenAPI validation: passed.

Actual candidate deployment to Staging remains pending.

## Effective menu status and Excel reporting

`MenuStatus.HOLIDAY` (`hol`) represents an effective menu status
derived from an active organizational holiday.

- The Holiday model remains the source of truth.
- The original persisted Menu.status is preserved.
- Direct assignment of `hol` through the menu API is rejected.
- Weekly menu API responses expose the effective status.
- Revoking a holiday restores the original effective menu status.
- No database schema migration is required.

### Excel exports

Daily reservation, procurement and building delivery sheets include
a menu status column.

Active holidays appear with zero food, side and drink quantities,
including dates without a configured menu.

Holiday-only rows do not represent actual employee reservations
or building deliveries.

Personal history exports include the cancellation reason and
monthly counts of reservations cancelled by organizational holidays.

Historical holiday cancellation reasons remain visible after
reservation restoration.

Cancellation records without holiday attribution are not
automatically classified as manual cancellations.

Monthly subsidy rules and financial snapshot calculations
remain unchanged.

### Local validation

- Backend: 287 tests passed.
- Frontend: 163 tests passed across 26 test files.
- Ruff, ESLint, TypeScript and production build passed.
- Strict OpenAPI validation passed.
- Migration check: no changes detected.

Browser-based Staging acceptance and Excel verification are pending.

### Reservation reporting and notification corrections

- Daily Excel reports use reservation status instead of menu status.
- All three daily report sheets use the reservation status column.
- Active and restored reservations are displayed as reserved.
- Organizational holidays are displayed with zero quantities.
- Manually cancelled reservations remain excluded from daily exports.
- Weekly menu API status remains unchanged.
- Holiday notifications no longer contain literal escaped newline markers.
- Core migration 0015 normalizes existing system holiday notifications.
- Notification recipients, read states, timestamps and activation states
  remain unchanged.
- The data correction is idempotent and is not reverted on rollback.

Regression coverage includes:

- Daily Excel before, during and after organizational holidays.
- Holiday creation and cancellation notification formatting.
- Existing notification data normalization and scope isolation.
- Preservation of notification metadata and recipient read states.
