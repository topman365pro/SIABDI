import { and, asc, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { classes, faceProfiles, users, type UserRole } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { hashPassword, requireAuth } from '@/lib/auth';
import { naturalSortClassNames } from '@siabdi/db/student-sync';

import { getActiveAcademicYear, resolveTodaySchoolStatus, syncStudentEnrollment } from '@siabdi/db/calendar';
import { getOrCreateSchoolSettings } from '@/lib/attendance-service';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(120),
  email: z.string().trim().email('Format email tidak valid'),
  identifier: z.string().trim().min(2, 'NIS/NIP wajib diisi').max(40),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(100),
  role: z.enum(['ADMIN', 'GURU', 'SISWA']),
  classId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const roleFilter = searchParams.get('role');
  const classIdFilter = searchParams.get('classId');
  const search = searchParams.get('search')?.toLowerCase().trim() || '';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
  const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 50) || 50));

  const conditions: SQL[] = [];
  if (searchParams.get('status') === 'ALUMNI') conditions.push(isNotNull(users.alumniYear));
  if (roleFilter && roleFilter !== 'ALL') {
    if (roleFilter === 'ADMIN' || roleFilter === 'GURU' || roleFilter === 'SISWA') {
      conditions.push(eq(users.role, roleFilter as UserRole));
    } else {
      conditions.push(sql`1 = 0`);
    }
  }
  if (classIdFilter) {
    const classIdNum = Number(classIdFilter);
    if (Number.isInteger(classIdNum) && classIdNum > 0) {
      conditions.push(eq(users.classId, classIdNum));
    } else {
      conditions.push(sql`1 = 0`);
    }
  }
  if (search) {
    const pattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      sql`(lower(${users.name}) LIKE ${pattern} ESCAPE '\\' OR lower(${users.email}) LIKE ${pattern} ESCAPE '\\' OR lower(${users.identifier}) LIKE ${pattern} ESCAPE '\\')`,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const countRow = await db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .where(whereClause)
    .get();
  const total = Number(countRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;

  const pagedUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      identifier: users.identifier,
      role: users.role,
      classId: users.classId,
      isActive: users.isActive,
      alumniYear: users.alumniYear,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(whereClause)
    .orderBy(asc(users.name))
    .limit(limit)
    .offset(offset);

  const allClasses = (await db.select().from(classes)).sort((a, b) =>
    naturalSortClassNames(a.name, b.name),
  );
  const pageUserIds = pagedUsers.map((u) => u.id);
  const profiles =
    pageUserIds.length > 0
      ? await db
          .select({
            userId: faceProfiles.userId,
            sampleCount: faceProfiles.sampleCount,
            enrolledAt: faceProfiles.enrolledAt,
          })
          .from(faceProfiles)
          .where(inArray(faceProfiles.userId, pageUserIds))
      : [];

  const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
  const profileMap = new Map(profiles.map((p) => [p.userId, p]));

  const paged = pagedUsers.map((u) => {
    const fp = profileMap.get(u.id);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      identifier: u.identifier,
      role: u.role,
      classId: u.classId,
      className: u.classId ? classMap.get(u.classId) || '-' : null,
      isActive: u.isActive,
      alumniYear: u.alumniYear,
      faceEnrolled: Boolean(fp),
      faceSampleCount: fp?.sampleCount ?? 0,
      faceEnrolledAt: fp?.enrolledAt ?? null,
      createdAt: u.createdAt,
    };
  });

  return NextResponse.json({
    users: paged,
    activeAcademicYear: getActiveAcademicYear(),
    todayStatus: resolveTodaySchoolStatus(await getOrCreateSchoolSettings()),
    total,
    page: safePage,
    limit,
    totalPages,
    classes: allClasses,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = createUserSchema.parse(body);
    const emailLower = parsed.email.toLowerCase();

    const dup = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.email, emailLower),
          eq(users.identifier, parsed.identifier),
        ),
      )
      .get();

    if (dup) {
      return NextResponse.json(
        { error: 'Email atau NIS/NIP sudah terdaftar.' },
        { status: 409 },
      );
    }

    const passwordHash = await hashPassword(parsed.password);
    const now = new Date().toISOString();

    const created = db.transaction((tx) => {
      const student = tx
      .insert(users)
      .values({
        name: parsed.name,
        email: emailLower,
        identifier: parsed.identifier,
        passwordHash,
        role: parsed.role,
        classId: parsed.classId ?? null,
        isActive: parsed.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning().get();
      syncStudentEnrollment(tx, student.id);
      return student;
    }, { behavior: 'immediate' });

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: created.id,
          name: created.name,
          email: created.email,
          identifier: created.identifier,
          role: created.role,
          classId: created.classId,
          isActive: created.isActive,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
