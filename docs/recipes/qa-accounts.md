# Worked recipe: throwaway QA accounts

This recipe adds a local CLI (`bun run qa:account`) that mints and cleans up throwaway authenticated accounts for Playwright and agentic QA without touching real user sessions or production data.

Security and isolation properties:

- **Isolated Better Auth instance:** uses `testUtils()` only inside `scripts/qa-account/accounts.ts` — never in `src/features/auth/server.ts`.
- **Non-renewing short-lived sessions:** pairs a 12-hour session with a signed `dontRememberToken` cookie so Better Auth does not roll the session forward to its default 7-day lifetime.
- **Private `storageState` files outside the repo:** writes Playwright cookies to `~/.local/state/tbd-qa/<accountId>.json` with `0o700` directory permissions and `{ flag: 'wx', mode: 0o600 }` file creation so credentials cannot be committed or overwritten with looser permissions.
- **Driver-parsed database guard:** parses `DATABASE_URL` with `new Client({ connectionString })` from `pg` and checks `host`, `port`, and `database` against a hardcoded development allowlist in code, blocking `?host=` query-parameter overrides and preventing a wrong environment from approving itself.
- **Reserved `.test` email suffix and row-locked deletion:** every QA user ends in `@qa.tbd.test` and deletion locks the `user` row (`FOR UPDATE`) and verifies the suffix before deleting.

## 1. Add the database guard

Create `scripts/qa-account/database-guard.ts` and replace `APPROVED_DATABASE` with your development database's host, port, and name:

```ts
import { Client } from 'pg';

/** Development's Postgres. Keep this hardcoded so a wrong environment can't approve itself. */
const APPROVED_DATABASE = { host: 'localhost', port: 5432, database: 'tbd_dev' };

/**
 * Checks where the driver would connect, not what the URL appears to say: pg
 * lets query parameters such as `?host=` override the URL's own host and port.
 * Nothing connects here.
 */
export function assertApprovedDatabase(databaseUrl: string): void {
  const { host, port, database } = new Client({ connectionString: databaseUrl });

  if (host !== APPROVED_DATABASE.host || port !== APPROVED_DATABASE.port || database !== APPROVED_DATABASE.database) {
    throw new Error(
      'DATABASE_URL is not the approved development database, so nothing was changed. ' +
        'If that database moved, update APPROVED_DATABASE in scripts/qa-account/database-guard.ts.',
    );
  }
}
```

## 2. Add the login file helper

Create `scripts/qa-account/login-file.ts`:

```ts
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import type { TestCookie } from 'better-auth/plugins';

// Outside the repo, so a login can't be committed.
const LOGIN_DIR = path.join(homedir(), '.local', 'state', 'tbd-qa');

function getLoginFilePath(accountId: string): string {
  // The ID comes from the command line, so it must not be able to name another path.
  if (!/^[0-9A-Za-z]+$/.test(accountId)) {
    throw new Error(`"${accountId}" is not an account ID.`);
  }

  return path.join(LOGIN_DIR, `${accountId}.json`);
}

/** Writes a Playwright storage state that only the current OS user can read. */
export async function writeLoginFile(accountId: string, cookies: TestCookie[]): Promise<string> {
  const filePath = getLoginFilePath(accountId);

  await mkdir(LOGIN_DIR, { recursive: true, mode: 0o700 });
  // `wx` refuses an existing file, whose looser permissions would be kept.
  await writeFile(filePath, JSON.stringify({ cookies, origins: [] }), { flag: 'wx', mode: 0o600 });

  return filePath;
}

/** Succeeds if the file is already gone. */
export async function deleteLoginFile(accountId: string): Promise<void> {
  await rm(getLoginFilePath(accountId), { force: true });
}
```

## 3. Add account creation, deletion, and pruning

Create `scripts/qa-account/accounts.ts`:

