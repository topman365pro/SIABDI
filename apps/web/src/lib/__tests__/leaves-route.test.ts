import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/leaves/route';
import { db, getSqlite } from '@siabdi/db';
import { leaveRequests, users } from '@siabdi/db/schema';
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

it('requires sick leave confirmation before saving the attachment', async () => {
  const form = multipart('SAKIT');
  form.set('attachment', new File(['%PDF-1.7'], 'surat.pdf', { type: 'application/pdf' }));

  const response = await POST(new Request(url, { method: 'POST', body: form }));

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: 'Konfirmasi bahwa wali kelas dan guru BK sudah diberi tahu.',
  });
  expect(db.select().from(leaveRequests).all()).toEqual([]);
  expect(await readdir(uploadDir)).toEqual([]);
});

it('accepts confirmed sick leave without an attachment', async () => {
  const form = multipart('SAKIT');
  form.set('notifiedSchool', 'true');
  form.set('attachment', new File([], ''));

  const response = await POST(new Request(url, { method: 'POST', body: form }));

  expect(response.status).toBe(201);
  expect(db.select().from(leaveRequests).all()).toMatchObject([
    { type: 'SAKIT', attachmentPath: null },
  ]);
});

it.each(['missing', 'empty', 'unsupported'])('rejects personal leave with a %s attachment', async (kind) => {
  const form = multipart('IZIN');
  if (kind === 'empty') {
    form.set('attachment', new File([], 'surat.pdf', { type: 'application/pdf' }));
  }
  if (kind === 'unsupported') {
    form.set('attachment', new File(['dokumen'], 'surat.txt', { type: 'text/plain' }));
  }

  const response = await POST(new Request(url, { method: 'POST', body: form }));

  expect(response.status).toBe(400);
  expect(db.select().from(leaveRequests).all()).toEqual([]);
  expect(await readdir(uploadDir)).toEqual([]);
});

it('stores the document when submitting personal leave', async () => {
  const form = multipart('IZIN');
  form.set('attachment', new File(['%PDF-1.7'], 'surat.pdf', { type: 'application/pdf' }));

  const response = await POST(new Request(url, { method: 'POST', body: form }));

  expect(response.status).toBe(201);
  const [leave] = db.select().from(leaveRequests).all();
  expect(leave).toMatchObject({ type: 'IZIN', status: 'PENDING' });
  expect(await readFile(path.join(uploadDir, leave.attachmentPath!), 'utf8')).toBe('%PDF-1.7');
});

it.each([
  ['SAKIT', false, 400],
  ['SAKIT', true, 201],
  ['IZIN', true, 400],
])('enforces the same requirements for %s JSON submissions with confirmation %s', async (type, notifiedSchool, status) => {
  const response = await POST(new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...details, type, notifiedSchool }),
  }));

  expect(response.status).toBe(status);
});
