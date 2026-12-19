import { isIP } from 'node:net';
import { createApiServer } from './app.js';
import { connectPostgres } from './postgres-store.js';

if (process.env.NODE_ENV !== 'production') {
  try {
    process.loadEnvFile('.env');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }
}

const host = process.env.API_HOST ?? '127.0.0.1';
const normalizedHost = host.replace(/^\[|\]$/g, '').toLowerCase();
const loopback =
  normalizedHost === 'localhost' ||
  normalizedHost === '::1' ||
  (isIP(normalizedHost) === 4 && normalizedHost.startsWith('127.'));
if (!loopback) {
  throw new Error('API_HOST must be a loopback address for local-only operation.');
}

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined || databaseUrl.trim().length === 0) {
  throw new Error('DATABASE_URL is required. Start PostgreSQL with docker compose first.');
}

const store = await connectPostgres(databaseUrl);
const server = createApiServer(store);
const port = Number(process.env.API_PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  await store.close();
  throw new Error('API_PORT must be an integer between 1 and 65535.');
}

server.listen(port, host, () => {
  console.info(`Arch Intelligence API listening at http://${host}:${port}`);
});

const shutdown = () => {
  server.close(() => {
    void store.close();
  });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
