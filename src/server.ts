import 'dotenv/config';
import { app } from './app';
import { config } from './config';
import { initializeDatabase } from './database';
import { sequelize } from './db';
import { startBackgroundWorkers } from './workers';

async function start(): Promise<void> {
  await initializeDatabase();
  const timers = startBackgroundWorkers();
  const server = app.listen(config.port, () => {
    console.log(`Orders API listening at http://localhost:${config.port}`);
    console.log('SQLite in-memory database initialised and sample data loaded.');
  });

  const shutdown = async () => {
    console.log('Shutting down Orders API...');
    timers.forEach(clearInterval);
    server.close(async () => {
      await sequelize.close();
      process.exit(0);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Could not start Orders API:', error);
  process.exitCode = 1;
});
