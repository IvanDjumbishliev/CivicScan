export function publicDemoEnabled() {
  // A Railway service always uses the restricted mode, even if its config flag goes missing.
  return process.env.CIVICSCAN_PUBLIC_DEMO === "true" || Boolean(process.env.RAILWAY_ENVIRONMENT_ID);
}
