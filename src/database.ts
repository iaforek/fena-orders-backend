import { sequelize } from './db';
import { seedDatabase } from './seed';

export async function initializeDatabase(): Promise<void> {
  // The database is in memory, so synchronising with force is safe on each launch.
  await sequelize.sync({ force: true });
  await seedDatabase();
}
