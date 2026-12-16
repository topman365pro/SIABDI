import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  or,
} from 'drizzle-orm';
import type { AppDatabase } from '@siabdi/db';
import {
  attendanceRecords,
  classes,
  externalDuties,
  externalDutyStudents,
  schoolSettings,
  users,
  type AttendanceStatus,
  type ExternalDutyRow,
  type UserRole,
} from '@siabdi/db/schema';
import {
  enumerateActiveSchoolDates,
  getSchoolDateTime,
  isDateKey,
  parseActiveDays,
} from '@siabdi/core/attendance-rules';
import type { ActiveExternalDutyInfo } from '@siabdi/core/types';
import { getAttendanceSnapshot, readSchoolCalendar } from '@siabdi/db/calendar';
import { naturalSortClassNames } from '@siabdi/db/student-sync';
import { ServiceError } from '@/lib/service-error';

const MAX_DUTY_SPAN_DAYS = 90;

function getScheduleSettings(database: AppDatabase) {
  const row = database
    .select({
      timezone: schoolSettings.timezone,
      activeDays: schoolSettings.activeDays,
    })
    .from(schoolSettings)
    .where(eq(schoolSettings.id, 1))
    .get();
  return {
    timezone: row?.timezone ?? 'Asia/Jakarta',
    activeDays: row?.activeDays ?? '[1,2,3,4,5]',
  };
}

function daysBetweenDateKeys(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}

export function getTeacherClassIds(database: AppDatabase, teacherId: number): number[] {
  return database
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.homeroomTeacherId, teacherId))
    .all()
    .map((c) => c.id);
}

export function findActiveExternalDuty(
  database: AppDatabase,
  userId: number,
  dateKey: string,
): ActiveExternalDutyInfo | null {
  const row = database
    .select({
      id: externalDuties.id,
      title: externalDuties.title,
      location: externalDuties.location,
      description: externalDuties.description,
      startDate: externalDuties.startDate,
      endDate: externalDuties.endDate,
      documentPath: externalDuties.documentPath,
      documentName: externalDuties.documentName,
    })
    .from(externalDutyStudents)
    .innerJoin(externalDuties, eq(externalDutyStudents.dutyId, externalDuties.id))
    .where(
      and(
        eq(externalDutyStudents.userId, userId),
        lte(externalDuties.startDate, dateKey),
        gte(externalDuties.endDate, dateKey),
      ),
    )
    .orderBy(desc(externalDuties.id))
    .get();

  return row ?? null;
}

