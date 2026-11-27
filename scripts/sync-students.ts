import { db, getSqlite, initSchemaSql } from '../src/db';
import { syncStudentsFromIntakeDb } from '../src/lib/student-sync';

async function main() {
  initSchemaSql(getSqlite());
  const summary = await syncStudentsFromIntakeDb(db, {
    removeDummyStudents: true,
  });
  console.log('[sync-students] Sinkronisasi selesai:', summary);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[sync-students] Gagal:', err);
    process.exit(1);
  });
