import crypto from 'node:crypto';
import { buildDemoPayload } from './demo-data.mjs';

const DEFAULT_BASE_URL = 'https://pro-api.coinmarketcap.com';
const DEFAULT_TTL_MS = 60_000;
const DEFAULT_LIMIT = 50;
const DEFAULT_CONVERT = 'USD';

function hashKey(apiKey) {
  if (!apiKey) return 'demo';
  return crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
}

/**
 * CoinMarketCap v1/v2 REST Client with in-memory TTL caching, inflight coalescing,
 * and automatic Demo/Replay fallback when CMC_PRO_API_KEY is unset.
 */
export class CmcClient {
  constructor({
    apiKey = process.env.CMC_PRO_API_KEY || '',
    baseUrl = DEFAULT_BASE_URL,
    ttlMs = Number(process.env.CMC_CACHE_TTL_MS || DEFAULT_TTL_MS),
    fetchImpl = globalThis.fetch,
    nowImpl = () => Date.now(),
  } = {}) {
    this.defaultApiKey = (apiKey || '').trim();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.ttlMs = Number.isFinite(ttlMs) && ttlMs >= 0 ? ttlMs : DEFAULT_TTL_MS;
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;

    /** @type {Map<string, { value: any, fetchedAtMs: number, expiresAtMs: number }>} */
    this.cache = new Map();
    /** @type {Map<string, Promise<any>>} */
    this.inflight = new Map();

    this.stats = {
      hits: 0,
      misses: 0,
      liveRequests: 0,
      demoRequests: 0,
      lastError: null,
    };
    this.replayTick = 0;
  }

  getMode(overrideKey) {
    const effectiveKey = (overrideKey ?? this.defaultApiKey ?? '').trim();
    return effectiveKey ? 'live' : 'demo';
  }

  getCacheStats() {
    return {
      ...this.stats,
      entries: this.cache.size,
      ttlMs: this.ttlMs,
    };
  }

  clearCache() {
    this.cache.clear();
  }

