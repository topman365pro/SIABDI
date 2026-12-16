import { PassThrough, Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { naturalSortClassNames } from '@siabdi/db/student-sync';

export interface RecapExportRow {
  identifier: string;
  name: string;
  className: string;
  hadir: number;
  terlambat: number;
  tugasLuar: number;
  sakit: number;
  izin: number;
  alpha: number;
  totalSchoolDays: number;
  attendanceRatePercent: number;
}

export interface ClassSummaryExportRow {
  classId: number | null;
  className: string;
  gradeLevel: string;
  studentCount: number;
  hadir: number;
  terlambat: number;
  tugasLuar: number;
  sakit: number;
  izin: number;
  alpha: number;
  totalStudentDays: number;
  attendanceRatePercent: number;
}

export interface DailyExportRow {
  date: string;
  identifier: string;
  name: string;
  className: string;
  status: string;
  checkInTime: string;
  checkOutTime: string;
  lateMinutes: number;
  distanceMeters: number | null;
  faceConfidencePercent: number | null;
  recordedBy: string;
  notes: string;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function compareClassNames(a: string, b: string): number {
  if (a === b) return 0;
  if (!a || a === '-') return 1;
  if (!b || b === '-') return -1;
  return naturalSortClassNames(a, b);
}

interface GroupedClassRecap {
  className: string;
  rows: RecapExportRow[];
}

function groupRecapRowsByClass(recapRows: RecapExportRow[]): GroupedClassRecap[] {
  const map = new Map<string, RecapExportRow[]>();
  for (const r of recapRows) {
    const key = r.className || '-';
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => compareClassNames(a, b))
    .map(([className, rows]) => ({
      className,
      rows: [...rows].sort((a, b) => a.name.localeCompare(b.name, 'id')),
    }));
}

function summarizeClassGroup(
  className: string,
  rows: RecapExportRow[],
): Omit<ClassSummaryExportRow, 'classId' | 'gradeLevel'> {
  let hadir = 0;
  let terlambat = 0;
  let tugasLuar = 0;
  let sakit = 0;
  let izin = 0;
  let alpha = 0;
  let totalStudentDays = 0;

  for (const r of rows) {
    hadir += r.hadir;
    terlambat += r.terlambat;
    tugasLuar += r.tugasLuar;
    sakit += r.sakit;
    izin += r.izin;
    alpha += r.alpha;
    totalStudentDays += r.totalSchoolDays;
  }

  const attendanceRatePercent =
    totalStudentDays > 0
      ? Math.round(((hadir + terlambat + tugasLuar) / totalStudentDays) * 100)
      : 0;

  return {
    className,
    studentCount: rows.length,
    hadir,
    terlambat,
    tugasLuar,
    sakit,
    izin,
    alpha,
    totalStudentDays,
    attendanceRatePercent,
  };
}

function sortDailyRowsByClass(dailyRows: DailyExportRow[]): DailyExportRow[] {
  return [...dailyRows].sort((a, b) => {
    const clsCmp = compareClassNames(a.className, b.className);
    if (clsCmp !== 0) return clsCmp;
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return a.name.localeCompare(b.name, 'id');
  });
}

function sanitizeExcelSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = (raw.replace(/[:\\/?*\[\]]/g, '-').trim() || 'Sheet').slice(
    0,
    31,
  );
  if (!usedNames.has(cleaned)) {
    usedNames.add(cleaned);
    return cleaned;
  }
  let idx = 2;
  while (true) {
    const suffix = ` (${idx})`;
    const candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
    idx += 1;
  }
}

const STUDENT_RECAP_HEADERS = [
  'NIS',
  'Nama Siswa',
  'Kelas',
  'Hadir',
  'Terlambat',
  'Tugas Luar',
  'Sakit',
  'Izin',
  'Alpha',
  'Hari Aktif',
  'Persentase Kehadiran (%)',
];

const DAILY_LOG_HEADERS = [
  'Tanggal',
  'NIS',
  'Nama Siswa',
  'Kelas',
  'Status',
  'Jam Masuk',
  'Jam Pulang',
  'Telat (Menit)',
  'Jarak GPS (m)',
  'Kemiripan Wajah (%)',
  'Sumber',
  'Catatan',
];

function buildCsvLines(
  recapRows: RecapExportRow[],
  dailyRows: DailyExportRow[],
  emitLine: (line: string) => void,
) {
  const groups = groupRecapRowsByClass(recapRows);
  const sortedDaily = sortDailyRowsByClass(dailyRows);

  if (groups.length > 1) {
    emitLine('RINGKASAN KEHADIRAN PER KELAS');
    emitLine(
      [
        'Kelas',
        'Jumlah Siswa',
        'Hadir',
        'Terlambat',
        'Tugas Luar',
        'Sakit',
        'Izin',
        'Alpha',
        'Total Hari-Siswa',
        'Persentase Kehadiran (%)',
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    const schoolTotals = {
      studentCount: 0,
      hadir: 0,
      terlambat: 0,
      tugasLuar: 0,
      sakit: 0,
      izin: 0,
      alpha: 0,
      totalStudentDays: 0,
    };

    for (const g of groups) {
      const s = summarizeClassGroup(g.className, g.rows);
      schoolTotals.studentCount += s.studentCount;
      schoolTotals.hadir += s.hadir;
      schoolTotals.terlambat += s.terlambat;
      schoolTotals.tugasLuar += s.tugasLuar;
      schoolTotals.sakit += s.sakit;
      schoolTotals.izin += s.izin;
      schoolTotals.alpha += s.alpha;
      schoolTotals.totalStudentDays += s.totalStudentDays;
      emitLine(
        [
          s.className,
          s.studentCount,
          s.hadir,
          s.terlambat,
          s.tugasLuar,
          s.sakit,
          s.izin,
          s.alpha,
          s.totalStudentDays,
          s.attendanceRatePercent,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    const totalRate =
      schoolTotals.totalStudentDays > 0
        ? Math.round(
            ((schoolTotals.hadir + schoolTotals.terlambat + schoolTotals.tugasLuar) /
              schoolTotals.totalStudentDays) *
              100,
          )
        : 0;
    emitLine(
      [
        'TOTAL SEKOLAH',
        schoolTotals.studentCount,
        schoolTotals.hadir,
        schoolTotals.terlambat,
        schoolTotals.tugasLuar,
        schoolTotals.sakit,
        schoolTotals.izin,
        schoolTotals.alpha,
        schoolTotals.totalStudentDays,
        totalRate,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    emitLine('');

    for (const g of groups) {
      const s = summarizeClassGroup(g.className, g.rows);
      emitLine(`KELAS ${g.className} (${g.rows.length} SISWA)`);
      emitLine(STUDENT_RECAP_HEADERS.map(escapeCsvCell).join(','));
      for (const r of g.rows) {
        emitLine(
          [
            r.identifier,
            r.name,
            r.className,
            r.hadir,
            r.terlambat,
            r.tugasLuar,
            r.sakit,
            r.izin,
            r.alpha,
            r.totalSchoolDays,
            r.attendanceRatePercent,
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }
      emitLine(
        [
          '',
          `TOTAL KELAS ${g.className}`,
          g.className,
          s.hadir,
          s.terlambat,
          s.tugasLuar,
          s.sakit,
          s.izin,
          s.alpha,
          s.totalStudentDays,
          s.attendanceRatePercent,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
      emitLine('');
    }
  } else if (groups.length === 1) {
    const g = groups[0];
    emitLine(`KELAS ${g.className} (${g.rows.length} SISWA)`);
    emitLine(STUDENT_RECAP_HEADERS.map(escapeCsvCell).join(','));
    for (const r of g.rows) {
      emitLine(
        [
          r.identifier,
          r.name,
          r.className,
          r.hadir,
          r.terlambat,
          r.tugasLuar,
          r.sakit,
          r.izin,
          r.alpha,
          r.totalSchoolDays,
          r.attendanceRatePercent,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
    emitLine('');
  } else {
    emitLine('REKAP KEHADIRAN PER SISWA');
    emitLine(STUDENT_RECAP_HEADERS.map(escapeCsvCell).join(','));
    emitLine('');
  }

  emitLine('LOG KEHADIRAN HARIAN');
  emitLine(DAILY_LOG_HEADERS.map(escapeCsvCell).join(','));

  for (const d of sortedDaily) {
    emitLine(
      [
        d.date,
        d.identifier,
        d.name,
        d.className,
        d.status,
        d.checkInTime,
        d.checkOutTime,
        d.lateMinutes,
        d.distanceMeters ?? '',
        d.faceConfidencePercent ?? '',
        d.recordedBy,
        d.notes,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
}

export function generateAttendanceCsv(
  recapRows: RecapExportRow[],
  dailyRows: DailyExportRow[],
): string {
  const lines: string[] = [];
  buildCsvLines(recapRows, dailyRows, (line) => lines.push(line));
  return '\uFEFF' + lines.join('\r\n');
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF154D42' },
    };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
}

function styleTotalRow(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEDF3ED' },
    };
    cell.font = { bold: true, color: { argb: 'FF15372B' } };
  });
}

export async function generateAttendanceExcel(
  recapRows: RecapExportRow[],
  dailyRows: DailyExportRow[],
  meta: { schoolName: string; startDate: string; endDate: string; classLabel: string },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SiAbdi — Sistem Absensi Digital (SMA Negeri 1 Surakarta)';
  workbook.created = new Date();

  const groups = groupRecapRowsByClass(recapRows);
  const sortedDaily = sortDailyRowsByClass(dailyRows);
  const usedSheetNames = new Set<string>();

  if (groups.length > 1) {
    const summarySheet = workbook.addWorksheet(
      sanitizeExcelSheetName('Ringkasan Per Kelas', usedSheetNames),
    );
    summarySheet.columns = [
      { width: 14 },
      { width: 14 },
      { width: 10 },
      { width: 12 },
      { width: 12 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 18 },
      { width: 15 },
    ];
    summarySheet.mergeCells('A1:J1');
    summarySheet.getCell('A1').value = `${meta.schoolName} — Ringkasan Per Kelas (${meta.startDate} s.d. ${meta.endDate})`;
    summarySheet.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF15372B' } };
    summarySheet.addRow([]);

    const summaryHeader = summarySheet.addRow([
      'Kelas',
      'Jumlah Siswa',
      'Hadir',
      'Terlambat',
      'Tugas Luar',
      'Sakit',
      'Izin',
      'Alpha',
      'Total Hari-Siswa',
      'Kehadiran (%)',
    ]);
    styleHeaderRow(summaryHeader);

    const totals = {
      studentCount: 0,
      hadir: 0,
      terlambat: 0,
      tugasLuar: 0,
      sakit: 0,
      izin: 0,
      alpha: 0,
      totalStudentDays: 0,
    };

    for (const g of groups) {
      const s = summarizeClassGroup(g.className, g.rows);
      totals.studentCount += s.studentCount;
      totals.hadir += s.hadir;
      totals.terlambat += s.terlambat;
      totals.tugasLuar += s.tugasLuar;
      totals.sakit += s.sakit;
      totals.izin += s.izin;
      totals.alpha += s.alpha;
      totals.totalStudentDays += s.totalStudentDays;
      summarySheet.addRow([
        s.className,
        s.studentCount,
        s.hadir,
        s.terlambat,
        s.tugasLuar,
        s.sakit,
        s.izin,
        s.alpha,
        s.totalStudentDays,
        s.attendanceRatePercent,
      ]);
    }

    const totalRate =
      totals.totalStudentDays > 0
        ? Math.round(
            ((totals.hadir + totals.terlambat + totals.tugasLuar) / totals.totalStudentDays) * 100,
          )
        : 0;
    const totalRow = summarySheet.addRow([
      'TOTAL SEKOLAH',
      totals.studentCount,
      totals.hadir,
      totals.terlambat,
      totals.tugasLuar,
      totals.sakit,
      totals.izin,
      totals.alpha,
      totals.totalStudentDays,
      totalRate,
    ]);
    styleTotalRow(totalRow);
  }

  const classGroupsToRender =
    groups.length > 0
      ? groups
      : [{ className: '', rows: [] as RecapExportRow[] }];

  for (const g of classGroupsToRender) {
    const sheetTitle = g.className
      ? sanitizeExcelSheetName(`Kelas ${g.className}`, usedSheetNames)
      : sanitizeExcelSheetName('Rekap Per Siswa', usedSheetNames);
    const sheet = workbook.addWorksheet(sheetTitle);
    sheet.columns = [
      { width: 14 },
      { width: 28 },
      { width: 12 },
      { width: 10 },
      { width: 12 },
      { width: 12 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 12 },
      { width: 15 },
    ];
    sheet.mergeCells('A1:K1');
    const classBanner = g.className ? `Kelas ${g.className}` : meta.classLabel;
    sheet.getCell('A1').value = `${meta.schoolName} — Rekap Kehadiran (${meta.startDate} s.d. ${meta.endDate}) · ${classBanner}`;
    sheet.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF15372B' } };
    sheet.addRow([]);

    const header = sheet.addRow([
      'NIS',
      'Nama Siswa',
      'Kelas',
      'Hadir',
      'Terlambat',
      'Tugas Luar',
      'Sakit',
      'Izin',
      'Alpha',
      'Hari Aktif',
      'Kehadiran (%)',
    ]);
    styleHeaderRow(header);

    for (const r of g.rows) {
      sheet.addRow([
        r.identifier,
        r.name,
        r.className,
        r.hadir,
        r.terlambat,
        r.tugasLuar,
        r.sakit,
        r.izin,
        r.alpha,
        r.totalSchoolDays,
        r.attendanceRatePercent,
      ]);
    }

    if (g.rows.length > 0) {
      const s = summarizeClassGroup(g.className, g.rows);
      const totalRow = sheet.addRow([
        '',
        `TOTAL KELAS ${g.className}`,
        g.className,
        s.hadir,
        s.terlambat,
        s.tugasLuar,
        s.sakit,
        s.izin,
        s.alpha,
        s.totalStudentDays,
        s.attendanceRatePercent,
      ]);
      styleTotalRow(totalRow);
    }
  }

  const logSheet = workbook.addWorksheet(
    sanitizeExcelSheetName('Log Harian', usedSheetNames),
  );
  logSheet.columns = [
    { width: 13 },
    { width: 14 },
    { width: 28 },
    { width: 12 },
    { width: 13 },
    { width: 12 },
    { width: 12 },
    { width: 14 },
    { width: 15 },
    { width: 20 },
    { width: 16 },
    { width: 32 },
  ];
  const logHeader = logSheet.addRow([
    'Tanggal',
    'NIS',
    'Nama Siswa',
    'Kelas',
    'Status',
    'Jam Masuk',
    'Jam Pulang',
    'Telat (Menit)',
    'Jarak GPS (m)',
    'Kemiripan Wajah (%)',
    'Sumber',
    'Catatan',
  ]);
  styleHeaderRow(logHeader);

  for (const d of sortedDaily) {
    logSheet.addRow([
      d.date,
      d.identifier,
      d.name,
      d.className,
      d.status,
      d.checkInTime,
      d.checkOutTime,
      d.lateMinutes,
      d.distanceMeters ?? '-',
      d.faceConfidencePercent ?? '-',
      d.recordedBy,
      d.notes,
    ]);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function createAttendanceCsvStream(
  recapRows: RecapExportRow[],
  dailyRows: DailyExportRow[],
  chunkSize = 500,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const buffer: string[] = [];
      const flushLines = () => {
        if (buffer.length === 0) return;
        controller.enqueue(encoder.encode(buffer.join('\r\n') + '\r\n'));
        buffer.length = 0;
      };

      controller.enqueue(encoder.encode('\uFEFF'));
      buildCsvLines(recapRows, dailyRows, (line) => {
        buffer.push(line);
        if (buffer.length >= chunkSize) flushLines();
      });
      flushLines();
      controller.close();
    },
  });
}

export function createAttendanceExcelStream(
  recapRows: RecapExportRow[],
  dailyRows: DailyExportRow[],
  meta: { schoolName: string; startDate: string; endDate: string; classLabel: string },
): ReadableStream<Uint8Array> {
  const passThrough = new PassThrough();
  const webStream = Readable.toWeb(passThrough) as ReadableStream<Uint8Array>;

  void (async () => {
    try {
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: passThrough,
        useStyles: true,
        useSharedStrings: false,
      });
      workbook.creator =
        'SiAbdi — Sistem Absensi Digital (SMA Negeri 1 Surakarta)';
      workbook.created = new Date();

      const groups = groupRecapRowsByClass(recapRows);
      const sortedDaily = sortDailyRowsByClass(dailyRows);
      const usedSheetNames = new Set<string>();

      if (groups.length > 1) {
        const summarySheet = workbook.addWorksheet(
          sanitizeExcelSheetName('Ringkasan Per Kelas', usedSheetNames),
        );
        const summaryWidths = [14, 14, 10, 12, 12, 10, 10, 10, 18, 15];
        summaryWidths.forEach((w, idx) => {
          summarySheet.getColumn(idx + 1).width = w;
        });

        const titleRow = summarySheet.addRow([
          `${meta.schoolName} — Ringkasan Per Kelas (${meta.startDate} s.d. ${meta.endDate})`,
        ]);
        titleRow.getCell(1).font = {
          bold: true,
          size: 12,
          color: { argb: 'FF15372B' },
        };
        summarySheet.mergeCells('A1:J1');
        titleRow.commit();
        summarySheet.addRow([]).commit();

        const summaryHeader = summarySheet.addRow([
          'Kelas',
          'Jumlah Siswa',
          'Hadir',
          'Terlambat',
          'Tugas Luar',
          'Sakit',
          'Izin',
          'Alpha',
          'Total Hari-Siswa',
          'Kehadiran (%)',
        ]);
        styleHeaderRow(summaryHeader);
        summaryHeader.commit();

        const totals = {
          studentCount: 0,
          hadir: 0,
          terlambat: 0,
          tugasLuar: 0,
          sakit: 0,
          izin: 0,
          alpha: 0,
          totalStudentDays: 0,
        };

        for (const g of groups) {
          const s = summarizeClassGroup(g.className, g.rows);
          totals.studentCount += s.studentCount;
          totals.hadir += s.hadir;
          totals.terlambat += s.terlambat;
          totals.tugasLuar += s.tugasLuar;
          totals.sakit += s.sakit;
          totals.izin += s.izin;
          totals.alpha += s.alpha;
          totals.totalStudentDays += s.totalStudentDays;
          summarySheet
            .addRow([
              s.className,
              s.studentCount,
              s.hadir,
              s.terlambat,
              s.tugasLuar,
              s.sakit,
              s.izin,
              s.alpha,
              s.totalStudentDays,
              s.attendanceRatePercent,
            ])
            .commit();
        }

        const totalRate =
          totals.totalStudentDays > 0
            ? Math.round(
                ((totals.hadir + totals.terlambat + totals.tugasLuar) / totals.totalStudentDays) *
                  100,
              )
            : 0;
        const totalRow = summarySheet.addRow([
          'TOTAL SEKOLAH',
          totals.studentCount,
          totals.hadir,
          totals.terlambat,
          totals.tugasLuar,
          totals.sakit,
          totals.izin,
          totals.alpha,
          totals.totalStudentDays,
          totalRate,
        ]);
        styleTotalRow(totalRow);
        totalRow.commit();
        summarySheet.commit();
      }

      const classGroupsToRender =
        groups.length > 0
          ? groups
          : [{ className: '', rows: [] as RecapExportRow[] }];
      const recapWidths = [14, 28, 12, 10, 12, 12, 10, 10, 10, 12, 15];

      for (const g of classGroupsToRender) {
        const sheetTitle = g.className
          ? sanitizeExcelSheetName(`Kelas ${g.className}`, usedSheetNames)
          : sanitizeExcelSheetName('Rekap Per Siswa', usedSheetNames);
        const sheet = workbook.addWorksheet(sheetTitle);
        recapWidths.forEach((w, idx) => {
          sheet.getColumn(idx + 1).width = w;
        });

        const classBanner = g.className ? `Kelas ${g.className}` : meta.classLabel;
        const titleRow = sheet.addRow([
          `${meta.schoolName} — Rekap Kehadiran (${meta.startDate} s.d. ${meta.endDate}) · ${classBanner}`,
        ]);
        titleRow.getCell(1).font = {
          bold: true,
          size: 12,
          color: { argb: 'FF15372B' },
        };
        sheet.mergeCells('A1:K1');
        titleRow.commit();
        sheet.addRow([]).commit();

        const header = sheet.addRow([
          'NIS',
          'Nama Siswa',
          'Kelas',
          'Hadir',
          'Terlambat',
          'Tugas Luar',
          'Sakit',
          'Izin',
          'Alpha',
          'Hari Aktif',
          'Kehadiran (%)',
        ]);
        styleHeaderRow(header);
        header.commit();

        for (const r of g.rows) {
          sheet
            .addRow([
              r.identifier,
              r.name,
              r.className,
              r.hadir,
              r.terlambat,
              r.tugasLuar,
              r.sakit,
              r.izin,
              r.alpha,
              r.totalSchoolDays,
              r.attendanceRatePercent,
            ])
            .commit();
        }

        if (g.rows.length > 0) {
          const s = summarizeClassGroup(g.className, g.rows);
          const totalRow = sheet.addRow([
            '',
            `TOTAL KELAS ${g.className}`,
            g.className,
            s.hadir,
            s.terlambat,
            s.tugasLuar,
            s.sakit,
            s.izin,
            s.alpha,
            s.totalStudentDays,
            s.attendanceRatePercent,
          ]);
          styleTotalRow(totalRow);
          totalRow.commit();
        }
        sheet.commit();
      }

      const logSheet = workbook.addWorksheet(
        sanitizeExcelSheetName('Log Harian', usedSheetNames),
      );
      const logWidths = [13, 14, 28, 12, 13, 12, 12, 14, 15, 20, 16, 32];
      logWidths.forEach((w, idx) => {
        logSheet.getColumn(idx + 1).width = w;
      });

      const logHeader = logSheet.addRow([
        'Tanggal',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'Status',
        'Jam Masuk',
        'Jam Pulang',
        'Telat (Menit)',
        'Jarak GPS (m)',
        'Kemiripan Wajah (%)',
        'Sumber',
        'Catatan',
      ]);
      styleHeaderRow(logHeader);
      logHeader.commit();

      for (const d of sortedDaily) {
        logSheet
          .addRow([
            d.date,
            d.identifier,
            d.name,
            d.className,
            d.status,
            d.checkInTime,
            d.checkOutTime,
            d.lateMinutes,
            d.distanceMeters ?? '-',
            d.faceConfidencePercent ?? '-',
            d.recordedBy,
            d.notes,
          ])
          .commit();
      }
      logSheet.commit();

      await workbook.commit();
    } catch (err) {
      passThrough.destroy(
        err instanceof Error ? err : new Error('Gagal membuat ekspor Excel.'),
      );
    }
  })();

  return webStream;
}
