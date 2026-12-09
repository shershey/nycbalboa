// Server secrets: Cloudflare bindings in production, .dev.vars during `npm run dev`.
export function getEnv(locals) {
  return locals?.runtime?.env ?? {};
}
