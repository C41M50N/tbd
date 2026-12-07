# Worked recipe: invite-only sign-up gate

This recipe adds an invite-only sign-up gate on top of Better Auth so only pre-approved email addresses can create a new account while `SIGNUP_MODE=invite_only`. Existing accounts are never re-checked and can always sign in.

Key design properties:

- **Verified-email check:** unverified email addresses cannot claim an invite.
- **Gmail normalization:** Gmail (`gmail.com` and `googlemail.com`) ignores dots and `+tag` suffixes in the local part, so variants collapse to one canonical address while other domains keep their local part intact (lowercased).
- **Creation-only gate:** hooking `user.create.before` blocks uninvited sign-ups without affecting returning users.
- **Non-fatal bookkeeping:** recording `acceptedAt` in `user.create.after` logs errors instead of failing a sign-in whose account was already committed.

## 1. Add `SIGNUP_MODE` to `.env.schema`

Append `SIGNUP_MODE` to `.env.schema`:

```dotenv
# @type=enum(open, invite_only)
SIGNUP_MODE=invite_only
```

Because it has a default value (`invite_only`), local development and CI work without setting it.

If you later override `SIGNUP_MODE` in production (for example, setting `SIGNUP_MODE=open` to open registration):

- Add `ARG SIGNUP_MODE` to `Dockerfile`. Because `SIGNUP_MODE` is non-sensitive, Varlock inlines it into `dist/` at build time, so changing it requires a rebuild and redeploy.
- If you use [Railway IaC](./railway.md), declare `SIGNUP_MODE` in `.railway/railway.ts` too so `railway config apply` keeps it.

## 2. Define the `invite` table

Create `src/lib/db/invite-schema.ts`:

```ts
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Emails allowed to create an account while sign-up is invite-only.
 * `email` holds the normalized form from `normalizeInviteEmail`.
 */
export const inviteTable = pgTable('invite', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  /** Free-form context for the owner, such as who the person is. */
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  /** When an account was first created with this email. */
  acceptedAt: timestamp('accepted_at'),
});
```

Export it from `src/lib/db/schema.ts`:

```ts
export * from './auth-schema';
export * from './invite-schema';
```

Generate the migration, review the SQL under `drizzle/`, and apply it:

```bash
bun run db:generate
bun run db:check
bun run db:migrate
```

## 3. Add the invite domain model

Create `src/features/auth/invites/model.ts`:

```ts
/** The OAuth `error` code the login page receives when a sign-up has no invite. */
export const INVITE_REQUIRED_ERROR = 'invite_required';

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The form an invite's email is stored and matched in. Gmail ignores dots and
 * `+tag` suffixes in the local part, and googlemail.com is the same mailbox,
 * so those variants collapse to one address. Other domains keep their local
 * part's dots and `+tag` (lowercased, like the whole address), because those
 * are significant there.
 *
 * Returns null when the input is not an email address.
 */
export function normalizeInviteEmail(email: string): string | null {
  const trimmed = email.trim().toLowerCase();

  if (!EMAIL_PATTERN.test(trimmed)) {
    return null;
  }

  const at = trimmed.lastIndexOf('@');
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);

  if (!GMAIL_DOMAINS.has(domain)) {
    return trimmed;
  }

  const mailbox = local.split('+')[0].replaceAll('.', '');

  return mailbox ? `${mailbox}@gmail.com` : null;
}
```

## 4. Add the invite repository

Create `src/features/auth/invites/repository.ts`:

```ts
import { and, asc, eq, isNull } from 'drizzle-orm';

import { db, type DbExecutor } from '@/lib/db';
import { inviteTable } from '@/lib/db/invite-schema';

// Every function takes an email already passed through `normalizeInviteEmail`.

export type InviteRecord = typeof inviteTable.$inferSelect;

export async function hasInvite(email: string, database: DbExecutor = db): Promise<boolean> {
  const [row] = await database
    .select({ id: inviteTable.id })
    .from(inviteTable)
    .where(eq(inviteTable.email, email))
    .limit(1);

  return row !== undefined;
}

/** Records the first account created from this invite; later sign-ups leave it as is. */
export async function markInviteAccepted(email: string, database: DbExecutor = db): Promise<void> {
  await database
    .update(inviteTable)
    .set({ acceptedAt: new Date() })
    .where(and(eq(inviteTable.email, email), isNull(inviteTable.acceptedAt)));
}

/** Returns null when the email already has an invite. */
export async function createInvite(
  values: { email: string; note: string | null },
  database: DbExecutor = db,
): Promise<InviteRecord | null> {
  const [invite] = await database.insert(inviteTable).values(values).onConflictDoNothing().returning();

  return invite ?? null;
}

export async function listInvites(database: DbExecutor = db): Promise<InviteRecord[]> {
  return database.select().from(inviteTable).orderBy(asc(inviteTable.createdAt));
}

/** Returns the removed invite, or null when the email had none. */
export async function deleteInvite(email: string, database: DbExecutor = db): Promise<InviteRecord | null> {
  const [invite] = await database.delete(inviteTable).where(eq(inviteTable.email, email)).returning();

  return invite ?? null;
}
```

