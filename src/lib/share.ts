// Share/copy with honest outcomes so callers can always toast
// feedback. navigator.share and clipboard both reject in the wild
// (permission, insecure context, unsupported browser); the old task
// share swallowed the rejection and showed nothing.
export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export interface ShareEnv {
  share?: (data: { title: string; text: string }) => Promise<void>;
  clipboardWrite?: (text: string) => Promise<void>;
  legacyCopy?: (text: string) => boolean;
}

function legacyCopyText(text: string): boolean {
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  } catch {
    return false;
  }
}

function defaultEnv(): ShareEnv {
  return {
    share: typeof navigator !== "undefined" && typeof navigator.share === "function"
      ? (data) => navigator.share(data)
      : undefined,
    clipboardWrite: typeof navigator !== "undefined" && navigator.clipboard?.writeText
      ? (text) => navigator.clipboard.writeText(text)
      : undefined,
    legacyCopy: legacyCopyText,
  };
}

export async function copyText(text: string, env: ShareEnv = defaultEnv()): Promise<boolean> {
  if (env.clipboardWrite) {
    try {
      await env.clipboardWrite(text);
      return true;
    } catch { /* fall through to legacy copy */ }
  }
  try {
    return env.legacyCopy ? env.legacyCopy(text) : false;
  } catch {
    return false;
  }
}

export async function shareText(
  title: string,
  text: string,
  env: ShareEnv = defaultEnv(),
): Promise<ShareOutcome> {
  if (env.share) {
    try {
      await env.share({ title, text });
      return "shared";
    } catch (e) {
      // User dismissed the share sheet: do not copy behind their back.
      if ((e as { name?: string } | null)?.name === "AbortError") return "cancelled";
      // Any other share failure falls back to copying the text.
    }
  }
  return (await copyText(text, env)) ? "copied" : "failed";
}
