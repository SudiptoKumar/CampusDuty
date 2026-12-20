# Evidence

Real-app screenshots only. No mock screens, no cropped desktop shots
presented as phone shots.

## Layout

- `baseline/` - Stage 0 screenshots of the app before standardisation.
- `stage-1/` - Stage 1 foundation evidence.
- `features/<feature>/` - one folder per feature from Stage 2 onward,
  each with `manifest.json` copied from `manifest.template.json`.

## Capture

```bash
npm run build
npx vite preview --port 4173
node scripts/design-audit/screenshots.mjs http://localhost:4173/login evidence/baseline
```

Viewports: 320, 360, 393 (primary phone), 768, 1280, 1536.
Per feature also capture: light + dark phone, loading, empty, error,
success, keyboard-focus and form-validation states where they exist.

## Gate

No screenshot approval from Karn = no feature push or deploy.
A local screenshot is not production verification, and a deployed
screenshot is not permission. Karn's real Android phone test is final.
