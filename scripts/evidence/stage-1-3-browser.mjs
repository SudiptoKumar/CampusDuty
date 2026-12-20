// Stage 1.2 browser evidence: G07 legacy-cache deletion, G08 isolation
// (browser part), G10 CSP headers/violations, G11 a11y foundation.
// Serves dist/ locally applying vercel.json headers verbatim.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";

const root = process.cwd();
const out = join(root, "evidence/stage-1-3");
mkdirSync(out, { recursive: true });
const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const headers = Object.fromEntries(
  vercel.headers[0].headers.map((h) => [h.key.toLowerCase(), h.value]),
);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  let file = join(root, "dist", url.pathname);
  if (!existsSync(file) || url.pathname === "/") file = join(root, "dist/index.html");
  try {
    const body = readFileSync(file);
    res.writeHead(200, { ...headers, "content-type": mime[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404, headers); res.end("not found"); }
});
await new Promise((r) => server.listen(4174, "127.0.0.1", r));
const base = "http://127.0.0.1:4174";
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`.trim());

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);

// G10: headers + CSP violations on built login page.
{
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const page = await ctx.newPage();
  const violations = [];
  page.on("console", (m) => { if (/content security policy/i.test(m.text())) violations.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => { if (/content security policy/i.test(String(e))) violations.push(String(e).slice(0, 200)); });
  const res = await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 30000 }).catch(() => null);
  await page.waitForTimeout(2000);
  const h = res?.headers() ?? {};
  check("G10 login status", res?.status() === 200, `status=${res?.status()}`);
  check("G10 CSP enforced header", (h["content-security-policy"] ?? "").includes("default-src 'self'")
    && !(h["content-security-policy"] ?? "").includes("unsafe-eval"), h["content-security-policy"] ?? "missing");
  check("G10 security headers", h["x-content-type-options"] === "nosniff"
    && (h["strict-transport-security"] ?? "").includes("31536000")
    && (h["permissions-policy"] ?? "").includes("camera=()"));
  check("G10 CSP violations 0", violations.length === 0, violations.join(" | "));
  await page.screenshot({ path: join(out, "login-csp-393.png") });

  // G07 + G08: seed legacy caches + user A storage, register new SW.
  await page.evaluate(async () => {
    for (const name of ["study-data-cache", "supabase-cache", "storage-cache"]) {
      const c = await caches.open(name);
      await c.put("/private-a", new Response("USER-A-SECRET-DATA"));
    }
    localStorage.setItem("campus-duty-storage", "USER-A-TASKS");
    localStorage.setItem("sb-dummy-auth-token", "token-a");
    sessionStorage.setItem("x", "y");
  });
  const before = await page.evaluate(() => caches.keys());
  // Activation may reload the page (autoUpdate); context loss is fine.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register("/sw.js?stage=1-2", { scope: "/" });
    await navigator.serviceWorker.ready;
    if (reg.installing || reg.waiting) {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }).catch(() => null);
  await page.waitForTimeout(1500);
  await page.waitForLoadState("domcontentloaded").catch(() => null);
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => caches.keys()).catch(async () => {
    await page.waitForTimeout(1500);
    return page.evaluate(() => caches.keys());
  });
  check("G07 legacy caches seeded", ["study-data-cache", "supabase-cache", "storage-cache"].every((n) => before.includes(n)), before.join(","));
  check("G07 legacy caches deleted on SW activate",
    !after.some((n) => ["study-data-cache", "supabase-cache", "storage-cache"].includes(n)), after.join(","));
  check("G07 precache present", after.some((n) => n.startsWith("campus-duty-precache")), after.join(","));
  // G08 browser part: offline reload must not render user A data.
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
  await page.waitForTimeout(1500);
  const bodyText = await page.evaluate(() => document.body.innerText).catch(() => "");
  check("G08 offline reload no user-A data rendered", !bodyText.includes("USER-A"), bodyText.slice(0, 80).replace(/\n/g, " "));
  await page.screenshot({ path: join(out, "offline-after-upgrade-393.png") });
  await ctx.close();
}

// G11: showcase keyboard/dialog/44px/reflow/zoom/motion/themes.
{
  const showcase = `file://${join(out, "showcase.html")}`;
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(showcase);
    if (theme === "dark") await page.evaluate(() => document.documentElement.classList.remove("light"));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, `showcase-${theme}-393.png`), fullPage: true });
    if (theme === "light") {
      const sizes = await page.evaluate(() =>
        [...document.querySelectorAll("button,input,select")].filter((e) => e.getBoundingClientRect().height > 0).map((e) => {
          const r = e.getBoundingClientRect();
          return { tag: e.tagName, text: (e.textContent || e.value || "").trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) };
        }));
      check("G11 touch targets >=44px height", sizes.every((s) => s.h >= 44), JSON.stringify(sizes));
      // keyboard traversal
      const order = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        order.push(await page.evaluate(() => {
          const e = document.activeElement;
          return e ? `${e.tagName}:${(e.textContent || e.value || e.id).trim().slice(0, 20)}` : "none";
        }));
      }
      check("G11 keyboard traversal reaches controls", order.some((o) => o.includes("Open dialog")), order.join(" > "));
      await page.screenshot({ path: join(out, "showcase-focus-393.png") });
      // dialog focus trap + restore
      await page.focus("#open-dialog");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      const inDialog = await page.evaluate(() => document.activeElement?.id);
      await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
      const trapped = await page.evaluate(() => document.getElementById("dlg").contains(document.activeElement));
      await page.screenshot({ path: join(out, "showcase-dialog-393.png") });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const restored = await page.evaluate(() => document.activeElement?.id);
      check("G11 dialog focus in/trap/restore", inDialog === "dlg-cancel" && trapped && restored === "open-dialog",
        `in=${inDialog} trapped=${trapped} restored=${restored}`);
      const rm = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches
        && getComputedStyle(document.querySelector(".motion")).transitionDuration === "0s");
      check("G11 reduced-motion honoured", rm);
      const bn = await page.evaluate(() => document.querySelector('[lang="bn"]')?.textContent?.trim().length > 0);
      check("G11 Bangla sample renders", bn);
    }
    await ctx.close();
  }
  // 320 reflow + 200% zoom equivalent (320 CSS px at DSF 2, and 160px layout)
  for (const [name, width, dsf] of [["320", 320, 1], ["zoom200", 320, 2], ["reflow160", 160, 1]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 700 }, deviceScaleFactor: dsf });
    const page = await ctx.newPage();
    await page.goto(showcase);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`G11 ${name} no horizontal overflow`, overflow <= 0, `overflow=${overflow}`);
    await page.screenshot({ path: join(out, `showcase-${name}.png`), fullPage: true });
    await ctx.close();
  }
}

await browser.close();
server.close();
console.log(results.join("\n"));
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`stage-1-3 browser: ${results.length - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
