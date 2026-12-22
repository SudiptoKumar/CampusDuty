// Vercel filesystem catchall api/[...path].ts matches ONE segment
// after /api (proven live with auth, again round2: every
// /api/resources/:table create 404 unknown_error while explicit
// /api/profile|subjects|tasks passed). So resources/rpc travel as
// single-segment query routes: /api/resources?table=teachers,
// /api/rpc?name=get_public_profiles. vercel.json rewrites the
// multi-segment forms onto these for any external caller.
export type CatchallRoute =
  | { kind: "resource"; table: string; id?: string }
  | { kind: "rpc"; name: string }
  | null;

export function resolveCatchallRoute(parts: string[], query: URLSearchParams): CatchallRoute {
  if (parts[0] !== "api") return null;
  if (parts[1] === "resources") {
    const table = parts[2] ?? query.get("table") ?? "";
    if (!table) return null;
    return { kind: "resource", table, id: parts[3] ?? query.get("id") ?? undefined };
  }
  if (parts[1] === "rpc") {
    const name = parts[2] ?? query.get("name") ?? "";
    if (!name) return null;
    return { kind: "rpc", name };
  }
  return null;
}
