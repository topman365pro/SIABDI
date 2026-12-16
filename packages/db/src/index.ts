import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export function initSchemaSql(sqlite: Database.Database): void {
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      school_name TEXT NOT NULL DEFAULT 'SMA Negeri 1 Surakarta',
      school_address TEXT NOT NULL DEFAULT 'Jl. Monginsidi No. 40, Gilingan, Banjarsari, Surakarta',
      latitude REAL NOT NULL DEFAULT -7.5546,
      longitude REAL NOT NULL DEFAULT 110.8241,
      radius_meters INTEGER NOT NULL DEFAULT 150,
      max_gps_accuracy_meters INTEGER NOT NULL DEFAULT 250,
      timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
      check_in_start TEXT NOT NULL DEFAULT '06:00',
      late_threshold TEXT NOT NULL DEFAULT '07:15',
      check_out_start TEXT NOT NULL DEFAULT '14:00',
      enforce_time_window INTEGER NOT NULL DEFAULT 1,
      active_days TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
      face_match_threshold REAL NOT NULL DEFAULT 0.50,
      allow_self_re_enroll INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026/2027',
      homeroom_teacher_id INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS classes_name_unique ON classes(name);
    CREATE INDEX IF NOT EXISTS classes_homeroom_idx ON classes(homeroom_teacher_id);

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      identifier TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email);
    CREATE UNIQUE INDEX IF NOT EXISTS users_identifier_unique ON users(identifier);
    CREATE INDEX IF NOT EXISTS users_role_idx ON users(role);
    CREATE INDEX IF NOT EXISTS users_class_idx ON users(class_id);

    CREATE TABLE IF NOT EXISTS face_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      descriptors_json TEXT NOT NULL,
      sample_count INTEGER NOT NULL DEFAULT 3,
      thumbnail_path TEXT,
      enrolled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS face_profiles_user_id_unique ON face_profiles(user_id);
    CREATE INDEX IF NOT EXISTS face_profiles_thumbnail_idx ON face_profiles(thumbnail_path);

    CREATE TABLE IF NOT EXISTS liveness_challenges (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      required_turn TEXT NOT NULL,
      required_blinks INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      used_type TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS liveness_user_idx ON liveness_challenges(user_id);
    CREATE INDEX IF NOT EXISTS liveness_expires_idx ON liveness_challenges(expires_at);

    CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      check_in_at TEXT,
      check_in_lat REAL,
      check_in_lng REAL,
      check_in_distance_m REAL,
      check_in_accuracy_m REAL,
      check_in_face_distance REAL,
      check_in_photo_path TEXT,
      check_in_liveness_passed INTEGER NOT NULL DEFAULT 0,
      late_minutes INTEGER NOT NULL DEFAULT 0,
      check_out_at TEXT,
      check_out_lat REAL,
      check_out_lng REAL,
      check_out_distance_m REAL,
      check_out_accuracy_m REAL,
      check_out_face_distance REAL,
      check_out_photo_path TEXT,
      check_out_liveness_passed INTEGER NOT NULL DEFAULT 0,
      leave_request_id INTEGER,
      notes TEXT,
      recorded_by TEXT NOT NULL DEFAULT 'SELF',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS attendance_user_date_idx ON attendance_records(user_id, date);
    CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance_records(date);
    CREATE INDEX IF NOT EXISTS attendance_status_idx ON attendance_records(status);
    CREATE INDEX IF NOT EXISTS attendance_date_status_idx ON attendance_records(date, status);
    CREATE INDEX IF NOT EXISTS attendance_check_in_photo_idx ON attendance_records(check_in_photo_path);
    CREATE INDEX IF NOT EXISTS attendance_check_out_photo_idx ON attendance_records(check_out_photo_path);

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      attachment_path TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reviewed_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS leaves_user_status_idx ON leave_requests(user_id, status);
    CREATE INDEX IF NOT EXISTS leaves_status_idx ON leave_requests(status);
    CREATE INDEX IF NOT EXISTS leave_requests_attachment_idx ON leave_requests(attachment_path);
  `);
  sqlite.transaction(() => {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS academic_years (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        start_date TEXT NOT NULL, end_date TEXT NOT NULL,
        semester1_start TEXT NOT NULL, semester1_end TEXT NOT NULL,
        semester2_start TEXT NOT NULL, semester2_end TEXT NOT NULL,
        active_semester INTEGER NOT NULL DEFAULT 1 CHECK(active_semester IN (1, 2)),
        status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK(status IN ('ACTIVE','UPCOMING','ARCHIVED')),
        notes TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS academic_year_active_idx ON academic_years(status)
        WHERE status = 'ACTIVE';
      CREATE TABLE IF NOT EXISTS school_calendar_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
        start_date TEXT NOT NULL, end_date TEXT NOT NULL, category TEXT NOT NULL,
        is_attendance_closed INTEGER NOT NULL, custom_check_in_start TEXT,
        custom_late_threshold TEXT, custom_check_out_start TEXT,
        academic_year_id INTEGER REFERENCES academic_years(id), notes TEXT,
        bypass_time_window INTEGER NOT NULL DEFAULT 0, source_key TEXT UNIQUE
      );
      CREATE INDEX IF NOT EXISTS calendar_date_idx ON school_calendar_events(start_date, end_date);
      CREATE TABLE IF NOT EXISTS student_enrollments (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        academic_year_id INTEGER NOT NULL REFERENCES academic_years(id),
        class_id INTEGER, class_name_snapshot TEXT, grade_level_snapshot TEXT, status TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS enrollments_user_year_idx
        ON student_enrollments(user_id, academic_year_id);
      CREATE INDEX IF NOT EXISTS enrollments_year_class_idx
        ON student_enrollments(academic_year_id, class_id);
      CREATE TABLE IF NOT EXISTS external_duties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        location TEXT,
        description TEXT,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        document_path TEXT,
        document_name TEXT,
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS external_duties_date_idx ON external_duties(start_date, end_date);
      CREATE INDEX IF NOT EXISTS external_duties_document_idx ON external_duties(document_path);
      CREATE TABLE IF NOT EXISTS external_duty_students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        duty_id INTEGER NOT NULL REFERENCES external_duties(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS external_duty_students_unique ON external_duty_students(duty_id, user_id);
      CREATE INDEX IF NOT EXISTS external_duty_students_user_idx ON external_duty_students(user_id);
    `);
    ensureColumn(sqlite, 'school_settings', 'weekly_schedules_json', 'TEXT');
    if (ensureColumn(sqlite, 'school_settings', 'tracking_start_date', 'TEXT')) {
      const trackingStart = process.env.ATTENDANCE_TRACKING_START_DATE?.trim();
      if (trackingStart && /^\d{4}-\d{2}-\d{2}$/.test(trackingStart)) {
        sqlite.prepare('UPDATE school_settings SET tracking_start_date = ?').run(trackingStart);
      }
    }
    ensureColumn(sqlite, 'users', 'alumni_year', 'TEXT');
    ensureColumn(sqlite, 'liveness_challenges', 'used_type', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'class_id', 'INTEGER');
    ensureColumn(sqlite, 'attendance_records', 'class_name_snapshot', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'academic_year_id', 'INTEGER REFERENCES academic_years(id)');
    ensureColumn(sqlite, 'attendance_records', 'check_in_spoof_score', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(sqlite, 'attendance_records', 'check_in_spoof_signals_json', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'check_out_spoof_score', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(sqlite, 'attendance_records', 'check_out_spoof_signals_json', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'spoof_flagged', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(sqlite, 'attendance_records', 'spoof_review_status', "TEXT NOT NULL DEFAULT 'UNREVIEWED'");
    ensureColumn(sqlite, 'attendance_records', 'spoof_reviewed_by_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
    ensureColumn(sqlite, 'attendance_records', 'spoof_reviewed_at', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'spoof_review_note', 'TEXT');
    ensureColumn(sqlite, 'attendance_records', 'external_duty_id', 'INTEGER REFERENCES external_duties(id) ON DELETE SET NULL');
    sqlite.exec(`
      CREATE INDEX IF NOT EXISTS attendance_year_date_idx ON attendance_records(academic_year_id, date);
      CREATE INDEX IF NOT EXISTS attendance_spoof_idx ON attendance_records(spoof_flagged, spoof_review_status, date);
      CREATE INDEX IF NOT EXISTS attendance_external_duty_idx ON attendance_records(external_duty_id);
    `);
    ensureAcademicBaseline(sqlite);
  }).immediate();

}

function ensureColumn(sqlite: Database.Database, table: string, column: string, definition: string) {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some(({ name }) => name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  }
  return false;
}

function ensureAcademicBaseline(sqlite: Database.Database) {
  if (sqlite.prepare('SELECT id FROM academic_years LIMIT 1').get()) return;

  sqlite.exec(`
    INSERT INTO academic_years
      (name, start_date, end_date, semester1_start, semester1_end, semester2_start, semester2_end, status)
    VALUES ('2026/2027', '2026-07-01', '2027-06-30', '2026-07-01', '2026-12-31',
      '2027-01-01', '2027-06-30', 'ACTIVE');

    INSERT INTO student_enrollments
      (user_id, academic_year_id, class_id, class_name_snapshot, grade_level_snapshot, status)
    SELECT u.id, y.id, u.class_id, c.name, c.grade_level,
      CASE WHEN u.is_active = 1 THEN 'ACTIVE' ELSE 'INACTIVE' END
    FROM users u LEFT JOIN classes c ON c.id = u.class_id CROSS JOIN academic_years y
    WHERE u.role = 'SISWA';

    UPDATE attendance_records AS a
    SET (class_id, class_name_snapshot, academic_year_id) = (
      SELECT e.class_id, e.class_name_snapshot, e.academic_year_id
      FROM student_enrollments e WHERE e.user_id = a.user_id
    )
    WHERE a.academic_year_id IS NULL
      AND EXISTS (SELECT 1 FROM student_enrollments e WHERE e.user_id = a.user_id);
  `);
}

export function findWorkspaceRoot(startDir = process.cwd()): string {
  let dir = path.resolve(/*turbopackIgnore: true*/ startDir);
  while (true) {
    if (fs.existsSync(path.join(/*turbopackIgnore: true*/ dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(/*turbopackIgnore: true*/ startDir);
    dir = parent;
  }
}

export function createDatabase(dbPath: string): {
  db: AppDatabase;
  sqlite: Database.Database;
} {
  if (dbPath !== ':memory:') {
    const baseDir = path.isAbsolute(dbPath) ? process.cwd() : findWorkspaceRoot();
    const resolved = path.resolve(/*turbopackIgnore: true*/ baseDir, dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const sqlite = new Database(resolved);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('busy_timeout = 5000');
    sqlite.pragma('cache_size = -64000');
    sqlite.pragma('temp_store = MEMORY');
    sqlite.pragma('foreign_keys = ON');
    const db = drizzle(sqlite, { schema });
    return { db, sqlite };
  }

  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}

const globalForDb = globalThis as unknown as {
  __siabsenDb?: AppDatabase;
  __siabsenSqlite?: Database.Database;
};

function getDefaultConnection() {
  if (!globalForDb.__siabsenDb || !globalForDb.__siabsenSqlite) {
    const dbPath = process.env.DATABASE_PATH || './data/absensi.db';
    const conn = createDatabase(dbPath);
    initSchemaSql(conn.sqlite);
    globalForDb.__siabsenDb = conn.db;
    globalForDb.__siabsenSqlite = conn.sqlite;
  }
  return {
    db: globalForDb.__siabsenDb,
    sqlite: globalForDb.__siabsenSqlite,
  };
}

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop, receiver) {
    const { db: instance } = getDefaultConnection();
    return Reflect.get(instance, prop, receiver);
  },
});

export function getSqlite(): Database.Database {
  return getDefaultConnection().sqlite;
}
