import type { CalendarEventLike as CalendarEvent } from './types';

const labels = {
  baru: 'Tahun Baru Masehi', isra: 'Isra Mikraj Nabi Muhammad', imlek: 'Tahun Baru Imlek',
  nyepi: 'Hari Suci Nyepi', fitri: 'Idulfitri', wafat: 'Wafat Yesus Kristus', paskah: 'Paskah',
  buruh: 'Hari Buruh Internasional', naik: 'Kenaikan Yesus Kristus', waisak: 'Hari Raya Waisak',
  pancasila: 'Hari Lahir Pancasila', adha: 'Iduladha', islam: 'Tahun Baru Islam',
  ri: 'Hari Kemerdekaan RI', maulid: 'Maulid Nabi Muhammad', natal: 'Hari Raya Natal',
};
type Entry = [day: string, holiday: keyof typeof labels, end?: string];
type Preset = { national: Entry[]; collective: Entry[] };

// Lampiran SKB tiga menteri (termasuk perubahan 18 Agustus 2025).
const presets: Record<2025 | 2026 | 2027, Preset> = {
  2025: {
    national: [
      ['01-01','baru'], ['01-27','isra'], ['01-29','imlek'], ['03-29','nyepi'],
      ['03-31','fitri','04-01'], ['04-18','wafat'], ['04-20','paskah'], ['05-01','buruh'],
      ['05-12','waisak'], ['05-29','naik'], ['06-01','pancasila'], ['06-06','adha'],
      ['06-27','islam'], ['08-17','ri'], ['09-05','maulid'], ['12-25','natal'],
    ],
    collective: [
      ['01-28','imlek'], ['03-28','nyepi'], ['04-02','fitri','04-04'], ['04-07','fitri'],
      ['05-13','waisak'], ['05-30','naik'], ['06-09','adha'], ['08-18','ri'], ['12-26','natal'],
    ],
  },
  2026: {
    national: [
      ['01-01','baru'], ['01-16','isra'], ['02-17','imlek'], ['03-19','nyepi'],
      ['03-21','fitri','03-22'], ['04-03','wafat'], ['04-05','paskah'], ['05-01','buruh'],
      ['05-14','naik'], ['05-27','adha'], ['05-31','waisak'], ['06-01','pancasila'],
      ['06-16','islam'], ['08-17','ri'], ['08-25','maulid'], ['12-25','natal'],
    ],
    collective: [
      ['02-16','imlek'], ['03-18','nyepi'], ['03-20','fitri'], ['03-23','fitri','03-24'],
      ['05-15','naik'], ['05-28','adha'], ['12-24','natal'],
    ],
  },
  2027: {
    national: [
      ['01-01','baru'], ['01-05','isra'], ['02-06','imlek'], ['03-08','nyepi'],
      ['03-10','fitri','03-11'], ['03-26','wafat'], ['03-28','paskah'], ['05-01','buruh'],
      ['05-06','naik'], ['05-17','adha'], ['05-20','waisak'], ['06-01','pancasila'],
      ['06-06','islam'], ['08-15','maulid'], ['08-17','ri'], ['12-25','natal'], ['12-26','isra'],
    ],
    collective: [
      ['02-05','imlek'], ['03-09','fitri'], ['03-12','fitri'], ['03-15','fitri'],
      ['03-25','wafat'], ['05-18','adha'], ['05-19','waisak'], ['12-24','natal'],
    ],
  },
};

export function getHolidayPreset(year: keyof typeof presets) {
  const toEvents = (entries: Entry[], category: CalendarEvent['category']) =>
    entries.map(([day, holiday, end]) => ({
      title: category === 'CUTI_BERSAMA' ? `Cuti Bersama ${labels[holiday]}` : labels[holiday],
      startDate: `${year}-${day}`,
      endDate: `${year}-${end ?? day}`,
      category,
      isAttendanceClosed: true,
      sourceKey: `ri:${year}-${day}:${category}`,
    }));
  return [
    ...toEvents(presets[year].national, 'LIBUR_NASIONAL'),
    ...toEvents(presets[year].collective, 'CUTI_BERSAMA'),
  ];
}
