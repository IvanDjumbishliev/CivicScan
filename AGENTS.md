# CivicScan development

- Hardware owns `firmware/esp32-cam/` and `docs/HARDWARE.md`. Use `feat/hardware`.
- Software owns user-facing `app/` routes, `components/`, and `lib/impact/`. Use `feat/frontend`.
- Integration owns `app/api/`, remaining `lib/` modules, and `scripts/`. Use `feat/integration`.

Coordinate contract changes among all three developers before altering `lib/contracts`. Update API examples, simulator, and firmware together. Keep strict TypeScript and validate untrusted input. UTC ISO timestamps end in Z, physical units appear in field names, and unavailable readings are null. Preserve demo/live isolation and use the ingestion API for simulated data. Use local configuration for secrets. Run npm run lint, npm run typecheck, npm test, and npm run build before merging. Do NOT auto commit anything.
