import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {
  ATTENDANCE_STATUSES,
  CALENDAR_CATEGORIES,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  RECORDED_BY_SOURCES,
  SPOOF_REVIEW_STATUSES,
  TURN_DIRECTIONS,
  USER_ROLES,
  type AttendanceStatus,
  type CalendarCategory,
  type LeaveStatus,
  type LeaveType,
  type RecordedBySource,
  type SpoofReviewStatus,
  type TurnDirection,
  type UserRole,
} from '@siabdi/core';

export {
  ATTENDANCE_STATUSES,
  CALENDAR_CATEGORIES,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  RECORDED_BY_SOURCES,
  SPOOF_REVIEW_STATUSES,
  TURN_DIRECTIONS,
  USER_ROLES,
  type AttendanceStatus,
  type CalendarCategory,
  type LeaveStatus,
  type LeaveType,
  type RecordedBySource,
  type SpoofReviewStatus,
  type TurnDirection,
  type UserRole,
};

export const schoolSettings = sqliteTable('school_settings', {
  id: integer('id').primaryKey().default(1),
  schoolName: text('school_name').notNull().default('SMA Negeri 1 Surakarta'),
  schoolAddress: text('school_address')
    .notNull()
    .default('Jl. Monginsidi No. 40, Gilingan, Banjarsari, Surakarta'),
  latitude: real('latitude').notNull().default(-7.5546),
  longitude: real('longitude').notNull().default(110.8241),
  radiusMeters: integer('radius_meters').notNull().default(150),
  maxGpsAccuracyMeters: integer('max_gps_accuracy_meters').notNull().default(250),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  checkInStart: text('check_in_start').notNull().default('06:00'),
  lateThreshold: text('late_threshold').notNull().default('07:15'),
  checkOutStart: text('check_out_start').notNull().default('14:00'),
  enforceTimeWindow: integer('enforce_time_window', { mode: 'boolean' })
    .notNull()
    .default(true),
  activeDays: text('active_days').notNull().default('[1,2,3,4,5]'),
  weeklySchedulesJson: text('weekly_schedules_json'),
  trackingStartDate: text('tracking_start_date'),
  faceMatchThreshold: real('face_match_threshold').notNull().default(0.5),
  allowSelfReEnroll: integer('allow_self_re_enroll', { mode: 'boolean' })
    .notNull()
    .default(true),
  updatedAt: text('updated_at')
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export const classes = sqliteTable(
  'classes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull().unique(),
    gradeLevel: text('grade_level').notNull(),
    academicYear: text('academic_year').notNull().default('2026/2027'),
    homeroomTeacherId: integer('homeroom_teacher_id'),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [index('classes_homeroom_idx').on(table.homeroomTeacherId)],
);

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    identifier: text('identifier').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').$type<UserRole>().notNull(),
    classId: integer('class_id').references(() => classes.id, {
      onDelete: 'set null',
    }),
    alumniYear: text('alumni_year'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index('users_role_idx').on(table.role),
    index('users_class_idx').on(table.classId),
  ],
);

export const faceProfiles = sqliteTable(
  'face_profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    descriptorsJson: text('descriptors_json').notNull(),
    sampleCount: integer('sample_count').notNull().default(3),
    thumbnailPath: text('thumbnail_path'),
    enrolledAt: text('enrolled_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [index('face_profiles_thumbnail_idx').on(table.thumbnailPath)],
);

export const livenessChallenges = sqliteTable(
  'liveness_challenges',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requiredTurn: text('required_turn').$type<TurnDirection>().notNull(),
    requiredBlinks: integer('required_blinks').notNull().default(1),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    usedType: text('used_type').$type<'IN' | 'OUT'>(),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index('liveness_user_idx').on(table.userId),
    index('liveness_expires_idx').on(table.expiresAt),
  ],
);

export const attendanceRecords = sqliteTable(
  'attendance_records',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    classId: integer('class_id'),
    classNameSnapshot: text('class_name_snapshot'),
    academicYearId: integer('academic_year_id').references(() => academicYears.id),
    status: text('status').$type<AttendanceStatus>().notNull(),
    checkInAt: text('check_in_at'),
    checkInLat: real('check_in_lat'),
    checkInLng: real('check_in_lng'),
    checkInDistanceM: real('check_in_distance_m'),
    checkInAccuracyM: real('check_in_accuracy_m'),
    checkInFaceDistance: real('check_in_face_distance'),
    checkInPhotoPath: text('check_in_photo_path'),
    checkInLivenessPassed: integer('check_in_liveness_passed', {
      mode: 'boolean',
    })
      .notNull()
      .default(false),
    lateMinutes: integer('late_minutes').notNull().default(0),
    checkOutAt: text('check_out_at'),
    checkOutLat: real('check_out_lat'),
    checkOutLng: real('check_out_lng'),
    checkOutDistanceM: real('check_out_distance_m'),
    checkOutAccuracyM: real('check_out_accuracy_m'),
    checkOutFaceDistance: real('check_out_face_distance'),
    checkOutPhotoPath: text('check_out_photo_path'),
    checkOutLivenessPassed: integer('check_out_liveness_passed', {
      mode: 'boolean',
    })
      .notNull()
      .default(false),
    leaveRequestId: integer('leave_request_id'),
    externalDutyId: integer('external_duty_id').references(() => externalDuties.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    recordedBy: text('recorded_by')
      .$type<RecordedBySource>()
      .notNull()
      .default('SELF'),
    checkInSpoofScore: integer('check_in_spoof_score').notNull().default(0),
    checkInSpoofSignalsJson: text('check_in_spoof_signals_json'),
    checkOutSpoofScore: integer('check_out_spoof_score').notNull().default(0),
    checkOutSpoofSignalsJson: text('check_out_spoof_signals_json'),
    spoofFlagged: integer('spoof_flagged', { mode: 'boolean' })
      .notNull()
      .default(false),
    spoofReviewStatus: text('spoof_review_status')
      .$type<SpoofReviewStatus>()
      .notNull()
      .default('UNREVIEWED'),
    spoofReviewedById: integer('spoof_reviewed_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    spoofReviewedAt: text('spoof_reviewed_at'),
    spoofReviewNote: text('spoof_review_note'),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    uniqueIndex('attendance_user_date_idx').on(table.userId, table.date),
    index('attendance_date_idx').on(table.date),
    index('attendance_status_idx').on(table.status),
    index('attendance_date_status_idx').on(table.date, table.status),
    index('attendance_year_date_idx').on(table.academicYearId, table.date),
    index('attendance_check_in_photo_idx').on(table.checkInPhotoPath),
    index('attendance_check_out_photo_idx').on(table.checkOutPhotoPath),
    index('attendance_external_duty_idx').on(table.externalDutyId),
    index('attendance_spoof_idx').on(table.spoofFlagged, table.spoofReviewStatus, table.date),
  ],
);

export const leaveRequests = sqliteTable(
  'leave_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').$type<LeaveType>().notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    reason: text('reason').notNull(),
    attachmentPath: text('attachment_path'),
    status: text('status').$type<LeaveStatus>().notNull().default('PENDING'),
    reviewedById: integer('reviewed_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: text('reviewed_at'),
    reviewNote: text('review_note'),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index('leaves_user_status_idx').on(table.userId, table.status),
    index('leaves_status_idx').on(table.status),
    index('leave_requests_attachment_idx').on(table.attachmentPath),
  ],
);

export const externalDuties = sqliteTable(
  'external_duties',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    location: text('location'),
    description: text('description'),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    documentPath: text('document_path'),
    documentName: text('document_name'),
    createdById: integer('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index('external_duties_date_idx').on(table.startDate, table.endDate),
    index('external_duties_document_idx').on(table.documentPath),
  ],
);

export const externalDutyStudents = sqliteTable(
  'external_duty_students',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    dutyId: integer('duty_id')
      .notNull()
      .references(() => externalDuties.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at')
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    uniqueIndex('external_duty_students_unique').on(table.dutyId, table.userId),
    index('external_duty_students_user_idx').on(table.userId),
  ],
);

export type SchoolSettings = typeof schoolSettings.$inferSelect;
export type ClassRow = typeof classes.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type FaceProfileRow = typeof faceProfiles.$inferSelect;
export type LivenessChallengeRow = typeof livenessChallenges.$inferSelect;
export type AttendanceRecordRow = typeof attendanceRecords.$inferSelect;
export type LeaveRequestRow = typeof leaveRequests.$inferSelect;
export type ExternalDutyRow = typeof externalDuties.$inferSelect;
export type ExternalDutyStudentRow = typeof externalDutyStudents.$inferSelect;

export const academicYears = sqliteTable('academic_years', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  semester1Start: text('semester1_start').notNull(),
  semester1End: text('semester1_end').notNull(),
  semester2Start: text('semester2_start').notNull(),
  semester2End: text('semester2_end').notNull(),
  activeSemester: integer('active_semester').$type<1 | 2>().notNull().default(1),
  status: text('status').$type<'ACTIVE' | 'UPCOMING' | 'ARCHIVED'>().notNull().default('UPCOMING'),
  notes: text('notes'),
}, (table) => [uniqueIndex('academic_year_active_idx').on(table.status).where(sql`status = 'ACTIVE'`)]);

