# Stage 1.9 local corrections G14-G17

Date: 2026-12-20. Local only, no push/deploy/cloud/real data.

- G14: live policies 128 (121 public + 7 storage), zero drift; 110 was
  TO-public subset, 18 TO-authenticated failed earlier restore.
  Destination 160 = 125 cd_app + 35 owner, all permissive, owner
  policies role-scoped, runtime broadening 0 proven.
- G15: 1,120 decisions, 1,241 outcomes, 1,241 pass / 0 fail / 0 skip;
  live checks 41/41.
- G16: distinct role holders 15, multiple-role 4, role-less 6,
  profile-less 2 (both also role-less), complete 15. Auto-student
  removed, role-less default deny 403 role_pending.
- G17: tables/columns/enums identical; FK 28=18+10 auth; indexes
  76 to 111 dispositioned; triggers 18=15+3; functions 42 vs 22.
- Better Auth cd_auth live local 51/51 twice; AUTH_MODE default
  better-auth, legacy explicit only.
- Verification: typecheck 0, tests 72/72, build precache 168,
  design contrast pass, OSV 909 scanned 0 vulnerable.
- ZIP CampusDuty-stage-1-9-local.zip 5.9 MB 702 files exclusions 0
  SHA-256 in delivery report

NOT VERIFIED: Neon/Preview apply, Brevo, storage transfer, real
import, A-B browser, pooled concurrency, RPC parity.
