import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Serves /api/scan and /api/note locally with the same code the Vercel functions run. */
function weirApi(): Plugin {
  return {
    name: "weir-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const route = req.url?.split("?")[0];
        if (req.method !== "POST" || (route !== "/api/scan" && route !== "/api/note")) return next();
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        let body: unknown;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = undefined; }
        const core = (await server.ssrLoadModule("/api/_core.ts")) as typeof import("./api/_core");
        const r = route === "/api/scan" ? await core.scan(body) : await core.note(body);
        res.statusCode = r.status;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(r.json));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), weirApi()],
});
