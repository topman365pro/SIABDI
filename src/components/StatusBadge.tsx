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
