import 'dotenv/config';
import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Bring the test database up to the committed migrations (non-destructive `migrate deploy`;
 * creates the database if missing). Tests never rely on an empty database: every test builds
 * its own fresh tenant with random UUIDs, so leftover rows from earlier runs are harmless.
 */
export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set (see apps/api/.env.example)');
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