```ts
import { randomBytes } from 'node:crypto';

import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { makeSignature } from 'better-auth/crypto';
import { testUtils } from 'better-auth/plugins';
import { and, asc, eq, gt, like, lt } from 'drizzle-orm';
import { ENV } from 'varlock/env';

import { db, type DbExecutor, type DbTransaction } from '@/lib/db';
import * as authSchema from '@/lib/db/auth-schema';

const { session, user } = authSchema;

export const qaSeedValues = ['standard', 'empty'] as const;

export type QaSeed = (typeof qaSeedValues)[number];

/** `.test` is reserved, so nobody can own one of these addresses or sign in to Google with it. */
const QA_EMAIL_SUFFIX = '@qa.tbd.test';

const SESSION_SECONDS = 12 * 60 * 60;

/**
 * Only this script loads this auth setup. `testUtils` can sign in as anyone,
 * so it must never be added to `src/features/auth/server.ts`. The secret, URL,
 * and any cookie options must match that file, or the app rejects the login.
 * Invite hooks (if used) are left out because QA emails never have an invite.
 */
function createQaAuth(database: DbExecutor) {
  return betterAuth({
    secret: ENV.BETTER_AUTH_SECRET,
    baseURL: ENV.BETTER_AUTH_URL,
    database: drizzleAdapter(database, { provider: 'pg', schema: authSchema }),
    session: { expiresIn: SESSION_SECONDS },
    plugins: [testUtils()],
  });
}

/** Insert realistic fictional data for `standard` QA runs here. */
async function insertStandardSeed(_transaction: DbTransaction, _userId: string): Promise<void> {
  // Insert seed rows for your app's tables inside `transaction` so the user,
  // seed data, and session commit atomically.
}

/** Creates the account, its seed data, and its session together, or none of them. */
export async function createQaAccount(seed: QaSeed) {
  return db.transaction(async (transaction) => {
    const context = await createQaAuth(transaction).$context;
    const runId = randomBytes(6).toString('hex');
    const { id } = await context.test.saveUser(
      context.test.createUser({ email: `${runId}${QA_EMAIL_SUFFIX}`, name: 'QA Tester' }),
    );

    if (seed === 'standard') {
      await insertStandardSeed(transaction, id);
    }

    const account = await lockQaAccount(transaction, id);

    if (!account) {
      throw new Error(`QA account ${id} wasn't saved.`);
    }

    const login = await context.test.login({ userId: account.id });
    const [sessionCookie] = login.cookies;

    // The app renews sessions to its own 7-day lifetime, and a 12-hour session
    // looks due for renewal on first use. This cookie turns renewal off.
    const doNotRenewCookie = {
      ...sessionCookie,
      name: context.authCookies.dontRememberToken.name,
      value: `true.${await makeSignature('true', context.secret)}`,
    };

    return {
      id: account.id,
      email: account.email,
      expiresAt: login.session.expiresAt,
      cookies: [sessionCookie, doNotRenewCookie],
    };
  });
}

/** Deletes an account and everything it owns (via ON DELETE CASCADE). Returns false when already gone. */
export async function deleteQaAccount(accountId: string): Promise<boolean> {
  return db.transaction(async (transaction) => {
    const account = await lockQaAccount(transaction, accountId);

    if (!account) {
      return false;
    }

    await transaction.delete(user).where(eq(user.id, account.id));

    return true;
  });
}

/** Accounts old enough that their original session has expired. Some may still be in use. */
export async function listOldQaAccountIds(): Promise<string[]> {
  const accounts = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(like(user.email, `%${QA_EMAIL_SUFFIX}`), lt(user.createdAt, new Date(Date.now() - SESSION_SECONDS * 1000))),
    )
    .orderBy(asc(user.createdAt));

  return accounts.map(({ id }) => id);
}

/** Deletes an account unless it has an unexpired session. Returns whether it's gone. */
export async function deleteQaAccountIfUnused(accountId: string): Promise<boolean> {
  return db.transaction(async (transaction) => {
    const account = await lockQaAccount(transaction, accountId);

    if (!account) {
      return true;
    }

    if (await hasLiveSession(transaction, account.id)) {
      return false;
    }

    await transaction.delete(user).where(eq(user.id, account.id));

    return true;
  });
}

/**
 * Looks up an account by ID and throws if it isn't a QA account. The row lock
 * stops concurrent writes for the user until the transaction ends.
 */
async function lockQaAccount(transaction: DbTransaction, accountId: string) {
  const [account] = await transaction
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(eq(user.id, accountId))
    .for('update');

  if (account && !account.email.endsWith(QA_EMAIL_SUFFIX)) {
    throw new Error(`${accountId} is not a QA account.`);
  }

  return account ?? null;
}

async function hasLiveSession(transaction: DbTransaction, accountId: string): Promise<boolean> {
  const sessions = await transaction
    .select({ id: session.id })
    .from(session)
    .where(and(eq(session.userId, accountId), gt(session.expiresAt, new Date())))
    .limit(1);

  return sessions.length > 0;
}
```

If your app later adds background jobs tied to a user, check for recently updated queued/running jobs inside `deleteQaAccount` and `deleteQaAccountIfUnused` before deleting the `user` row (with a staleness cutoff such as 1 hour so an abandoned job cannot block cleanup forever).

## 4. Add the CLI and script

Create `scripts/qa-account/cli.ts`:

```ts
/**
 * Create and delete throwaway accounts for QA. Run through `bun run qa:account`,
 * which loads the environment with varlock.
 *
 *   bun run qa:account create --seed standard|empty
 *   bun run qa:account delete <id>
 *   bun run qa:account prune
 */