  async _cmcGet(path, params, apiKey) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }

    const res = await this.fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        'X-CMC_PRO_API_KEY': apiKey,
        Accept: 'application/json',
        'Accept-Encoding': 'deflate, gzip',
      },
    });

    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    if (!res.ok) {
      const apiMsg = body?.status?.error_message || res.statusText || `HTTP ${res.status}`;
      const err = new Error(`CoinMarketCap API error (${res.status}): ${apiMsg}`);
      err.statusCode = res.status;
      err.cmcErrorCode = body?.status?.error_code ?? null;
      throw err;
    }

    if (body?.status?.error_code && body.status.error_code !== 0) {
      const err = new Error(
        `CoinMarketCap API returned error ${body.status.error_code}: ${body.status.error_message || 'Unknown error'}`
      );
      err.statusCode = 502;
      err.cmcErrorCode = body.status.error_code;
      throw err;
    }

    return body;
  }

  /**
   * Fetch listings + global metrics with TTL caching and inflight deduplication.
   * Note: `apiKey` override is used strictly in-memory for the request and never persisted or logged.
   */
  async getMarketSnapshot({
    apiKey,
    limit = DEFAULT_LIMIT,
    convert = DEFAULT_CONVERT,
    forceRefresh = false,
  } = {}) {
    const effectiveKey = (apiKey !== undefined ? apiKey : this.defaultApiKey).trim();
    const safeLimit = Math.max(10, Math.min(200, Number(limit) || DEFAULT_LIMIT));
    const safeConvert = String(convert || DEFAULT_CONVERT).toUpperCase();
    const mode = effectiveKey ? 'live' : 'demo';

    const cacheKey = `${mode}:${hashKey(effectiveKey)}:${safeLimit}:${safeConvert}`;
    const now = this.nowImpl();

    if (!forceRefresh) {
      const cached = this.cache.get(cacheKey);
      if (cached && now < cached.expiresAtMs) {
        this.stats.hits += 1;
        return {
          ...cached.value,
          cache: {
            hit: true,
            ageMs: Math.max(0, now - cached.fetchedAtMs),
            ttlMs: this.ttlMs,
            expiresInMs: Math.max(0, cached.expiresAtMs - now),
          },
        };
      }
    }

    if (this.inflight.has(cacheKey)) {
      return this.inflight.get(cacheKey);
    }

    this.stats.misses += 1;

    const loader = (async () => {
      let payload;
      if (mode === 'live') {
        this.stats.liveRequests += 1;
        const [listingsResp, globalResp] = await Promise.all([
          this._cmcGet(
            '/v1/cryptocurrency/listings/latest',
            {
              start: 1,
              limit: safeLimit,
              convert: safeConvert,
              sort: 'market_cap',
            },
            effectiveKey
          ),
          this._cmcGet(
            '/v1/global-metrics/quotes/latest',
            { convert: safeConvert },
            effectiveKey
          ),
        ]);

        payload = {
          listings: Array.isArray(listingsResp?.data) ? listingsResp.data : [],
          globalMetrics: globalResp?.data || {},
          convert: safeConvert,
          source: 'live',
          fetchedAt: new Date(this.nowImpl()).toISOString(),
          cmcCreditCount:
            (listingsResp?.status?.credit_count || 0) +
            (globalResp?.status?.credit_count || 0),
        };
      } else {
        this.stats.demoRequests += 1;
        const tick = forceRefresh ? ++this.replayTick : this.replayTick;
        payload = {
          ...buildDemoPayload({
            limit: safeLimit,
            convert: safeConvert,
            replayTick: tick,
          }),
          cmcCreditCount: 0,
        };
      }

      const fetchedAtMs = this.nowImpl();
      const expiresAtMs = fetchedAtMs + this.ttlMs;
      if (this.ttlMs > 0) {
        this.cache.set(cacheKey, { value: payload, fetchedAtMs, expiresAtMs });
      }
      this.stats.lastError = null;

      return {
        ...payload,
        cache: {
          hit: false,
          ageMs: 0,
          ttlMs: this.ttlMs,
          expiresInMs: this.ttlMs,
        },
      };
    })().catch((err) => {
      this.stats.lastError = err.message;
      throw err;
    }).finally(() => {
      this.inflight.delete(cacheKey);
    });

    this.inflight.set(cacheKey, loader);
    return loader;
  }

  /**
   * Validates a CoinMarketCap Pro API key live in-memory without caching or saving it.
   */
  async testApiKey(apiKey) {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed) {
      return {
        valid: false,
        error: 'API key is empty.',
      };
    }

    const startedAt = this.nowImpl();
    try {
      const [globalResp, listingsResp] = await Promise.all([
        this._cmcGet('/v1/global-metrics/quotes/latest', { convert: 'USD' }, trimmed),
        this._cmcGet(
          '/v1/cryptocurrency/listings/latest',
          { start: 1, limit: 5, convert: 'USD' },
          trimmed
        ),
      ]);

      const latencyMs = Math.max(0, this.nowImpl() - startedAt);
      const topSymbols = (listingsResp?.data || []).map((a) => a.symbol).slice(0, 5);

      return {
        valid: true,
        latencyMs,
        creditsUsed:
          (globalResp?.status?.credit_count || 0) + (listingsResp?.status?.credit_count || 0),
        activeCryptocurrencies: globalResp?.data?.active_cryptocurrencies ?? null,
        btcDominance: globalResp?.data?.btc_dominance ?? null,
        sampleSymbols: topSymbols,
        timestamp: globalResp?.status?.timestamp || new Date(this.nowImpl()).toISOString(),
      };
    } catch (err) {
      return {
        valid: false,
        latencyMs: Math.max(0, this.nowImpl() - startedAt),
        statusCode: err.statusCode || 500,
        cmcErrorCode: err.cmcErrorCode ?? null,
        error: err.message,
      };
    }
  }
}
