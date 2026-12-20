#!/usr/bin/env node
// Hallmark floor + slop lint for Campus Duty.
// Default: checks NEW foundation files only, must pass (exit 1 on violation).
// --legacy: scans all of src/ and reports counts, exit 0 (baseline only;
// legacy features are fixed one by one in later stages, never mass-edited).
//
// Counting: line rules count flagged LINES (a line with two arbitrary values
// counts once). Whole-text heuristics (inline-colour-style, icon-size,
// touch-target, icon-only-button) count flagged MATCHES. Rules overlap on
// purpose (e.g. rounded-[9px] counts as arbitrary-value AND
// untokenized-radius-shadow): each rule is a separate remediation lens, so
// rule counts must never be summed into a "total violations" figure.
//
// Heuristic limits (documented, not hidden):
// - touch-target: opening tags of button/a/Button/IconButton/[role=button]
//   whose class list sets h-/w-/size- below 11 (44px) or h-[Npx]/w-[Npx]
//   below 44, unless min-h-11/min-w-11 (or larger) is also present. It does
//   NOT compute padding, line-height, or parent sizing, so a padded h-8
//   button is flagged for human review, and a text-only button with no
//   height class is not flagged even if it renders under 44px.
// - icon-only-button: <button>/<Button> whose children are only icon
//   components (Lucide imports or *Icon names) with no visible text, no
//   {expression} child, and no aria-label/aria-labelledby/title on the
//   opening tag. sr-only text counts as a name. Dynamically composed
//   children and names supplied by a wrapper component are not seen.
// - icon-size: only size={n} on components imported from lucide-react in
//   the same file. Sizing via className (h-4 w-4) is not checked here.
// - inline-colour-style: style={{ ... }} blocks (up to the first }}) that
//   mention color/background/borderColor/fill/stroke. A style object built
//   in a variable first is not seen.
//
// Contrast: ratios are computed from src/styles/tokens.css in BOTH modes
// and printed PASS/FAIL against WCAG 4.5:1 for normal text. Contrast is
// report-only (never changes the exit code): token values are owned by the
// foundation stage, and a FAIL is a remediation-register item, not a reason
// to block unrelated new files. See
// docs/evidence/design-remediation-register.md.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const legacy = process.argv.includes("--legacy");

const RULES = [
  ["transition-all", /transition\s*:\s*all|transition-all/],
  ["gradient", /linear-gradient|radial-gradient|bg-gradient/],
  ["glass-blur", /backdrop-blur|backdrop-filter/],
  ["banned-word", /\b(unlock|elevate|seamless|cutting-edge|revolutionary|game-changer)\b/i],
  ["todo-stub", /\b(TODO|FIXME)\b|not implemented/i],
  ["console", /console\.(log|debug|warn|error)\(/],
  ["emoji-icon", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
  // Any Tailwind arbitrary value: p-[13px], text-[15px], w-[...],
  // hover:bg-[#fff], -mt-[3px], and arbitrary properties [mask-type:luminance].
  // Token-backed values belong in tokens.css / the Tailwind theme instead.
  ["arbitrary-value", /[a-z][\w-]*-\[[^\]\s]+\]|\[(?:--)?[a-z][\w-]*:[^\]\s]+\]/],
  // Literal colour functions outside the tokens file.
  ["hsl-rgb-colour", /\b(?:hsl|hsla|rgb|rgba)\s*\(/],
  // Untokenized radius/shadow: arbitrary Tailwind or literal CSS values.
  // var(--cd-radius-*) / var(--cd-shadow-*) carry no digit and pass.
  [
    "untokenized-radius-shadow",
    /\b(?:rounded|shadow)-\[[^\]]+\]|border-radius\s*:\s*[^;]*\d|box-shadow\s*:\s*[^;]*\d/,
  ],
  // Lucide-only icons: known non-Lucide icon packages. lucide-react (and
  // bare lucide) are allowed; local icon components are not flagged here.
  [
    "non-lucide-icon",
    /from\s+['"](?:react-icons|@heroicons|@mui\/icons(?:-material)?|@fortawesome|@phosphor-icons|phosphor-react|@tabler\/icons-react|react-feather|feather-icons|@iconify|@remixicon|simple-icons|@ant-design\/icons|@chakra-ui\/icons|@radix-ui\/react-icons)(?:\/[^'"]*)?['"]/,
  ],
];
// Hex colours allowed only in the tokens file (new code).
const HEX = /#[0-9a-fA-F]{3,8}\b/;
// Rules the tokens file itself is exempt from: it IS the token source, so
// literal hex/rgb/radius/shadow values live there by design.
const TOKEN_EXEMPT = new Set(["hsl-rgb-colour", "untokenized-radius-shadow"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css|mjs|js)$/.test(name)) out.push(p);
  }
  return out;
}

