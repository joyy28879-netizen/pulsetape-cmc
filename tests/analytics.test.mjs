import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRadarAnalytics,
  classifyRegime,
  computeRotationAndBreadth,
  detectAnomalies,
  filterAssets,
  meanAndStd,
  median,
  toCsv,
  zScore,
} from '../lib/analytics.mjs';
import { buildDemoPayload } from '../lib/demo-data.mjs';
import { CmcClient } from '../lib/cmc.mjs';
import { createAppServer } from '../server.js';

test('math helpers: median, meanAndStd, zScore handle normal and edge cases', () => {
  assert.equal(median([10, 2, 8]), 8);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), 0);

  const stats = meanAndStd([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(stats.mean, 5);
  assert.equal(stats.std, 2);
  assert.equal(zScore(7, stats.mean, stats.std), 1);
  assert.equal(zScore(5, 5, 0), 0);
});

test('analytics computes liquidity velocity, sector ratios, z-scores, and all 4 regimes on demo universe', () => {
  const snapshot = buildDemoPayload({ limit: 50, convert: 'USD', replayTick: 0 });
  const radar = buildRadarAnalytics(snapshot);

  assert.equal(radar.assets.length, 50);
  assert.equal(radar.meta.source, 'demo');

  const btc = radar.assets.find((a) => a.symbol === 'BTC');
  assert.ok(btc);
  const expectedBtcVel = btc.volume24h / btc.marketCap;
  assert.ok(Math.abs(btc.liquidityVelocity - expectedBtcVel) < 1e-4);
  assert.ok(Math.abs(btc.liquidityVelocityPct - expectedBtcVel * 100) < 0.02);

  // Verify z-score divergence formula z24h - z7d
  const sui = radar.assets.find((a) => a.symbol === 'SUI');
  assert.ok(sui);
  assert.ok(Math.abs(sui.momentumDivergence - (sui.z24h - sui.z7d)) < 0.005);
  assert.equal(sui.regime, 'Breakout');

  // Verify all 4 regimes are represented across the realistic universe
  const regimesFound = new Set(radar.assets.filter((a) => !a.isStablecoin).map((a) => a.regime));
  assert.ok(regimesFound.has('Breakout'), 'Expected Breakout assets');
  assert.ok(regimesFound.has('Distribution'), 'Expected Distribution assets');
  assert.ok(regimesFound.has('Mean-Reversion'), 'Expected Mean-Reversion assets');
  assert.ok(regimesFound.has('Accumulation'), 'Expected Accumulation assets');
});

test('classifyRegime accurately separates Breakout, Distribution, Mean-Reversion, and Accumulation', () => {
  const breakout = classifyRegime({
    isStablecoin: false,
    pct1h: 1.8,
    pct24h: 11.2,
    pct7d: 18.0,
    z1h: 1.4,
    z24h: 1.8,
    z7d: 1.3,
    momentumDivergence: 0.5,
    velocityVsSectorMedian: 2.1,
    volumeChange24h: 85,
    outperformsBtc7d: true,
  });
  assert.equal(breakout.regime, 'Breakout');

  const distribution = classifyRegime({
    isStablecoin: false,
    pct1h: -1.2,
    pct24h: -4.5,
    pct7d: 19.5,
    z1h: -1.1,
    z24h: -1.2,
    z7d: 1.5,
    momentumDivergence: -2.7,
    velocityVsSectorMedian: 1.6,
    volumeChange24h: 45,
    outperformsBtc7d: true,
  });
  assert.equal(distribution.regime, 'Distribution');

  const meanRev = classifyRegime({
    isStablecoin: false,
    pct1h: 0.55,
    pct24h: -5.4,
    pct7d: -8.2,
    z1h: 0.4,
    z24h: -1.4,
    z7d: -1.3,
    momentumDivergence: -0.1,
    velocityVsSectorMedian: 0.85,
    volumeChange24h: -10,
    outperformsBtc7d: false,
  });
  assert.equal(meanRev.regime, 'Mean-Reversion');

  const accum = classifyRegime({
    isStablecoin: false,
    pct1h: 0.12,
    pct24h: 0.8,
    pct7d: 3.1,
    z1h: 0.05,
    z24h: -0.1,
    z7d: -0.2,
    momentumDivergence: 0.1,
    velocityVsSectorMedian: 0.95,
    volumeChange24h: 4,
    outperformsBtc7d: false,
  });
  assert.equal(accum.regime, 'Accumulation');
});

