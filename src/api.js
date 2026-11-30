/**
 * Standalone Data Loader for Ore & Orbit Game Data & Live Market Prices.
 *
 * - Attempts live fetch via local Vite proxy (`/oo-api/*`) or direct public CORS API (`https://oreandorbit.com/api/*`).
 * - Gracefully falls back to bundled `/snapshots/game-data.json` and `/snapshots/market.json` so the app works offline or on static hosts (GitHub Pages, Netlify, Cloudflare Pages).
 */

async function fetchJsonWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('json')) {
      throw new Error(`Expected JSON from ${url}, got ${contentType}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadSnapshotData() {
  const base = import.meta.env?.BASE_URL || '/';
  const [gameData, marketPayload] = await Promise.all([
    fetchJsonWithTimeout(`${base}snapshots/game-data.json`, 8000),
    fetchJsonWithTimeout(`${base}snapshots/market.json`, 8000),
  ]);
  return {
    gameData,
    market: marketPayload?.data ?? marketPayload ?? {},
    marketMeta: marketPayload?.meta ?? null,
    source: 'snapshot',
    loadedAt: new Date().toISOString(),
  };
}

export async function loadLiveData() {
  const endpoints = [
    {
      gd: '/oo-api/game-data?rules=1',
      mkt: '/oo-api/v1/market',
    },
    {
      gd: 'https://oreandorbit.com/api/game-data?rules=1',
      mkt: 'https://oreandorbit.com/api/v1/market',
    },
  ];

  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const [gdRaw, mktRaw] = await Promise.all([
        fetchJsonWithTimeout(ep.gd, 6000),
        fetchJsonWithTimeout(ep.mkt, 6000),
      ]);
      const gameData = gdRaw?.materials ? gdRaw : gdRaw?.data;
      if (!gameData?.materials || !gameData?.recipes) {
        throw new Error('Malformed game-data payload');
      }
      return {
        gameData,
        market: mktRaw?.data ?? mktRaw ?? {},
        marketMeta: mktRaw?.meta ?? null,
        source: 'live',
        loadedAt: new Date().toISOString(),
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Unable to reach live Ore & Orbit API');
}

export async function loadInitialData({ preferLive = true } = {}) {
  if (preferLive) {
    try {
      return await loadLiveData();
    } catch {
      return await loadSnapshotData();
    }
  }
  return await loadSnapshotData();
}