export function syncExternalDutyAttendance(
  tx: AppDatabase,
  duty: Pick<ExternalDutyRow, 'id' | 'title' | 'startDate' | 'endDate'>,
  studentIds: number[],
  activeDaysJson: string,
) {
  const activeDates = enumerateActiveSchoolDates(
    duty.startDate,
    duty.endDate,
    parseActiveDays(activeDaysJson),
    readSchoolCalendar(tx).events,
  );
  const activeDateSet = new Set(activeDates);
  const studentIdSet = new Set(studentIds);

  // Remove stale auto-generated placeholders from previous assignment/range
  const existingPlaceholders = tx
    .select({
      id: attendanceRecords.id,
      userId: attendanceRecords.userId,
      date: attendanceRecords.date,
    })
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.externalDutyId, duty.id),
        isNull(attendanceRecords.checkInAt),
        eq(attendanceRecords.recordedBy, 'EXTERNAL_DUTY'),
      ),
    )
    .all();

  const staleIds = existingPlaceholders
    .filter((row) => !studentIdSet.has(row.userId) || !activeDateSet.has(row.date))
    .map((row) => row.id);

  if (staleIds.length > 0) {
    tx.delete(attendanceRecords)
      .where(inArray(attendanceRecords.id, staleIds))
      .run();
  }

  if (studentIds.length === 0 || activeDates.length === 0) return;

  const nowIso = new Date().toISOString();
  for (const userId of studentIds) {
    for (const dateKey of activeDates) {
      const snapshot = getAttendanceSnapshot(tx, userId, dateKey);
      tx.insert(attendanceRecords)
        .values({
          userId,
          ...snapshot,
          date: dateKey,
          status: 'TUGAS_LUAR',
          lateMinutes: 0,
          externalDutyId: duty.id,
          notes: duty.title,
          recordedBy: 'EXTERNAL_DUTY',
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .onConflictDoUpdate({
          target: [attendanceRecords.userId, attendanceRecords.date],
          set: {
            status: 'TUGAS_LUAR',
            lateMinutes: 0,
            externalDutyId: duty.id,
            notes: duty.title,
            recordedBy: 'EXTERNAL_DUTY',
            updatedAt: nowIso,
          },
          setWhere: and(
            ne(attendanceRecords.status, 'HADIR'),
            ne(attendanceRecords.status, 'TERLAMBAT'),
            isNull(attendanceRecords.checkInAt),
          ),
        })
        .run();
    }
  }
}

function validateDutyInput(input: {
  title: string;
  location?: string | null;
  description?: string | null;
  startDate: string;
  endDate: string;
  studentIds: number[];
}) {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 160) {
    throw new ServiceError('Nama kegiatan tugas luar harus 3–160 karakter.', 400);
  }
  if (!isDateKey(input.startDate) || !isDateKey(input.endDate)) {
    throw new ServiceError('Format tanggal mulai atau selesai tidak valid.', 400);
  }
  if (input.endDate < input.startDate) {
    throw new ServiceError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', 400);
  }
  if (daysBetweenDateKeys(input.startDate, input.endDate) > MAX_DUTY_SPAN_DAYS) {
    throw new ServiceError(`Rentang tugas luar maksimal ${MAX_DUTY_SPAN_DAYS} hari.`, 400);
  }
  const uniqueStudentIds = Array.from(
    new Set(input.studentIds.filter((id) => Number.isInteger(id) && id > 0)),
  );
  if (uniqueStudentIds.length === 0) {
    throw new ServiceError('Pilih minimal 1 siswa untuk tugas luar.', 400);
  }
  if (uniqueStudentIds.length > 250) {
    throw new ServiceError('Maksimal 250 siswa dalam satu penugasan.', 400);
  }

  return {
    title,
    location: input.location?.trim().slice(0, 160) || null,
    description: input.description?.trim().slice(0, 500) || null,
    startDate: input.startDate,
    endDate: input.endDate,
    studentIds: uniqueStudentIds,
  };
}

function verifyScopedStudents(
  tx: AppDatabase,
  studentIds: number[],
  actorId: number,
  actorRole: UserRole,
) {
  const rows = tx
    .select({
      id: users.id,
      role: users.role,
      isActive: users.isActive,
      classId: users.classId,
    })
    .from(users)
    .where(inArray(users.id, studentIds))
    .all();

  if (rows.length !== studentIds.length) {
    throw new ServiceError('Sebagian siswa tidak ditemukan.', 404);
  }

  for (const s of rows) {
    if (s.role !== 'SISWA' || !s.isActive) {
      throw new ServiceError('Semua peserta tugas luar harus siswa aktif.', 400);
    }
  }

  if (actorRole === 'GURU') {
    const teacherClassSet = new Set(getTeacherClassIds(tx, actorId));
    if (teacherClassSet.size === 0) {
      throw new ServiceError('Anda belum ditugaskan sebagai wali kelas.', 403);
    }
    const unauthorized = rows.some(
      (s) => s.classId === null || !teacherClassSet.has(s.classId),
    );
    if (unauthorized) {
      throw new ServiceError(
        'Wali kelas hanya dapat menambahkan tugas luar untuk siswa di kelas binaan sendiri.',
        403,
      );
    }
  }
}

