/**
 * PulseTape Quantitative Market-Structure Signal Engine
 *
 * Computes institutional liquidity & regime analytics directly from CoinMarketCap v1 payloads:
 *  1. Turnover-to-MarketCap Liquidity Velocity (`volume_24h / market_cap`) + sector-relative ratio
 *  2. Cross-sectional Z-scored Multi-Timeframe Momentum Divergence (`1h` vs `24h` vs `7d`)
 *  3. Four-Regime Market Classifier (`Breakout`, `Mean-Reversion`, `Distribution`, `Accumulation`)
 *  4. BTC/ETH Dominance Rotation & Altseason Breadth Index (% of Top-50 non-stablecoin alts beating BTC over 7d)
 *  5. Anomaly Alert Engine (volume spikes > 2.5x sector median, BTC decoupling movers, extreme divergence)
 */

const STABLECOIN_SYMBOLS = new Set([
  'USDT',
  'USDC',
  'DAI',
  'FDUSD',
  'TUSD',
  'USDE',
  'USDD',
  'PYUSD',
  'FRAX',
  'USDP',
  'BUSD',
  'GUSD',
  'LUSD',
  'EURC',
  'CRVUSD',
  'USDS',
  'RLUSD',
]);

const SECTOR_TAG_MAP = [
  { match: ['stablecoin', 'asset-backed-stablecoin', 'usd-stablecoin'], label: 'Stablecoin' },
  { match: ['memes', 'meme', 'dog-themed', 'solana-ecosystem-memes'], label: 'Memecoin' },
  { match: ['ai-big-data', 'generative-ai', 'depin', 'distributed-computing'], label: 'AI & DePIN' },
  { match: ['layer-2', 'scaling', 'zero-knowledge-proofs', 'rollups', 'optimism-ecosystem', 'arbitrum-ecosystem'], label: 'Layer 2' },
  { match: ['defi', 'decentralized-exchange-dex-token', 'lending-borrowing', 'yield-farming', 'derivatives', 'liquid-staking-derivatives'], label: 'DeFi' },
  { match: ['real-world-assets', 'rwa', 'tokenized-assets'], label: 'RWA' },
  { match: ['centralized-exchange', 'exchange', 'discount-token'], label: 'Exchange' },
  { match: ['payments', 'medium-of-exchange', 'store-of-value'], label: 'Payments' },
  { match: ['layer-1', 'smart-contracts', 'pos', 'pow'], label: 'Layer 1' },
];

export const REGIMES = ['Breakout', 'Accumulation', 'Mean-Reversion', 'Distribution'];

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round(v, decimals = 4) {
  const p = 10 ** decimals;
  return Math.round(toNum(v) * p) / p;
}

export function median(values) {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? (clean[mid - 1] + clean[mid]) / 2 : clean[mid];
}

export function meanAndStd(values) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return { mean: 0, std: 0 };
  const mean = clean.reduce((sum, x) => sum + x, 0) / clean.length;
  const variance =
    clean.reduce((sum, x) => sum + (x - mean) ** 2, 0) / Math.max(1, clean.length);
  return { mean, std: Math.sqrt(variance) };
}

export function zScore(value, mean, std) {
  if (!Number.isFinite(value) || !Number.isFinite(std) || std < 1e-9) return 0;
  return (value - mean) / std;
}

