import { chromium } from "playwright";
import { spawn } from "node:child_process";
const server = spawn("npx", ["vite","preview","--port","4173","--strictPort"], {cwd:process.cwd(), stdio:"ignore"});
await new Promise(r=>setTimeout(r,3000));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const results=[];
// CSP header simulation: serve vercel.json CSP via route interception on preview
import { readFileSync } from "node:fs";
const vercel = JSON.parse(readFileSync("vercel.json","utf8"));
const csp = vercel.headers[0].headers.find(h=>h.key==="Content-Security-Policy").value;
for (const [name,width,height] of [["login-after-393",393,852],["login-after-1280",1280,900]]) {
  const page = await browser.newPage({viewport:{width,height}});
  const violations=[];
  page.on("console",m=>{ if(/content security policy/i.test(m.text())) violations.push(m.text().slice(0,160)); });
  await page.route("**/*", async route=>{
    const res = await route.fetch().catch(()=>null);
    if(!res) return route.continue();
    const headers={...res.headers(),"content-security-policy":csp};
    await route.fulfill({response:res,headers});
  });
  await page.goto("http://localhost:4173/login",{waitUntil:"networkidle",timeout:30000}).catch(()=>{});
  await page.waitForTimeout(1500);
  await page.screenshot({path:`evidence/stage-1-1/${name}.png`});
  results.push(`${name} cspViolations=${violations.length} ${violations.join(" | ")} title=${await page.title()}`);
  // keyboard focus check
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
  const focus = await page.evaluate(()=>{const e=document.activeElement;return e?`${e.tagName}:${e.getAttribute("aria-label")||e.textContent?.trim().slice(0,30)||e.id}`:"none";});
  results.push(`${name} focusAfter2Tabs=${focus}`);
  await page.close();
}
// foundation demo light/dark + reduced motion
for (const theme of ["light","dark"]) {
  const ctx = await browser.newContext({viewport:{width:393,height:852},reducedMotion:"reduce"});
  const page = await ctx.newPage();
  await page.goto("file://"+process.cwd()+"/evidence/stage-1-1/foundation-demo.html");
  if(theme==="light") await page.evaluate(()=>document.documentElement.classList.add("light"));
  await page.waitForTimeout(300);
  await page.screenshot({path:`evidence/stage-1-1/foundation-${theme}-393.png`});
  const rm = await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
  results.push(`foundation-${theme} reducedMotion=${rm}`);
  await ctx.close();
}
// routing evidence against preview (SPA) - api handled by unit tests
const page = await browser.newPage();
for (const path of ["/login","/profile"]) {
  const res = await page.goto("http://localhost:4173"+path,{waitUntil:"domcontentloaded"}).catch(()=>null);
  results.push(`route ${path} status=${res?.status()} spaShell=${(await page.content()).includes('id="root"')}`);
}
await browser.close(); server.kill();
console.log(results.join("\n"));
