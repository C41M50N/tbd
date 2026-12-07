# Worked recipe: Railway Infrastructure as Code

This recipe defines a minimal two-environment Railway setup (`development` and `production`) in `.railway/railway.ts` using Railway Infrastructure as Code (IaC), matching the starter's `Dockerfile`, `/api/health` endpoint, Drizzle migrations, and Varlock environment schema.

| Environment   | Contents                                                                |
| ------------- | ----------------------------------------------------------------------- |
| `development` | `Postgres` only, for local dev. Reachable through its public TCP proxy. |
| `production`  | The app service and private-only `Postgres`.                            |

## 1. Prerequisites

Install the [Railway CLI](https://docs.railway.com/guides/cli), log in, and add the `railway` dev dependency so `.railway/railway.ts` has the `railway/iac` SDK types:

```bash
bun add -d railway
```

`.dockerignore` already excludes `.railway`, so your IaC file never enters the Docker image.

## 2. Define `.railway/railway.ts`

Create `.railway/railway.ts` and replace the project name, GitHub repository, region, and production domain with your own values:

```ts
import { defineRailway, github, postgres, preserve, project, service } from 'railway/iac';

// One file describes both environments:
//   development: only the Postgres database used by local dev (`bun run dev`).
//   production:  the app service and its private Postgres database.
//
// Each service's `env` block is its complete variable list: any variable
// present in Railway that is omitted here is deleted on apply. Declare secrets
// with preserve() so their values stay in Railway and out of source control.

const REGION = 'us-east4-eqdc4a';
const PRODUCTION_DOMAIN = 'app.example.com';

export default defineRailway((ctx) => {
  if (!ctx.isEnvironment('production')) {
    const db = postgres('Postgres', { region: REGION });
    // Local dev connects through the public TCP proxy.
    db.networking = { privateNetworkEndpoint: 'postgres', tcpProxies: { '5432': {} } };

    return project('MyApp', {
      resources: [db],
    });
  }

  const db = postgres('Postgres', { region: REGION });
  db.networking = { privateNetworkEndpoint: 'postgres' };

  const app = service('MyApp', {
    source: github('owner/repo', { branch: 'main' }),
    build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
    preDeploy: 'bun run db:migrate',
    start: 'bun run start',
    healthcheck: '/api/health',
    healthcheckTimeout: 120,
    replicas: { [REGION]: 1 },
    // Register the custom domain on the service first (see "Custom domains");
    // declaring it here keeps later applies from dropping it.
    domains: [{ domain: PRODUCTION_DOMAIN, port: 3000 }],
    env: {
      PORT: '3000',
      DATABASE_URL: db.env.DATABASE_URL,
      BETTER_AUTH_URL: `https://${PRODUCTION_DOMAIN}`,
      BETTER_AUTH_SECRET: preserve(),
      GOOGLE_CLIENT_ID: preserve(),
      GOOGLE_CLIENT_SECRET: preserve(),
    },
  });

  return project('MyApp', {
    resources: [app, db],
  });
});
```

Every push to `main` builds `Dockerfile`, runs `bun run db:migrate` as the pre-deploy command, and switches traffic only after `/api/health` returns `200` (confirming the server is up and can reach Postgres).

## 3. First-time provisioning

Starting from a fresh starter with no Railway project yet:

1. **Create the project and environments:** Create `MyApp` in Railway (via `railway init` or the dashboard) with `development` and `production` environments, then link the repository:

   ```bash
   railway link --project MyApp --environment development
   ```

2. **Provision the `development` database:** Plan and apply the `development` environment, then copy its public `DATABASE_URL` into your local `.env.local`:

   ```bash
   railway config plan --environment development
   railway config apply --environment development
   ```

3. **Provision `production`:** For the very first apply, omit `domains` from the `app` service if you have not registered the custom domain on the service yet. Plan and apply `production`:

   ```bash
   railway config plan --environment production
   railway config apply --environment production
   ```

4. **Set initial values for `preserve()` variables:** `preserve()` keeps existing values in Railway rather than provisioning credentials for you. Populate every preserved variable before your first real deploy:

   ```bash
   railway variable set --environment production --service MyApp \
     BETTER_AUTH_SECRET=... \
     GOOGLE_CLIENT_ID=... \
     GOOGLE_CLIENT_SECRET=...
   ```

   Because `GOOGLE_CLIENT_ID` is non-sensitive and baked into the Docker image at build time, trigger a redeploy after setting it.

5. **Attach your custom domain:** Register the domain on the `MyApp` service (see [Custom domains and networking](#6-custom-domains-and-networking)), then add `domains: [{ domain: PRODUCTION_DOMAIN, port: 3000 }]` to `.railway/railway.ts` and re-apply so later plans keep it.

## 4. Ongoing infrastructure changes

After initial provisioning, review the plan for both environments before applying any change:

```bash
railway config plan --environment production
railway config plan --environment development   # should stay "up to date"
railway config apply --environment production
```

Always read the full plan before running `apply`:

- Each service's `env` block is treated as its complete managed variable list — **any resource or service variable present in Railway but omitted from `.railway/railway.ts` will be deleted on apply**.
- Keep `development` planning as "up to date" unless you intentionally want to change the local development database.

## 5. Secrets, Varlock, and `Dockerfile`

Secrets live only in Railway. Declaring a variable with `preserve()` keeps whatever value is set in Railway without committing it to source control. Set or rotate a preserved variable with the CLI:

```bash
railway variable set --environment production --service MyApp BETTER_AUTH_SECRET=...
```

`.env.schema` is the source of truth for every variable the app reads. Keep four places in sync whenever you add a new variable:

1. **`.env.schema`** — declare the variable, whether it is `@required` or `@optional`, and whether it is `@sensitive`.
2. **`.railway/railway.ts`** — add a literal/reference for config or `preserve()` for a secret, otherwise the next `railway config apply` deletes it.
3. **`Dockerfile`** — Varlock's Vite plugin inlines every **non-sensitive** `ENV.*` read into `dist/` (both client and server bundles) at build time, so those values are baked into the image and changing one requires a rebuild. Railway only passes a variable into the Docker build if the `Dockerfile` declares an `ARG` for it (such as `ARG BETTER_AUTH_URL` and `ARG GOOGLE_CLIENT_ID`). **Sensitive** variables (`@sensitive`) are never inlined and are read at runtime through `varlock run`. The build still validates `.env.schema`, so every `@required @sensitive` variable needs a throwaway placeholder in the `Dockerfile` `RUN ... bun run build` step instead of an `ARG`.
4. **`.github/setup/action.yml`** — add a placeholder for every new `@required` variable so CI can load config (see [CI](../ci.md#placeholder-config)).

## 6. Custom domains and networking

Railway IaC does not manage everything automatically:

- **Custom domains:** Register the domain on the service first (in the Railway dashboard or with `railway domain`), configure DNS, and then declare it in `domains` in `.railway/railway.ts` so subsequent applies preserve it instead of removing it.
- **Public proxies and generated domains:** Production Postgres should stay on the private network only — do not add TCP proxies or generated `*.up.railway.app` domains to production databases. To run one-off admin scripts against production (such as an invite CLI), shell into the app container with `railway ssh --environment production --service MyApp`.

## 7. Postgres major-version pins and upgrades

The SDK's `postgres()` helper defaults to the SDK's current major version (for example, Postgres 18). If a database was originally created on an older major version (such as Postgres 17), pin its image explicitly with `database()` instead of `postgres()`:

```ts
import { database } from 'railway/iac';

const POSTGRES_17_IMAGE = 'ghcr.io/railwayapp-templates/postgres-ssl:17';

const db = database('Postgres', 'postgres', {
  image: POSTGRES_17_IMAGE,
  output: 'DATABASE_URL',
  defaultMountPath: '/var/lib/postgresql/data',
  region: REGION,
});
```

Switching back to `postgres()` (or bumping the image tag) before upgrading the data directory would swap the container image underneath files the newer Postgres major version cannot read. To upgrade:

1. Run Railway's in-place upgrade in the dashboard (**Database → Config → Major Version Upgrade**).
2. Switch back to `postgres('Postgres', { region: REGION })` (or update the pinned image) in `.railway/railway.ts` to match the upgraded major version.
3. Run `railway config plan` and confirm it reports "up to date".
