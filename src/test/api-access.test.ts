import { describe, expect, it } from "vitest";
import {
  decideAccess,
  dependencyMissingDecision,
  isDependencyMissing,
  isRolePendingError,
  provisionProfile,
  provisioningEligibility,
  rolePendingDecision,
} from "../../api/_lib/access";

describe("blocked enforcement (G06)", () => {
  it("allows clean user, denies blocked, maintenance is honest 503", () => {
    expect(decideAccess({ profileBlocked: false, activeBlock: false, maintenanceMode: false })).toEqual({ ok: true });
    expect(decideAccess({ profileBlocked: true, activeBlock: false, maintenanceMode: false }))
      .toEqual({ ok: false, status: 403, error: "blocked" });
    expect(decideAccess({ profileBlocked: false, activeBlock: true, maintenanceMode: false }))
      .toEqual({ ok: false, status: 403, error: "blocked" });
    expect(decideAccess({ profileBlocked: false, activeBlock: false, maintenanceMode: true }))
      .toEqual({ ok: false, status: 503, error: "maintenance" });
  });
  it("missing dependency never fails open", () => {
    expect(isDependencyMissing({ code: "42P01" })).toBe(true);
    expect(isDependencyMissing({ code: "42703" })).toBe(true);
    expect(isDependencyMissing({ code: "23505" })).toBe(false);
    expect(isDependencyMissing(new Error("boom"))).toBe(false);
    expect(dependencyMissingDecision()).toEqual({ ok: false, status: 503, error: "dependency_missing" });
  });
});

describe("idempotent provisioning preserves UUID (G06)", () => {
  it("second and concurrent calls return the first-minted row", async () => {
    const store = new Map<string, { id: string; userId: string }>();
    let minted = 0;
    const executor = {
      insertIfAbsent: async (userId: string) => {
        // ON CONFLICT (user_id) DO NOTHING semantics
        if (!store.has(userId)) store.set(userId, { id: `uuid-${++minted}`, userId });
      },
      selectByUserId: async (userId: string) => store.get(userId) ?? null,
    };
    const user = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "a@example.test" };
    const first = await provisionProfile(executor, user);
    const [second, third] = await Promise.all([
      provisionProfile(executor, user),
      provisionProfile(executor, user),
    ]);
    expect(first?.id).toBe("uuid-1");
    expect(second?.id).toBe("uuid-1");
    expect(third?.id).toBe("uuid-1");
    expect(minted).toBe(1);
    const other = await provisionProfile(executor, { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: null });
    expect(other?.id).toBe("uuid-2");
  });
});

import { AccessAbort, runAccessGate } from "../../api/_lib/access";

describe("gate ordering: rejected requests never commit provisioning (Stage 1.3)", () => {
  it("blocked/maintenance read first: provision is never called", async () => {
    for (const facts of [
      { activeBlock: true, maintenanceMode: false },
      { activeBlock: false, maintenanceMode: true },
    ]) {
      let provisioned = 0;
      const result = await runAccessGate({
        readExternalFacts: async () => facts,
        provision: async () => { provisioned++; return { id: "x" }; },
        profileBlocked: () => false,
      });
      expect(result.ok).toBe(false);
      expect(provisioned).toBe(0);
    }
  });
  it("profile-flag block throws AccessAbort so the transaction rolls back", async () => {
    await expect(runAccessGate({
      readExternalFacts: async () => ({ activeBlock: false, maintenanceMode: false }),
      provision: async () => ({ id: "x", banned: true }),
      profileBlocked: (row) => row.banned,
    })).rejects.toBeInstanceOf(AccessAbort);
  });
  it("missing profile row aborts (dependency), clean user passes with profile", async () => {
    await expect(runAccessGate({
      readExternalFacts: async () => ({ activeBlock: false, maintenanceMode: false }),
      provision: async () => null,
      profileBlocked: () => false,
    })).rejects.toBeInstanceOf(AccessAbort);
    const ok = await runAccessGate({
      readExternalFacts: async () => ({ activeBlock: false, maintenanceMode: false }),
      provision: async () => ({ id: "p1" }),
      profileBlocked: () => false,
    });
    expect(ok).toEqual({ ok: true, profile: { id: "p1" } });
  });
});

describe("provisioning eligibility: default deny role-less (G16)", () => {
  it("imported role-less profile-less is never provisioned or auto-student", () => {
    expect(provisioningEligibility({
      hasProfile: false, roleCount: 0, origin: "imported-or-unknown", verified: true,
    })).toEqual({ eligible: false, grantDefaultStudent: false, reason: "role_pending" });
    expect(rolePendingDecision()).toEqual({ ok: false, status: 403, error: "role_pending" });
  });
  it("verified role holder provisions without a grant; new signup grants student", () => {
    expect(provisioningEligibility({
      hasProfile: false, roleCount: 1, origin: "imported-or-unknown", verified: true,
    })).toEqual({ eligible: true, grantDefaultStudent: false, reason: "has_role" });
    expect(provisioningEligibility({
      hasProfile: false, roleCount: 0, origin: "new-signup", verified: true,
    })).toEqual({ eligible: true, grantDefaultStudent: true, reason: "new_signup" });
  });
  it("unverified never provisions; existing profile returned without grant", () => {
    expect(provisioningEligibility({
      hasProfile: false, roleCount: 1, origin: "new-signup", verified: false,
    }).eligible).toBe(false);
    expect(provisioningEligibility({
      hasProfile: true, roleCount: 0, origin: "imported-or-unknown", verified: true,
    })).toEqual({ eligible: true, grantDefaultStudent: false, reason: "existing_profile" });
  });
  it("role_pending SQL error is recognized through a wrapped cause", () => {
    expect(isRolePendingError({ code: "42501", message: "role_pending: x" })).toBe(true);
    expect(isRolePendingError(Object.assign(new Error("wrap"), {
      cause: { code: "42501", message: "role_pending: x" },
    }))).toBe(true);
    expect(isRolePendingError({ code: "23505", message: "duplicate" })).toBe(false);
  });
});
