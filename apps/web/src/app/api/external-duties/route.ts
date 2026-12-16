import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import {
  createExternalDuty,
  listExternalDuties,
} from '@/lib/external-duty-service';
import { ServiceError } from '@/lib/service-error';
import {
  AttachmentValidationError,
  deleteUploadFile,
  saveUploadedAttachment,
} from '@/lib/uploads';

function parseStudentIds(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
        }
      } catch {
        return [];
      }
    }
    return trimmed
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
  }
  return [];
}

export async function GET(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU', 'SISWA']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status') || 'ALL';
    const statusFilter =
      statusParam === 'ACTIVE' || statusParam === 'UPCOMING' || statusParam === 'PAST'
        ? statusParam
        : 'ALL';
    const classIdParam = searchParams.get('classId');
    const classId = classIdParam ? Number(classIdParam) : undefined;
    const search = searchParams.get('search') || undefined;
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const limit = Math.min(100, Math.max(10, Number(searchParams.get('limit') || 25) || 25));

    const result = listExternalDuties(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      statusFilter,
      search,
      classId: Number.isInteger(classId) && (classId ?? 0) > 0 ? classId : undefined,
      page,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  let uploadedDocPath: string | null = null;
  try {
    const contentType = request.headers.get('content-type') || '';
    let title = '';
    let location: string | null = null;
    let description: string | null = null;
    let startDate = '';
    let endDate = '';
    let studentIds: number[] = [];
    let documentName: string | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      title = String(formData.get('title') || '');
      location = formData.get('location') ? String(formData.get('location')) : null;
      description = formData.get('description') ? String(formData.get('description')) : null;
      startDate = String(formData.get('startDate') || '');
      endDate = String(formData.get('endDate') || '');
      const rawIds = formData.getAll('studentIds');
      studentIds =
        rawIds.length > 1
          ? parseStudentIds(rawIds.map(String))
          : parseStudentIds(rawIds[0] ? String(rawIds[0]) : '');

      const file = formData.get('document');
      if (file instanceof File && file.size > 0) {
        uploadedDocPath = await saveUploadedAttachment(file, 'external-duties');
        documentName = file.name.trim().slice(0, 200) || null;
      }
    } else {
      const json = await request.json();
      title = String(json.title || '');
      location = json.location ? String(json.location) : null;
      description = json.description ? String(json.description) : null;
      startDate = String(json.startDate || '');
      endDate = String(json.endDate || '');
      studentIds = parseStudentIds(json.studentIds);
    }

    const created = createExternalDuty(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      title,
      location,
      description,
      startDate,
      endDate,
      studentIds,
      documentPath: uploadedDocPath,
      documentName,
    });

    return NextResponse.json({ ok: true, duty: created }, { status: 201 });
  } catch (err) {
    await deleteUploadFile(uploadedDocPath);
    if (err instanceof AttachmentValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ServiceError) {
      return handleApiError(err);
    }
    return handleApiError(err);
  }
}
