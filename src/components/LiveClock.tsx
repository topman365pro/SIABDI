'use client';

import { useEffect, useState } from 'react';

export function LiveClock({
  timezone = 'Asia/Jakarta',
  compact = false,
}: {
  timezone?: string;
  compact?: boolean;
}) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const tzShort =
    timezone === 'Asia/Makassar'
      ? 'WITA'
      : timezone === 'Asia/Jayapura'
        ? 'WIT'
        : 'WIB';

  const timeStr = now
    ? new Intl.DateTimeFormat('id-ID', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
        .format(now)
        .replaceAll('.', ':')
    : '--:--:--';

  const dateStr = now
    ? new Intl.DateTimeFormat('id-ID', {
        timeZone: timezone,
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(now)
    : 'Memuat tanggal...';

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-[#dfe7e1] bg-[#f8faf9] px-2.5 py-1 text-xs">
        <span className="h-2 w-2 rounded-full bg-[#709544]" />
        <span className="hidden sm:inline font-semibold tracking-wider text-[#586b60] uppercase">
          SURAKARTA · {tzShort}
        </span>
        <span className="font-display font-bold text-[#15372b] tabular-nums">
          {timeStr}
        </span>
      </div>
    );
  }

  return (
    <div className="text-right">
      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.11em] text-[#586b60] uppercase">
        <span className="h-2 w-2 rounded-full bg-[#709544]" />
        SURAKARTA · {tzShort}
      </div>
      <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.04em] text-[#15372b] tabular-nums">
        {timeStr}
      </div>
      <div className="text-xs text-[#586b60]">{dateStr}</div>
    </div>
  );
}
