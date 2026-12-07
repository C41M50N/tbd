# CI

GitHub Actions runs two workflows:

| Workflow                 | Runs on                                       | What it checks                                                         |
| ------------------------ | --------------------------------------------- | ---------------------------------------------------------------------- |
| `CI` → `check`           | Every push to any branch                      | Lint, format, typecheck, production build                              |
| `CI` → `test`            | Every push to any branch                      | Tests                                                                  |
| `CI` → `migrations`      | Every push to any branch                      | Migration files, schema drift, applying every migration to Postgres 18 |
| `Dependency maintenance` | 03:00 UTC on the 1st of each month, or manual | Opens a PR with in-range updates and `bun audit` fixes                 |

Require the `CI` jobs in your repository's branch protection rules if you want
them to block merges.

## Placeholder config

CI has no `.env`, and varlock refuses to load without the variables
`.env.schema` marks `@required`. The setup action
([`.github/setup/action.yml`](../.github/setup/action.yml)) writes a
placeholder for each one. **When you add a new `@required` variable, add a
placeholder there too**, or every CI step that loads config fails. If it's
non-sensitive, the Docker build inlines it, so it also needs an `ARG` in the
`Dockerfile`; CI doesn't build the image, so nothing checks that.

## Migrations job

Production runs `bun run db:migrate` right before each deploy, so this job is
where a bad migration should fail instead. Most checks live in
[`scripts/check-migrations.ts`](../scripts/check-migrations.ts), which compares
the branch with `main`, or a push to `main` with the commit before it. After a
force push to `main`, it fetches the previous commit by SHA, and fails if it
can't rather than compare with the wrong commit. The job fails when:

- `drizzle-kit check` reports a problem with the snapshots or journal.
- A `.sql` file in `drizzle/` has no journal entry, so it would never run. (A
  journal entry with no file makes the migrate step below fail.)
- A migration or journal entry that's already on `main` was edited, renamed,
  reordered, or deleted. Production has applied it. Add a new migration instead.
  A branch stacked on one that was squash-merged still carries that branch's
  migration; it counts as applied as long as it matches `main`'s copy.
- A new migration isn't newer than the latest one on `main`. drizzle's migrator
  only runs journal entries with a later `when` than the last one it applied,
  so production would skip it and report success. This happens when a branch
  generates a migration and `main` merges a newer one first: rebase, delete the
  branch's migration, and generate it again.
- `bun run db:generate` would produce a migration, meaning the schema in
  `src/lib/db` changed without one. This includes an ambiguous rename, which
  drizzle-kit can only resolve interactively, so run `bun run db:generate`
  locally and answer its prompt.
- Applying every migration to an empty Postgres 18 database fails.

An empty database can't show what fails against real data, so new migrations
get a warning annotation and a row in the run summary for statements that:

- delete data (`DROP`, `TRUNCATE`, `DELETE FROM`) or rewrite a column's type,
- fail on existing rows: `SET NOT NULL`, a `NOT NULL` column with no default,
  or a unique index, unique constraint, or foreign key on a table the migration
  doesn't create,
- rename something, which breaks the app version still serving traffic until
  the deploy finishes.

Warnings don't fail the job, because some are intended, but review each one
before merging.

## Dependency maintenance PRs

The `update` job runs taze and `bun audit fix`, then lint, format check,
typecheck, tests, and the build, all with read-only repository access. It hands
its change to the `pull-request` job as a patch, and that job, which runs no
dependency code, opens the PR.

taze leaves exact pins alone, but `bun audit fix` moves one when that's the only
fix. The PR body lists any exact pins it moved so you can verify whether a
pinned package needs to stay in lockstep with other packages or the `Dockerfile`.

The PR is opened with `GITHUB_TOKEN`. For that to work, enable **Settings →
Actions → General → Allow GitHub Actions to create and approve pull requests**.
Pushes made with `GITHUB_TOKEN` don't trigger other workflows, so the job
dispatches `CI` on the PR branch itself.
