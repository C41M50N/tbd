import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { account, session, user } from '@/lib/db/auth-schema';
import { createTestDatabase, resetTestUsers, setupTestDatabase } from '@/test/pglite';

const { db } = createTestDatabase();

setupTestDatabase(db);

beforeEach(async () => {
  await resetTestUsers(db);
});

describe('Drizzle migrations on PGlite', () => {
  it('seeds users, persists related sessions/accounts, and cascades deletes', async () => {
    const users = await db.select().from(user);
    expect(users.map((row) => row.id).sort()).toEqual(['me', 'other']);

    const expiresAt = new Date('2030-01-01T00:00:00.000Z');
    await db.insert(session).values({
      id: 'sess-1',
      token: 'tok-1',
      expiresAt,
      userId: 'me',
    });
    await db.insert(account).values({
      id: 'acct-1',
      accountId: 'google-1',
      providerId: 'google',
      userId: 'me',
    });

    expect(await db.select().from(session)).toHaveLength(1);
    expect(await db.select().from(account)).toHaveLength(1);

    await db.delete(user).where(eq(user.id, 'me'));

    expect(await db.select().from(session)).toHaveLength(0);
    expect(await db.select().from(account)).toHaveLength(0);
  });

  it('enforces unique user emails', async () => {
    await expect(
      db.insert(user).values({
        id: 'duplicate-email',
        name: 'Duplicate',
        email: 'me@example.com',
      }),
    ).rejects.toMatchObject({
      cause: { code: '23505', constraint: 'user_email_unique' },
    });
  });
});
