import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { GET, POST } from '@/app/api/leaves/route';
import { PATCH } from '@/app/api/leaves/[id]/review/route';
import { db, getSqlite } from '@siabdi/db';
import { attendanceRecords, classes, leaveRequests, schoolCalendarEvents, users } from '@siabdi/db/schema';
import { requireAuth } from '@/lib/auth';

vi.mock('@siabdi/db', async (importOriginal) => {
  const database = await importOriginal<typeof import('@siabdi/db')>();
  const { db, sqlite } = database.createDatabase(':memory:');
  database.initSchemaSql(sqlite);
  return { ...database, db, getSqlite: () => sqlite };
});

vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn() }));

const details = {
  startDate: '2026-11-30',
  endDate: '2026-11-30',
  reason: 'Keterangan pengajuan izin',
};
const url = 'http://localhost/api/leaves';
let uploadDir: string;

beforeAll(() => {
  const [student] = db
    .insert(users)
    .values({
      name: 'Siswa Uji',
      email: 'siswa@example.com',
      identifier: '26049',
      passwordHash: 'unused',
      role: 'SISWA',
    })
    .returning()
    .all();
  vi.mocked(requireAuth).mockResolvedValue({ user: student });
});

beforeEach(async () => {
  uploadDir = await mkdtemp(path.join(os.tmpdir(), 'siabsen-leaves-'));
  vi.stubEnv('UPLOAD_DIR', uploadDir);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  db.delete(attendanceRecords).run();
  db.delete(leaveRequests).run();
  await rm(uploadDir, { recursive: true, force: true });
});

afterAll(() => getSqlite().close());

function multipart(type: 'SAKIT' | 'IZIN') {
  const form = new FormData();
  form.set('type', type);
  for (const [name, value] of Object.entries(details)) form.set(name, value);
  return form;
}

describe.each(['SAKIT', 'IZIN'] as const)('%s leave submission', (type) => {
  const pdf = new File(['%PDF-1.7'], 'surat.pdf', { type: 'application/pdf' });

  it('requires confirmation before saving the attachment', async () => {
    const form = multipart(type);
    form.set('attachment', pdf);

    const response = await POST(new Request(url, { method: 'POST', body: form }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Konfirmasi bahwa wali kelas dan guru BK sudah diberi tahu.',
    });
    expect(db.select().from(leaveRequests).all()).toEqual([]);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it.each([
    { kind: 'missing', file: null, error: 'Dokumen pendukung wajib diunggah.' },
    {
      kind: 'empty',
      file: new File([], 'surat.pdf', { type: 'application/pdf' }),
      error: 'Dokumen pendukung wajib diunggah.',
    },
    {
      kind: 'unsupported',
      file: new File(['dokumen'], 'surat.txt', { type: 'text/plain' }),
      error: 'Tipe lampiran tidak didukung. Gunakan file JPG, PNG, WebP, atau PDF.',
    },
  ])('rejects a $kind attachment even with confirmation', async ({ file, error }) => {
    const form = multipart(type);
    form.set('notifiedSchool', 'true');
    if (file) form.set('attachment', file);

    const response = await POST(new Request(url, { method: 'POST', body: form }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(db.select().from(leaveRequests).all()).toEqual([]);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('stores the document when the submission is confirmed', async () => {
    const form = multipart(type);
    form.set('notifiedSchool', 'true');
    form.set('attachment', pdf);

    const response = await POST(new Request(url, { method: 'POST', body: form }));

    expect(response.status).toBe(201);
    const [leave] = db.select().from(leaveRequests).all();
    expect(leave).toMatchObject({ type, status: 'PENDING' });
    expect(await readFile(path.join(uploadDir, leave.attachmentPath!), 'utf8')).toBe('%PDF-1.7');
  });

  it('rejects JSON submissions without a document even with confirmation', async () => {
    const response = await POST(new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...details, type, notifiedSchool: true }),
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Dokumen pendukung wajib diunggah.' });
    expect(db.select().from(leaveRequests).all()).toEqual([]);
  });
});

it('lets the homeroom teacher mark a leave as present and exposes that result in the leave list', async () => {
  const teacher = db.insert(users).values({
    name: 'Wali Kelas Uji',
    email: 'guru@example.com',
    identifier: 'G001',
    passwordHash: 'unused',
    role: 'GURU',
  }).returning().get();
  const studentClass = db.insert(classes).values({
    name: 'X.1',
    gradeLevel: 'X',
    homeroomTeacherId: teacher.id,
  }).returning().get();
  const student = db.update(users)
    .set({ classId: studentClass.id })
    .where(eq(users.identifier, '26049'))
    .returning().get();
  const leave = db.insert(leaveRequests).values({
    ...details,
    userId: student.id,
    type: 'IZIN',
    startDate: '2026-11-23',
    endDate: '2026-11-26',
  }).returning().get();
  const holiday = '2026-11-24';
  db.insert(schoolCalendarEvents).values({
    title: 'Libur sekolah',
    startDate: holiday,
    endDate: holiday,
    category: 'LIBUR_SEKOLAH',
    isAttendanceClosed: true,
  }).run();
  const late = db.insert(attendanceRecords).values({
    userId: student.id,
    date: '2026-11-25',
    status: 'TERLAMBAT',
    checkInAt: '2026-11-25T00:28:00.000Z',
    lateMinutes: 13,
  }).returning().get();
  db.insert(attendanceRecords).values({
    userId: student.id,
    date: '2026-11-26',
    status: 'ALPHA',
  }).run();
  const params = Promise.resolve({ id: String(leave.id) });
  const review = (decision: string) => PATCH(new Request(`${url}/${leave.id}/review`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, reviewNote: 'Hadir di kelas' }),
  }), { params });

  vi.mocked(requireAuth).mockResolvedValueOnce({ user: { ...teacher, id: teacher.id + 1 } });
  expect((await review('MARKED_PRESENT')).status).toBe(403);
  vi.mocked(requireAuth).mockResolvedValueOnce({ user: teacher });
  const response = await review('MARKED_PRESENT');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    leave: { status: 'MARKED_PRESENT', reviewedById: teacher.id, reviewNote: 'Hadir di kelas' },
  });
  vi.mocked(requireAuth).mockResolvedValueOnce({ user: teacher });
  expect((await review('REJECTED')).status).toBe(409);

  const records = db.select().from(attendanceRecords).orderBy(attendanceRecords.date).all();
  expect(records).toMatchObject([
    { date: '2026-11-23', status: 'HADIR', checkInAt: null, leaveRequestId: leave.id },
    late,
    { date: '2026-11-26', status: 'HADIR', checkInAt: null, leaveRequestId: leave.id },
  ]);

  vi.mocked(requireAuth).mockResolvedValueOnce({ user: teacher });
  const list = await GET(new Request(`${url}?status=MARKED_PRESENT`));
  expect(await list.json()).toMatchObject({
    total: 1,
    leaves: [{ id: leave.id, status: 'MARKED_PRESENT', reviewerName: teacher.name }],
  });
});