## 5. Add the Better Auth signup gate hooks

Create `src/features/auth/invites/signup-gate.ts`:

```ts
import type { BetterAuthOptions } from 'better-auth';
import { APIError } from 'better-auth/api';
import { ENV } from 'varlock/env';

import { INVITE_REQUIRED_ERROR, normalizeInviteEmail } from './model';
import { hasInvite, markInviteAccepted } from './repository';

type SignupCandidate = {
  email: string;
  emailVerified: boolean;
};

type SignupGateDependencies = {
  mode: typeof ENV.SIGNUP_MODE;
  hasInvite: (email: string) => Promise<boolean>;
  markInviteAccepted: (email: string) => Promise<void>;
};

const defaultDependencies: SignupGateDependencies = {
  mode: ENV.SIGNUP_MODE,
  hasInvite,
  markInviteAccepted,
};

/**
 * The Better Auth `databaseHooks` that make sign-up invite-only. User creation
 * is the only place they act, so sign-ins to existing accounts are unaffected.
 */
export function inviteOnlySignupHooks(dependencies: SignupGateDependencies = defaultDependencies) {
  return {
    user: {
      create: {
        // Wrapped rather than passed directly: Better Auth calls hooks with its
        // endpoint context as a second argument.
        before: async (user: SignupCandidate) => {
          await assertSignupAllowed(user, dependencies);
        },
        after: async (user: { email: string }) => {
          await recordSignup(user, dependencies);
        },
      },
    },
  } satisfies BetterAuthOptions['databaseHooks'];
}

/**
 * Throwing refuses the sign-up, and the OAuth callback redirects to the login
 * page with `?error=invite_required`.
 */
async function assertSignupAllowed(candidate: SignupCandidate, dependencies: SignupGateDependencies): Promise<void> {
  if (dependencies.mode === 'open') {
    return;
  }

  // An unverified address proves nothing about who owns it, so it can't
  // claim an invite made out to that address.
  const email = candidate.emailVerified ? normalizeInviteEmail(candidate.email) : null;

  if (email && (await dependencies.hasInvite(email))) {
    return;
  }

  throw new APIError('FORBIDDEN', {
    code: INVITE_REQUIRED_ERROR,
    message: 'Sign-up is invite-only.',
  });
}

/**
 * Runs after Better Auth commits a new user. Marking the invite is
 * bookkeeping, so a failure is logged rather than failing a sign-in whose
 * account already exists.
 */
async function recordSignup(user: { email: string }, dependencies: SignupGateDependencies): Promise<void> {
  const email = normalizeInviteEmail(user.email);

  if (!email) {
    return;
  }

  try {
    await dependencies.markInviteAccepted(email);
  } catch (error) {
    console.error('Could not mark the invite accepted after sign-up.', error);
  }
}
```

## 6. Wire the hooks into `src/features/auth/server.ts`

Add `databaseHooks: inviteOnlySignupHooks()` to `betterAuth(...)` in `src/features/auth/server.ts`:

```ts
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { ENV } from 'varlock/env';

import { inviteOnlySignupHooks } from '@/features/auth/invites/signup-gate';
import { db } from '@/lib/db';
import * as authSchema from '@/lib/db/auth-schema';

export const auth = betterAuth({
  secret: ENV.BETTER_AUTH_SECRET,
  baseURL: ENV.BETTER_AUTH_URL,
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: authSchema,
  }),
  databaseHooks: inviteOnlySignupHooks(),
  socialProviders: {
    google: {
      clientId: ENV.GOOGLE_CLIENT_ID,
      clientSecret: ENV.GOOGLE_CLIENT_SECRET,
    },
  },
  plugins: [tanstackStartCookies()], // make sure this is the last plugin in the array
});
```