const newFiles = [
  "src/styles/tokens.css",
  "src/styles/globals.css",
  "api/_lib/http.ts",
  "api/_lib/auth.ts",
  "api/_lib/db.ts",
  "api/_lib/validate.ts",
  "api/_lib/security.ts",
  "api/_lib/ratelimit.ts",
  "api/_lib/jwt.ts",
  "src/lib/clearUserState.ts",
  "api/health.ts",
  "api/auth/session.ts",
  "api/profile/index.ts",
  "api/subjects/index.ts",
  "api/tasks/index.ts",
  "api/tasks/[id].ts",
  "api/_lib/guard.ts",
  "api/[...path].ts",
].map((f) => join(root, f));

const files = legacy ? walk(join(root, "src")) : newFiles;
const counts = {};
let failures = 0;

function flag(name, rel, lineNo) {
  counts[name] = (counts[name] ?? 0) + 1;
  if (!legacy) {
    failures += 1;
    console.log(`FAIL ${name} ${rel}:${lineNo}`);
  }
}

function lineAt(text, index) {
  return text.slice(0, index).split("\n").length;
}

// Names imported from lucide-react in this file (aliases resolved to the
// local name actually used in JSX).
function lucideNames(text) {
  const names = new Set();
  for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]lucide-react['"]/g)) {
    for (const part of m[1].split(",")) {
      const local = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (local) names.add(local);
    }
  }
  return names;
}

function wholeTextChecks(text, rel) {
  const icons = lucideNames(text);

  // Inline colour/background in a style object literal.
  for (const m of text.matchAll(/style=\{\{[\s\S]*?\}\}/g)) {
    if (/\b(?:color|background|backgroundColor|borderColor|fill|stroke)\b/.test(m[0])) {
      flag("inline-colour-style", rel, lineAt(text, m.index));
    }
  }

  // Lucide icon sizes: 16/20/24 only.
  for (const name of icons) {
    const re = new RegExp(`<${name}\\b[^>]*?\\bsize=\\{?(\\d+)`, "g");
    for (const m of text.matchAll(re)) {
      if (![16, 20, 24].includes(Number(m[1]))) {
        flag("icon-size", rel, lineAt(text, m.index));
      }
    }
  }

  // 44px touch target heuristic (limits in the header comment).
  for (const m of text.matchAll(/<(button|a|Button|IconButton)\b(?:[^>]|=>)*>/g)) {
    const tag = m[0];
    if (/\bmin-[hw]-(?:1[1-9]|[2-9]\d)\b/.test(tag)) continue;
    let small = false;
    for (const c of tag.matchAll(/\b(?:h|w|size)-(\d+(?:\.\d+)?)\b/g)) {
      if (Number(c[1]) * 4 < 44) small = true;
    }
    for (const c of tag.matchAll(/\b(?:h|w|size)-\[(\d+(?:\.\d+)?)px\]/g)) {
      if (Number(c[1]) < 44) small = true;
    }
    if (small) flag("touch-target", rel, lineAt(text, m.index));
  }

  // Accessible name: icon-only button with no aria-label (heuristic).
  for (const m of text.matchAll(/<(button|Button)\b((?:[^>]|=>)*?)(?<!=)>([\s\S]*?)<\/\1>/g)) {
    const [, , attrs, inner] = m;
    if (/aria-label|aria-labelledby|\btitle=/.test(attrs)) continue;
    const hasIcon =
      [...icons].some((n) => new RegExp(`<${n}\\b`).test(inner)) ||
      /<[A-Z]\w*Icon\b/.test(inner);
    if (!hasIcon) continue;
    const textOnly = inner.replace(/<[^>]*>/g, " ").trim();
    if (/[A-Za-z]{2,}/.test(textOnly) || textOnly.includes("{")) continue;
    flag("icon-only-button", rel, lineAt(text, m.index));
  }
}

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    console.log(`MISSING ${relative(root, file)}`);
    failures += 1;
    continue;
  }
  const rel = relative(root, file);
  const isTokens = rel.endsWith("tokens.css");
  text.split("\n").forEach((line, i) => {
    for (const [name, re] of RULES) {
      if (isTokens && TOKEN_EXEMPT.has(name)) continue;
      if (re.test(line)) flag(name, rel, i + 1);
    }
    if (!isTokens && HEX.test(line)) flag("hex-outside-tokens", rel, i + 1);
  });
  wholeTextChecks(text, rel);
}