test('BTC/ETH dominance rotation and Altseason Breadth Index exclude BTC and stablecoins', () => {
  const syntheticAssets = [
    { symbol: 'BTC', isStablecoin: false, pct24h: 1.0, pct7d: 5.0, marketCapDominance: 55 },
    { symbol: 'ETH', isStablecoin: false, pct24h: 2.5, pct7d: 8.0, marketCapDominance: 14 },
    { symbol: 'USDT', isStablecoin: true, pct24h: 0.0, pct7d: 0.0, marketCapDominance: 4 },
    { symbol: 'SOL', isStablecoin: false, pct24h: 6.0, pct7d: 12.0, marketCapDominance: 3 },
    { symbol: 'LINK', isStablecoin: false, pct24h: 4.0, pct7d: 9.0, marketCapDominance: 1 },
    { symbol: 'ATOM', isStablecoin: false, pct24h: -2.0, pct7d: 1.0, marketCapDominance: 0.5 },
  ];
  const globalMetrics = {
    btc_dominance: 55.0,
    eth_dominance: 14.0,
    btc_dominance_24h_percentage_change: -0.6,
    eth_dominance_24h_percentage_change: 0.3,
    quote: { USD: { total_market_cap: 3e12, total_volume_24h: 1.5e11 } },
  };

  const rot = computeRotationAndBreadth(syntheticAssets, globalMetrics, 'USD');
  // Eligible alts = ETH, SOL, LINK, ATOM (4 total; USDT & BTC excluded). 3 beat BTC's 5% => 75%
  assert.equal(rot.eligibleCount, 4);
  assert.equal(rot.outperformingCount, 3);
  assert.equal(rot.altseasonBreadthIndex, 75);
  assert.equal(rot.breadthBand, 'Altseason');
  assert.equal(rot.rotationPhase, 'Broad Altseason');
  assert.equal(rot.othersDominance, 31);
  assert.equal(rot.ethBtc7dSpread, 3);
});

test('Anomaly Alert Engine flags volume spikes > 2.5x sector median, BTC decoupling, and extreme divergence', () => {
  const alerts = detectAnomalies(
    [
      {
        symbol: 'SURGE',
        name: 'SurgeCoin',
        sector: 'Layer 1',
        isStablecoin: false,
        regime: 'Breakout',
        liquidityVelocityPct: 28.5,
        velocityVsSectorMedian: 3.4,
        volumeChange24h: 155,
        pct24h: 14.2,
        z24h: 2.2,
        z7d: 0.4,
        momentumDivergence: 1.8,
      },
      {
        symbol: 'DROP',
        name: 'DropCoin',
        sector: 'Memecoin',
        isStablecoin: false,
        regime: 'Distribution',
        liquidityVelocityPct: 12.0,
        velocityVsSectorMedian: 1.1,
        volumeChange24h: 20,
        pct24h: -6.5,
        z24h: -1.6,
        z7d: 1.1,
        momentumDivergence: -2.7,
      },
      {
        symbol: 'USDT',
        name: 'Tether',
        sector: 'Stablecoin',
        isStablecoin: true,
        regime: 'Accumulation',
        liquidityVelocityPct: 70,
        velocityVsSectorMedian: 4.0,
        volumeChange24h: 200,
        pct24h: 0,
        z24h: 0,
        z7d: 0,
        momentumDivergence: 0,
      },
    ],
    1.5, // BTC 24h return
    '2026-12-02T00:00:00.000Z'
  );

  const typesBySym = new Map();
  for (const a of alerts) {
    if (!typesBySym.has(a.symbol)) typesBySym.set(a.symbol, new Set());
    typesBySym.get(a.symbol).add(a.type);
  }

  assert.ok(typesBySym.get('SURGE')?.has('VOLUME_SPIKE'));
  assert.ok(typesBySym.get('SURGE')?.has('BTC_DECOUPLING'));
  assert.ok(typesBySym.get('SURGE')?.has('MOMENTUM_DIVERGENCE'));
  assert.ok(typesBySym.get('DROP')?.has('BTC_DECOUPLING'));
  assert.ok(typesBySym.get('DROP')?.has('MOMENTUM_DIVERGENCE'));
  assert.equal(typesBySym.has('USDT'), false, 'Stablecoins must not trigger anomaly alerts');
});

