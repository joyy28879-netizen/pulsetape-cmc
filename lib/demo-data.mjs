/**
 * Realistic CoinMarketCap v1-compatible Demo/Replay dataset (Top 50 assets + Global Metrics).
 * Matches the exact payload structure returned by:
 *   - GET /v1/cryptocurrency/listings/latest
 *   - GET /v1/global-metrics/quotes/latest
 */

const BASE_ASSETS = [
  // [id, rank, symbol, name, sectorTag, price, mcapB, vol24hB, volChg24h, pct1h, pct24h, pct7d, dom]
  [1, 1, 'BTC', 'Bitcoin', 'layer-1', 96420.5, 1908.4, 48.2, 6.4, 0.24, 1.35, 3.8, 56.42],
  [1027, 2, 'ETH', 'Ethereum', 'layer-1', 3585.2, 431.6, 26.8, 18.5, 0.52, 2.85, 6.4, 12.76],
  [825, 3, 'USDT', 'Tether USDt', 'stablecoin', 1.0002, 134.5, 89.4, 4.1, 0.01, 0.01, 0.02, 3.98],
  [5426, 4, 'SOL', 'Solana', 'layer-1', 238.4, 113.2, 9.85, 64.2, 1.48, 8.92, 16.4, 3.35],
  [1839, 5, 'BNB', 'BNB', 'exchange', 654.1, 94.8, 2.15, -4.2, 0.12, 0.68, 2.9, 2.80],
  [52, 6, 'XRP', 'XRP', 'payments', 1.842, 105.1, 12.4, 92.5, 1.95, 11.4, 24.8, 3.11],
  [3408, 7, 'USDC', 'USDC', 'stablecoin', 0.9999, 41.2, 9.6, 2.3, 0.0, -0.01, 0.0, 1.22],
  [74, 8, 'DOGE', 'Dogecoin', 'memes', 0.412, 60.5, 7.8, 28.4, -0.85, -3.4, 18.9, 1.79],
  [2010, 9, 'ADA', 'Cardano', 'layer-1', 1.084, 38.1, 2.45, 14.2, 0.35, 3.2, 9.6, 1.13],
  [1958, 10, 'TRX', 'TRON', 'layer-1', 0.214, 18.5, 0.88, -6.1, 0.05, 0.42, 1.8, 0.55],
  [5805, 11, 'AVAX', 'Avalanche', 'layer-1', 44.8, 18.3, 1.12, 22.1, 0.64, 4.15, 7.2, 0.54],
  [11419, 12, 'TON', 'Toncoin', 'layer-1', 6.42, 16.3, 0.41, -11.4, -0.18, -0.95, -1.2, 0.48],
  [5994, 13, 'SHIB', 'Shiba Inu', 'memes', 0.0000284, 16.7, 1.95, 34.0, -1.12, -4.2, 14.5, 0.49],
  [1975, 14, 'LINK', 'Chainlink', 'defi', 19.65, 12.3, 1.18, 48.6, 1.12, 6.75, 12.1, 0.36],
  [6636, 15, 'DOT', 'Polkadot', 'layer-1', 8.72, 13.2, 0.62, 8.2, 0.22, 1.95, 5.1, 0.39],
  [20947, 16, 'SUI', 'Sui', 'layer-1', 3.68, 10.6, 2.95, 148.0, 2.35, 13.8, 28.5, 0.31],
  [1831, 17, 'BCH', 'Bitcoin Cash', 'payments', 524.0, 10.4, 0.54, -8.5, -0.15, -1.1, 1.4, 0.31],
  [6535, 18, 'NEAR', 'NEAR Protocol', 'ai-big-data', 6.84, 8.3, 0.92, 31.4, 0.88, 5.4, 11.2, 0.25],
  [2, 19, 'LTC', 'Litecoin', 'payments', 98.4, 7.4, 0.71, 3.2, 0.14, 0.92, 3.1, 0.22],
  [7083, 20, 'UNI', 'Uniswap', 'defi', 12.95, 7.8, 0.68, 19.8, 0.46, 3.8, 8.4, 0.23],
  [24478, 21, 'PEPE', 'Pepe', 'memes', 0.0000208, 8.75, 4.45, 74.2, -1.45, -5.8, 22.4, 0.26],
  [21794, 22, 'APT', 'Aptos', 'layer-1', 12.4, 6.6, 0.58, 12.5, 0.31, 2.1, 5.8, 0.20],
  [22974, 23, 'TAO', 'Bittensor', 'ai-big-data', 612.5, 4.52, 0.49, 56.8, 1.65, 9.4, 17.8, 0.13],
  [3773, 24, 'FET', 'Artificial Superintelligence', 'ai-big-data', 1.72, 4.21, 0.51, 38.2, 1.18, 6.9, 13.2, 0.12],
  [5690, 25, 'RENDER', 'Render', 'ai-big-data', 8.45, 4.38, 0.64, 44.5, 0.95, 7.2, 14.9, 0.13],
  [4642, 26, 'HBAR', 'Hedera', 'layer-1', 0.168, 6.42, 0.82, 35.1, -0.62, -2.4, 15.2, 0.19],
  [11841, 27, 'ARB', 'Arbitrum', 'layer-2', 0.962, 3.94, 0.56, 21.3, 0.72, 4.6, 9.1, 0.12],
  [11840, 28, 'OP', 'Optimism', 'layer-2', 2.34, 2.95, 0.41, 17.9, 0.65, 4.2, 8.5, 0.09],
  [3890, 29, 'POL', 'Polygon', 'layer-2', 0.594, 4.68, 0.31, -5.4, 0.08, 1.1, 3.4, 0.14],
  [7278, 30, 'AAVE', 'Aave', 'defi', 218.6, 3.28, 0.48, 36.2, 1.05, 6.1, 13.5, 0.10],
  [3794, 31, 'ATOM', 'Cosmos', 'layer-1', 8.15, 3.19, 0.24, -12.0, 0.48, -4.6, -7.8, 0.09],
  [2280, 32, 'FIL', 'Filecoin', 'ai-big-data', 6.12, 3.71, 0.29, -3.1, 0.35, -3.9, -6.2, 0.11],
  [10603, 33, 'IMX', 'Immutable', 'layer-2', 1.84, 3.09, 0.14, -9.8, 0.29, -4.1, -6.9, 0.09],
  [7226, 34, 'INJ', 'Injective', 'defi', 29.4, 2.91, 0.36, 26.7, 0.84, 5.2, 10.6, 0.09],
  [4847, 35, 'STX', 'Stacks', 'layer-2', 2.18, 3.27, 0.27, 11.4, 0.28, 2.4, 6.2, 0.10],
  [28752, 36, 'WIF', 'dogwifhat', 'memes', 3.18, 3.17, 1.38, 62.5, -1.62, -6.4, 16.2, 0.09],
  [23095, 37, 'BONK', 'Bonk', 'memes', 0.0000412, 3.10, 0.94, 18.4, -0.74, -3.1, 11.8, 0.09],
  [6719, 38, 'GRT', 'The Graph', 'ai-big-data', 0.264, 2.52, 0.19, 9.2, 0.18, 1.6, 4.9, 0.07],
  [29210, 39, 'JUP', 'Jupiter', 'defi', 1.18, 1.59, 0.31, 41.2, 1.24, 7.6, 15.1, 0.05],
  [29470, 40, 'ENA', 'Ethena', 'defi', 0.812, 2.31, 0.89, 134.5, 2.12, 12.1, 21.4, 0.07],
  [21159, 41, 'ONDO', 'Ondo', 'rwa', 1.26, 1.75, 0.39, 52.8, 1.32, 8.1, 16.8, 0.05],
  [1518, 42, 'MKR', 'Maker', 'rwa', 1845.0, 1.64, 0.11, -14.2, 0.56, -5.2, -8.4, 0.05],
  [8000, 43, 'LDO', 'Lido DAO', 'defi', 1.78, 1.59, 0.18, 6.5, 0.24, 1.8, 4.2, 0.05],
  [2634, 44, 'XDC', 'XDC Network', 'rwa', 0.064, 0.95, 0.042, -7.2, 0.09, 0.75, 2.4, 0.03],
  [20396, 45, 'KAS', 'Kaspa', 'layer-1', 0.158, 4.02, 0.16, -10.5, 0.42, -3.8, -5.6, 0.12],
  [28321, 46, 'TIA', 'Celestia', 'layer-2', 7.42, 3.24, 0.44, 15.2, -0.58, -2.9, 9.8, 0.10],
  [30171, 47, 'EIGEN', 'EigenLayer', 'defi', 3.85, 0.72, 0.26, 168.4, 2.68, 14.9, 19.2, 0.02],
  [28177, 48, 'PYTH', 'Pyth Network', 'defi', 0.472, 1.71, 0.15, 13.8, 0.32, 2.5, 5.9, 0.05],
  [5632, 49, 'AR', 'Arweave', 'ai-big-data', 23.4, 1.53, 0.13, -15.4, 0.61, -5.9, -9.1, 0.05],
  [4943, 50, 'DAI', 'Dai', 'stablecoin', 1.0001, 5.36, 0.24, -1.2, 0.0, 0.01, -0.01, 0.16],
];

