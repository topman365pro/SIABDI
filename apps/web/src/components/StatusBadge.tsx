import React from 'react';

const STATUS_MAP: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  HADIR: {
    label: 'Hadir',
    bg: 'bg-[#edf5ea]',
    text: 'text-[#1c5439]',
    dot: 'bg-[#709544]',
  },
  TERLAMBAT: {
    label: 'Terlambat',
    bg: 'bg-[#faf2df]',
    text: 'text-[#7a4f13]',
    dot: 'bg-[#c28527]',
  },
  TUGAS_LUAR: {
    label: 'Tugas Luar',
    bg: 'bg-[#ede9f8]',
    text: 'text-[#4c2e85]',
    dot: 'bg-[#7c52c7]',
  },
  SAKIT: {
    label: 'Sakit',
    bg: 'bg-[#f9ebe8]',
    text: 'text-[#8b352c]',
    dot: 'bg-[#c65f52]',
  },
  IZIN: {
    label: 'Izin',
    bg: 'bg-[#e7f0f4]',
    text: 'text-[#27556b]',
    dot: 'bg-[#48829e]',
  },
  ALPHA: {
    label: 'Alpha',
    bg: 'bg-[#f3e8e9]',
    text: 'text-[#7d2934]',
    dot: 'bg-[#a83e4b]',
  },
  BELUM_ABSEN: {
    label: 'Belum Absen',
    bg: 'bg-[#f1f4f2]',
    text: 'text-[#586b60]',
    dot: 'bg-[#94a39a]',
  },
  PENDING: {
    label: 'Menunggu',
    bg: 'bg-[#faf2df]',
    text: 'text-[#7a4f13]',
    dot: 'bg-[#c28527]',
  },
  APPROVED: {
    label: 'Disetujui',
    bg: 'bg-[#edf5ea]',
    text: 'text-[#1c5439]',
    dot: 'bg-[#709544]',
  },
  MARKED_PRESENT: {
    label: 'Ditandai Masuk',
    bg: 'bg-[#edf3ed]',
    text: 'text-[#154d42]',
    dot: 'bg-[#48816a]',
  },
  REJECTED: {
    label: 'Ditolak',
    bg: 'bg-[#f3e8e9]',
    text: 'text-[#7d2934]',
    dot: 'bg-[#a83e4b]',
  },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] ?? {
    label: status,
    bg: 'bg-[#f1f4f2]',
    text: 'text-[#586b60]',
    dot: 'bg-[#94a39a]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-0.5 text-xs font-semibold ${cfg.bg} ${cfg.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function SpoofRiskBadge({
  score,
  reviewStatus,
  compact = false,
}: {
  score: number;
  reviewStatus?: string | null;
  compact?: boolean;
}) {
  let label: string | null = null;
  let bg = '';
  let text = '';
  let dot = '';

  if (reviewStatus === 'CONFIRMED_VALID') {
    label = compact ? 'Valid' : 'GPS Valid';
    bg = 'bg-[#edf5ea]';
    text = 'text-[#1c5439]';
    dot = 'bg-[#709544]';
  } else if (reviewStatus === 'CONFIRMED_SPOOF') {
    label = compact ? 'Spoof' : 'Terkonfirmasi Spoof';
    bg = 'bg-[#f3e8e9]';
    text = 'text-[#7d2934]';
    dot = 'bg-[#a83e4b]';
  } else if (score >= 70) {
    label = compact ? 'Spoof Tinggi' : 'Risiko Tinggi';
    bg = 'bg-[#f9ebe8]';
    text = 'text-[#8b352c]';
    dot = 'bg-[#c65f52]';
  } else if (score >= 40) {
    label = compact ? 'Perlu Tinjauan' : 'Perlu Tinjauan';
    bg = 'bg-[#faf2df]';
    text = 'text-[#7a4f13]';
    dot = 'bg-[#c28527]';
  }

  if (!label) return null;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-0.5 text-xs font-semibold ${bg} ${text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
