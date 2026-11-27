import { describe, expect, it } from 'vitest';
import {
  enumerateActiveSchoolDates,
  evaluateCheckIn,
  evaluateCheckOut,
  getSchoolDateTime,
} from '@/lib/attendance-rules';

const baseSettings = {
  timezone: 'Asia/Jakarta',
  checkInStart: '06:00',
  lateThreshold: '07:15',
  checkOutStart: '14:00',
  enforceTimeWindow: true,
  activeDays: '[1,2,3,4,5]',
};

describe('attendance rules', () => {
  it('extracts Asia/Jakarta dateKey and HH:mm properly', () => {
    // 2026-11-26T00:05:00Z = 07:05 WIB on 2026-11-26 (Thursday = 4)
    const dt = getSchoolDateTime(new Date('2026-11-26T00:05:00Z'), 'Asia/Jakarta');
    expect(dt.dateKey).toBe('2026-11-26');
    expect(dt.timeHHMM).toBe('07:05');
    expect(dt.dayOfWeek).toBe(4);
  });

  it('marks on-time check-in as HADIR and late check-in as TERLAMBAT with minutes', () => {
    const onTime = evaluateCheckIn(
      new Date('2026-11-26T00:10:00Z'), // 07:10 WIB
      baseSettings,
    );
    expect(onTime.allowed).toBe(true);
    expect(onTime.status).toBe('HADIR');
    expect(onTime.lateMinutes).toBe(0);

    const late = evaluateCheckIn(
      new Date('2026-11-26T00:35:00Z'), // 07:35 WIB (20 mins late)
      baseSettings,
    );
    expect(late.allowed).toBe(true);
    expect(late.status).toBe('TERLAMBAT');
    expect(late.lateMinutes).toBe(20);
  });

  it('blocks check-in before checkInStart when enforceTimeWindow is true, allows when false', () => {
    const tooEarly = new Date('2026-11-25T22:30:00Z'); // 05:30 WIB on Nov 26
    expect(evaluateCheckIn(tooEarly, baseSettings).allowed).toBe(false);
    expect(
      evaluateCheckIn(tooEarly, { ...baseSettings, enforceTimeWindow: false }).allowed,
    ).toBe(true);
  });

  it('gates check-out on existing check-in and checkOutStart', () => {
    const beforeOut = new Date('2026-11-26T06:00:00Z'); // 13:00 WIB
    const afterOut = new Date('2026-11-26T07:30:00Z'); // 14:30 WIB
    const existing = {
      status: 'HADIR' as const,
      checkInAt: '2026-11-26T00:00:00Z',
      checkOutAt: null,
    };

    expect(evaluateCheckOut(beforeOut, baseSettings, null).allowed).toBe(false);
    expect(evaluateCheckOut(beforeOut, baseSettings, existing).allowed).toBe(false);
    expect(evaluateCheckOut(afterOut, baseSettings, existing).allowed).toBe(true);
    expect(
      evaluateCheckOut(
        beforeOut,
        { ...baseSettings, enforceTimeWindow: false },
        existing,
      ).allowed,
    ).toBe(true);
  });

  it('enumerates only active school days across date range', () => {
    // 2026-11-20 (Fri) through 2026-11-24 (Tue) -> Fri, Mon, Tue = 3 days
    const dates = enumerateActiveSchoolDates(
      '2026-11-20',
      '2026-11-24',
      [1, 2, 3, 4, 5],
    );
    expect(dates).toEqual(['2026-11-20', '2026-11-23', '2026-11-24']);
  });
});
