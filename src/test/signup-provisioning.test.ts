// @vitest-environment node
// Signup provisioning: proven new signup -> profile+student hook;
// imported identity -> role_pending. Synthetic only.
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it, vi } from "vitest";
import { identityOrigin } from "../../api/_lib/auth";
import { createCampusAuth } from "../../api/_lib/better-auth";
import { InMemoryEmailOutbox } from "../../api/_lib/email-transport";
import { createAuthHandler } from "../../api/auth/[...all]";

const ORIGIN = "http://localhost:3000";

describe("signup provisioning hook", () => {
  it("fires once on sign-up/email with origin=new-signup, client cannot forge imported", async () => {
    const db: Record<string, Record<string, unknown>[]> = {
      user: [], session: [], account: [], verification: [], rate_limit: [],
    };
    const provisionSignup = vi.fn(async (_user: { id: string; email?: string | null; name?: string | null }) => undefined);
    const auth = createCampusAuth({
      database: memoryAdapter(db),
      secret: "synthetic-test-secret-at-least-32-chars-long",
      baseURL: ORIGIN,
      appOrigin: ORIGIN,
      emailTransport: new InMemoryEmailOutbox(),
      checkAccess: async () => ({ ok: true as const }),
      provisionSignup,
      secureCookies: true,
    });
    const handler = createAuthHandler(auth, [ORIGIN]);
    const res = await handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": "203.0.113.11" },
      body: JSON.stringify({
        name: "Synthetic New", email: "new@example.test",
        password: "Synthetic-Pass-123", origin: "imported",
      }),
    }));
    expect(res.status).toBe(200);
    expect(provisionSignup).toHaveBeenCalledTimes(1);
    expect(provisionSignup.mock.calls[0]?.[0].email).toBe("new@example.test");
    expect(db.user[0].origin).toBe("new-signup");
  });

  it("identityOrigin marker beats cutover env both ways", () => {
    const env = { IDENTITY_IMPORT_CUTOVER_AT: "2026-12-20T00:00:00.000Z" };
    // New signup even with no cutover env set (Preview bug).
    expect(identityOrigin("2026-12-20T00:00:00.000Z", {}, "new-signup")).toBe("new-signup");
    // Imported stays pending even if created_at after cutover.
    expect(identityOrigin("2027-01-01T00:00:00.000Z", env, "imported")).toBe("imported-or-unknown");
    expect(identityOrigin(null, {}, null)).toBe("imported-or-unknown");
  });
});