export function createExternalDuty(
  database: AppDatabase,
  input: {
    actorId: number;
    actorRole: UserRole;
    title: string;
    location?: string | null;
    description?: string | null;
    startDate: string;
    endDate: string;
    studentIds: number[];
    documentPath?: string | null;
    documentName?: string | null;
  },
) {
  if (input.actorRole !== 'ADMIN' && input.actorRole !== 'GURU') {
    throw new ServiceError('Anda tidak memiliki izin membuat tugas luar.', 403);
  }

  const valid = validateDutyInput(input);
  const settings = getScheduleSettings(database);
  const nowIso = new Date().toISOString();

  return database.transaction(
    (tx) => {
      verifyScopedStudents(tx, valid.studentIds, input.actorId, input.actorRole);

      const created = tx
        .insert(externalDuties)
        .values({
          title: valid.title,
          location: valid.location,
          description: valid.description,
          startDate: valid.startDate,
          endDate: valid.endDate,
          documentPath: input.documentPath ?? null,
          documentName: input.documentName ?? null,
          createdById: input.actorId,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning()
        .get();

      tx.insert(externalDutyStudents)
        .values(
          valid.studentIds.map((userId) => ({
            dutyId: created.id,
            userId,
            createdAt: nowIso,
          })),
        )
        .run();

      syncExternalDutyAttendance(tx, created, valid.studentIds, settings.activeDays);
      return created;
    },
    { behavior: 'immediate' },
  );
}

export function updateExternalDuty(
  database: AppDatabase,
  input: {
    dutyId: number;
    actorId: number;
    actorRole: UserRole;
    title: string;
    location?: string | null;
    description?: string | null;
    startDate: string;
    endDate: string;
    studentIds: number[];
    documentPath?: string | null;
    documentName?: string | null;
    removeDocument?: boolean;
  },
) {
  if (input.actorRole !== 'ADMIN' && input.actorRole !== 'GURU') {
    throw new ServiceError('Anda tidak memiliki izin mengubah tugas luar.', 403);
  }

  const valid = validateDutyInput(input);
  const settings = getScheduleSettings(database);
  const nowIso = new Date().toISOString();

  return database.transaction(
    (tx) => {
      const existing = tx
        .select()
        .from(externalDuties)
        .where(eq(externalDuties.id, input.dutyId))
        .get();
      if (!existing) {
        throw new ServiceError('Data tugas luar tidak ditemukan.', 404);
      }

      const oldParticipants = tx
        .select({
          userId: externalDutyStudents.userId,
          classId: users.classId,
        })
        .from(externalDutyStudents)
        .innerJoin(users, eq(externalDutyStudents.userId, users.id))
        .where(eq(externalDutyStudents.dutyId, input.dutyId))
        .all();

      if (input.actorRole === 'GURU') {
        const teacherClassSet = new Set(getTeacherClassIds(tx, input.actorId));
        const allOldOwned =
          oldParticipants.length > 0 &&
          oldParticipants.every(
            (p) => p.classId !== null && teacherClassSet.has(p.classId),
          );
        if (existing.createdById !== input.actorId && !allOldOwned) {
          throw new ServiceError(
            'Anda hanya dapat mengubah tugas luar milik kelas binaan Anda.',
            403,
          );
        }
        if (!allOldOwned && existing.createdById === input.actorId) {
          throw new ServiceError(
            'Tugas luar ini mencakup siswa di luar kelas binaan Anda.',
            403,
          );
        }
      }

      verifyScopedStudents(tx, valid.studentIds, input.actorId, input.actorRole);

      let nextDocumentPath = existing.documentPath;
      let nextDocumentName = existing.documentName;
      let obsoleteDocumentPath: string | null = null;

      if (input.documentPath) {
        obsoleteDocumentPath = existing.documentPath;
        nextDocumentPath = input.documentPath;
        nextDocumentName = input.documentName ?? null;
      } else if (input.removeDocument) {
        obsoleteDocumentPath = existing.documentPath;
        nextDocumentPath = null;
        nextDocumentName = null;
      }

      const updated = tx
        .update(externalDuties)
        .set({
          title: valid.title,
          location: valid.location,
          description: valid.description,
          startDate: valid.startDate,
          endDate: valid.endDate,
          documentPath: nextDocumentPath,
          documentName: nextDocumentName,
          updatedAt: nowIso,
        })
        .where(eq(externalDuties.id, input.dutyId))
        .returning()
        .get();

      tx.delete(externalDutyStudents)
        .where(eq(externalDutyStudents.dutyId, input.dutyId))
        .run();
      tx.insert(externalDutyStudents)
        .values(
          valid.studentIds.map((userId) => ({
            dutyId: input.dutyId,
            userId,
            createdAt: nowIso,
          })),
        )
        .run();

      syncExternalDutyAttendance(tx, updated, valid.studentIds, settings.activeDays);
      return { duty: updated, obsoleteDocumentPath };
    },
    { behavior: 'immediate' },
  );
}

export function deleteExternalDuty(
  database: AppDatabase,
  input: {
    dutyId: number;
    actorId: number;
    actorRole: UserRole;
  },
) {
  if (input.actorRole !== 'ADMIN' && input.actorRole !== 'GURU') {
    throw new ServiceError('Anda tidak memiliki izin menghapus tugas luar.', 403);
  }

  return database.transaction(
    (tx) => {
      const existing = tx
        .select()
        .from(externalDuties)
        .where(eq(externalDuties.id, input.dutyId))
        .get();
      if (!existing) {
        throw new ServiceError('Data tugas luar tidak ditemukan.', 404);
      }

      if (input.actorRole === 'GURU') {
        const teacherClassSet = new Set(getTeacherClassIds(tx, input.actorId));
        const participants = tx
          .select({ classId: users.classId })
          .from(externalDutyStudents)
          .innerJoin(users, eq(externalDutyStudents.userId, users.id))
          .where(eq(externalDutyStudents.dutyId, input.dutyId))
          .all();
        const allOwned =
          participants.length > 0 &&
          participants.every(
            (p) => p.classId !== null && teacherClassSet.has(p.classId),
          );
        if (existing.createdById !== input.actorId && !allOwned) {
          throw new ServiceError(
            'Anda hanya dapat menghapus tugas luar milik kelas binaan Anda.',
            403,
          );
        }
        if (!allOwned) {
          throw new ServiceError(
            'Tugas luar ini mencakup siswa di luar kelas binaan Anda.',
            403,
          );
        }
      }

      tx.delete(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.externalDutyId, input.dutyId),
            isNull(attendanceRecords.checkInAt),
            eq(attendanceRecords.recordedBy, 'EXTERNAL_DUTY'),
          ),
        )
        .run();

      tx.delete(externalDuties).where(eq(externalDuties.id, input.dutyId)).run();
      return { obsoleteDocumentPath: existing.documentPath };
    },
    { behavior: 'immediate' },
  );
}

