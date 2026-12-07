import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll } from 'vitest';

import { user } from '@/lib/db/auth-schema';

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');

export type TestDatabase = ReturnType<typeof drizzle>;

export type TestUserSeed = string | typeof user.$inferInsert;

export function createTestDatabase(): { db: TestDatabase } {
  return { db: drizzle() };
}

export function setupTestDatabase(db: TestDatabase) {
  beforeAll(() => migrate(db, { migrationsFolder: MIGRATIONS_FOLDER }));
  afterAll(() => db.$client.close());
}

export async function resetTestUsers(db: TestDatabase, users: readonly TestUserSeed[] = ['me', 'other']) {
  await db.delete(user);
  if (users.length === 0) {
    return;
  }

  await db
    .insert(user)
    .values(
      users.map((entry) =>
        typeof entry === 'string' ? { id: entry, name: entry, email: `${entry}@example.com` } : entry,
      ),
    );
}
