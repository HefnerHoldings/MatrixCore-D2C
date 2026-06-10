import fs from 'fs';
import path from 'path';
import { pool } from '../server/db';
import { logger } from '../server/logger';

async function runMigration() {
  try {
    const dir = path.join(process.cwd(), '.drizzle-tmp');
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql'));
    if (files.length === 0) {
      console.log('No migration files found.');
      process.exit(0);
    }
    
    // Sort by name if there are multiple, but usually we just generated one
    files.sort();
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const file of files) {
        console.log(`Applying migration: ${file}...`);
        const sql = fs.readFileSync(path.join(dir, file), 'utf-8');
        await client.query(sql);
        console.log(`Applied ${file} successfully.`);
      }
      await client.query('COMMIT');
      console.log('All migrations applied.');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

runMigration();
