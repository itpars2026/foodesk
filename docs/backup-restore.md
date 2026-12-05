# Backup and Recovery

## Backup scope

A recoverable deployment requires:

- PostgreSQL database backup.
- Database role and privilege configuration.
- Docker Compose configuration.
- Environment configuration.
- Protected secret files.
- Uploaded media where applicable.
- Exact deployed release SHA and image identifiers.

A database dump alone is not a complete infrastructure backup.

## Database backup format

Use PostgreSQL custom-format backups created with pg_dump -Fc.

Protect backup files with restrictive filesystem permissions.

Never commit backups or credentials to Git.

## Backup validation

Verify each database archive with:

    pg_restore --list database.dump

Archive listing verifies readability of the archive metadata.
It does not prove that the database can be restored successfully.

## Restore verification

Before approving a risky deployment:

1. Create an isolated PostgreSQL 17 recovery environment.
2. Ensure it has no connection to Production networks.
3. Restore the selected database archive.
4. Verify schema objects and migrations.
5. Verify representative table row counts.
6. Verify database constraints and triggers.
7. Verify reservation totals and history.
8. Verify role ownership and permissions separately.
9. Record the restore duration and result.
10. Remove the temporary environment after verification.

Never test restoration by overwriting the live database.

Restore commands must stop when a database error occurs.

## Database role recovery

Application database dumps do not automatically provide
a complete backup of PostgreSQL cluster-wide roles.

Maintain a separate protected procedure for recovering:

- Administrative roles.
- Migrator roles.
- Runtime roles.
- Object ownership.
- Default privileges.
- Database connection permissions.

## Migration rollback

Application image rollback and database recovery are
different operations.

Migration food.0020 replaces unconditional holiday date uniqueness
with uniqueness restricted to active holiday records.

After multiple holiday records exist for the same date,
reversing this migration may fail.

Never delete historical holiday records merely to make
a reverse migration succeed.

Prefer a reviewed forward fix or a coordinated recovery
using a verified pre-migration backup.

Restoring a pre-migration database may discard subsequent writes.
Assess data loss and obtain explicit approval before recovery.

## Current verification status

Recovery rehearsal completed on 2026-12-05.

### Verified results

- Staging database archive restored successfully.
- All 28 public table row counts matched the source.
- Original table ownership and application ACLs were preserved.
- Financial test archive restored successfully.
- All 28 table content fingerprints matched.
- All 27 sequence states matched.
- Seven financial reservation revisions were preserved.
- Final payable amount remained 145,000 Toman.
- All three holiday protection triggers were preserved.
- Legacy recovery database contained 28 tables and 45 migrations,
  with original administrative ownership.

### Limitations

The financial dataset was synthetic.
The legacy database structure was verified, but a separate
full-content comparison was not performed.

Database recovery does not prove complete infrastructure recovery.
Production database restoration, media recovery, secret recovery
and automated cluster-role reconstruction remain unverified.

Production and Staging health checks passed after the rehearsal.

## Production recovery rehearsals

Date: 2026-12-05

Two isolated PostgreSQL 17 recovery environments were
restored from a real Production database archive.

Verified results:

- Original database: 28 application tables and 27 sequences.
- Original migration history: 45 applied migrations.
- Target migration history: 54 applied migrations.
- Nine migrations completed using the restricted migrator.
- Application table ownership assigned to foodesk_migrator.
- Restricted runtime permissions validated.
- SCRAM authentication validated.
- Original application data preserved during hardening.
- Reservation history and financial totals preserved.
- All three holiday protection triggers enabled.
- Both recovery environments produced matching application
  table and sequence fingerprints after migration,
  excluding migration execution timestamps.

The live Production database was not modified.

These rehearsals supersede the earlier limitation concerning
Production database restoration and content comparison.

Complete infrastructure recovery, off-site backup validation,
media restoration and secret recovery remain separate tasks.

See [Production Deployment](production-deployment.md).

## Final Production deployment verification

Date: 2026-12-05

The final pre-deployment Production archive was restored
successfully in an isolated PostgreSQL environment.

Verified before and after deployment:

| Metric | Before | After |
|---|---:|---:|
| Reservations | 1433 | 1433 |
| Active reservations | 1213 | 1213 |
| Cancelled reservations | 220 | 220 |
| Reservation revisions | 1893 | 1893 |
| Current revisions | 1433 | 1433 |
| SQL financial audit total (Toman) | 440231000 | 440231000 |

Reservation and reservation-history fingerprints matched.

The new holiday attribution column was excluded from
the history fingerprint to compare equivalent schemas.

The SQL financial audit establishes equality before and
after deployment. Its calculation is not an independent
certification of payroll billing totals.
