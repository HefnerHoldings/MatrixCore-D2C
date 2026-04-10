import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../shared/schema.js";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on("error", (err) => {
  console.error("[Database] Unexpected pool error:", err.message);
});

export const db = drizzle(pool, { schema });

export async function ensureTablesExist(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "session" (
        "sid" varchar NOT NULL COLLATE "default",
        "sess" json NOT NULL,
        "expire" timestamp(6) NOT NULL,
        CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
      ) WITH (OIDS=FALSE);
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
    `);
    console.log("[Database] Session table ready");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS portal_users (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        last_login_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS portal_user_modules (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
        module TEXT NOT NULL,
        campaign_id VARCHAR
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS portal_user_modules_user_idx ON portal_user_modules(user_id);`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS portal_alerts (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
        campaign_id VARCHAR,
        kpi_type TEXT NOT NULL,
        operator TEXT NOT NULL,
        threshold REAL NOT NULL,
        alert_level TEXT NOT NULL DEFAULT 'info',
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS portal_alerts_user_idx ON portal_alerts(user_id);`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS alert_events (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        alert_id VARCHAR NOT NULL REFERENCES portal_alerts(id) ON DELETE CASCADE,
        user_id VARCHAR NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
        campaign_id VARCHAR,
        kpi_type TEXT NOT NULL,
        actual_value REAL NOT NULL,
        threshold REAL NOT NULL,
        operator TEXT NOT NULL,
        alert_level TEXT NOT NULL,
        read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS alert_events_user_idx ON alert_events(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS alert_events_read_idx ON alert_events(read);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS alert_events_created_idx ON alert_events(created_at);`);

    console.log("[Database] Portal tables ready");
  } catch (err) {
    console.error("[Database] Table creation error:", err instanceof Error ? err.message : err);
  }
}
