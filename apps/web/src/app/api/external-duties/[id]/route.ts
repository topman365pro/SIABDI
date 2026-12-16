import { NextResponse } from 'next/server';
import { db } from '@siabdi/db';
import { handleApiError } from '@/lib/api-helpers';
import { requireAuth } from '@/lib/auth';
import {
  deleteExternalDuty,
  updateExternalDuty,
} from '@/lib/external-duty-service';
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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const dutyId = Number(id);
  if (!Number.isInteger(dutyId) || dutyId <= 0) {
    return NextResponse.json({ error: 'ID tugas luar tidak valid.' }, { status: 400 });
  }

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
    let removeDocument = false;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      title = String(formData.get('title') || '');
      location = formData.get('location') ? String(formData.get('location')) : null;
      description = formData.get('description') ? String(formData.get('description')) : null;
      startDate = String(formData.get('startDate') || '');
      endDate = String(formData.get('endDate') || '');
      removeDocument = formData.get('removeDocument') === 'true';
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
      removeDocument = json.removeDocument === true;
      studentIds = parseStudentIds(json.studentIds);
    }

    const { duty, obsoleteDocumentPath } = updateExternalDuty(db, {
      dutyId,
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
      removeDocument,
    });

    await deleteUploadFile(obsoleteDocumentPath);
    return NextResponse.json({ ok: true, duty });
  } catch (err) {
    await deleteUploadFile(uploadedDocPath);
    if (err instanceof AttachmentValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(['ADMIN', 'GURU']);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const dutyId = Number(id);
  if (!Number.isInteger(dutyId) || dutyId <= 0) {
    return NextResponse.json({ error: 'ID tugas luar tidak valid.' }, { status: 400 });
  }

  try {
    const { obsoleteDocumentPath } = deleteExternalDuty(db, {
      dutyId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
    });
    await deleteUploadFile(obsoleteDocumentPath);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
