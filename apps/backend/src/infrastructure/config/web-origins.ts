/**
 * The origins whose form posts the API accepts (CSRF, research.md R2).
 * In development, `localhost` and `127.0.0.1` are the same machine, and the
 * Vite server answers on both: trust the twin of WEB_ORIGIN too. Production
 * trusts WEB_ORIGIN alone.
 */
export function webOrigins(webOrigin: string, nodeEnv: string | undefined): string[] {
  const origin = new URL(webOrigin).origin;
  if (nodeEnv === 'production') return [origin];
  const url = new URL(origin);
  const twin =
    url.hostname === 'localhost' ? '127.0.0.1' : url.hostname === '127.0.0.1' ? 'localhost' : null;
  if (!twin) return [origin];
  url.hostname = twin;
  return [origin, url.origin];
}
