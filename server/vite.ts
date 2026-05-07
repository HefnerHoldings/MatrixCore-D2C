import { type Express } from "express";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import fs from "fs";
import path from "path";
import { nanoid } from "nanoid";

const viteLogger = createLogger();

export async function setupVite(server: Server, app: Express) {
  // HMR isoleres på egen sti slik at den deler HTTP-serveren med
  // /ws (server/websocket.ts) og /ws/orb-realtime (server/orb-realtime.ts)
  // uten path-kollisjon. clientPort: 443 + protocol: "wss" tvinger
  // @vite/client til å koble seg via Replits HTTPS-proxy istedenfor en
  // ikke-eksponert port. Tidligere `hmr: false` førte til at klienten
  // poll-et og kjørte location.reload() i loop.
  const serverOptions = {
    middlewareMode: true,
    hmr: {
      server,
      path: "/__vite_hmr",
      clientPort: 443,
      protocol: "wss",
    },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);

  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}
