import 'dotenv/config';

// Point the app (PrismaService reads DATABASE_URL) at the throwaway test database.
if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is not set (see apps/api/.env.example)');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
