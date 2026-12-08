# Supabase migration history drift

**Status:** documented for recovery planning only. No migration was applied, renamed, replayed, or edited as part of this change.

## Verified differences

The live Supabase migration history previously inspected for this project contains entries that do not have a same-version, same-name migration file in this repository:

| Live migration version | Live migration name               | Repository status                                                                         |
| ---------------------- | --------------------------------- | ----------------------------------------------------------------------------------------- |
| `20261128115103`       | `realtime_catalog_and_fk_indexes` | No matching migration filename found                                                      |
| `20261128115922`       | `staff_access_requests`           | No matching migration filename found                                                      |
| `20261128122020`       | `flexible_order_status_updates`   | No matching migration filename found                                                      |
| `20261207002429`       | `product_reviews_moderation`      | Related repository file is `20261206000200_product_reviews.sql`; version/name differ      |
| `20261207002430`       | `account_profile_settings`        | Related repository file is `20261207020700_account_profile_settings.sql`; version differs |

The repository currently tracks the related files under their existing names. A filename similarity is not proof that the SQL is equivalent to the live migration.

## Safe reconciliation procedure

1. Export the live schema and capture the complete `supabase_migrations.schema_migrations` history from the intended Supabase project.
2. Retrieve the exact SQL originally applied for each unmatched live version from the deployment source, backup, or reviewed change record.
3. Compare each SQL statement against the live schema, policies, triggers, functions, grants, and indexes.
4. Restore missing historical migration files only when their exact contents are verified. If exact SQL cannot be recovered, add a clearly labelled baseline/reconciliation document rather than fabricating historical SQL.
5. Validate the resulting migration sequence against a disposable Supabase project or local database before considering any production action.
6. Do not run `supabase db push`, reset, repair, or reapply production migrations until the comparison is reviewed and explicitly approved.

## Scope of this change

This document does not change production data or database state. It intentionally does not attempt to mark migrations as applied or create replacement SQL from inferred schema.
