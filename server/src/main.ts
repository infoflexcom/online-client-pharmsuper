import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import type { DatabaseSync } from 'node:sqlite';
import { setupAdministrator } from './auth/setup.js';
import { readConfig, type Config } from './config.js';
import { openDatabase } from './db/connection.js';
import { migrate } from './db/migrate.js';
import { serverLicenceCountdown } from './db/licence.js';
import { createDatabaseBackup } from './db/backup.js';
import { restoreDatabaseBackup } from './db/restore.js';
import { seedDemo } from './db/seed.js';
import { AppError } from './errors.js';
import { createApi } from './http/api.js';
import { createLogger, type Logger } from './logger.js';

async function serve(db: DatabaseSync, config: Config, logger: Logger) {
  const { port, sessionMinutes, tls } = config;
  let api;
  try {
    api = tls ? createApi(db, logger, { sessionMinutes, databasePath: config.databasePath, tls: {
      cert: readFileSync(tls.certPath), key: readFileSync(tls.keyPath),
    } }) : createApi(db, logger, { sessionMinutes, databasePath: config.databasePath });
  } catch (cause) {
    throw new AppError(tls ? 'INVALID_TLS' : 'LISTEN_FAILED', { cause });
  }
  const refreshLicence = () => {
    try { serverLicenceCountdown(db); }
    catch (error) { logger.error(error); }
  };
  refreshLicence();
  const automaticBackup = async () => {
    try { await createDatabaseBackup(db, config.databasePath); logger.info('DATABASE_BACKUP_CREATED'); }
    catch (error) { logger.error(error); }
  };
  void automaticBackup();
  const nextUtcMidnight = () => {
    const now = new Date();
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const timer = setTimeout(() => { refreshLicence(); void automaticBackup(); nextUtcMidnight(); }, midnight - Date.now());
    timer.unref();
  };
  nextUtcMidnight();
  const shutdown = () => api.close();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    const closed = once(api, 'close');
    api.listen(port, '0.0.0.0', () => logger.info('SERVER_LISTENING', { port }));
    await closed;
    logger.info('SERVER_STOPPED');
  } catch (cause) {
    throw new AppError('LISTEN_FAILED', { cause });
  } finally {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  }
}

let logger = createLogger('info');
try {
  const command = process.argv[2] ?? 'serve';
  if (!['serve', 'migrate', 'seed-demo', 'init-admin', 'restore-backup'].includes(command)) throw new AppError('INVALID_COMMAND');
  if (existsSync('.env')) loadEnvFile('.env');
  const config = readConfig(process.env);
  logger = createLogger(config.logLevel);
  if (command === 'restore-backup') {
    const source = process.argv[3];
    if (!source || !existsSync(source)) throw new AppError('BACKUP_INVALID');
    await restoreDatabaseBackup(source, config.databasePath);
    logger.info('DATABASE_RESTORED');
  } else {
    const db = openDatabase(config.databasePath);
    try {
      const upgrade = migrate(db, config.initialSettings);
      logger.info('DATABASE_READY', upgrade);
      if (command === 'seed-demo') {
        const result = seedDemo(db);
        logger.info('DEMO_SEEDED', result);
      }
      if (command === 'init-admin') {
        await setupAdministrator(db);
        logger.info('ADMIN_CREATED');
      }
      if (command === 'serve') await serve(db, config, logger);
    } finally {
      db.close();
    }
  }
} catch (error) {
  logger.error(error);
  process.exitCode = 1;
}
