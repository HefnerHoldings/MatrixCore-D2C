import { Request, Response, NextFunction } from "express";

export function cacheHeaders() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV !== "production") {
      return next();
    }

    const url = req.url;

    if (url.match(/\.(js|css|woff2?|ttf|eot|otf)$/)) {
      res.set("Cache-Control", "public, max-age=31536000, immutable");
    } else if (url.match(/\.(png|jpg|jpeg|gif|webp|avif|svg|ico)$/)) {
      res.set("Cache-Control", "public, max-age=2592000");
    } else if (url.match(/\.(mp4|webm|ogg|mp3|wav)$/)) {
      res.set("Cache-Control", "public, max-age=2592000");
    } else if (url.startsWith("/api/")) {
      res.set("Cache-Control", "no-cache, no-store, must-revalidate");
    } else {
      res.set("Cache-Control", "public, max-age=3600");
    }

    next();
  };
}

export function securityHeaders() {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("X-Frame-Options", "SAMEORIGIN");
    res.set("X-XSS-Protection", "1; mode=block");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  };
}

export function devNoCacheMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV !== "production") {
      delete req.headers["if-none-match"];
      delete req.headers["if-modified-since"];
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    }
    next();
  };
}
