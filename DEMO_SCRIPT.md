# PulseTape — 2.5-Minute Hackathon Demo Script

## Setup Before Recording
1. Run `npm start` inside `18_dorahacks_cmc_api_hackathon/` (leave `CMC_PRO_API_KEY` empty to demonstrate zero-friction Demo/Replay startup first; have a live CMC Pro key ready in clipboard if showcasing the Live Key drawer).
2. Open `http://127.0.0.1:3080` at `1440×900` dark desktop viewport.

---

## Walkthrough Script

### 0:00 – 0:25 | Hook & Problem Statement
- **Visual**: Show the PulseTape dark terminal loaded at full screen.
- **Narration**:
  > "Most crypto dashboards stop at raw CoinMarketCap price lists. But active traders and quant analysts need to see **where liquidity is accelerating**, **which assets are changing regime**, and **whether capital is rotating out of Bitcoin into alts**. Meet **PulseTape** — a zero-dependency institutional liquidity and regime radar built on the CoinMarketCap Pro API."

### 0:25 – 0:55 | Top KPI Strip: Dominance Rotation & Altseason Breadth Gauge
- **Visual**: Hover over the **Dominance Rotation** card and the **Altseason Breadth Index** SVG gauge.
- **Narration**:
  > "Using CMC's `/v1/global-metrics/quotes/latest` and `/v1/cryptocurrency/listings/latest`, PulseTape computes real-time BTC/ETH dominance shifts alongside our **Altseason Breadth Index** — measuring the exact percentage of non-stablecoin Top-50 altcoins outperforming Bitcoin over 7 days."

### 0:55 – 1:30 | Interactive SVG Scatter Plot & Asset Deep-Dive Inspector
- **Visual**:
  1. Hover over outlier bubbles like **SUI**, **ENA**, **EIGEN** (Breakout with red pulsing anomaly ring) and **PEPE** / **WIF** (Distribution).
  2. Toggle **Log X-Axis** off and back on.
  3. Click **SUI** (or an anomaly alert card on the right) to open the **Asset Deep-Dive Inspector**.
- **Narration**:
  > "Here is the core visual: **Liquidity Velocity** (`24h volume / market cap`) on the X-axis versus **24h Return** on the Y-axis, with bubble size scaled by market cap and a dashed BTC 24h benchmark line. Pulsing red rings highlight assets flagged by our **Anomaly Alert Engine** — like volume spikes above 2.5x sector median or BTC decoupling movers. Clicking any asset opens its multi-timeframe z-score decomposition across 1h, 24h, and 7d returns."

### 1:30 – 2:00 | Filtering, Regime Matrix & Export
- **Visual**:
  1. Click the **Distribution** pill in the KPI strip (filters both scatter plot and signal table).
  2. Reset to **All Regimes**, click a sector row (e.g., **DeFi** or **AI & DePIN**) to filter by sector.
  3. Click **↓ CSV** to show instant quant-ready spreadsheet export.
- **Narration**:
  > "Every asset is classified into one of four regimes — Breakout, Accumulation, Mean-Reversion, or Distribution — and the filtered matrix exports directly to RFC-4180 CSV or JSON for downstream backtesting."

### 2:00 – 2:25 | Live CMC API Key Test Drawer & Reliability
- **Visual**:
  1. Click **🔑 CMC API Key** in the top bar to slide open the drawer.
  2. Highlight the **In-Memory Only Security Guarantee** banner and show the **Test Key Live** / **Use Live for Session** controls.
  3. Briefly flash terminal showing `npm test` passing 8/8 automated tests with zero external dependencies.
- **Narration**:
  > "Judges can inspect every feature immediately in Demo/Replay mode, or paste their own CMC Pro API key in the in-memory drawer — never saved to disk or localStorage — with a 60-second TTL cache protecting rate limits. Zero external npm dependencies, Docker-ready, and 100% test-verified on Node.js 22."
