#!/usr/bin/env node
// Capture real-app screenshots at the standard viewports.
// Usage: node scripts/design-audit/screenshots.mjs <url> <outDir> [name]
// Uses Playwright if installed; otherwise exits with the exact install
// command so the gap is explicit, never silently skipped.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [url, outDir, name = "page"] = process.argv.slice(2);
if (!url || !outDir) {
  console.error("Usage: screenshots.mjs <url> <outDir> [name]");
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error(
    "NOT VERIFIED: playwright not installed. Run: npm i -D playwright && npx playwright install chromium",
  );
  process.exit(3);
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
for (const width of [320, 360, 393, 768, 1280, 1536]) {
  const page = await browser.newPage({
    viewport: { width, height: width < 768 ? 852 : 900 },
  });
  await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  const file = join(outDir, `${name}-${width}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(file);
  await page.close();
}
await browser.close();
