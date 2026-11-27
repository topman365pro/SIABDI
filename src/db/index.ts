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
}

export function createDatabase(dbPath: string): {
  db: AppDatabase;
  sqlite: Database.Database;
} {
  if (dbPath !== ':memory:') {
    const resolved = path.resolve(process.cwd(), dbPath);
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
