import { migrate } from '../src/server/core/db/migrate.ts';

/** Applies all pending migrations to DATABASE_URL. Usage: npm run db:migrate [-- down <count>] */
const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('Set DATABASE_URL to the database to migrate.');
  process.exit(1);
}
const [direction = 'up', count] = process.argv.slice(2);
if (direction !== 'up' && direction !== 'down') {
  console.error('Direction must be "up" or "down".');
  process.exit(1);
}
const names = await migrate(url, direction, direction === 'down' ? Number(count ?? '1') : undefined);
console.log(names.length === 0 ? 'No pending migrations.' : `Migrated ${direction}: ${names.join(', ')}`);
