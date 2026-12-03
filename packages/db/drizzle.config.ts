import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

const workspaceRoot = path.resolve(import.meta.dirname, '../..');
const dbUrl = process.env.DATABASE_PATH
  ? path.resolve(workspaceRoot, process.env.DATABASE_PATH)
  : path.join(workspaceRoot, 'data', 'absensi.db');

export default defineConfig({
  schema: './src/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: dbUrl,
  },
});
