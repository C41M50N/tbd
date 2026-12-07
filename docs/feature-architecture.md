# Feature architecture

Organize product code by feature under `src/features/`, then split into vertical slices when a feature becomes too broad to scan comfortably.

```text
src/features/<feature>/
  <slice>/
    api.ts
    model.ts
    queries.ts
    repository.ts
    schema.ts
    service.ts
    components/
    hooks/
    providers/
```

Single-slice features (such as `src/features/auth/` or the small slice in [Authenticated notes](recipes/notes.md)) can keep these files directly at the feature root and move into `<slice>/` folders only when the feature grows.

Files are optional. Add a layer only when the slice needs it:

- `model.ts` owns dependency-light domain values, types, and rules.
- `schema.ts` validates inputs at a boundary (for example with Zod) and consumes values from `model.ts`.
- `api.ts` defines TanStack Start server functions, authentication (`requireAuthMiddleware`), input validation, and error mapping (`withUserFacingErrors` from `src/lib/errors.ts`). Keep handlers thin.
- `repository.ts` owns database reads, writes, transactions (`DbExecutor` / `DbTransaction` from `src/lib/db`), and ownership filters.
- `service.ts` coordinates multi-step workflows, sibling repositories, background jobs, or external systems. Do not add a pass-through service for simple CRUD.
- `queries.ts` owns TanStack Query keys, query options, and cache-facing result types and updaters.
- `providers/` holds adapters for interchangeable third-party sources. See [Providers and third-party clients](#providers-and-third-party-clients).
- `components/` and `hooks/` keep their usual UI and client orchestration roles.

A slice may keep other small modules at its root when they have one clear job, such as `safe-redirect.ts` in `src/features/auth/`. Name them after what they own.

## Dependency direction

The normal dependency direction is:

```text
route/component -> hook/query -> api -> repository -> database
                                 api -> service -> repository -> database
                                        service -> provider
```

Cross-slice composition should be explicit:

- A `service.ts` may call repositories from sibling slices to assemble a workflow or composite view.
- Repositories must not call services or `api.ts`.
- Prefer direct imports over feature-wide barrel files so the owning slice remains visible at each call site.

## Domain ownership

Domain values and types belong to the feature, not to the persistence layer. Drizzle schemas under `src/lib/db/` may import a feature's `model.ts` to type a column; feature models, UI, validation schemas, and queries must not import a Drizzle schema to obtain a business type.

```text
feature/model.ts -> validation schema
feature/model.ts -> Drizzle schema -> repository
```

This keeps browser-safe domain code independent of the database and gives validation, persistence, and UI one source of truth. Database record types inferred with `$inferSelect` may stay in `repository.ts` because they describe persistence results.

## Routes

Route files under `src/routes/` wire a URL to a feature: search-param validation, `beforeLoad`/loader, and one feature component. Editing workflows, state machines, and dialogs live in the feature slice, where tests can import them without importing a route.

See [TanStack Start + Router](tech-stack/tanstack-start-router.md) for rendering and route conventions, and [TanStack Start x Query](tech-stack/tanstack-start-query.md) for the loader and cache pattern.

## Providers and third-party clients

- When a slice can get or send the same thing through more than one external source, put one adapter per source in `providers/` behind a shared function type in `providers/types.ts`. The service decides the order and fallback.
- When more than one slice uses the same third-party client, construct it in one place under `src/lib/` so only one file reads its environment variables.

## Worked example

See [Authenticated notes](recipes/notes.md) for a compact vertical slice showing ownership-scoped database predicates, Zod-validated server functions wrapped in `withUserFacingErrors`, feature-owned Query options, and thin route wiring. When extending an existing feature, start in the slice that owns the behavior rather than accumulating unrelated files at the feature root.