console.log(
  `${legacy ? "LEGACY" : "NEW"} design-audit: ${files.length} files, ` +
    (Object.keys(counts).length
      ? Object.entries(counts)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join(" ")
      : "0 violations"),
);

// --- Contrast from tokens.css (both modes, report-only) ---
function parseTokenBlock(css, selectorRe) {
  const block = css.match(selectorRe)?.[1] ?? "";
  const vars = {};
  for (const m of block.matchAll(/(--cd-[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

function resolveVar(vars, name, depth = 0) {
  const value = vars[name];
  if (!value || depth > 10) return null;
  const ref = value.match(/^var\((--cd-[\w-]+)\)$/);
  return ref ? resolveVar(vars, ref[1], depth + 1) : value;
}

function luminance(hex) {
  const m = hex.match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastReport() {
  let css;
  try {
    css = readFileSync(join(root, "src/styles/tokens.css"), "utf8");
  } catch {
    console.log("CONTRAST tokens.css missing, skipped");
    return;
  }
  const light = parseTokenBlock(css, /:root\s*\{([\s\S]*?)\n\}/);
  const dark = { ...light, ...parseTokenBlock(css, /:root:not\(\.light\)\s*\{([\s\S]*?)\n\}/) };
  const pairs = [
    ["text/background", "--cd-text", "--cd-background"],
    ["text/surface", "--cd-text", "--cd-surface"],
    ["text-muted/background", "--cd-text-muted", "--cd-background"],
    ["accent-foreground/accent", "--cd-accent-foreground", "--cd-accent"],
    ["success/background", "--cd-success", "--cd-background"],
    ["warning/background", "--cd-warning", "--cd-background"],
    ["error/background", "--cd-error", "--cd-background"],
    ["info/background", "--cd-info", "--cd-background"],
  ];
  for (const [theme, vars] of [["light", light], ["dark", dark]]) {
    for (const [label, fgName, bgName] of pairs) {
      const fg = resolveVar(vars, fgName);
      const bg = resolveVar(vars, bgName);
      const lf = fg && luminance(fg);
      const lb = bg && luminance(bg);
      if (lf == null || lb == null) {
        console.log(`CONTRAST ${theme} ${label} UNRESOLVED fg=${fg} bg=${bg}`);
        if (!legacy) failures += 1;
        continue;
      }
      const ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
      console.log(
        `CONTRAST ${theme} ${label} ${fg} on ${bg} = ${ratio.toFixed(2)}:1 ` +
          `${ratio >= 4.5 ? "PASS" : "FAIL"} (4.5:1)`,
      );
      if (!legacy && ratio < 4.5) failures += 1;
    }
  }
}

contrastReport();

if (!legacy && failures > 0) process.exit(1);