## 7. Handle `?error=invite_required` on `/login`

`src/routes/login.tsx` already validates `search.error`, passes `errorCallbackURL` to `authClient.signIn.social(...)`, and renders `CallbackErrorNotice`. Import `INVITE_REQUIRED_ERROR` from `@/features/auth/invites/model` and add a branch for it in `CallbackErrorNotice`:

```tsx
import { INVITE_REQUIRED_ERROR } from '@/features/auth/invites/model';

/** Explains why the OAuth provider sent the user back here instead of signing them in. */
function CallbackErrorNotice({ error }: { error: string | undefined }) {
  if (!error) {
    return null;
  }

  if (error === INVITE_REQUIRED_ERROR) {
    return (
      <div
        role="alert"
        className="mt-4 rounded-xl border border-black/10 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700"
      >
        <p className="font-medium text-slate-900">Sign-up is invite-only.</p>
        <p>
          That Google account isn&apos;t on the invite list. If you were invited at a different address, continue with
          that Google account instead.
        </p>
      </div>
    );
  }

  return (
    <p role="alert" className="mt-4 text-sm text-red-600">
      Sign-in didn&apos;t finish. Please try again.
    </p>
  );
}
```

## 8. Manage invites from the terminal

Create `src/features/auth/invites/cli.ts`:

```ts
/**
 * Manage invites from a terminal. Run through `bun run invite`, which loads the
 * environment with varlock, so it targets whichever database DATABASE_URL names.
 *
 *   bun run invite add <email> [--note "<text>"]
 *   bun run invite list
 *   bun run invite remove <email>
 */
import { parseArgs } from 'node:util';

import { db } from '@/lib/db';

import { normalizeInviteEmail } from './model';
import { createInvite, deleteInvite, listInvites } from './repository';

const USAGE = `Usage:
  bun run invite add <email> [--note "<text>"]
  bun run invite list
  bun run invite remove <email>`;

class UsageError extends Error {}

function parseCommandLine(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { note: { type: 'string' } },
    });
  } catch (error) {
    throw new UsageError(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  }
}

async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseCommandLine(argv);
  const [command, rawEmail, ...extra] = positionals;

  if (command !== 'add' && values.note !== undefined) {
    throw new UsageError(`--note only applies to add.\n\n${USAGE}`);
  }

  if (command === 'list' && rawEmail === undefined) {
    const invites = await listInvites();

    if (invites.length === 0) {
      console.log('No invites.');
      return;
    }

    console.table(
      invites.map((invite) => ({
        email: invite.email,
        invited: invite.createdAt.toISOString().slice(0, 10),
        accepted: invite.acceptedAt?.toISOString().slice(0, 10) ?? '',
        note: invite.note ?? '',
      })),
    );
    return;
  }

  const isEmailCommand = command === 'add' || command === 'remove';

  if (!isEmailCommand || rawEmail === undefined || extra.length > 0) {
    throw new UsageError(USAGE);
  }

  const email = normalizeInviteEmail(rawEmail);

  if (!email) {
    throw new UsageError(`"${rawEmail}" is not an email address.`);
  }

  if (command === 'add') {
    const invite = await createInvite({ email, note: values.note?.trim() || null });
    console.log(invite ? `Invited ${email}.` : `${email} already has an invite.`);
    return;
  }

  const removed = await deleteInvite(email);

  if (!removed) {
    console.log(`${email} has no invite.`);
  } else if (removed.acceptedAt) {
    console.log(`Removed the invite for ${email}. Its account already exists and can still sign in.`);
  } else {
    console.log(`Removed the invite for ${email}.`);
  }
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
    "invite": "varlock run -- bun src/features/auth/invites/cli.ts"
  }
}
```

Usage:

```bash
bun run invite add someone@example.com --note "Beta tester"
bun run invite list
bun run invite remove someone@example.com
```

Operational notes:

- Removing an invite only prevents future sign-ups. If the user already created an account, delete their `user` row as well to lock them out.
- In production, if Postgres has no public TCP proxy, open a shell in the deployed app container (for example, `railway ssh --environment production --service MyApp`) and run `bun run invite ...` there.
- To open sign-up locally, set `SIGNUP_MODE=open` in `.env.local`.