export function inferSector(asset) {
  const symbol = String(asset.symbol || '').toUpperCase();
  const tags = Array.isArray(asset.tags) ? asset.tags.map((t) => String(t).toLowerCase()) : [];

  if (STABLECOIN_SYMBOLS.has(symbol) || tags.includes('stablecoin')) {
    return 'Stablecoin';
  }

  for (const rule of SECTOR_TAG_MAP) {
    if (rule.match.some((m) => tags.includes(m))) {
      return rule.label;
    }
  }

  // Fallback symbol heuristics for CMC live responses when tags are sparse
  if (['BTC', 'ETH', 'SOL', 'ADA', 'AVAX', 'DOT', 'SUI', 'TON', 'TRX', 'APT', 'ATOM', 'HBAR', 'KAS'].includes(symbol)) {
    return 'Layer 1';
  }
  if (['ARB', 'OP', 'POL', 'MATIC', 'STX', 'IMX', 'TIA', 'MNT', 'STRK'].includes(symbol)) {
    return 'Layer 2';
  }
  if (['UNI', 'LINK', 'AAVE', 'INJ', 'JUP', 'ENA', 'LDO', 'EIGEN', 'PYTH', 'CRV', 'CAKE'].includes(symbol)) {
    return 'DeFi';
  }
  if (['TAO', 'FET', 'RENDER', 'RNDR', 'NEAR', 'FIL', 'GRT', 'AR', 'WLD'].includes(symbol)) {
    return 'AI & DePIN';
  }
  if (['DOGE', 'SHIB', 'PEPE', 'WIF', 'BONK', 'FLOKI', 'BRETT', 'POPCAT'].includes(symbol)) {
    return 'Memecoin';
  }
  if (['BNB', 'OKB', 'CRO', 'BGB', 'LEO', 'KCS'].includes(symbol)) {
    return 'Exchange';
  }
  if (['XRP', 'LTC', 'BCH', 'XLM', 'XMR'].includes(symbol)) {
    return 'Payments';
  }
  if (['ONDO', 'MKR', 'OM', 'XDC', 'PENDLE'].includes(symbol)) {
    return 'RWA';
  }

  return 'Other';
}

/**
 * Classifies a single asset into one of 4 institutional market regimes:
 *   - Breakout: Positive momentum confirmed by expanding liquidity / acceleration
 *   - Distribution: Elevated 7d run-up losing short-term momentum under active turnover
 *   - Mean-Reversion: Sharp drawdown showing short-term stabilization or deep oversold stretch
 *   - Accumulation: Base-building / compressed drift with steady or constructive sponsorship
 */
export function classifyRegime(metrics) {
  const {
    isStablecoin,
    pct1h,
    pct24h,
    pct7d,
    z1h,
    z24h,
    z7d,
    momentumDivergence,
    velocityVsSectorMedian,
    volumeChange24h,
    outperformsBtc7d,
  } = metrics;

  if (isStablecoin) {
    return {
      regime: 'Accumulation',
      regimeScore: 50,
      confidence: 0.5,
      rationale: 'Pegged stablecoin liquidity rail; excluded from directional alpha signals.',
    };
  }

  // 1. Distribution: extended 7d rally fading over 24h/1h with heavy turnover
  const isDistribution =
    (z7d >= 0.35 || pct7d >= 8) &&
    (momentumDivergence <= -0.5 || pct24h <= -1.5) &&
    (velocityVsSectorMedian >= 0.9 || volumeChange24h >= 10 || pct1h < -0.4);

  if (isDistribution) {
    const score = Math.min(
      98,
      Math.round(58 + Math.abs(momentumDivergence) * 14 + Math.max(0, velocityVsSectorMedian - 1) * 12)
    );
    return {
      regime: 'Distribution',
      regimeScore: score,
      confidence: round(Math.min(0.96, 0.62 + Math.abs(momentumDivergence) * 0.14), 2),
      rationale: `7d extension (${pct7d > 0 ? '+' : ''}${pct7d.toFixed(1)}%) fading on 24h (${pct24h.toFixed(1)}%) with ${velocityVsSectorMedian.toFixed(2)}x sector turnover.`,
    };
  }

  // 2. Breakout: strong positive 24h expansion backed by liquidity velocity or 1h acceleration
  const isBreakout =
    (z24h >= 0.45 || pct24h >= 5.0) &&
    pct24h > 0 &&
    (velocityVsSectorMedian >= 1.15 || volumeChange24h >= 20 || z1h >= 0.35);

  if (isBreakout) {
    const score = Math.min(
      99,
      Math.round(62 + Math.max(0, z24h) * 14 + Math.max(0, velocityVsSectorMedian - 1) * 10)
    );
    return {
      regime: 'Breakout',
      regimeScore: score,
      confidence: round(Math.min(0.98, 0.65 + Math.max(0, z24h) * 0.14), 2),
      rationale: `Expanding upside (+${pct24h.toFixed(1)}% 24h, z=${z24h.toFixed(2)}) confirmed by ${velocityVsSectorMedian.toFixed(2)}x sector liquidity velocity.`,
    };
  }

  // 3. Mean-Reversion: acute selloff stabilizing on 1h or deeply stretched across 24h/7d
  const isMeanReversion =
    ((z24h <= -0.55 || pct24h <= -3.2) && (z1h >= 0.05 || pct1h >= 0.2)) ||
    (z24h <= -1.0 && z7d <= -0.75);

  if (isMeanReversion) {
    const reboundStrength = Math.max(0, z1h - z24h);
    const score = Math.min(96, Math.round(55 + reboundStrength * 12 + Math.abs(z24h) * 8));
    return {
      regime: 'Mean-Reversion',
      regimeScore: score,
      confidence: round(Math.min(0.94, 0.6 + reboundStrength * 0.1), 2),
      rationale: `Oversold 24h stretch (${pct24h.toFixed(1)}%, z=${z24h.toFixed(2)}) with 1h stabilization (${pct1h > 0 ? '+' : ''}${pct1h.toFixed(2)}%).`,
    };
  }

  // 4. Accumulation: constructive base-building / range-bound rotation
  const baseBonus = (outperformsBtc7d ? 10 : 0) + (pct24h >= 0 ? 6 : 0) + (velocityVsSectorMedian >= 0.8 ? 5 : 0);
  const score = Math.max(35, Math.min(82, Math.round(48 + baseBonus + z7d * 4)));
  return {
    regime: 'Accumulation',
    regimeScore: score,
    confidence: round(Math.min(0.88, 0.56 + (outperformsBtc7d ? 0.12 : 0.04)), 2),
    rationale: `Contained dispersion (24h ${pct24h > 0 ? '+' : ''}${pct24h.toFixed(1)}%, 7d ${pct7d > 0 ? '+' : ''}${pct7d.toFixed(1)}%) in steady base-building structure.`,
  };
}

