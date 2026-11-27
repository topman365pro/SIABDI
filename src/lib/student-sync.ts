import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { Client } from 'pg';
import { db as defaultDb, type AppDatabase } from '@/db';
import { classes, users } from '@/db/schema';
import { hashPassword } from '@/lib/password';

const DUMMY_SEED_IDENTIFIERS = [
  '2026001',
  '2026002',
  '2026003',
  '2026004',
  '2026005',
  '2026006',
];

const GRADE_ORDER: Record<string, number> = {
  X: 10,
  XI: 11,
  XII: 12,
};

/**
 * Mengurutkan nama kelas secara natural (X.1, X.2, ..., X.10, X.11, XI.1, ..., XII.11).
 */
export function naturalSortClassNames(a: string, b: string): number {
  const [gradeA, numAStr] = a.split('.');
  const [gradeB, numBStr] = b.split('.');
  const gA = GRADE_ORDER[gradeA] ?? 99;
  const gB = GRADE_ORDER[gradeB] ?? 99;
  if (gA !== gB) return gA - gB;

  const nA = Number(numAStr);
  const nB = Number(numBStr);
  if (Number.isFinite(nA) && Number.isFinite(nB) && nA !== nB) {
    return nA - nB;
  }
  return a.localeCompare(b, 'id');
}

function resolveIntakeDatabaseUrl(): string {
  if (process.env.INTAKE_DATABASE_URL) {
    return process.env.INTAKE_DATABASE_URL;
  }

  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    const match = raw.match(/^INTAKE_DATABASE_URL=(.+)$/m);
    if (match) {
      return match[1].trim().replace(/^["']|["']$/g, '');
    }
  }

  throw new Error(
    'INTAKE_DATABASE_URL belum dikonfigurasi pada environment atau .env.local.',
  );
}

export interface SyncStudentsResult {
  totalRemote: number;
  classesSynced: number;
  created: number;
  updated: number;
  skipped: number;
  dummyRemoved: number;
}

export async function syncStudentsFromIntakeDb(
  database: AppDatabase = defaultDb,
  options?: { removeDummyStudents?: boolean },
): Promise<SyncStudentsResult> {
  dns.setDefaultResultOrder('ipv4first');
  const connectionString = resolveIntakeDatabaseUrl();

  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
  });

  await client.connect();
  let remoteRows: Array<{
    nis: string;
    student_name: string;
    class_name: string;
  }> = [];

  try {
    const res = await client.query<{
      nis: string;
      student_name: string;
      class_name: string;
    }>(
      `SELECT nis, student_name, class_name
       FROM intake_dashboard.survey_profiles
       ORDER BY class_name, student_name`,
    );
    remoteRows = res.rows;
  } finally {
    await client.end().catch(() => {});
  }

  const removeDummy = options?.removeDummyStudents ?? true;
  const nowIso = new Date().toISOString();

  // Deduplicate by trimmed NIS in case view emits duplicates
  const deduped = new Map<
    string,
    { nis: string; name: string; className: string }
  >();
  let skipped = 0;

  for (const row of remoteRows) {
    const nis = String(row.nis || '').trim();
    const name = String(row.student_name || '').trim();
    const className = String(row.class_name || '').trim();
    if (!nis || !name || !className) {
      skipped += 1;
      continue;
    }
    deduped.set(nis, { nis, name, className });
  }

  const distinctClassNames = Array.from(
    new Set(Array.from(deduped.values()).map((r) => r.className)),
  ).sort(naturalSortClassNames);

  // Pre-hash initial passwords (`NIS_NIS`) outside the SQLite transaction
  const existingUsers = await database.select().from(users);
  const existingByIdentifier = new Map(
    existingUsers.map((u) => [u.identifier, u]),
  );

  const newStudents = Array.from(deduped.values()).filter(
    (s) => !existingByIdentifier.has(s.nis),
  );
  const preHashed = new Map<string, string>();
  const HASH_CONCURRENCY = 8;
  let cursor = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(HASH_CONCURRENCY, newStudents.length) },
      async () => {
        while (cursor < newStudents.length) {
          const idx = cursor++;
          const student = newStudents[idx];
          const hashed = await hashPassword(`${student.nis}_${student.nis}`);
          preHashed.set(student.nis, hashed);
        }
      },
    ),
  );

  const result = database.transaction((tx) => {
    let dummyRemoved = 0;
    if (removeDummy) {
      const delRes = tx
        .delete(users)
        .where(inArray(users.identifier, DUMMY_SEED_IDENTIFIERS))
        .run();
      dummyRemoved = delRes.changes;
    }

    const currentClasses = tx.select().from(classes).all();
    const classIdByName = new Map(currentClasses.map((c) => [c.name, c.id]));
    let classesSynced = 0;

    for (const className of distinctClassNames) {
      if (!classIdByName.has(className)) {
        const gradeLevel = className.split('.')[0] || 'X';
        const inserted = tx
          .insert(classes)
          .values({
            name: className,
            gradeLevel,
            academicYear: '2026/2027',
            createdAt: nowIso,
          })
          .returning()
          .get();
        classIdByName.set(className, inserted.id);
      }
      classesSynced += 1;
    }

    let created = 0;
    let updated = 0;

    for (const student of deduped.values()) {
      const classId = classIdByName.get(student.className) ?? null;
      const existing = existingByIdentifier.get(student.nis);

      if (existing) {
        // Never overwrite passwordHash on existing accounts so user password changes persist
        tx.update(users)
          .set({
            name: student.name,
            classId,
            isActive: true,
            updatedAt: nowIso,
          })
          .where(eq(users.id, existing.id))
          .run();
        updated += 1;
      } else {
        const passwordHash = preHashed.get(student.nis)!;
        tx.insert(users)
          .values({
            name: student.name,
            email: `${student.nis}@siswa.smansaska.sch.id`,
            identifier: student.nis,
            passwordHash,
            role: 'SISWA',
            classId,
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
        created += 1;
      }
    }

    return {
      totalRemote: remoteRows.length,
      classesSynced,
      created,
      updated,
      skipped,
      dummyRemoved,
    };
  });

  return result;
}
