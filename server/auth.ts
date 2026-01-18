import { Request, Response, NextFunction } from "express";
import session from "express-session";
import MemoryStore from "memorystore";

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;

export function setupAuth(app: any) {
  if (!SESSION_SECRET) {
    console.warn("WARNING: SESSION_SECRET not set. Using a random secret. Sessions will be invalidated on restart.");
  }
  
  const MemoryStoreSession = MemoryStore(session);
  
  app.use(session({
    secret: SESSION_SECRET || require("crypto").randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    store: new MemoryStoreSession({
      checkPeriod: 86400000
    }),
    cookie: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000
    }
  }));
}

export function adminLogin(req: Request, res: Response) {
  const { username, password } = req.body;
  
  // Read env vars at runtime to pick up changes
  const adminUser = process.env.ADMIN_USERNAME;
  const adminPass = process.env.ADMIN_PASSWORD;
  
  console.log("Login attempt:", { 
    providedUser: username, 
    expectedUser: adminUser,
    userMatch: username === adminUser,
    passMatch: password === adminPass
  });
  
  if (!adminUser || !adminPass) {
    return res.status(503).json({ error: "Admin-innlogging er ikke konfigurert" });
  }
  
  if (username === adminUser && password === adminPass) {
    (req.session as any).isAdmin = true;
    return res.json({ success: true });
  }
  
  return res.status(401).json({ error: "Feil brukernavn eller passord" });
}

export function adminLogout(req: Request, res: Response) {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Kunne ikke logge ut" });
    }
    res.json({ success: true });
  });
}

export function checkAdminSession(req: Request, res: Response) {
  const isAdmin = (req.session as any).isAdmin === true;
  res.json({ isAdmin });
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if ((req.session as any).isAdmin === true) {
    return next();
  }
  return res.status(401).json({ error: "Ikke autorisert" });
}
