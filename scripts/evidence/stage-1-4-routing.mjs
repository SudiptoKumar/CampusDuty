// Stage 1.4 routing regression: serves dist/ with SPA fallback + vercel
// headers, exercises every App.tsx route in a real browser (unauthenticated:
// protected routes must redirect to /login, public routes must render).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";

const root = process.cwd();
const out = join(root, "evidence/stage-1-4");
mkdirSync(out, { recursive: true });
const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const headers = Object.fromEntries(
  vercel.headers[0].headers.map((h) => [h.key.toLowerCase(), h.value]),
);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json", ".ico": "image/x-icon",
  ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }
  let file = join(root, "dist", url.pathname);
  if (!existsSync(file) || url.pathname === "/") file = join(root, "dist/index.html");
  try {
    res.writeHead(200, { ...headers, "content-type": mime[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  } catch { res.writeHead(404, headers); res.end("not found"); }
});
await new Promise((r) => server.listen(4176, "127.0.0.1", r));
const base = "http://127.0.0.1:4176";
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`.trim());

const app = readFileSync("src/App.tsx", "utf8");
const routePaths = [...app.matchAll(/path="([^"]*)"/g)].map((m) => m[1]);
const publicPaths = new Set(["/login", "/signup", "/u/:username/p/:slug", "/p/:slug",
  "/u/:username", "/import", "/import/:token", "*"]);
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
let ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
let page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 160)));
const cspViolations = [];
page.on("console", (m) => { if (/content security policy/i.test(m.text())) cspViolations.push(m.text().slice(0, 160)); });

// 1) Every route, direct URL (fresh navigation = refresh behaviour).
let routePass = 0;
for (const p of routePaths) {
  const concrete = p === "*" ? "/no-such-route-xyz" : p.replace(/:[^/]+/g, "test-id");
  const res = await page.goto(base + concrete, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => null);
  await page.waitForTimeout(900);
  const finalPath = new URL(page.url()).pathname;
  const text = await page.evaluate(() => document.body.innerText.slice(0, 400)).catch(() => "");
  let ok;
  if (p === "*") ok = text.includes("404") && finalPath === concrete;
  else if (publicPaths.has(p)) ok = finalPath === concrete && text.trim().length > 0;
  else ok = finalPath === "/login"; // protected -> login redirect (unauthenticated)
  if (ok && res?.status() === 200) routePass++;
  else check(`route ${p}`, false, `status=${res?.status()} final=${finalPath} text=${text.slice(0, 60).replace(/\n/g, " ")}`);
}
check(`all routes direct-url`, routePass === routePaths.length, `${routePass}/${routePaths.length}`);

// 2) Login render + screenshot (legacy blue debt until Stage 2A).
await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 30000 }).catch(() => null);
await page.waitForTimeout(1200);
const loginText = await page.evaluate(() => document.body.innerText);
check("login renders", /sign in/i.test(loginText));
await page.screenshot({ path: join(out, "login-393.png") });

// 3) Client-side nav login -> signup via Link, back/forward.
await page.click('a[href="/signup"]').catch(() => null);
await page.waitForTimeout(900);
check("link nav to /signup", new URL(page.url()).pathname === "/signup", page.url());
await page.goBack(); await page.waitForTimeout(700);
check("back to /login", new URL(page.url()).pathname === "/login", page.url());
await page.goForward(); await page.waitForTimeout(700);
check("forward to /signup", new URL(page.url()).pathname === "/signup", page.url());

// 4) Query/fragment/encoded/dynamic params survive.
for (const [name, path, expectFinal] of [
  ["query+fragment", "/login?next=%2Fagenda#top", "/login"],
  ["encoded param", "/u/test%20user", "/u/test%20user"],
  ["dynamic post", "/p/hello-world", "/p/hello-world"],
  ["import token", "/import/abc123token", "/import/abc123token"],
  ["trailing slash", "/login/", "/login/"],
]) {
  await page.goto(base + path, { waitUntil: "domcontentloaded" }).catch(() => null);
  await page.waitForTimeout(800);
  const u = new URL(page.url());
  check(name, u.pathname === expectFinal, `final=${u.pathname}${u.search}${u.hash}`);
}

// 5) Protected deep link redirects to login; unknown renders 404 page.
await page.goto(`${base}/agenda`, { waitUntil: "domcontentloaded" }).catch(() => null);
await page.waitForTimeout(900);
check("protected /agenda -> /login", new URL(page.url()).pathname === "/login", page.url());
await page.goto(`${base}/definitely/not/a/route`, { waitUntil: "domcontentloaded" }).catch(() => null);
await page.waitForTimeout(900);
const nf = await page.evaluate(() => document.body.innerText);
check("wildcard 404 page", nf.includes("404") && nf.includes("Page Not Found"));

// 6) Mobile keyboard focus on login (first tabbable controls reachable).
await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" }).catch(() => null);
await page.waitForTimeout(1000);
await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
const focus = await page.evaluate(() => {
  const e = document.activeElement;
  return e ? `${e.tagName}:${e.getAttribute("type") || e.textContent?.trim().slice(0, 20) || e.id}` : "none";
});
check("keyboard focus reaches login control", focus !== "none" && !focus.startsWith("BODY"), focus);

// 7) PWA: fresh context (upgrade scenario): seed legacy caches before the
// new SW activates, then register and assert deletion + offline shell.
await ctx.close();
const ctx2 = await browser.newContext({ viewport: { width: 393, height: 852 } });
const page2 = await ctx2.newPage();
page2.on("console", (m) => { if (/content security policy/i.test(m.text())) cspViolations.push(m.text().slice(0, 160)); });
page2.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 160)));
await page2.goto(`${base}/login`, { waitUntil: "domcontentloaded" }).catch(() => null);
await page2.evaluate(async () => {
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(regs.map((r) => r.unregister()));
});
page = page2;
ctx = ctx2;
await page.evaluate(async () => {
  for (const name of ["study-data-cache", "supabase-cache", "storage-cache"]) {
    const c = await caches.open(name);
    await c.put("/private-a", new Response("USER-A-SECRET-DATA"));
  }
  localStorage.setItem("campus-duty-storage", "USER-A-TASKS");
});
await page.evaluate(async () => {
  await navigator.serviceWorker.register("/sw.js?stage=1-4", { scope: "/" });
  await navigator.serviceWorker.ready;
}).catch(() => null);
await page.waitForTimeout(2500);
const cacheNames = await page.evaluate(() => caches.keys()).catch(() => []);
check("legacy private caches deleted",
  !cacheNames.some((n) => ["study-data-cache", "supabase-cache", "storage-cache"].includes(n)),
  cacheNames.join(","));
check("precache present", cacheNames.some((n) => n.startsWith("campus-duty-precache")), cacheNames.join(","));
await ctx.setOffline(true);
await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
await page.waitForTimeout(1500);
const offlineText = await page.evaluate(() => document.body.innerText).catch(() => "");
check("offline reload shell, no user-A data", offlineText.trim().length > 0 && !offlineText.includes("USER-A"),
  offlineText.slice(0, 60).replace(/\n/g, " "));
await page.screenshot({ path: join(out, "offline-393.png") });
await ctx.setOffline(false);

check("CSP violations 0", cspViolations.length === 0, `count=${cspViolations.length} first=${cspViolations[0] ?? ""}`);
check("page errors 0", pageErrors.length === 0, pageErrors.join(" | "));

await browser.close();
server.close();
console.log(results.join("\n"));
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`stage-1-4 routing: ${results.length - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
