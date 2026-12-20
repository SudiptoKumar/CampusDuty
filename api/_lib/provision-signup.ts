// New-signup provisioning (signup hook). A user row created through
// the Better Auth sign-up endpoint is a proven new signup: create the
// public profile + default student role immediately and idempotently
// via cd_private.provision_user (ON CONFLICT DO NOTHING both rows),
// so retries/replays never duplicate. Imported identities are
// inserted directly by identity-import (origin='imported') and never
// pass through this hook, so migrated role-less users stay
// role_pending until an owner/admin grant (G16).
import { Pool } from "pg";

export interface SignupProvisionUser {
  id: string;
  email?: string | null;
  name?: string | null;
}

export type SignupProvisioner = (user: SignupProvisionUser) => Promise<void>;

let cachedPool: Pool | null = null;

/** Provisioner against the app database (DATABASE_URL, cd_runtime). */
export function pgSignupProvisioner(
  env: Record<string, string | undefined> = process.env,
): SignupProvisioner {
  return async (user) => {
    const url = env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL not configured for signup provisioning");
    cachedPool ??= new Pool({ connectionString: url, max: 2 });
    const client = await cachedPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.user_id', $1, true)", [user.id]);
      await client.query(
        "SELECT cd_private.provision_user($1, true, $2)",
        [user.name?.trim() || "Student", user.email ?? null],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
}
