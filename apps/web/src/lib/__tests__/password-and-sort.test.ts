import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDatabase, initSchemaSql } from '@siabdi/db';
import { users } from '@siabdi/db/schema';
import {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '@/lib/auth';
import { naturalSortClassNames } from '@siabdi/db/student-sync';

describe('natural class sorting & NIS_NIS password update', () => {
  it('sorts SMANSA class names naturally across X, XI, XII and numbers 1..11', () => {
    const unsorted = ['XII.10', 'X.2', 'XI.1', 'X.11', 'X.1', 'XII.2', 'XI.10'];
    const sorted = [...unsorted].sort(naturalSortClassNames);
    expect(sorted).toEqual([
      'X.1',
      'X.2',
      'X.11',
      'XI.1',
      'XI.10',
      'XII.2',
      'XII.10',
    ]);
  });

  it('supports NIS_NIS initial password and updating to a new password', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siabsen-pw-'));
    const { db, sqlite } = createDatabase(path.join(tmpDir, 'pw.db'));
    initSchemaSql(sqlite);

    try {
      const nis = '26049';
      const initialPass = `${nis}_${nis}`;
      const initialHash = await hashPassword(initialPass);
      const now = new Date().toISOString();

      const [user] = await db
        .insert(users)
        .values({
          name: 'Almas Nurazzahrah Shinato',
          email: `${nis}@siswa.smansaska.sch.id`,
          identifier: nis,
          passwordHash: initialHash,
          role: 'SISWA',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      expect(await verifyPassword('26049_26049', user.passwordHash)).toBe(true);
      expect(await verifyPassword('wrong', user.passwordHash)).toBe(false);

      const nextHash = await hashPassword('sandibaru2026');
      await db
        .update(users)
        .set({ passwordHash: nextHash })
        .where(eq(users.id, user.id));

      const reloaded = await db
        .select()
        .from(users)
        .where(eq(users.id, user.id))
        .get();
      expect(await verifyPassword('26049_26049', reloaded!.passwordHash)).toBe(
        false,
      );
      expect(await verifyPassword('sandibaru2026', reloaded!.passwordHash)).toBe(
        true,
      );
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('uses scrypt$ hashes, verifies legacy bcrypt hashes, and flags rehash', async () => {
    const scryptHash = await hashPassword('smansa2026');
    expect(scryptHash.startsWith('scrypt$')).toBe(true);
    expect(needsPasswordRehash(scryptHash)).toBe(false);
    expect(await verifyPassword('smansa2026', scryptHash)).toBe(true);
    expect(await verifyPassword('wrong', scryptHash)).toBe(false);

    const legacyBcrypt = await bcrypt.hash('legacy123', 6);
    expect(needsPasswordRehash(legacyBcrypt)).toBe(true);
    expect(await verifyPassword('legacy123', legacyBcrypt)).toBe(true);
    expect(await verifyPassword('nope', legacyBcrypt)).toBe(false);
  });
});
