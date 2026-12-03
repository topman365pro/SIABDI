import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { Client } from 'pg';
import { naturalSortClassNames } from '@siabdi/core';
import { hashPassword } from '@siabdi/core/password';
import { db as defaultDb, findWorkspaceRoot, type AppDatabase } from './index';
import { classes, studentEnrollments, users } from './schema';
import { getActiveAcademicYear, syncStudentEnrollment } from './calendar-service';

export { naturalSortClassNames };

const DUMMY_SEED_IDENTIFIERS = [
  '2026001',
  '2026002',
  '2026003',
  '2026004',
  '2026005',
  '2026006',
];

function resolveIntakeDatabaseUrl(): string {
  if (process.env.INTAKE_DATABASE_URL) {
    return process.env.INTAKE_DATABASE_URL;
  }

  const candidatePaths = [
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), '.env.local'),
    path.resolve(/*turbopackIgnore: true*/ findWorkspaceRoot(), '.env.local'),
  ];
  for (const envPath of candidatePaths) {
    if (fs.existsSync(/*turbopackIgnore: true*/ envPath)) {
      const raw = fs.readFileSync(/*turbopackIgnore: true*/ envPath, 'utf8');
      const match = raw.match(/^INTAKE_DATABASE_URL=(.+)$/m);
      if (match) {
        return match[1].trim().replace(/^["']|["']$/g, '');
      }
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
    const activeYear = getActiveAcademicYear(tx);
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
            academicYear: activeYear?.name ?? '2026/2027',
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
      const existing = tx.select().from(users).where(eq(users.identifier, student.nis)).get();
      if (existing && (existing.alumniYear || existing.role !== 'SISWA')) {
        skipped += 1;
        continue;
      }

      if (existing) {
        // Never overwrite passwordHash on existing accounts so user password changes persist
        const isPreviousClass = tx.select().from(studentEnrollments)
          .where(eq(studentEnrollments.userId, existing.id)).all()
          .some((snapshot) => snapshot.academicYearId !== activeYear?.id && snapshot.status === 'PROMOTED' && snapshot.classId === classId);
        tx.update(users)
          .set({
            name: student.name,
            classId: isPreviousClass ? existing.classId : classId,
            isActive: true,
            updatedAt: nowIso,
          })
          .where(eq(users.id, existing.id))
          .run();
        syncStudentEnrollment(tx, existing.id, activeYear?.id);
        updated += 1;
      } else {
        const passwordHash = preHashed.get(student.nis);
        if (!passwordHash) {
          skipped += 1;
          continue;
        }
        const inserted = tx.insert(users)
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
          .returning({ id: users.id }).get();
        syncStudentEnrollment(tx, inserted.id, activeYear?.id);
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
