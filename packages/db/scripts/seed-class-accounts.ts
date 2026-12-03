import { eq, or } from 'drizzle-orm';
import { hashPassword } from '@siabdi/core/password';
import { db, getSqlite, initSchemaSql } from '../src/index';
import { classes, users } from '../src/schema';

const GRADES = ['X', 'XI', 'XII'] as const;
const CLASS_COUNT_PER_GRADE = 11;

interface ClassAccountSpec {
  grade: (typeof GRADES)[number];
  className: string;
  identifier: string;
  password: string;
  email: string;
  name: string;
}

function buildClassAccountSpecs(): ClassAccountSpec[] {
  const specs: ClassAccountSpec[] = [];
  for (const grade of GRADES) {
    for (let num = 1; num <= CLASS_COUNT_PER_GRADE; num++) {
      const className = `${grade}.${num}`;
      const classCode = `${grade}${num}`;
      specs.push({
        grade,
        className,
        identifier: `WALI${classCode}`,
        password: `ADM${classCode}`,
        email: `wali.${classCode.toLowerCase()}@smansaska.sch.id`,
        name: `Wali Kelas ${className}`,
      });
    }
  }
  return specs;
}

async function main() {
  initSchemaSql(getSqlite());
  const specs = buildClassAccountSpecs();

  const hashedEntries = await Promise.all(
    specs.map(async (spec) => ({
      spec,
      passwordHash: await hashPassword(spec.password),
    })),
  );

  const nowIso = new Date().toISOString();

  const summary = db.transaction((tx) => {
    let created = 0;
    let updated = 0;
    let classesAssigned = 0;

    for (const { spec, passwordHash } of hashedEntries) {
      let cls = tx
        .select()
        .from(classes)
        .where(eq(classes.name, spec.className))
        .get();

      if (!cls) {
        cls = tx
          .insert(classes)
          .values({
            name: spec.className,
            gradeLevel: spec.grade,
            academicYear: '2026/2027',
            createdAt: nowIso,
          })
          .returning()
          .get();
      }

      const existingUser = tx
        .select()
        .from(users)
        .where(
          or(
            eq(users.identifier, spec.identifier),
            eq(users.email, spec.email),
          ),
        )
        .get();

      let userId: number;
      if (existingUser) {
        tx.update(users)
          .set({
            name: spec.name,
            email: spec.email,
            identifier: spec.identifier,
            passwordHash,
            role: 'GURU',
            classId: cls.id,
            isActive: true,
            updatedAt: nowIso,
          })
          .where(eq(users.id, existingUser.id))
          .run();
        userId = existingUser.id;
        updated += 1;
      } else {
        const insertedUser = tx
          .insert(users)
          .values({
            name: spec.name,
            email: spec.email,
            identifier: spec.identifier,
            passwordHash,
            role: 'GURU',
            classId: cls.id,
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .returning()
          .get();
        userId = insertedUser.id;
        created += 1;
      }

      tx.update(classes)
        .set({ homeroomTeacherId: userId })
        .where(eq(classes.id, cls.id))
        .run();
      classesAssigned += 1;
    }

    return { created, updated, classesAssigned };
  });

  console.log('[seed-class-accounts] Selesai:', summary);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed-class-accounts] Gagal:', err);
    process.exit(1);
  });
