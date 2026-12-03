import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@siabdi/db';
import { classes, leaveRequests, users, type LeaveStatus } from '@siabdi/db/schema';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import {
  AttachmentValidationError,
  deleteUploadFile,
  saveUploadedAttachment,
} from '@/lib/uploads';

const leaveSchema = z.object({
  type: z.enum(['SAKIT', 'IZIN']),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal mulai tidak valid'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal selesai tidak valid'),
  reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(500),
});

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get('status');
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const limit = Math.min(
      100,
      Math.max(10, Number(searchParams.get('limit') || 30) || 30),
    );

    const conditions: SQL[] = [];

    if (auth.user.role === 'SISWA') {
      conditions.push(eq(leaveRequests.userId, auth.user.id));
    } else if (auth.user.role === 'GURU') {
      const teacherClasses = await db
        .select({ id: classes.id })
        .from(classes)
        .where(eq(classes.homeroomTeacherId, auth.user.id));
      const classIds = teacherClasses.map((c) => c.id);
      if (classIds.length === 0) {
        return NextResponse.json({
          leaves: [],
          total: 0,
          page: 1,
          limit,
          totalPages: 1,
        });
      }
      conditions.push(inArray(users.classId, classIds));
    }

    if (statusFilter && statusFilter !== 'ALL') {
      if (
        statusFilter === 'PENDING' ||
        statusFilter === 'APPROVED' ||
        statusFilter === 'REJECTED'
      ) {
        conditions.push(eq(leaveRequests.status, statusFilter as LeaveStatus));
      } else {
        conditions.push(sql`1 = 0`);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRow = await db
      .select({ count: sql<number>`count(*)` })
      .from(leaveRequests)
      .innerJoin(users, eq(leaveRequests.userId, users.id))
      .where(whereClause)
      .get();

    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const rows = await db
      .select({
        id: leaveRequests.id,
        userId: leaveRequests.userId,
        type: leaveRequests.type,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
        reason: leaveRequests.reason,
        attachmentPath: leaveRequests.attachmentPath,
        status: leaveRequests.status,
        reviewedById: leaveRequests.reviewedById,
        reviewedAt: leaveRequests.reviewedAt,
        reviewNote: leaveRequests.reviewNote,
        createdAt: leaveRequests.createdAt,
        updatedAt: leaveRequests.updatedAt,
        studentName: users.name,
        studentIdentifier: users.identifier,
        studentClassId: users.classId,
      })
      .from(leaveRequests)
      .innerJoin(users, eq(leaveRequests.userId, users.id))
      .where(whereClause)
      .orderBy(desc(leaveRequests.createdAt), desc(leaveRequests.id))
      .limit(limit)
      .offset(offset);

    const reviewerIds = Array.from(
      new Set(
        rows
          .map((r) => r.reviewedById)
          .filter((id): id is number => id !== null && id !== undefined),
      ),
    );
    const classIds = Array.from(
      new Set(
        rows
          .map((r) => r.studentClassId)
          .filter((id): id is number => id !== null && id !== undefined),
      ),
    );

    const [reviewers, usedClasses] = await Promise.all([
      reviewerIds.length > 0
        ? db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, reviewerIds))
        : Promise.resolve([]),
      classIds.length > 0
        ? db
            .select({ id: classes.id, name: classes.name })
            .from(classes)
            .where(inArray(classes.id, classIds))
        : Promise.resolve([]),
    ]);

    const reviewerMap = new Map(reviewers.map((u) => [u.id, u.name]));
    const classMap = new Map(usedClasses.map((c) => [c.id, c.name]));

    const leaves = rows.map(({ studentClassId, ...r }) => ({
      ...r,
      studentName: r.studentName || '-',
      studentIdentifier: r.studentIdentifier || '-',
      className: studentClassId ? classMap.get(studentClassId) || '-' : '-',
      reviewerName: r.reviewedById
        ? reviewerMap.get(r.reviewedById) || null
        : null,
    }));

    return NextResponse.json({
      leaves,
      total,
      page: safePage,
      limit,
      totalPages,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(['SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  let attachmentPath: string | null = null;
  try {
    const contentType = request.headers.get('content-type') || '';
    let typeRaw = '';
    let startDateRaw = '';
    let endDateRaw = '';
    let reasonRaw = '';
    let notifiedSchool = false;
    let attachment: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      typeRaw = String(formData.get('type') || '');
      startDateRaw = String(formData.get('startDate') || '');
      endDateRaw = String(formData.get('endDate') || '');
      reasonRaw = String(formData.get('reason') || '');
      notifiedSchool = formData.get('notifiedSchool') === 'true';
      const file = formData.get('attachment');
      if (file instanceof File && file.size > 0) {
        attachment = file;
      }
    } else {
      const json = await request.json();
      typeRaw = json.type;
      startDateRaw = json.startDate;
      endDateRaw = json.endDate;
      reasonRaw = json.reason;
      notifiedSchool = json.notifiedSchool === true;
    }

    const parsed = leaveSchema.parse({
      type: typeRaw,
      startDate: startDateRaw,
      endDate: endDateRaw,
      reason: reasonRaw,
    });

    if (parsed.endDate < parsed.startDate) {
      return NextResponse.json(
        { error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' },
        { status: 400 },
      );
    }

    if (parsed.type === 'SAKIT' && !notifiedSchool) {
      return NextResponse.json(
        { error: 'Konfirmasi bahwa wali kelas dan guru BK sudah diberi tahu.' },
        { status: 400 },
      );
    }

    if (parsed.type === 'IZIN' && !attachment) {
      return NextResponse.json(
        { error: 'Dokumen pendukung wajib diunggah untuk izin keperluan.' },
        { status: 400 },
      );
    }

    if (attachment) {
      attachmentPath = await saveUploadedAttachment(attachment, 'leaves');
    }

    const now = new Date().toISOString();
    const [created] = await db
      .insert(leaveRequests)
      .values({
        userId: auth.user.id,
        type: parsed.type,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        reason: parsed.reason,
        attachmentPath,
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return NextResponse.json({ ok: true, leave: created }, { status: 201 });
  } catch (err) {
    await deleteUploadFile(attachmentPath);
    if (err instanceof AttachmentValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return handleApiError(err);
  }
}