test('CmcClient TTL caching, expiration, forceRefresh, and live CMC REST header injection', async () => {
  let fakeNow = 1_700_000_000_000;
  const calledUrls = [];
  const calledKeys = [];

  const mockDemo = buildDemoPayload({ limit: 15, convert: 'USD', replayTick: 0 });
  const mockFetch = async (url, init) => {
    calledUrls.push(url);
    calledKeys.push(init?.headers?.['X-CMC_PRO_API_KEY']);
    if (url.includes('/v1/cryptocurrency/listings/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: { error_code: 0, credit_count: 1, timestamp: new Date(fakeNow).toISOString() },
          data: mockDemo.listings,
        }),
      };
    }
    if (url.includes('/v1/global-metrics/quotes/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: { error_code: 0, credit_count: 1, timestamp: new Date(fakeNow).toISOString() },
          data: mockDemo.globalMetrics,
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = new CmcClient({
    apiKey: 'test-cmc-secret-key',
    ttlMs: 30_000,
    fetchImpl: mockFetch,
    nowImpl: () => fakeNow,
  });

  // 1st call -> cache miss (2 upstream CMC endpoints hit)
  const first = await client.getMarketSnapshot({ limit: 15 });
  assert.equal(first.source, 'live');
  assert.equal(first.cache.hit, false);
  assert.equal(first.cmcCreditCount, 2);
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls.some((u) => u.includes('/v1/cryptocurrency/listings/latest')));
  assert.ok(calledUrls.some((u) => u.includes('/v1/global-metrics/quotes/latest')));
  assert.deepEqual(calledKeys, ['test-cmc-secret-key', 'test-cmc-secret-key']);

  // 2nd call within TTL -> cache hit (0 additional upstream calls)
  fakeNow += 10_000;
  const second = await client.getMarketSnapshot({ limit: 15 });
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageMs, 10_000);
  assert.equal(calledUrls.length, 2);

  // 3rd call after TTL expires -> fresh fetch
  fakeNow += 25_000;
  const third = await client.getMarketSnapshot({ limit: 15 });
  assert.equal(third.cache.hit, false);
  assert.equal(calledUrls.length, 4);

  // testApiKey verifies key live without throwing
  const keyCheck = await client.testApiKey('ephemeral-probe-key');
  assert.equal(keyCheck.valid, true);
  assert.equal(keyCheck.creditsUsed, 2);
  assert.ok(keyCheck.sampleSymbols.includes('BTC'));
});

test('filterAssets and toCsv produce valid filtered subsets and RFC-4180 CSV', () => {
  const radar = buildRadarAnalytics(buildDemoPayload({ limit: 25, replayTick: 0 }));
  const breakouts = filterAssets(radar.assets, { regime: 'Breakout', excludeStablecoins: true });
  assert.ok(breakouts.length > 0);
  assert.ok(breakouts.every((a) => a.regime === 'Breakout' && !a.isStablecoin));

  const csv = toCsv(breakouts);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, breakouts.length + 1);
  assert.ok(lines[0].startsWith('rank,symbol,name,sector,price_usd,'));
});

test('HTTP server endpoints: /api/health, /api/radar, /api/alerts, /api/export.csv, /api/export.json, /api/test-key, and static UI', async () => {
  const cmcClient = new CmcClient({ apiKey: '', ttlMs: 60_000 });
  const server = createAppServer({ cmcClient });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /api/health
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.mode, 'demo');

    // 2. /api/radar
    const radarRes = await fetch(`${base}/api/radar?limit=50`);
    assert.equal(radarRes.status, 200);
    const radar = await radarRes.json();
    assert.equal(radar.assets.length, 50);
    assert.ok(typeof radar.rotation.altseasonBreadthIndex === 'number');
    assert.ok(Array.isArray(radar.alerts) && radar.alerts.length > 0);

    // 3. /api/radar with regime filter
    const filteredRes = await fetch(`${base}/api/radar?regime=Breakout&excludeStablecoins=1`);
    assert.equal(filteredRes.status, 200);
    const filtered = await filteredRes.json();
    assert.ok(filtered.assets.length > 0);
    assert.ok(filtered.assets.every((a) => a.regime === 'Breakout' && !a.isStablecoin));

    // 4. /api/alerts
    const alertsRes = await fetch(`${base}/api/alerts?severity=HIGH`);
    assert.equal(alertsRes.status, 200);
    const alertsPayload = await alertsRes.json();
    assert.ok(alertsPayload.alerts.length > 0);
    assert.ok(alertsPayload.alerts.every((a) => a.severity === 'HIGH'));

    // 5. /api/export.csv
    const csvRes = await fetch(`${base}/api/export.csv?excludeStablecoins=1`);
    assert.equal(csvRes.status, 200);
    assert.ok((csvRes.headers.get('content-type') || '').includes('text/csv'));
    const csvBody = await csvRes.text();
    assert.ok(csvBody.includes('liquidity_velocity_pct'));
    assert.ok(csvBody.includes('BTC'));
    assert.equal(csvBody.includes(',USDT,'), false);

    // 6. /api/export.json
    const jsonRes = await fetch(`${base}/api/export.json?limit=20`);
    assert.equal(jsonRes.status, 200);
    const jsonBody = await jsonRes.json();
    assert.equal(jsonBody.assets.length, 20);

    // 7. /api/test-key with empty body returns 400 cleanly
    const badKeyRes = await fetch(`${base}/api/test-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: '' }),
    });
    assert.equal(badKeyRes.status, 400);
    const badKeyBody = await badKeyRes.json();
    assert.equal(badKeyBody.valid, false);
    assert.equal(badKeyBody.persisted, false);

    // 8. Static frontend HTML
    const uiRes = await fetch(`${base}/`);
    assert.equal(uiRes.status, 200);
    const html = await uiRes.text();
    assert.ok(html.includes('PulseTape'));
    assert.ok(html.includes('scatterSvg'));

    // 9. Unknown API route returns 404
    const notFoundRes = await fetch(`${base}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
