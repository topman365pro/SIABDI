import { CalendarClock } from 'lucide-react';
import type { SchoolDayStatus } from '@siabdi/core/attendance-rules';

export function SchoolDayBanner({ status, year }: { status: SchoolDayStatus; year?: string }) {
  const closed = !status.isOpen || status.isManuallyLocked;
  const title = !status.isOpen ? status.title : status.isManuallyLocked ? 'Absensi dikunci' : status.title;
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 ${closed ? 'border-[#eadbb8] bg-[#faf7ec] text-[#7a4f13]' : 'border-[#cddbd1] bg-[#eaf4ed] text-[#154d42]'}`}>
      <CalendarClock className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-display text-sm font-bold">{title}{year && <span className="ml-2 font-normal">· {year}</span>}</p>
        <p className="mt-0.5 text-sm">
          {closed ? 'Absensi siswa ditutup.' : !status.enforceTimeWindow
            ? `Absensi dibuka di luar batas jam. Batas tepat waktu ${status.lateThreshold}.`
            : `Masuk ${status.checkInStart} · Batas tepat waktu ${status.lateThreshold} · Pulang ${status.checkOutStart}`}
        </p>
      </div>
    </div>
  );
}
