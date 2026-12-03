export const hostedRuntime = () => Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
export const localFixtures = () => !hostedRuntime() && process.env.PIXIE_EVENT_FIXTURES === "1";
export const previewFixtures = () => process.env.VERCEL === "1" &&
  process.env.VERCEL_ENV === "preview" && process.env.PIXIE_EVENT_PREVIEW_FIXTURES === "1";
export const fixtureMode = () => localFixtures() || previewFixtures();

export function eventSupportEnabled() {
  if (process.env.PIXIE_EVENT_ENABLED !== "1") return false;
  if (process.env.VERCEL_ENV === "preview" || process.env.PIXIE_EVENT_PREVIEW_FIXTURES === "1") return previewFixtures();
  return true;
}
