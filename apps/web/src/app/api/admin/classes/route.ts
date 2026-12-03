import { and, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { classes, users } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import { naturalSortClassNames } from '@siabdi/db/student-sync';

import { getActiveAcademicYear } from '@siabdi/db/calendar';

const createClassSchema = z.object({
  name: z.string().trim().min(1, 'Nama kelas wajib diisi').max(40),
  gradeLevel: z.string().trim().min(1, 'Tingkat wajib diisi').max(20),
  academicYear: z.string().trim().min(4).max(20).optional(),
  homeroomTeacherId: z.number().int().positive().nullable().optional(),
});

export async function GET() {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  const [rawClasses, teachers, studentCountRows] = await Promise.all([
    db.select().from(classes),
    db
      .select({
        id: users.id,
        name: users.name,
        identifier: users.identifier,
      })
      .from(users)
      .where(and(eq(users.role, 'GURU'), eq(users.isActive, true))),
    db
      .select({
        classId: users.classId,
        count: sql<number>`count(*)`,
      })
      .from(users)
      .where(and(eq(users.role, 'SISWA'), eq(users.isActive, true)))
      .groupBy(users.classId),
  ]);

  const allClasses = rawClasses.sort((a, b) =>
    naturalSortClassNames(a.name, b.name),
  );
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const studentCountByClass = new Map<number, number>();
  for (const row of studentCountRows) {
    if (row.classId !== null) {
      studentCountByClass.set(row.classId, Number(row.count ?? 0));
    }
  }

  const filteredClasses =
    auth.user.role === 'GURU'
      ? allClasses.filter((c) => c.homeroomTeacherId === auth.user.id)
      : allClasses;

  const enriched = filteredClasses.map((c) => {
    const teacher = c.homeroomTeacherId
      ? teacherMap.get(c.homeroomTeacherId)
      : null;

    return {
      ...c,
      studentCount: studentCountByClass.get(c.id) ?? 0,
      homeroomTeacherName: teacher?.name || null,
    };
  });

  return NextResponse.json({
    activeAcademicYear: getActiveAcademicYear(),
    classes: enriched,
    unassignedStudents: auth.user.role === 'ADMIN' ? studentCountRows.find((row) => row.classId === null)?.count ?? 0 : 0,
    teachers,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = createClassSchema.parse(body);

    const existing = await db
      .select()
      .from(classes)
      .where(eq(classes.name, parsed.name))
      .get();
    if (existing) {
      return NextResponse.json(
        { error: 'Nama kelas sudah ada.' },
        { status: 409 },
      );
    }

    const [created] = await db
      .insert(classes)
      .values({
        name: parsed.name,
        gradeLevel: parsed.gradeLevel,
        academicYear: parsed.academicYear ?? getActiveAcademicYear()?.name ?? '2026/2027',
        homeroomTeacherId: parsed.homeroomTeacherId ?? null,
        createdAt: new Date().toISOString(),
      })
      .returning();

    return NextResponse.json({ ok: true, class: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
