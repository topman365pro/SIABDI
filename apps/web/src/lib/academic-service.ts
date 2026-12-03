import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from '@siabdi/db';
import { academicYears, attendanceRecords, classes, studentEnrollments, users, type AcademicYear } from '@siabdi/db/schema';
import { isDateKey } from '@siabdi/core/attendance-rules';
import { ServiceError } from './attendance-service';
import { invalidateCalendarCache, syncStudentEnrollment } from '@siabdi/db/calendar';

const date = z.string().refine(isDateKey, 'Tanggal tidak valid.');

export const academicYearFields = z.object({
  name: z.string().regex(/^\d{4}\/\d{4}$/),
  startDate: date,
  endDate: date,
  semester1Start: date,
  semester1End: date,
  semester2Start: date,
  semester2End: date,
  activeSemester: z.union([z.literal(1), z.literal(2)]).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export function validateAcademicYear(database: AppDatabase, values: z.infer<typeof academicYearFields>, id?: number) {
  const { startDate, endDate, semester1Start, semester1End, semester2Start, semester2End, name } = values;
  const [first, next] = name.split('/').map(Number);
  if (next !== first + 1 || !(startDate <= semester1Start && semester1Start <= semester1End
    && semester1End < semester2Start && semester2Start <= semester2End && semester2End <= endDate)) {
    throw new ServiceError('Nama tahun ajaran atau rentang semester tidak valid.', 400);
  }
  const conflict = database.select().from(academicYears).all().find((year) =>
    year.id !== id && (year.name === name || (year.startDate <= endDate && year.endDate >= startDate)));
  if (conflict) throw new ServiceError(`Rentang atau nama bertabrakan dengan ${conflict.name}.`, 409);
}

export function activateAcademicYear(database: AppDatabase, target: AcademicYear) {
  const active = database.select().from(academicYears).where(eq(academicYears.status, 'ACTIVE')).get();
  if (active?.id === target.id) return;
  const students = database.select({ id: users.id }).from(users).where(and(eq(users.role, 'SISWA'), eq(users.isActive, true))).all();
  for (const student of students) {
    if (active) syncStudentEnrollment(database, student.id, active.id);
    syncStudentEnrollment(database, student.id, target.id);
  }
  setActiveYear(database, target);
}

function setActiveYear(database: AppDatabase, target: AcademicYear) {
  database.update(academicYears).set({ status: 'ARCHIVED' }).where(eq(academicYears.status, 'ACTIVE')).run();
  database.update(academicYears).set({ status: 'ACTIVE' }).where(eq(academicYears.id, target.id)).run();
  database.update(classes).set({ academicYear: target.name }).run();
}

export const rolloverSchema = z.object({
  targetYearId: z.number().int().positive(),
  mappings: z.array(z.object({
    sourceClassId: z.number().int().positive().nullable(),
    action: z.enum(['PROMOTED', 'GRADUATED', 'RETAINED']),
    targetClassId: z.number().int().positive().nullable().optional(),
  })).max(500),
  dryRun: z.boolean(),
  previewToken: z.string().length(64).optional(),
});

export function rolloverAcademicYear(database: AppDatabase, sourceId: number, input: z.infer<typeof rolloverSchema>) {
  const result = database.transaction((tx) => {
    const source = tx.select().from(academicYears).where(eq(academicYears.id, sourceId)).get();
    const target = tx.select().from(academicYears).where(eq(academicYears.id, input.targetYearId)).get();
    if (!source || !target) throw new ServiceError('Tahun ajaran tidak ditemukan.', 404);
    if (source.status !== 'ACTIVE' || target.status !== 'UPCOMING' || target.startDate <= source.endDate) {
      throw new ServiceError('Pilih tahun ajaran mendatang sesudah tahun aktif.', 409);
    }
    const roster = tx.select({ id: users.id, name: users.name, classId: users.classId })
      .from(users).where(and(eq(users.role, 'SISWA'), eq(users.isActive, true))).orderBy(users.id).all();
    const classById = new Map(tx.select().from(classes).all().map((cls) => [cls.id, cls]));
    const mappings = new Map(input.mappings.map((mapping) => [mapping.sourceClassId, mapping]));
    if (mappings.size !== input.mappings.length) throw new ServiceError('Pemetaan kelas asal duplikat.', 400);
    const rows = roster.map((student) => {
      const mapping = mappings.get(student.classId);
      const from = student.classId === null ? undefined : classById.get(student.classId);
      const to = mapping?.targetClassId ? classById.get(mapping.targetClassId) : undefined;
      const nextGrade = from?.gradeLevel === 'X' ? 'XI' : from?.gradeLevel === 'XI' ? 'XII' : null;
      if (!mapping || (mapping.action === 'PROMOTED' && (!nextGrade || to?.gradeLevel !== nextGrade))
        || (mapping.action === 'RETAINED' && (from ? to?.gradeLevel !== from.gradeLevel : Boolean(mapping.targetClassId)))
        || (mapping.action === 'GRADUATED' && (from?.gradeLevel !== 'XII' || mapping.targetClassId))) {
        throw new ServiceError(`Pemetaan untuk ${from?.name ?? 'siswa tanpa kelas'} belum valid.`, 400);
      }
      return { ...student, className: from?.name ?? null, action: mapping.action, targetClassId: to?.id ?? null, targetClassName: to?.name ?? null };
    });
    const previewToken = createHash('sha256').update(JSON.stringify({ source, target, rows })).digest('hex');
    const summary = {
      promoted: rows.filter((row) => row.action === 'PROMOTED').length,
      retained: rows.filter((row) => row.action === 'RETAINED').length,
      graduated: rows.filter((row) => row.action === 'GRADUATED').length,
    };
    if (input.dryRun) return { rows, summary, previewToken, executed: false };
    if (input.previewToken !== previewToken) throw new ServiceError('Pratinjau berubah. Jalankan simulasi ulang.', 409);

    const now = new Date().toISOString();
    for (const row of rows) {
      syncStudentEnrollment(tx, row.id, source.id);
      tx.update(studentEnrollments).set({ status: row.action }).where(and(
        eq(studentEnrollments.userId, row.id), eq(studentEnrollments.academicYearId, source.id),
      )).run();
      tx.update(users).set({
        classId: row.targetClassId,
        isActive: row.action !== 'GRADUATED',
        alumniYear: row.action === 'GRADUATED' ? source.name : null,
        updatedAt: now,
      }).where(eq(users.id, row.id)).run();
      if (row.action !== 'GRADUATED') {
        syncStudentEnrollment(tx, row.id, target.id);
        tx.update(attendanceRecords).set({ classId: row.targetClassId, classNameSnapshot: row.targetClassName })
          .where(and(eq(attendanceRecords.userId, row.id), eq(attendanceRecords.academicYearId, target.id),
            eq(attendanceRecords.recordedBy, 'LEAVE_APPROVAL'))).run();
      }
    }
    setActiveYear(tx, target);
    return { rows, summary, previewToken, executed: true };
  }, { behavior: 'immediate' });
  if (result.executed) invalidateCalendarCache();
  return result;
}

export function academicYearHasHistory(database: AppDatabase, yearIds: number[]) {
  return Boolean(database.select({ id: studentEnrollments.userId }).from(studentEnrollments)
    .where(inArray(studentEnrollments.academicYearId, yearIds)).get()
    || database.select({ id: attendanceRecords.id }).from(attendanceRecords)
      .where(inArray(attendanceRecords.academicYearId, yearIds)).get());
}