export const schoolCalendarEvents = sqliteTable('school_calendar_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  category: text('category', { enum: CALENDAR_CATEGORIES }).notNull(),
  isAttendanceClosed: integer('is_attendance_closed', { mode: 'boolean' }).notNull(),
  customCheckInStart: text('custom_check_in_start'),
  customLateThreshold: text('custom_late_threshold'),
  customCheckOutStart: text('custom_check_out_start'),
  academicYearId: integer('academic_year_id').references(() => academicYears.id),
  notes: text('notes'),
  bypassTimeWindow: integer('bypass_time_window', { mode: 'boolean' }).notNull().default(false),
  sourceKey: text('source_key').unique(),
}, (table) => [index('calendar_date_idx').on(table.startDate, table.endDate)]);

export const studentEnrollments = sqliteTable('student_enrollments', {
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  academicYearId: integer('academic_year_id').notNull().references(() => academicYears.id),
  classId: integer('class_id'),
  classNameSnapshot: text('class_name_snapshot'),
  gradeLevelSnapshot: text('grade_level_snapshot'),
  status: text('status').$type<'ACTIVE' | 'PROMOTED' | 'GRADUATED' | 'RETAINED' | 'INACTIVE'>().notNull(),
}, (table) => [
  uniqueIndex('enrollments_user_year_idx').on(table.userId, table.academicYearId),
  index('enrollments_year_class_idx').on(table.academicYearId, table.classId),
]);

export type AcademicYear = typeof academicYears.$inferSelect;
export type CalendarEvent = typeof schoolCalendarEvents.$inferSelect;
