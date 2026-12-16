import { describe, expect, it, vi } from 'vitest';
import {
  enumerateActiveSchoolDates,
  enumerateAttendanceReportingDates,
  evaluateCheckIn,
  evaluateCheckOut,
  getSchoolDateTime,
} from '../attendance-rules';

const baseSettings = {
  timezone: 'Asia/Jakarta',
  checkInStart: '06:00',
  lateThreshold: '07:15',
  checkOutStart: '14:00',
  enforceTimeWindow: true,
  activeDays: '[1,2,3,4,5]',
};

describe('attendance rules', () => {
  it('counts reporting days from the configured tracking start date', () => {
    const activeDays = [1, 2, 3, 4, 5];
    vi.stubEnv('ATTENDANCE_TRACKING_START_DATE', '2026-11-30');
    try {
      expect(enumerateAttendanceReportingDates('2026-11-01', '2026-11-29', activeDays))
        .toEqual([]);
      expect(enumerateAttendanceReportingDates('2026-11-01', '2026-11-30', activeDays))
        .toEqual(['2026-11-30']);
      expect(enumerateAttendanceReportingDates('2026-12-01', '2026-12-02', activeDays))
        .toEqual(['2026-12-01', '2026-12-02']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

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

describe('kalender sekolah', () => {
  const event = {
    id: 1, title: 'Kegiatan Sabtu', startDate: '2026-11-28', endDate: '2026-11-28',
    category: 'KEGIATAN_KHUSUS' as const, isAttendanceClosed: false, customCheckInStart: '08:00',
    customLateThreshold: '08:15', customCheckOutStart: '12:00', academicYearId: null, notes: null,
    sourceKey: null, bypassTimeWindow: false,
  };
  const holiday = { ...event, id: 2, title: 'Libur', isAttendanceClosed: true, category: 'LIBUR_SEKOLAH' as const };
  const saturday = new Date('2026-11-28T01:10:00Z');
  const existing = { checkInAt: '2026-11-27T00:00:00Z', checkOutAt: null, status: 'HADIR' as const };

  it('opens Saturday for a special event and gives closures priority even with windows disabled', () => {
    expect(evaluateCheckIn(saturday, baseSettings, [event])).toMatchObject({ allowed: true, status: 'HADIR' });
    expect(evaluateCheckIn(saturday, { ...baseSettings, enforceTimeWindow: false }, [event, holiday]))
      .toMatchObject({ allowed: false, reason: 'Absensi ditutup · Libur' });
    expect(evaluateCheckOut(saturday, baseSettings, existing, [holiday, event]).allowed).toBe(false);
  });

  it('uses Friday hours and starts automatic reporting on the configured date', () => {
    const friday = new Date('2026-11-27T04:30:00Z');
    const fridaySchedule = { ...baseSettings, weeklySchedulesJson: '{"5":{"checkOutStart":"11:30"}}' };
    expect(evaluateCheckOut(friday, fridaySchedule, existing, []).allowed).toBe(true);
    expect(evaluateCheckOut(friday, baseSettings, existing, []).allowed).toBe(false);
    expect(enumerateAttendanceReportingDates('2026-11-26', '2026-11-28', [1, 2, 3, 4, 5], [event], '2026-11-27'))
      .toEqual(['2026-11-27', '2026-11-28']);
    expect(enumerateAttendanceReportingDates('2026-11-26', '2026-11-28', [1, 2, 3, 4, 5], [event, holiday], '2026-11-27'))
      .toEqual(['2026-11-27']);
  });
});

describe('tugas luar rules', () => {
  it('allows check-in anytime without late penalty and blocks check-out', () => {
    // Saturday 2026-11-28 at 15:30 WIB (08:30 UTC), normally closed & late
    const saturdayAfternoon = new Date('2026-11-28T08:30:00Z');
    const holiday = {
      id: 9,
      title: 'Libur',
      startDate: '2026-11-28',
      endDate: '2026-11-28',
      category: 'LIBUR_SEKOLAH' as const,
      isAttendanceClosed: true,
      customCheckInStart: null,
      customLateThreshold: null,
      customCheckOutStart: null,
      academicYearId: null,
      notes: null,
      sourceKey: 'daily:lock-hours:2026-11-28',
      bypassTimeWindow: false,
    };

    const res = evaluateCheckIn(saturdayAfternoon, baseSettings, [holiday], {
      isExternalDuty: true,
    });
    expect(res).toEqual({
      allowed: true,
      status: 'TUGAS_LUAR',
      lateMinutes: 0,
      dateKey: '2026-11-28',
    });

    const outBlocked = evaluateCheckOut(
      saturdayAfternoon,
      baseSettings,
      {
        status: 'TUGAS_LUAR',
        checkInAt: '2026-11-28T08:30:00Z',
        checkOutAt: null,
      },
      [],
      { isExternalDuty: true },
    );
    expect(outBlocked.allowed).toBe(false);
    expect(outBlocked.reason).toMatch(/1x/i);
  });
});
