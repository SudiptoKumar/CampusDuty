import { readFileSync } from "node:fs";
import path from "node:path";
import { ACTORS, OPS, TABLES, buildMatrix, classify } from "../../db/tests/authz-matrix.mjs";

const root = process.cwd();
const migration = readFileSync(
  path.join(root, "db/migrations/0002_canonical.sql"), "utf8");
const rollback = readFileSync(
  path.join(root, "db/migrations/0002_rollback.sql"), "utf8");
const fixtures = readFileSync(
  path.join(root, "db/tests/fixtures-synthetic.sql"), "utf8");

describe("Stage 1.7 authorization matrix", () => {
  const matrix = buildMatrix();

  it("classifies 8 actors x 4 ops x 35 tables = 1120 decisions", () => {
    expect(ACTORS).toHaveLength(8);
    expect(OPS).toHaveLength(4);
    expect(TABLES).toHaveLength(35);
    expect(matrix.total).toBe(1120);
    expect(matrix.counts.allow + matrix.counts.conditional
      + matrix.counts.deny).toBe(1120);
    for (const table of TABLES) {
      expect(matrix.decisions.filter((d: any) => d.table === table))
        .toHaveLength(32);
    }
  });

  it("anonymous is denied everywhere except token/maintenance functions", () => {
    const anon = matrix.decisions.filter((d: any) => d.actor === "anonymous");
    expect(anon.filter((d: any) => d.decision === "allow")).toHaveLength(0);
    expect(anon.filter((d: any) => d.decision === "conditional")
      .map((d: any) => `${d.table}:${d.op}`).sort())
      .toEqual(["shared_links:select", "system_settings:select"]);
  });

  it("blocked and soft-deleted keep only own-profile read", () => {
    for (const actor of ["blocked", "soft_deleted"]) {
      const rows = matrix.decisions.filter((d: any) => d.actor === actor);
      expect(rows.filter((d: any) => d.decision !== "deny")
        .map((d: any) => `${d.table}:${d.op}`)).toEqual(["profiles:select"]);
    }
  });

  it("admin tables deny students; DM denies admin read", () => {
    for (const table of ["user_blocks", "admin_audit_logs", "system_settings"]) {
      for (const op of ["insert", "update", "delete"]) {
        expect(classify("student_a", table, op).decision).toBe("deny");
        expect(classify("student_b", table, op).decision).toBe("deny");
      }
    }
    expect(classify("admin", "direct_messages", "select").decision).toBe("deny");
    expect(classify("super_admin", "direct_messages", "select").decision).toBe("deny");
    expect(classify("student_b", "direct_messages", "select").decision).toBe("allow");
    expect(classify("student_b", "tasks", "select").decision).toBe("deny");
    expect(classify("student_a", "tasks", "select").decision).toBe("allow");
  });
});

describe("Stage 1.7 canonical migration (static)", () => {
  it("creates all 35 tables with RLS ENABLE + FORCE", () => {
    for (const table of TABLES) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS public.${table} (`);
      expect(migration).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(migration).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);
    }
  });

  it("has 125 cd_app policies and 10 enums incl. super_admin", () => {
    const policies = migration.match(/CREATE POLICY cd_\w+ ON public\.\w+ FOR \w+ TO cd_app/g) || [];
    expect(policies).toHaveLength(125);
    const enums = migration.match(/CREATE TYPE public\.\w+ AS ENUM/g) || [];
    expect(enums).toHaveLength(10);
    expect(migration).toContain(
      "app_role AS ENUM ('student','cr','admin','super_admin')");
  });

  it("roles have no BYPASSRLS and user_blocks keeps history", () => {
    const roleLines = migration.split("\n").filter((l) => /ROLE cd_/.test(l));
    expect(roleLines.length).toBeGreaterThan(0);
    for (const line of roleLines) {
      expect(line).toContain("NOBYPASSRLS");
      expect(line).not.toMatch(/(?<!NO)BYPASSRLS/);
    }
    expect(migration).toContain("cd_app NOLOGIN");
    expect(migration).toContain("cd_runtime LOGIN");
    expect(migration).toContain("cd_auth LOGIN");
    expect(migration).not.toContain("UNIQUE (user_id, is_active)");
    expect(migration).toMatch(/user_blocks[\s\S]*?is_active BOOLEAN/);
    expect(migration).toContain(
      `'maintenance_mode', '{"enabled": false}'::jsonb`);
    expect(migration).toContain("updated_by UUID");
  });

  it("fixtures touch all 35 tables with fictional identities only", () => {
    for (const table of TABLES) {
      const seeded = fixtures.includes(`INSERT INTO public.${table} `)
        || table === "system_settings";
      expect(seeded, table).toBe(true);
    }
    expect(fixtures).toContain("@example.invalid");
    expect(fixtures).not.toMatch(/@gmail|@yahoo|@hotmail/);
  });

  it("rollback drops all 35 tables and the cd roles", () => {
    for (const table of TABLES) {
      expect(rollback).toContain(`DROP TABLE IF EXISTS public.${table} CASCADE;`);
    }
    expect(rollback).toContain("DROP ROLE cd_runtime");
    expect(rollback).toContain("DROP ROLE cd_auth");
    expect(rollback).toContain("DROP ROLE cd_app");
  });
});
