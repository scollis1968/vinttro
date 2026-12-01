// wp-content/plugins/vinttro2.0/src/utils/api.js
export function getApiUrl(endpoint = '') {
  const config =
    (typeof window !== 'undefined' && (window.vinttroConfig || window.vinttroDashboardConfig)) || {};

  const rawBase = config.apiBase || config.nodeApiUrl || '';
  if (!rawBase) {
    const msg =
      '[Vinttro API] Missing vinttroConfig.apiBase; check VINTTRO_API_BASE / VINTTRO_NODE_URL in wp-config.php.';
    console.error(msg);
    throw new Error(msg);
  }

  const normalizedBase = String(rawBase).replace(/\/+$/, '');
  const cleanBase = normalizedBase.endsWith('/api')
    ? normalizedBase
    : `${normalizedBase}/api`;
  const cleanEndpoint = String(endpoint || '').replace(/^\/+/, '');

  return cleanEndpoint ? `${cleanBase}/${cleanEndpoint}` : cleanBase;
}