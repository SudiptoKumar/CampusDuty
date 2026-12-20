// Route smoke: every App.tsx route serves the SPA shell from dist/.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";

const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  let f = join(process.cwd(), "dist", u.pathname);
  if (!existsSync(f) || u.pathname === "/") f = join(process.cwd(), "dist/index.html");
  try {
    res.writeHead(200, { "content-type": mime[extname(f)] ?? "application/octet-stream" });
    res.end(readFileSync(f));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(4175, "127.0.0.1", r));
const app = readFileSync("src/App.tsx", "utf8");
const routes = [...new Set([...app.matchAll(/path="([^"]*)"/g)].map((m) => m[1]))]
  .map((p) => (p === "*" ? "/no-such-route" : p.replace(/:[^/]+/g, "test-id")));
let pass = 0;
const fails = [];
for (const route of routes) {
  const res = await fetch("http://127.0.0.1:4175" + route);
  const body = await res.text();
  if (res.status === 200 && body.includes('id="root"')) pass++;
  else fails.push(`${route} ${res.status}`);
}
console.log(`route smoke: ${pass}/${routes.length} pass, fails: ${fails.join(", ") || "none"}`);
server.close();
process.exit(fails.length ? 1 : 0);