/**
 * Deterministic lightweight pseudo-noise for Demo/Replay mode ticks.
 * When replayTick === 0, returns exact baseline values (ideal for reproducible tests).
 */
function deterministicWave(id, tick) {
  if (!tick) return 0;
  const x = Math.sin(id * 12.9898 + tick * 0.73) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1; // [-1, 1]
}

export function buildDemoPayload({ limit = 50, convert = 'USD', replayTick = 0 } = {}) {
  const nowIso = new Date().toISOString();
  const capped = Math.max(1, Math.min(limit, BASE_ASSETS.length));

  const listings = BASE_ASSETS.slice(0, capped).map((row) => {
    const [
      id,
      rank,
      symbol,
      name,
      sectorTag,
      basePrice,
      mcapB,
      vol24hB,
      volChg24h,
      pct1h,
      pct24h,
      pct7d,
      dom,
    ] = row;

    const isStable = sectorTag === 'stablecoin';
    const wave = isStable ? 0 : deterministicWave(id, replayTick);
    const priceMultiplier = 1 + wave * 0.0045;
    const volMultiplier = 1 + wave * 0.03;

    const price = Number((basePrice * priceMultiplier).toFixed(basePrice < 0.01 ? 8 : 4));
    const marketCap = Math.round(mcapB * 1e9 * priceMultiplier);
    const volume24h = Math.round(vol24hB * 1e9 * volMultiplier);

    return {
      id,
      name,
      symbol,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      cmc_rank: rank,
      num_market_pairs: 120 + (id % 400),
      tags: [sectorTag, 'demo-replay'],
      last_updated: nowIso,
      quote: {
        [convert]: {
          price,
          volume_24h: volume24h,
          volume_change_24h: Number((volChg24h + wave * 2.5).toFixed(2)),
          percent_change_1h: Number((pct1h + wave * 0.18).toFixed(2)),
          percent_change_24h: Number((pct24h + wave * 0.35).toFixed(2)),
          percent_change_7d: Number((pct7d + wave * 0.4).toFixed(2)),
          market_cap: marketCap,
          market_cap_dominance: dom,
          last_updated: nowIso,
        },
      },
    };
  });

  const totalMarketCap = 3_382_450_000_000;
  const totalVolume24h = 194_620_000_000;

  const globalMetrics = {
    active_cryptocurrencies: 10248,
    total_cryptocurrencies: 31840,
    active_market_pairs: 104320,
    active_exchanges: 782,
    btc_dominance: 56.42,
    eth_dominance: 12.76,
    btc_dominance_24h_percentage_change: -0.48,
    eth_dominance_24h_percentage_change: 0.24,
    defi_volume_24h: 16_420_000_000,
    defi_market_cap: 118_900_000_000,
    stablecoin_volume_24h: 112_800_000_000,
    stablecoin_market_cap: 186_400_000_000,
    last_updated: nowIso,
    quote: {
      [convert]: {
        total_market_cap: totalMarketCap,
        total_volume_24h: totalVolume24h,
        total_market_cap_yesterday_percentage_change: 2.34,
        total_volume_24h_yesterday_percentage_change: 18.65,
        altcoin_market_cap: 1_474_050_000_000,
        altcoin_volume_24h: 146_420_000_000,
        last_updated: nowIso,
      },
    },
  };

  return {
    listings,
    globalMetrics,
    convert,
    source: 'demo',
    fetchedAt: nowIso,
  };
}
