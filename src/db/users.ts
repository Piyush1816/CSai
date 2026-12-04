import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export async function findUserById(id: number) {
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findUserByEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  return rows[0] ?? null;
}

export async function createUserRecord(input: {
  name: string;
  email: string;
  passwordHash: string;
  role?: string;
}) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const [created] = await db
    .insert(users)
    .values({
      uid,
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      role: input.role ?? 'user',
    })
    .returning();
  return created;
}
