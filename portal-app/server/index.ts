import express from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { pool, ensureTablesExist } from "./db.js";
import { registerRoutes } from "./routes.js";

declare module "express-session" {
  interface SessionData {
    portalUserId: string;
    portalModules: string[];
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  await ensureTablesExist();

  const app = express();
  const PORT = parseInt(process.env.PORT || "3000", 10);

  app.set("trust proxy", 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json());

  const PgStore = connectPgSimple(session);
  const isProduction = process.env.NODE_ENV === "production";
  const SESSION_SECRET = process.env.SESSION_SECRET || require("crypto").randomBytes(32).toString("hex");

  app.use(session({
    name: isProduction ? "__Host-sid" : "sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: new PgStore({
      pool,
      createTableIfMissing: true,
      tableName: "session",
    }),
    cookie: {
      secure: isProduction,
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      sameSite: isProduction ? "strict" : "lax",
    },
  }));

  if (isProduction) {
    app.use(express.static(path.join(__dirname, "../dist")));
  }

  registerRoutes(app);

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Portal] Server running on port ${PORT}`);
  });
}

main().catch(console.error);