/**
 * Computes BTC/ETH dominance rotation and Altseason Breadth Index.
 */
export function computeRotationAndBreadth(assets, globalMetrics, convert = 'USD') {
  const btcAsset = assets.find((a) => a.symbol === 'BTC');
  const ethAsset = assets.find((a) => a.symbol === 'ETH');

  const btcDominance = round(
    toNum(globalMetrics?.btc_dominance, btcAsset?.marketCapDominance ?? 0),
    2
  );
  const ethDominance = round(
    toNum(globalMetrics?.eth_dominance, ethAsset?.marketCapDominance ?? 0),
    2
  );
  const othersDominance = round(Math.max(0, 100 - btcDominance - ethDominance), 2);

  const btcDom24hChange = round(toNum(globalMetrics?.btc_dominance_24h_percentage_change, 0), 2);
  const ethDom24hChange = round(toNum(globalMetrics?.eth_dominance_24h_percentage_change, 0), 2);

  const btc7dReturn = btcAsset ? btcAsset.pct7d : 0;
  const btc24hReturn = btcAsset ? btcAsset.pct24h : 0;
  const eth7dReturn = ethAsset ? ethAsset.pct7d : 0;

  // Eligible Top-50 altcoins: non-stablecoin assets excluding BTC
  const eligibleAlts = assets.slice(0, 50).filter((a) => !a.isStablecoin && a.symbol !== 'BTC');
  const outperformingAlts = eligibleAlts.filter((a) => a.pct7d > btc7dReturn);
  const altseasonBreadthIndex =
    eligibleAlts.length > 0
      ? round((outperformingAlts.length / eligibleAlts.length) * 100, 1)
      : 0;

  let breadthBand = 'Neutral Rotation';
  if (altseasonBreadthIndex >= 70) {
    breadthBand = 'Altseason';
  } else if (altseasonBreadthIndex <= 30) {
    breadthBand = 'Bitcoin Season';
  }

  let rotationPhase = 'Balanced Rotation';
  if (altseasonBreadthIndex >= 65 && btcDom24hChange <= 0) {
    rotationPhase = 'Broad Altseason';
  } else if (ethDom24hChange > 0.15 && eth7dReturn > btc7dReturn) {
    rotationPhase = 'ETH-Led Rotation';
  } else if (btcDom24hChange > 0.15 && altseasonBreadthIndex < 45) {
    rotationPhase = 'BTC-Led Dominance';
  } else if (btc24hReturn < -2 && altseasonBreadthIndex < 35) {
    rotationPhase = 'Risk-Off / Defensive';
  }

  const globalQuote = globalMetrics?.quote?.[convert] || globalMetrics?.quote?.USD || {};

  return {
    btcDominance,
    ethDominance,
    othersDominance,
    btcDom24hChange,
    ethDom24hChange,
    btc24hReturn: round(btc24hReturn, 2),
    btc7dReturn: round(btc7dReturn, 2),
    eth7dReturn: round(eth7dReturn, 2),
    ethBtc7dSpread: round(eth7dReturn - btc7dReturn, 2),
    altseasonBreadthIndex,
    outperformingCount: outperformingAlts.length,
    eligibleCount: eligibleAlts.length,
    breadthBand,
    rotationPhase,
    totalMarketCap: toNum(globalQuote.total_market_cap, 0),
    totalVolume24h: toNum(globalQuote.total_volume_24h, 0),
    totalMarketCapChange24h: round(toNum(globalQuote.total_market_cap_yesterday_percentage_change, 0), 2),
    totalVolumeChange24h: round(toNum(globalQuote.total_volume_24h_yesterday_percentage_change, 0), 2),
  };
}

