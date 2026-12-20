// Stage 1.1 CSP fix: previous implementation injected an inline module
// script loading threejs-components from a CDN (script-src violation,
// third-party code on the login page). Replaced with a static token
// surface; visual redesign of auth is Stage 2 with Karn approval.
interface LiquidEffectProps {
  imageUrl?: string;
  metalness?: number;
  roughness?: number;
  displacementScale?: number;
  className?: string;
}

export function LiquidEffectAnimation({ className = "" }: LiquidEffectProps) {
  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden ${className}`}
      style={{ zIndex: 0, background: "var(--cd-surface-muted)" }}
    />
  );
}
