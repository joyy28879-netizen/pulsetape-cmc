# PulseTape — CMC Liquidity & Regime Radar

> **Build with CMC: API Hackathon (Plushie)** · Tracks: **Markets & Trading Tools** + **Data & Visualisation**

**PulseTape** is a zero-dependency, institutional-grade crypto market-structure terminal powered by the **CoinMarketCap Pro v1 REST API** (`Node.js 22`). Instead of stopping at raw price tables, PulseTape transforms CMC market listings and global dominance metrics into actionable liquidity velocity, cross-sectional momentum z-scores, four-regime market classification, Altseason breadth tracking, and real-time anomaly alerts.

---

## Key Capabilities

### 1. Official CoinMarketCap Pro API Integration + Zero-Friction Demo/Replay Mode
- Consumes official CMC REST endpoints in parallel:
  - `GET https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest`
  - `GET https://pro-api.coinmarketcap.com/v1/global-metrics/quotes/latest`
- **Rate-Limit Friendly**: Built-in in-memory TTL cache (`CMC_CACHE_TTL_MS`, default `60000ms`), inflight request coalescing, and SHA-256 key hashing.
- **Instant Judge Evaluation**: When `CMC_PRO_API_KEY` is unset, PulseTape automatically launches in **Demo/Replay Mode** using a realistic CMC-schema Top-50 snapshot with deterministic replay ticks.
- **In-Memory API Key Test Drawer**: Judges and traders can paste a CMC Pro API key directly in the browser drawer to run a live `POST /api/test-key` diagnostic or switch the session to Live CMC data. Keys live strictly in RAM and are **never persisted to disk, localStorage, cookies, or logs**.

### 2. Quantitative Market-Structure Signal Engine (`lib/analytics.mjs`)
- **Liquidity Velocity (Turnover Ratio)**:
  $$\text{Liquidity Velocity} = \frac{\text{volume\_24h}}{\text{market\_cap}}, \qquad \text{Relative Velocity} = \frac{\text{Liquidity Velocity}}{\text{Median}(\text{Sector Velocity})}$$
- **Multi-Timeframe Momentum Divergence**:
  Cross-sectional z-scores across non-stablecoin assets for `1h`, `24h`, and `7d` returns (`z1h`, `z24h`, `z7d`), plus:
  $$\text{Momentum Divergence} = z_{24h} - z_{7d}$$
- **Four-Regime Classifier**:
  - **Breakout**: Expanding positive 24h momentum confirmed by above-median sector liquidity velocity or 1h acceleration.
  - **Distribution**: Extended 7d rally losing 24h/1h sponsorship under elevated turnover.
  - **Mean-Reversion**: Acute 24h drawdown showing 1h stabilization or deep oversold stretch.
  - **Accumulation**: Contained dispersion and constructive base-building structure.
- **BTC/ETH Dominance Rotation & Altseason Breadth Index**:
  - Measures exact `%` of non-stablecoin Top-50 altcoins (excluding BTC) outperforming BTC over 7 days (`Bitcoin Season` ≤ 30, `Neutral Rotation` 31–69, `Altseason` ≥ 70).
  - Tracks `BTC.D`, `ETH.D`, `OTHERS.D`, 24h dominance deltas, and `ETH/BTC` 7d spread.
- **Anomaly Alert Engine**:
  - `VOLUME_SPIKE`: Flags turnover `≥ 2.5x` sector median or 24h volume surges `≥ +120%`.
  - `BTC_DECOUPLING`: Flags sharp directional moves opposite BTC or extreme alpha spreads.
  - `MOMENTUM_DIVERGENCE`: Flags extreme `|z24h - z7d| ≥ 1.65σ` regime inflection warnings.

### 3. Institutional Dark Trading Terminal (`public/`)
- **Interactive SVG Scatter Plot**: Liquidity Velocity (`Log` / `Linear` X-axis) vs. 24h Return (Y-axis), market-cap-scaled bubbles, BTC 24h benchmark line, pulsing anomaly rings, hover tooltips, and click-to-inspect.
- **Altseason Breadth Gauge**: Dynamic semicircular SVG arc & needle.
- **Asset Deep-Dive Inspector**: Diverging horizontal z-score bars (`1h`, `24h`, `7d`, `Div Z`), turnover ratio, and plain-English regime rationale.
- **Filterable & Sortable Signal Matrix + One-Click CSV/JSON Export**.

---

## Quick Start (Zero `npm install` Needed)

Requires **Node.js 22+**. Zero third-party packages.

```bash
# 1. Start immediately in Demo/Replay Mode (no API key required)
npm start
# → Listening on http://127.0.0.1:3080

# 2. Or run with your live CoinMarketCap Pro API key
CMC_PRO_API_KEY=your_cmc_pro_key_here npm start
```

Open **http://127.0.0.1:3080** in your browser.

### Docker

```bash
docker build -t pulsetape-cmc-radar .
docker run -p 3080:3080 -e CMC_PRO_API_KEY="" pulsetape-cmc-radar
```

---

## HTTP API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health, active mode (`live`/`demo`), cache telemetry, uptime |
| `GET` | `/api/radar` | Full computed analytics payload. Query params: `limit`, `convert`, `regime`, `sector`, `search`, `excludeStablecoins=1`, `refresh=1` |
| `GET` | `/api/alerts` | Anomaly alert stream. Query params: `severity` (`HIGH`/`MEDIUM`), `type` (`VOLUME_SPIKE`/`BTC_DECOUPLING`/`MOMENTUM_DIVERGENCE`) |
| `GET` | `/api/export.csv` | RFC-4180 CSV download of filtered radar signals |
| `GET` | `/api/export.json` | Full structured JSON snapshot download |
| `POST` | `/api/test-key` | Live in-memory CMC Pro API key validation (`{ "apiKey": "..." }`) — never saved to disk |

> Optional header `X-PulseTape-CMC-Key` can be supplied on `/api/radar`, `/api/alerts`, and `/api/export.*` for per-session live CMC fetching.

---

## Verification & Tests

```bash
npm run check   # Syntax-checks server.js, lib/*.mjs, and public/app.js
npm test        # Runs automated node:test suite covering math, regimes, alerts, cache, and HTTP endpoints
```

---

## Project Layout

```text
.
├── server.js               # Zero-dependency Node.js 22 HTTP API + static server
├── lib/
│   ├── cmc.mjs             # CoinMarketCap v1 REST client + TTL cache + key validator
│   ├── analytics.mjs       # Liquidity velocity, z-scores, regimes, breadth & anomaly engine
│   └── demo-data.mjs       # CMC v1-compatible Top-50 Demo/Replay dataset
├── public/
│   ├── index.html          # Dark institutional terminal layout
│   ├── styles.css          # Slate/neon institutional styling & responsive grid
│   └── app.js              # Interactive SVG scatter plot, gauge, inspector & key drawer
├── tests/
│   └── analytics.test.mjs  # Automated node:test unit & HTTP integration suite
├── Dockerfile
├── .env.example
├── DEMO_SCRIPT.md
└── DORAHACKS_SUBMISSION.md
```
