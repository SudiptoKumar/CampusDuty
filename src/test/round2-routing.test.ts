// Round2: Vercel api/[...path] matches one segment only, so
// /api/resources/:table + /api/rpc/:name 404 unknown_error live.
// Single-segment query routes + rewrites fix within 12 functions.
import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolveCatchallRoute } from "../../api/_lib/route";
import { supabase } from "@/integrations/supabase/client";
afterEach(() => vi.unstubAllGlobals());

describe("catchall route resolution", () => {
  it("query form (what client sends)", () => {
    expect(resolveCatchallRoute(["api","resources"], new URLSearchParams("table=teachers")))
      .toEqual({ kind: "resource", table: "teachers", id: undefined });
    expect(resolveCatchallRoute(["api","resources"], new URLSearchParams("table=notes&id=abc")))
      .toEqual({ kind: "resource", table: "notes", id: "abc" });
    expect(resolveCatchallRoute(["api","rpc"], new URLSearchParams("name=get_public_profiles")))
      .toEqual({ kind: "rpc", name: "get_public_profiles" });
  });
  it("path form still accepted (rewrite target / local)", () => {
    expect(resolveCatchallRoute(["api","resources","grades"], new URLSearchParams()))
      .toEqual({ kind: "resource", table: "grades", id: undefined });
    expect(resolveCatchallRoute(["api","nope"], new URLSearchParams())).toBeNull();
    expect(resolveCatchallRoute(["api","resources"], new URLSearchParams())).toBeNull();
  });
  it("vercel rewrites multi-segment onto single-segment, SPA last", () => {
    const v = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(v.rewrites[0]).toEqual({ source: "/api/resources/:table/:id",
      destination: "/api/resources?table=:table&id=:id" });
    expect(v.rewrites[1].destination).toBe("/api/resources?table=:table");
    expect(v.rewrites[2].destination).toBe("/api/rpc?name=:name");
    expect(v.rewrites.at(-1).destination).toBe("/index.html");
  });
  it("function count stays within Hobby 12", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
      .flatMap((e) => e.isDirectory() ? (e.name === "_lib" ? [] : walk(`${d}/${e.name}`))
        : e.name.endsWith(".ts") ? [`${d}/${e.name}`] : []);
    expect(walk("api").length).toBeLessThanOrEqual(12);
  });
  it("rpc client sends single-segment query route", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(
      JSON.stringify({ data: [] }), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await supabase.rpc("get_public_profiles", { _user_ids: [] });
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/rpc?name=get_public_profiles");
  });
});

import handler from "../../api/[...path]";
describe("catchall handler reaches auth, not 404 unknown", () => {
  const call = async (url: string) => {
    let status = 0; let body: unknown;
    const res = { status(c: number) { status = c; return this; },
      json(b: unknown) { body = b; return this; },
      setHeader() { return this; }, end() { return this; } };
    await handler({ method: "POST", url, headers: { origin: "http://localhost" },
      body: { rows: [{ first_name: "A" }] } } as never, res as never);
    return { status, body };
  };
  it("query + multi-segment resources/rpc are 401/503 unauth, never 404", async () => {
    for (const url of ["/api/resources?table=teachers", "/api/resources/teachers",
      "/api/rpc?name=get_public_profiles", "/api/rpc/get_public_profiles"]) {
      const r = await call(url);
      expect([401, 503], url).toContain(r.status);
    }
    expect((await call("/api/nope")).status).toBe(404);
  });
});
