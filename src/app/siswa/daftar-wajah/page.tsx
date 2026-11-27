'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Lock, ScanFace } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FaceEnrollCamera } from '@/components/FaceEnrollCamera';
import { useCurrentUser } from '@/lib/use-current-user';

export default function SiswaDaftarWajahPage() {
  const { data: me, loading, reload } = useCurrentUser();
  const [showCamera, setShowCamera] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f8f7] text-sm text-[#586b60]">
        Memuat halaman pendaftaran wajah...
      </div>
    );
  }

  const enrolled = me.faceProfile.enrolled;
  const locked = enrolled && !me.school.allowSelfReEnroll;
  const activeCamera = !enrolled || showCamera;

  return (
    <AppShell
      user={me.user}
      schoolName={me.school.schoolName}
      timezone={me.school.timezone}
      breadcrumb={['Portal Siswa', 'Daftar Wajah']}
    >
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#586b60]">
            BIOMETRIK SISWA
          </div>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.04em] text-[#15372b]">
            Pendaftaran Profil Wajah
          </h1>
          <p className="mt-1 text-sm text-[#586b60]">
            Ambil 3 sudut wajah (lurus, kiri, kanan) untuk pencocokan absensi yang
            cepat dan akurat.
          </p>
        </div>

        {justSaved && (
          <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-3 text-sm font-semibold text-[#1c5439]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5" />
              Profil wajah berhasil disimpan! Anda sekarang dapat melakukan absensi.
            </span>
            <Link
              href="/siswa/absen"
              className="rounded-[7px] bg-[#154d42] px-3.5 py-1.5 text-xs font-bold text-white"
            >
              Lanjut Absen →
            </Link>
          </div>
        )}

        {enrolled && !showCamera && (
          <div className="rounded-[14px] border border-[#dfe7e1] bg-white p-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {me.faceProfile.thumbnailPath ? (
                <img
                  src={`/api/uploads/${me.faceProfile.thumbnailPath}`}
                  alt="Foto profil wajah"
                  className="h-20 w-20 rounded-[12px] border border-[#dfe7e1] object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-[12px] bg-[#edf3ed] text-[#154d42]">
                  <ScanFace className="h-8 w-8" />
                </div>
              )}
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-[5px] bg-[#edf5ea] px-2.5 py-0.5 text-xs font-bold text-[#1c5439]">
                  Profil Wajah Aktif
                </span>
                <h2 className="mt-1 font-display text-lg font-bold text-[#15372b]">
                  {me.user.name}
                </h2>
                <p className="text-xs text-[#586b60]">
                  Tersimpan {me.faceProfile.sampleCount} sampel sudut wajah · Diperbarui{' '}
                  {me.faceProfile.updatedAt
                    ? new Date(me.faceProfile.updatedAt).toLocaleDateString('id-ID')
                    : '-'}
                </p>
              </div>
            </div>

            <div>
              {locked ? (
                <div className="inline-flex items-center gap-2 rounded-[8px] border border-[#eadbb8] bg-[#faf7ec] px-3.5 py-2 text-xs font-semibold text-[#7a4f13]">
                  <Lock className="h-4 w-4" />
                  Perubahan mandiri dikunci oleh Admin
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCamera(true)}
                  className="rounded-[8px] border border-[#dce4de] bg-white px-4 py-2.5 text-sm font-semibold text-[#15372b] hover:bg-[#f0f5ed] cursor-pointer"
                >
                  Perbarui Foto Wajah
                </button>
              )}
            </div>
          </div>
        )}

        {activeCamera && !locked && (
          <FaceEnrollCamera
            onSaved={async () => {
              setJustSaved(true);
              setShowCamera(false);
              await reload();
            }}
          />
        )}
      </div>
    </AppShell>
  );
}
