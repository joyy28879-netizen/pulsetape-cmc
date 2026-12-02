# DoraHacks BUIDL Submission — PulseTape

## Hackathon Metadata
- **Hackathon**: Build with CMC: API Hackathon (Plushie) (`https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail`)
- **Project Name**: **PulseTape — CMC Liquidity & Regime Radar**
- **Primary Tracks**: `Markets and Trading Tools` · `Data and Visualisation`
- **Tech Stack**: Node.js 22 (Zero external dependencies), CoinMarketCap Pro v1 REST API, Vanilla ES2022, Interactive SVG, HTML5/CSS3, Docker, `node:test`

---

## One-Liner
Institutional crypto market-structure terminal turning CoinMarketCap v1 listings and global metrics into liquidity velocity, z-scored regime signals, Altseason breadth, and anomaly alerts.

---

## Detailed Description (Copy-Paste Ready for DoraHacks)

### Problem
Raw market-cap leaderboards show *where* price is, but not *why* capital is moving. Traders and analysts using CoinMarketCap data often have to stitch together spreadsheets to answer four critical questions:
1. Which assets are experiencing unusual **turnover relative to their market cap and sector peers**?
2. Is a token in a genuine **Breakout**, late-stage **Distribution**, oversold **Mean-Reversion**, or quiet **Accumulation**?
3. Are altcoins actually outperforming Bitcoin across the board (**Altseason Breadth**), or is dominance concentrating back into BTC/ETH?
4. Which tickers just decoupled from BTC or printed a `> 2.5x` liquidity velocity spike?

### Solution: PulseTape
**PulseTape** is a fast, zero-external-dependency Node.js 22 analytics engine and dark institutional trading terminal powered directly by the official **CoinMarketCap Pro v1 REST API**:
- **CMC API Integration (`lib/cmc.mjs`)**: Consumes `/v1/cryptocurrency/listings/latest` and `/v1/global-metrics/quotes/latest` in parallel with `X-CMC_PRO_API_KEY`, protected by an in-memory TTL cache (default 60s) and inflight request coalescing to conserve API credits.
- **Zero-Friction Demo/Replay Mode + Live Key Drawer**: Launches immediately without requiring an API key so judges can test every visualization on a CMC-schema Top-50 universe. Includes an in-memory **CMC API Key Test Drawer** (`POST /api/test-key`) to validate a live CMC key and flip the terminal to live CMC Pro data without ever saving the key to disk, cookies, or `localStorage`.
- **Quantitative Signal Engine (`lib/analytics.mjs`)**:
  - **Turnover-to-MarketCap Liquidity Velocity** (`volume_24h / market_cap`) benchmarked against each sector's median velocity.
  - **Multi-Timeframe Momentum Divergence**: Cross-sectional z-scores across `1h`, `24h`, and `7d` returns (`z24h - z7d`) powering a deterministic four-regime classifier (`Breakout`, `Accumulation`, `Mean-Reversion`, `Distribution`).
  - **BTC/ETH Dominance Rotation & Altseason Breadth Index**: Tracks `%` of non-stablecoin Top-50 altcoins outperforming BTC over 7 days with a live semicircular SVG gauge.
  - **Anomaly Alert Engine**: Automatically flags `VOLUME_SPIKE` (`≥ 2.5x` sector median turnover), `BTC_DECOUPLING`, and extreme `MOMENTUM_DIVERGENCE` (`|σ| ≥ 1.65`).
- **Interactive Visualization & Workflow (`public/`)**:
  - Interactive SVG scatter plot (Log/Linear Liquidity Velocity vs. 24h Return, bubble size = `log(MCap)`, BTC 24h reference line, pulsing anomaly rings, hover tooltips, click-to-inspect).
  - Asset Deep-Dive Inspector with diverging z-score bars and plain-English regime rationale.
  - Sortable/filterable Signal Matrix with one-click **CSV** (`/api/export.csv`) and **JSON** (`/api/export.json`) exports.

---

## How to Verify Locally (For Judges)
```bash
git clone <repo-url>
cd pulsetape-cmc-radar
npm test     # Runs 8 automated unit + HTTP endpoint tests (100% pass, ~140ms)
npm start    # Opens terminal on http://127.0.0.1:3080
```
To test live CoinMarketCap data, either set `CMC_PRO_API_KEY=<key> npm start` or open the **🔑 CMC API Key** drawer inside the web UI.
