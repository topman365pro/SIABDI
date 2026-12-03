import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { getSchoolDateTime, resolveDaySchedule } from '@siabdi/core';
import { db, type AppDatabase } from './index';
import {
  academicYears, classes, schoolCalendarEvents, studentEnrollments, users,
  type AcademicYear, type CalendarEvent, type SchoolSettings,
} from './schema';

const ttl = 30_000;
const calendarCache = globalThis as typeof globalThis & {
  siabdiCalendar?: { years: AcademicYear[]; events: CalendarEvent[]; until: number };
};

export function invalidateCalendarCache() {
  calendarCache.siabdiCalendar = undefined;
}

export function readSchoolCalendar(database: AppDatabase = db) {
  const cached = calendarCache.siabdiCalendar;
  if (database === db && cached && Date.now() < cached.until) return cached;
  const result = {
    years: database.select().from(academicYears).orderBy(asc(academicYears.startDate)).all(),
    events: database.select().from(schoolCalendarEvents)
      .orderBy(asc(schoolCalendarEvents.startDate), asc(schoolCalendarEvents.id)).all(),
    until: Date.now() + ttl,
  };
  if (database === db) calendarCache.siabdiCalendar = result;
  return result;
}

export function getActiveAcademicYear(database: AppDatabase = db) {
  return readSchoolCalendar(database).years.find((year) => year.status === 'ACTIVE') ?? null;
}

export function resolveTodaySchoolStatus(settings: SchoolSettings, database: AppDatabase = db, now = new Date()) {
  const dateKey = getSchoolDateTime(now, settings.timezone).dateKey;
  return resolveDaySchedule(dateKey, settings, readSchoolCalendar(database).events);
}

export function getEnrollmentRoster(academicYearId?: number) {
  const enrollment = sql`FROM ${studentEnrollments}
    WHERE ${studentEnrollments.userId} = ${users.id}
      AND ${studentEnrollments.academicYearId} = ${academicYearId ?? 0}`;
  return {
    classId: academicYearId ? sql<number | null>`(SELECT ${studentEnrollments.classId} ${enrollment})`
      : sql<number | null>`${users.classId}`,
    where: academicYearId ? sql`EXISTS (SELECT 1 ${enrollment})`
      : and(eq(users.role, 'SISWA'), eq(users.isActive, true))!,
  };
}

export function getAttendanceSnapshot(database: AppDatabase, userId: number, date: string) {
  const year = database.select().from(academicYears).where(and(
    lte(academicYears.startDate, date), gte(academicYears.endDate, date),
  )).get();
  const active = getActiveAcademicYear(database);
  const yearId = year?.id ?? active?.id ?? null;
  const enrollment = yearId ? database.select().from(studentEnrollments).where(and(
    eq(studentEnrollments.userId, userId), eq(studentEnrollments.academicYearId, yearId),
  )).get() : undefined;
  if (enrollment && yearId !== active?.id) {
    return { classId: enrollment.classId, classNameSnapshot: enrollment.classNameSnapshot, academicYearId: yearId };
  }
  if (yearId !== active?.id) {
    return { classId: null, classNameSnapshot: null, academicYearId: yearId };
  }
  const student = database.select({ classId: users.classId, name: classes.name })
    .from(users).leftJoin(classes, eq(users.classId, classes.id)).where(eq(users.id, userId)).get();
  return { classId: student?.classId ?? null, classNameSnapshot: student?.name ?? null, academicYearId: yearId };
}

export function syncStudentEnrollment(database: AppDatabase, userId: number, yearId?: number) {
  const academicYearId = yearId ?? getActiveAcademicYear(database)?.id;
  if (!academicYearId) return;
  const row = database.select({
    role: users.role, isActive: users.isActive, alumniYear: users.alumniYear,
    classId: users.classId, classNameSnapshot: classes.name, gradeLevelSnapshot: classes.gradeLevel,
  }).from(users).leftJoin(classes, eq(users.classId, classes.id)).where(eq(users.id, userId)).get();
  if (!row || row.role !== 'SISWA' || row.alumniYear) return;
  const { classId, classNameSnapshot, gradeLevelSnapshot } = row;
  const snapshot = { classId, classNameSnapshot, gradeLevelSnapshot, status: row.isActive ? 'ACTIVE' as const : 'INACTIVE' as const };
  database.insert(studentEnrollments).values({ userId, academicYearId, ...snapshot }).onConflictDoUpdate({
    target: [studentEnrollments.userId, studentEnrollments.academicYearId], set: snapshot,
  }).run();
}