/**
 * Generates actionable Anomaly Alerts from computed asset signals.
 */
export function detectAnomalies(assets, btc24hReturn, timestamp) {
  const alerts = [];

  for (const asset of assets) {
    if (asset.isStablecoin) continue;

    // 1. Volume Spike: Liquidity Velocity > 2.5x sector median OR 24h volume jump >= 120%
    if (asset.velocityVsSectorMedian >= 2.5 || asset.volumeChange24h >= 120) {
      const severity =
        asset.velocityVsSectorMedian >= 3.2 || asset.volumeChange24h >= 145 ? 'HIGH' : 'MEDIUM';
      const triggerDetail =
        asset.velocityVsSectorMedian >= 2.5
          ? `${asset.velocityVsSectorMedian.toFixed(2)}x ${asset.sector} median turnover (${asset.liquidityVelocityPct.toFixed(1)}% vol/mcap)`
          : `24h volume surged +${asset.volumeChange24h.toFixed(1)}% (${asset.velocityVsSectorMedian.toFixed(2)}x sector median)`;

      alerts.push({
        id: `VOL-${asset.symbol}`,
        type: 'VOLUME_SPIKE',
        severity,
        symbol: asset.symbol,
        name: asset.name,
        sector: asset.sector,
        regime: asset.regime,
        metricLabel: 'Turnover Ratio',
        metricValue: `${asset.velocityVsSectorMedian.toFixed(2)}x`,
        headline: `${asset.symbol} liquidity surge (${asset.velocityVsSectorMedian.toFixed(2)}x sector median)`,
        detail: `${triggerDetail}. Regime classified as ${asset.regime}.`,
        timestamp,
      });
    }

    // 2. BTC Decoupling: sharp move opposite BTC or massive alpha spread
    const spreadVsBtc = asset.pct24h - btc24hReturn;
    const oppositeDirection =
      (btc24hReturn >= 0.5 && asset.pct24h <= -4.0) ||
      (btc24hReturn <= -0.5 && asset.pct24h >= 4.0);
    const extremeOutlierSpread = Math.abs(spreadVsBtc) >= 8.5 && Math.abs(asset.z24h) >= 1.45;

    if (asset.symbol !== 'BTC' && (oppositeDirection || extremeOutlierSpread)) {
      const direction = spreadVsBtc > 0 ? 'Upside Decoupling' : 'Downside Decoupling';
      const severity = Math.abs(spreadVsBtc) >= 10 || Math.abs(asset.z24h) >= 1.85 ? 'HIGH' : 'MEDIUM';

      alerts.push({
        id: `DEC-${asset.symbol}`,
        type: 'BTC_DECOUPLING',
        severity,
        symbol: asset.symbol,
        name: asset.name,
        sector: asset.sector,
        regime: asset.regime,
        metricLabel: 'vs BTC 24h',
        metricValue: `${spreadVsBtc > 0 ? '+' : ''}${spreadVsBtc.toFixed(1)}%`,
        headline: `${asset.symbol} ${direction} (${spreadVsBtc > 0 ? '+' : ''}${spreadVsBtc.toFixed(1)}% vs BTC)`,
        detail: `${asset.symbol} moved ${asset.pct24h > 0 ? '+' : ''}${asset.pct24h.toFixed(2)}% in 24h while BTC printed ${btc24hReturn > 0 ? '+' : ''}${btc24hReturn.toFixed(2)}% (z24h=${asset.z24h.toFixed(2)}).`,
        timestamp,
      });
    }

    // 3. Extreme Multi-Timeframe Momentum Divergence
    if (Math.abs(asset.momentumDivergence) >= 1.65) {
      const kind = asset.momentumDivergence < 0 ? 'Bearish Exhaustion' : 'Bullish Inflection';
      alerts.push({
        id: `DIV-${asset.symbol}`,
        type: 'MOMENTUM_DIVERGENCE',
        severity: Math.abs(asset.momentumDivergence) >= 2.1 ? 'HIGH' : 'MEDIUM',
        symbol: asset.symbol,
        name: asset.name,
        sector: asset.sector,
        regime: asset.regime,
        metricLabel: 'Div Z (24h-7d)',
        metricValue: `${asset.momentumDivergence > 0 ? '+' : ''}${asset.momentumDivergence.toFixed(2)}σ`,
        headline: `${asset.symbol} ${kind} (divergence ${asset.momentumDivergence > 0 ? '+' : ''}${asset.momentumDivergence.toFixed(2)}σ)`,
        detail: `24h z-score (${asset.z24h.toFixed(2)}) sharply diverged from 7d z-score (${asset.z7d.toFixed(2)}), flagging potential regime transition.`,
        timestamp,
      });
    }
  }

  // Sort HIGH severity first, then by type priority
  const sevWeight = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const typeWeight = { VOLUME_SPIKE: 0, BTC_DECOUPLING: 1, MOMENTUM_DIVERGENCE: 2 };
  alerts.sort(
    (a, b) =>
      (sevWeight[a.severity] ?? 9) - (sevWeight[b.severity] ?? 9) ||
      (typeWeight[a.type] ?? 9) - (typeWeight[b.type] ?? 9) ||
      a.symbol.localeCompare(b.symbol)
  );

  return alerts;
}

