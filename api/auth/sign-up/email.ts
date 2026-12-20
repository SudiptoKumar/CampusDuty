// Explicit multi-segment route: Vercel filesystem [...all] only
// matched one segment live (sign-out/get-session worked,
// sign-up/email 404). Re-export the shared Better Auth handler;
// req.url keeps the original path for Better Auth basePath routing.
export { config, default } from "../[...all].js";