export function listScopedStudentsForDuty(
  database: AppDatabase,
  input: { actorId: number; actorRole: UserRole },
) {
  if (input.actorRole !== 'ADMIN' && input.actorRole !== 'GURU') {
    throw new ServiceError('Akses ditolak.', 403);
  }

  const allowedClassIds =
    input.actorRole === 'GURU' ? getTeacherClassIds(database, input.actorId) : null;

  if (allowedClassIds && allowedClassIds.length === 0) {
    return { classes: [], students: [] };
  }

  const classRows = (
    allowedClassIds
      ? database
          .select({ id: classes.id, name: classes.name, gradeLevel: classes.gradeLevel })
          .from(classes)
          .where(inArray(classes.id, allowedClassIds))
          .all()
      : database
          .select({ id: classes.id, name: classes.name, gradeLevel: classes.gradeLevel })
          .from(classes)
          .all()
  ).sort((a, b) => naturalSortClassNames(a.name, b.name));

  const classNameMap = new Map(classRows.map((c) => [c.id, c.name]));

  const studentRows = database
    .select({
      id: users.id,
      name: users.name,
      identifier: users.identifier,
      classId: users.classId,
    })
    .from(users)
    .where(
      allowedClassIds
        ? and(
            eq(users.role, 'SISWA'),
            eq(users.isActive, true),
            inArray(users.classId, allowedClassIds),
          )
        : and(eq(users.role, 'SISWA'), eq(users.isActive, true)),
    )
    .orderBy(asc(users.name))
    .all()
    .map((s) => ({
      ...s,
      className: s.classId ? classNameMap.get(s.classId) || '-' : '-',
    }))
    .sort((a, b) => {
      const clsCmp = naturalSortClassNames(a.className, b.className);
      if (clsCmp !== 0) return clsCmp;
      return a.name.localeCompare(b.name, 'id');
    });

  return { classes: classRows, students: studentRows };
}