/**
 * Full end-to-end PulseTape Radar computation from raw CMC snapshot.
 */
export function buildRadarAnalytics(snapshot) {
  const convert = snapshot?.convert || 'USD';
  const rawListings = Array.isArray(snapshot?.listings) ? snapshot.listings : [];
  const globalMetrics = snapshot?.globalMetrics || {};
  const timestamp = snapshot?.fetchedAt || new Date().toISOString();

  // Pass 1: Normalize raw CMC rows & compute base Liquidity Velocity
  const normalized = rawListings.map((row) => {
    const q = row?.quote?.[convert] || row?.quote?.USD || {};
    const symbol = String(row.symbol || '').toUpperCase();
    const sector = inferSector(row);
    const isStablecoin = sector === 'Stablecoin';
    const marketCap = Math.max(0, toNum(q.market_cap, 0));
    const volume24h = Math.max(0, toNum(q.volume_24h, 0));
    const liquidityVelocity = marketCap > 0 ? volume24h / marketCap : 0;

    return {
      id: row.id,
      rank: toNum(row.cmc_rank, 0),
      symbol,
      name: String(row.name || symbol),
      slug: row.slug || symbol.toLowerCase(),
      sector,
      isStablecoin,
      price: toNum(q.price, 0),
      marketCap,
      volume24h,
      volumeChange24h: round(toNum(q.volume_change_24h, 0), 2),
      pct1h: round(toNum(q.percent_change_1h, 0), 2),
      pct24h: round(toNum(q.percent_change_24h, 0), 2),
      pct7d: round(toNum(q.percent_change_7d, 0), 2),
      marketCapDominance: round(toNum(q.market_cap_dominance, 0), 2),
      liquidityVelocity: round(liquidityVelocity, 6),
      liquidityVelocityPct: round(liquidityVelocity * 100, 2),
    };
  });

  // Cross-sectional stats over non-stablecoin assets (prevents stablecoins from distorting return z-scores)
  const directionalAssets = normalized.filter((a) => !a.isStablecoin);
  const stats1h = meanAndStd(directionalAssets.map((a) => a.pct1h));
  const stats24h = meanAndStd(directionalAssets.map((a) => a.pct24h));
  const stats7d = meanAndStd(directionalAssets.map((a) => a.pct7d));

  // Sector median liquidity velocity
  const sectorVelocities = new Map();
  for (const a of normalized) {
    if (!sectorVelocities.has(a.sector)) sectorVelocities.set(a.sector, []);
    sectorVelocities.get(a.sector).push(a.liquidityVelocity);
  }
  const sectorMedianVelocity = new Map();
  for (const [sector, vals] of sectorVelocities.entries()) {
    sectorMedianVelocity.set(sector, median(vals));
  }

  const btcRow = normalized.find((a) => a.symbol === 'BTC');
  const btc7d = btcRow ? btcRow.pct7d : 0;
  const btc24h = btcRow ? btcRow.pct24h : 0;

  // Pass 2: Z-scores, divergence, sector-relative liquidity velocity, and regime classification
  const enrichedAssets = normalized.map((a) => {
    const z1h = a.isStablecoin ? 0 : round(zScore(a.pct1h, stats1h.mean, stats1h.std), 3);
    const z24h = a.isStablecoin ? 0 : round(zScore(a.pct24h, stats24h.mean, stats24h.std), 3);
    const z7d = a.isStablecoin ? 0 : round(zScore(a.pct7d, stats7d.mean, stats7d.std), 3);
    const momentumDivergence = a.isStablecoin ? 0 : round(z24h - z7d, 3);
    const shortTermAcceleration = a.isStablecoin ? 0 : round(z1h - z24h * 0.5, 3);

    const sectorMed = sectorMedianVelocity.get(a.sector) || 0;
    const velocityVsSectorMedian =
      sectorMed > 1e-9 ? round(a.liquidityVelocity / sectorMed, 2) : 1;

    const outperformsBtc7d = !a.isStablecoin && a.symbol !== 'BTC' && a.pct7d > btc7d;
    const spreadVsBtc7d = round(a.pct7d - btc7d, 2);
    const spreadVsBtc24h = round(a.pct24h - btc24h, 2);

    const regimeInfo = classifyRegime({
      isStablecoin: a.isStablecoin,
      pct1h: a.pct1h,
      pct24h: a.pct24h,
      pct7d: a.pct7d,
      z1h,
      z24h,
      z7d,
      momentumDivergence,
      velocityVsSectorMedian,
      volumeChange24h: a.volumeChange24h,
      outperformsBtc7d,
    });

    return {
      ...a,
      z1h,
      z24h,
      z7d,
      momentumDivergence,
      shortTermAcceleration,
      sectorMedianVelocityPct: round(sectorMed * 100, 2),
      velocityVsSectorMedian,
      outperformsBtc7d,
      spreadVsBtc7d,
      spreadVsBtc24h,
      regime: regimeInfo.regime,
      regimeScore: regimeInfo.regimeScore,
      regimeConfidence: regimeInfo.confidence,
      rationale: regimeInfo.rationale,
    };
  });

  // Pass 3: Rotation, Altseason Breadth, Regime Summary, Sector Breakdown, and Anomaly Alerts
  const rotation = computeRotationAndBreadth(enrichedAssets, globalMetrics, convert);
  const alerts = detectAnomalies(enrichedAssets, btc24h, timestamp);

  // Attach alert counts back to assets for quick UI badging
  const alertMap = new Map();
  for (const alert of alerts) {
    if (!alertMap.has(alert.symbol)) alertMap.set(alert.symbol, []);
    alertMap.get(alert.symbol).push(alert.type);
  }
  for (const a of enrichedAssets) {
    a.alertTypes = alertMap.get(a.symbol) || [];
    a.alertCount = a.alertTypes.length;
  }

  const regimeSummary = {};
  for (const r of REGIMES) {
    const group = enrichedAssets.filter((a) => !a.isStablecoin && a.regime === r);
    regimeSummary[r] = {
      count: group.length,
      avgPct24h: group.length
        ? round(group.reduce((s, x) => s + x.pct24h, 0) / group.length, 2)
        : 0,
      medianVelocityPct: round(median(group.map((x) => x.liquidityVelocityPct)), 2),
      topSymbols: group
        .slice()
        .sort((a, b) => b.regimeScore - a.regimeScore)
        .slice(0, 3)
        .map((x) => x.symbol),
    };
  }

  const sectors = Array.from(sectorVelocities.keys())
    .map((sector) => {
      const members = enrichedAssets.filter((a) => a.sector === sector);
      const regimeCounts = {};
      for (const m of members) {
        regimeCounts[m.regime] = (regimeCounts[m.regime] || 0) + 1;
      }
      const dominantRegime =
        Object.entries(regimeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Accumulation';

      return {
        sector,
        count: members.length,
        medianVelocityPct: round((sectorMedianVelocity.get(sector) || 0) * 100, 2),
        avgPct24h: round(
          members.reduce((s, m) => s + m.pct24h, 0) / Math.max(1, members.length),
          2
        ),
        avgPct7d: round(
          members.reduce((s, m) => s + m.pct7d, 0) / Math.max(1, members.length),
          2
        ),
        dominantRegime,
      };
    })
    .sort((a, b) => b.medianVelocityPct - a.medianVelocityPct);

  return {
    meta: {
      source: snapshot?.source || 'demo',
      convert,
      fetchedAt: timestamp,
      assetCount: enrichedAssets.length,
      cmcCreditCount: snapshot?.cmcCreditCount ?? 0,
      cache: snapshot?.cache || { hit: false, ageMs: 0, ttlMs: 0, expiresInMs: 0 },
      crossSectionalStats: {
        mean1h: round(stats1h.mean, 3),
        std1h: round(stats1h.std, 3),
        mean24h: round(stats24h.mean, 3),
        std24h: round(stats24h.std, 3),
        mean7d: round(stats7d.mean, 3),
        std7d: round(stats7d.std, 3),
      },
    },
    rotation,
    regimeSummary,
    sectors,
    alerts,
    assets: enrichedAssets,
  };
}

/**
 * Filter computed assets by regime, sector, search string, or stablecoin exclusion.
 */
export function filterAssets(assets, { regime, sector, search, excludeStablecoins = false } = {}) {
  const q = String(search || '').trim().toLowerCase();
  const r = String(regime || '').trim().toLowerCase();
  const s = String(sector || '').trim().toLowerCase();

  return assets.filter((a) => {
    if (excludeStablecoins && a.isStablecoin) return false;
    if (r && r !== 'all' && a.regime.toLowerCase() !== r) return false;
    if (s && s !== 'all' && a.sector.toLowerCase() !== s) return false;
    if (q) {
      const hay = `${a.symbol} ${a.name} ${a.sector} ${a.regime}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports radar asset signals to RFC-4180 compliant CSV.
 */
export function toCsv(assets) {
  const headers = [
    'rank',
    'symbol',
    'name',
    'sector',
    'price_usd',
    'market_cap_usd',
    'volume_24h_usd',
    'liquidity_velocity_pct',
    'velocity_vs_sector_median',
    'pct_1h',
    'pct_24h',
    'pct_7d',
    'z_1h',
    'z_24h',
    'z_7d',
    'momentum_divergence_z',
    'spread_vs_btc_7d',
    'regime',
    'regime_score',
    'alerts',
  ];

  const lines = [headers.join(',')];
  for (const a of assets) {
    lines.push(
      [
        a.rank,
        a.symbol,
        a.name,
        a.sector,
        a.price,
        a.marketCap,
        a.volume24h,
        a.liquidityVelocityPct,
        a.velocityVsSectorMedian,
        a.pct1h,
        a.pct24h,
        a.pct7d,
        a.z1h,
        a.z24h,
        a.z7d,
        a.momentumDivergence,
        a.spreadVsBtc7d,
        a.regime,
        a.regimeScore,
        (a.alertTypes || []).join('|'),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}