import { parseArgs } from 'node:util';

import { ENV } from 'varlock/env';

import { db } from '@/lib/db';

import {
  createQaAccount,
  deleteQaAccount,
  deleteQaAccountIfUnused,
  listOldQaAccountIds,
  type QaSeed,
  qaSeedValues,
} from './accounts';
import { assertApprovedDatabase } from './database-guard';
import { deleteLoginFile, writeLoginFile } from './login-file';

const USAGE = `Usage:
  bun run qa:account create --seed ${qaSeedValues.join('|')}
  bun run qa:account delete <id>
  bun run qa:account prune`;

class UsageError extends Error {}

function parseCommandLine(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { seed: { type: 'string' } },
    });
  } catch (error) {
    throw new UsageError(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  }
}

function isQaSeed(value: string | undefined): value is QaSeed {
  return qaSeedValues.some((seed) => seed === value);
}

async function create(seed: QaSeed): Promise<void> {
  const { cookies, ...account } = await createQaAccount(seed);

  let loginFile: string;

  try {
    loginFile = await writeLoginFile(account.id, cookies);
  } catch (error) {
    // Nobody can sign in to the account without its login file.
    await deleteQaAccount(account.id);
    throw error;
  }

  console.log(JSON.stringify({ ...account, seed, loginFile }, null, 2));
}

async function remove(accountId: string): Promise<void> {
  const deleted = await deleteQaAccount(accountId);

  // Also runs when the account is already gone, so a failed cleanup can be retried.
  await deleteLoginFile(accountId);
  console.log(
    deleted ? `Deleted ${accountId}.` : `${accountId} doesn't exist. Removed its login file if there was one.`,
  );
}

async function prune(): Promise<void> {
  const accountIds = await listOldQaAccountIds();
  let deleted = 0;

  for (const accountId of accountIds) {
    if (await deleteQaAccountIfUnused(accountId)) {
      await deleteLoginFile(accountId);
      deleted += 1;
    } else {
      console.log(`Skipped ${accountId}, which is still in use.`);
    }
  }

  console.log(`Deleted ${deleted} of ${accountIds.length} old QA accounts.`);
}

async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseCommandLine(argv);
  const [command, accountId, ...extra] = positionals;

  assertApprovedDatabase(ENV.DATABASE_URL);

  if (command === 'create' && accountId === undefined && isQaSeed(values.seed)) {
    return create(values.seed);
  }

  if (command === 'delete' && accountId !== undefined && extra.length === 0 && values.seed === undefined) {
    return remove(accountId);
  }

  if (command === 'prune' && accountId === undefined && values.seed === undefined) {
    return prune();
  }

  throw new UsageError(USAGE);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof UsageError ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
```

Add the script to `package.json`:

```json
{
  "scripts": {
    "qa:account": "varlock run -- bun scripts/qa-account/cli.ts"
  }
}
```

## 5. Use with Playwright

Create a throwaway account, pass its `loginFile` to Playwright as `storageState`, and delete it when done:

```bash
bun run qa:account create --seed standard
bun run qa:account create --seed empty
bun run qa:account delete <id>
bun run qa:account prune   # removes expired accounts left behind by failed runs
```

```ts
const context = await browser.newContext({
  storageState: loginFile,
  viewport: { width: 1366, height: 768 },
});
```

Operational reminders:

- **Protect session files:** never print, copy, or commit login files, cookies, tokens, or `.env.local`.
- **Watch `context.request` errors:** Playwright's `context.request` can include request cookies in failure output. Catch failed API calls and log only the first line of the error; if a cookie ever appears in output, delete that QA account immediately. Against local Portless HTTPS (`https://tbd.localhost`), pass `NODE_EXTRA_CA_CERTS=$HOME/.portless/ca.pem` for `context.request` (page navigation does not need it).
- **Test privacy isolation:** mint two accounts and confirm one cannot view, edit, or delete records owned by the other.
- **Reload to verify persistence:** a toast or click response is not proof of persistence — reload the page to confirm saved state.
- **Know what isn't covered:** QA accounts bypass Google OAuth and any [invite-only sign-up gate](./invite-only-signup.md), so test those flows separately.