export function listExternalDuties(
  database: AppDatabase,
  input: {
    actorId: number;
    actorRole: UserRole;
    statusFilter?: 'ALL' | 'ACTIVE' | 'UPCOMING' | 'PAST';
    search?: string;
    classId?: number;
    page?: number;
    limit?: number;
  },
) {
  const settings = getScheduleSettings(database);
  const todayKey = getSchoolDateTime(new Date(), settings.timezone).dateKey;
  const statusFilter = input.statusFilter ?? 'ALL';
  const page = Math.max(1, Number(input.page || 1) || 1);
  const limit = Math.min(100, Math.max(10, Number(input.limit || 25) || 25));

  const teacherClassSet =
    input.actorRole === 'GURU'
      ? new Set(getTeacherClassIds(database, input.actorId))
      : null;

  let candidateDutyIds: number[] | null = null;
  if (input.actorRole === 'SISWA') {
    candidateDutyIds = database
      .select({ dutyId: externalDutyStudents.dutyId })
      .from(externalDutyStudents)
      .where(eq(externalDutyStudents.userId, input.actorId))
      .all()
      .map((r) => r.dutyId);
    if (candidateDutyIds.length === 0) {
      return {
        duties: [],
        total: 0,
        page: 1,
        limit,
        totalPages: 1,
        today: todayKey,
        activeToday: null,
      };
    }
  } else if (input.actorRole === 'GURU') {
    const classIds = Array.from(teacherClassSet ?? []);
    const byStudent =
      classIds.length > 0
        ? database
            .selectDistinct({ dutyId: externalDutyStudents.dutyId })
            .from(externalDutyStudents)
            .innerJoin(users, eq(externalDutyStudents.userId, users.id))
            .where(inArray(users.classId, classIds))
            .all()
            .map((r) => r.dutyId)
        : [];
    const byCreator = database
      .select({ id: externalDuties.id })
      .from(externalDuties)
      .where(eq(externalDuties.createdById, input.actorId))
      .all()
      .map((r) => r.id);
    candidateDutyIds = Array.from(new Set([...byStudent, ...byCreator]));
    if (candidateDutyIds.length === 0) {
      return {
        duties: [],
        total: 0,
        page: 1,
        limit,
        totalPages: 1,
        today: todayKey,
        activeToday: null,
      };
    }
  }

  const allDuties = database
    .select()
    .from(externalDuties)
    .where(candidateDutyIds ? inArray(externalDuties.id, candidateDutyIds) : undefined)
    .orderBy(desc(externalDuties.startDate), desc(externalDuties.id))
    .all();

  if (allDuties.length === 0) {
    return {
      duties: [],
      total: 0,
      page: 1,
      limit,
      totalPages: 1,
      today: todayKey,
      activeToday: null,
    };
  }

  const dutyIds = allDuties.map((d) => d.id);
  const creatorIds = Array.from(
    new Set(allDuties.map((d) => d.createdById).filter((id): id is number => id !== null)),
  );

  const participantRows = database
    .select({
      dutyId: externalDutyStudents.dutyId,
      userId: users.id,
      name: users.name,
      identifier: users.identifier,
      classId: users.classId,
      className: classes.name,
    })
    .from(externalDutyStudents)
    .innerJoin(users, eq(externalDutyStudents.userId, users.id))
    .leftJoin(classes, eq(users.classId, classes.id))
    .where(inArray(externalDutyStudents.dutyId, dutyIds))
    .orderBy(asc(users.name))
    .all();

  const creatorRows =
    creatorIds.length > 0
      ? database
          .select({ id: users.id, name: users.name, role: users.role })
          .from(users)
          .where(inArray(users.id, creatorIds))
          .all()
      : [];
  const creatorMap = new Map(creatorRows.map((u) => [u.id, u]));

  const minStart = allDuties.reduce(
    (min, d) => (d.startDate < min ? d.startDate : min),
    allDuties[0].startDate,
  );
  const maxEnd = allDuties.reduce(
    (max, d) => (d.endDate > max ? d.endDate : max),
    allDuties[0].endDate,
  );
  const participantUserIds = Array.from(new Set(participantRows.map((p) => p.userId)));

  const relevantAttendance =
    participantUserIds.length > 0
      ? database
          .select({
            userId: attendanceRecords.userId,
            date: attendanceRecords.date,
            status: attendanceRecords.status,
            checkInAt: attendanceRecords.checkInAt,
            externalDutyId: attendanceRecords.externalDutyId,
          })
          .from(attendanceRecords)
          .where(
            and(
              inArray(attendanceRecords.userId, participantUserIds),
              gte(attendanceRecords.date, minStart),
              lte(attendanceRecords.date, maxEnd),
            ),
          )
          .orderBy(asc(attendanceRecords.date))
          .all()
      : [];

  const formatTime = (iso: string | null) =>
    iso ? getSchoolDateTime(new Date(iso), settings.timezone).timeHHMM : null;

  const attendanceByUser = new Map<number, typeof relevantAttendance>();
  for (const rec of relevantAttendance) {
    const arr = attendanceByUser.get(rec.userId) ?? [];
    arr.push(rec);
    attendanceByUser.set(rec.userId, arr);
  }

  const participantsByDuty = new Map<number, typeof participantRows>();
  for (const p of participantRows) {
    const arr = participantsByDuty.get(p.dutyId) ?? [];
    arr.push(p);
    participantsByDuty.set(p.dutyId, arr);
  }

  const q = input.search?.trim().toLowerCase() || '';

  const enriched = allDuties
    .map((duty) => {
      const state: 'ACTIVE' | 'UPCOMING' | 'PAST' =
        duty.endDate < todayKey
          ? 'PAST'
          : duty.startDate > todayKey
            ? 'UPCOMING'
            : 'ACTIVE';
      const participants = participantsByDuty.get(duty.id) ?? [];
      const creator = duty.createdById ? creatorMap.get(duty.createdById) : undefined;

      const students = participants.map((p) => {
        const userRecs = (attendanceByUser.get(p.userId) ?? []).filter(
          (r) => r.date >= duty.startDate && r.date <= duty.endDate,
        );
        const checkedInDates = userRecs
          .filter((r) => r.checkInAt !== null)
          .map((r) => ({
            date: r.date,
            checkInTime: formatTime(r.checkInAt),
            status: r.status as AttendanceStatus,
          }));
        return {
          id: p.userId,
          name: p.name,
          identifier: p.identifier,
          classId: p.classId,
          className: p.className || '-',
          checkedInCount: checkedInDates.length,
          checkedInDates,
        };
      });

      const myAttendance =
        input.actorRole === 'SISWA'
          ? (attendanceByUser.get(input.actorId) ?? [])
              .filter((r) => r.date >= duty.startDate && r.date <= duty.endDate)
              .map((r) => ({
                date: r.date,
                status: r.status as AttendanceStatus,
                checkInTime: formatTime(r.checkInAt),
                recordedByDuty: r.externalDutyId === duty.id || r.status === 'TUGAS_LUAR',
              }))
          : [];

      const canManage =
        input.actorRole === 'ADMIN'
          ? true
          : input.actorRole === 'GURU'
            ? Boolean(
                teacherClassSet &&
                  students.length > 0 &&
                  students.every(
                    (s) => s.classId !== null && teacherClassSet.has(s.classId),
                  ),
              )
            : false;

      return {
        id: duty.id,
        title: duty.title,
        location: duty.location,
        description: duty.description,
        startDate: duty.startDate,
        endDate: duty.endDate,
        documentPath: duty.documentPath,
        documentName: duty.documentName,
        createdById: duty.createdById,
        createdByName: creator?.name || 'Administrator',
        createdByRole: creator?.role || 'ADMIN',
        createdAt: duty.createdAt,
        updatedAt: duty.updatedAt,
        state,
        canManage,
        students,
        myAttendance,
      };
    })
    .filter((duty) => {
      if (statusFilter !== 'ALL' && duty.state !== statusFilter) return false;
      if (input.classId && !duty.students.some((s) => s.classId === input.classId)) {
        return false;
      }
      if (q) {
        const haystack = [
          duty.title,
          duty.location || '',
          duty.description || '',
          ...duty.students.flatMap((s) => [s.name, s.identifier, s.className]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

  const activeToday =
    input.actorRole === 'SISWA'
      ? findActiveExternalDuty(database, input.actorId, todayKey)
      : null;

  const total = enriched.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;

  return {
    duties: enriched.slice(offset, offset + limit),
    total,
    page: safePage,
    limit,
    totalPages,
    today: todayKey,
    activeToday,
  };
}
