/**
 * PulseTape Institutional Terminal Frontend (Zero External Dependencies)
 */

const REGIME_COLORS = {
  Breakout: '#10b981',
  Accumulation: '#38bdf8',
  'Mean-Reversion': '#f59e0b',
  Distribution: '#f43f5e',
};

const state = {
  radar: null,
  sessionApiKey: '', // Held strictly in RAM; never saved to localStorage/cookies/disk
  selectedSymbol: null,
  alertTypeFilter: 'ALL',
  regimeFilter: 'All',
  sectorFilter: 'All',
  searchQuery: '',
  tableHideStables: false,
  scatterHideStables: true,
  logScaleX: true,
  sortKey: 'rank',
  sortDir: 'asc',
};

const $ = (id) => document.getElementById(id);

function fmtUsdCompact(num) {
  const n = Number(num || 0);
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function fmtPrice(num) {
  const n = Number(num || 0);
  if (n >= 1000) return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(3)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(7)}`;
}

function fmtSigned(num, suffix = '%', decimals = 2) {
  const n = Number(num || 0);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(decimals)}${suffix}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function requestHeaders() {
  const headers = {};
  if (state.sessionApiKey) {
    headers['X-PulseTape-CMC-Key'] = state.sessionApiKey;
  }
  return headers;
}

function showBanner(msg) {
  const box = $('bannerBox');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function fetchRadar({ forceRefresh = false } = {}) {
  const refreshBtn = $('refreshBtn');
  refreshBtn.disabled = true;
  refreshBtn.textContent = '↻ Syncing...';
  showBanner('');

  try {
    const url = `/api/radar?limit=50${forceRefresh ? '&refresh=1' : ''}`;
    const res = await fetch(url, { headers: requestHeaders() });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }

    state.radar = data;
    populateSectorSelect(data.sectors || []);
    renderAll();
  } catch (err) {
    showBanner(`Data fetch error: ${err.message}`);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = '↻ Refresh';
  }
}

function populateSectorSelect(sectors) {
  const sel = $('sectorSelect');
  const prev = state.sectorFilter;
  sel.innerHTML = '<option value="All">All Sectors</option>';
  for (const s of sectors) {
    const opt = document.createElement('option');
    opt.value = s.sector;
    opt.textContent = `${s.sector} (${s.count})`;
    sel.appendChild(opt);
  }
  if (Array.from(sel.options).some((o) => o.value === prev)) {
    sel.value = prev;
  } else {
    state.sectorFilter = 'All';
    sel.value = 'All';
  }
}

function getFilteredAssets(forScatter = false) {
  if (!state.radar) return [];
  const q = state.searchQuery.trim().toLowerCase();
  const hideStables = forScatter ? state.scatterHideStables : state.tableHideStables;

  return state.radar.assets.filter((a) => {
    if (hideStables && a.isStablecoin) return false;
    if (state.regimeFilter !== 'All' && a.regime !== state.regimeFilter) return false;
    if (state.sectorFilter !== 'All' && a.sector !== state.sectorFilter) return false;
    if (q) {
      const hay = `${a.symbol} ${a.name} ${a.sector} ${a.regime}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderAll() {
  if (!state.radar) return;
  renderTopStatus();
  renderKpis();
  renderScatter();
  renderAlerts();
  renderSectors();
  renderTable();
  if (state.selectedSymbol) {
    const asset = state.radar.assets.find((a) => a.symbol === state.selectedSymbol);
    if (asset) renderInspector(asset);
  }
}

function renderTopStatus() {
  const { meta } = state.radar;
  const badge = $('modeBadge');
  const label = $('modeLabel');

  if (meta.source === 'live') {
    badge.className = 'status-pill status-live';
    label.textContent = state.sessionApiKey ? 'LIVE CMC (SESSION KEY)' : 'LIVE CMC PRO API';
  } else {
    badge.className = 'status-pill status-demo';
    label.textContent = 'DEMO / REPLAY MODE';
  }

  const c = meta.cache || {};
  const ageSec = Math.round((c.ageMs || 0) / 1000);
  const ttlSec = Math.round((c.ttlMs || 60000) / 1000);
  $('cacheBadge').textContent = `CACHE: ${c.hit ? 'HIT' : 'FRESH'} (${ageSec}s / ${ttlSec}s)`;
}

function renderKpis() {
  const { rotation, regimeSummary, alerts, meta } = state.radar;

  // Card 1: Global Liquidity
  $('kpiMarketCap').textContent = fmtUsdCompact(rotation.totalMarketCap);
  const mcDelta = $('kpiMarketCapDelta');
  mcDelta.textContent = fmtSigned(rotation.totalMarketCapChange24h);
  mcDelta.className = `delta-chip ${rotation.totalMarketCapChange24h >= 0 ? 'pos-bg' : 'neg-bg'}`;

  $('kpiVolume').textContent = fmtUsdCompact(rotation.totalVolume24h);
  const volDelta = $('kpiVolumeDelta');
  volDelta.textContent = fmtSigned(rotation.totalVolumeChange24h);
  volDelta.className = `delta-inline ${rotation.totalVolumeChange24h >= 0 ? 'pos' : 'neg'}`;

  const syncTime = new Date(meta.fetchedAt).toLocaleTimeString();
  $('kpiUpdated').textContent = `Synced: ${syncTime} · ${meta.assetCount} assets`;

  // Card 2: Dominance Rotation
  $('rotationPhaseBadge').textContent = rotation.rotationPhase;
  $('kpiBtcDom').textContent = `${rotation.btcDominance.toFixed(2)}%`;
  $('kpiBtcDomDelta').textContent = fmtSigned(rotation.btcDom24hChange, 'pp');
  $('kpiBtcDomDelta').className = `delta-inline ${rotation.btcDom24hChange >= 0 ? 'pos' : 'neg'}`;

  $('kpiEthDom').textContent = `${rotation.ethDominance.toFixed(2)}%`;
  $('kpiEthDomDelta').textContent = fmtSigned(rotation.ethDom24hChange, 'pp');
  $('kpiEthDomDelta').className = `delta-inline ${rotation.ethDom24hChange >= 0 ? 'pos' : 'neg'}`;

  $('kpiOthersDom').textContent = `${rotation.othersDominance.toFixed(2)}%`;
  $('domBarBtc').style.width = `${Math.max(2, rotation.btcDominance)}%`;
  $('domBarEth').style.width = `${Math.max(2, rotation.ethDominance)}%`;
  $('domBarOthers').style.width = `${Math.max(2, rotation.othersDominance)}%`;

  const spreadEl = $('kpiEthBtcSpread');
  spreadEl.textContent = fmtSigned(rotation.ethBtc7dSpread);
  spreadEl.className = `mono ${rotation.ethBtc7dSpread >= 0 ? 'pos' : 'neg'}`;

  // Card 3: Altseason Breadth Gauge
  const idx = Math.max(0, Math.min(100, Number(rotation.altseasonBreadthIndex || 0)));
  const arcLen = 276.46; // PI * 88
  $('gaugeActiveArc').setAttribute('stroke-dashoffset', (arcLen * (1 - idx / 100)).toFixed(2));
  const angle = -90 + (idx / 100) * 180;
  $('gaugeNeedle').setAttribute('transform', `rotate(${angle.toFixed(1)} 110 100)`);
  $('gaugeValueText').textContent = `${idx.toFixed(0)}`;
  $('breadthBandBadge').textContent = rotation.breadthBand;
  $('breadthSubtext').textContent = `${rotation.outperformingCount} of ${rotation.eligibleCount} Top-50 alts beating BTC (7d: ${fmtSigned(rotation.btc7dReturn)})`;

  // Card 4: Regime Pills
  $('anomalyCountBadge').textContent = `${alerts.length} ALERTS`;
  const pillsBox = $('regimePills');
  pillsBox.innerHTML = '';

  for (const regimeName of ['Breakout', 'Accumulation', 'Mean-Reversion', 'Distribution']) {
    const info = regimeSummary[regimeName] || { count: 0 };
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `regime-mini-btn ${state.regimeFilter === regimeName ? 'active' : ''}`;
    btn.innerHTML = `
      <span class="regime-mini-name">
        <i class="dot" style="background:${REGIME_COLORS[regimeName]}"></i>
        ${escapeHtml(regimeName)}
      </span>
      <span class="regime-mini-count">${info.count}</span>
    `;
    btn.addEventListener('click', () => {
      state.regimeFilter = state.regimeFilter === regimeName ? 'All' : regimeName;
      $('regimeSelect').value = state.regimeFilter;
      renderAll();
    });
    pillsBox.appendChild(btn);
  }
}

function renderScatter() {
  const svg = $('scatterSvg');
  const assets = getFilteredAssets(true);
  const btcReturn = state.radar?.rotation?.btc24hReturn ?? 0;

  const W = 820;
  const H = 410;
  const pad = { top: 24, right: 28, bottom: 44, left: 58 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  if (assets.length === 0) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#7c90ad" font-size="13">No assets match current filters</text>`;
    return;
  }

  const velValues = assets.map((a) => Math.max(0.2, a.liquidityVelocityPct));
  const minVel = Math.min(...velValues, 1);
  const maxVel = Math.max(...velValues, 25);

  const retValues = assets.map((a) => a.pct24h);
  const rawMinY = Math.min(...retValues, -4, btcReturn - 2);
  const rawMaxY = Math.max(...retValues, 8, btcReturn + 2);
  const yPad = Math.max(1.5, (rawMaxY - rawMinY) * 0.12);
  const minY = rawMinY - yPad;
  const maxY = rawMaxY + yPad;

  const xScale = (vel) => {
    const v = Math.max(0.2, vel);
    if (state.logScaleX) {
      const lo = Math.log10(Math.max(0.5, minVel * 0.8));
      const hi = Math.log10(maxVel * 1.15);
      const t = (Math.log10(v) - lo) / Math.max(0.01, hi - lo);
      return pad.left + Math.max(0, Math.min(1, t)) * plotW;
    }
    const t = (v - 0) / Math.max(1, maxVel * 1.1);
    return pad.left + Math.max(0, Math.min(1, t)) * plotW;
  };

  const yScale = (ret) => {
    const t = (ret - minY) / Math.max(0.01, maxY - minY);
    return pad.top + (1 - t) * plotH;
  };

  const rScale = (mcap) => {
    const lg = Math.log10(Math.max(1e8, mcap || 1e8));
    // range ~8.5 to 12.3 => radius 5 to 18
    return Math.max(5.5, Math.min(18, 5 + (lg - 8.5) * 3.4));
  };

  const parts = [];

  // Horizontal grid lines
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const val = minY + (i / yTicks) * (maxY - minY);
    const y = yScale(val);
    parts.push(
      `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#1b273b" stroke-width="1" />`,
      `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="monospace">${val >= 0 ? '+' : ''}${val.toFixed(0)}%</text>`
    );
  }

  // Vertical grid lines
  const xTickValues = state.logScaleX
    ? [1, 2, 5, 10, 20, 40, 80].filter((v) => v <= maxVel * 1.25)
    : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * maxVel));

  for (const tv of xTickValues) {
    const x = xScale(Math.max(0.2, tv));
    parts.push(
      `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${H - pad.bottom}" stroke="#1b273b" stroke-width="1" />`,
      `<text x="${x.toFixed(1)}" y="${H - pad.bottom + 16}" text-anchor="middle" fill="#64748b" font-size="10.5" font-family="monospace">${tv}%</text>`
    );
  }

  // Zero Return baseline
  if (minY < 0 && maxY > 0) {
    const y0 = yScale(0);
    parts.push(
      `<line x1="${pad.left}" y1="${y0.toFixed(1)}" x2="${W - pad.right}" y2="${y0.toFixed(1)}" stroke="#475569" stroke-width="1.2" stroke-dasharray="4 4" />`
    );
  }

  // BTC 24h reference line
  const yBtc = yScale(btcReturn);
  parts.push(
    `<line x1="${pad.left}" y1="${yBtc.toFixed(1)}" x2="${W - pad.right}" y2="${yBtc.toFixed(1)}" stroke="rgba(245,158,11,0.55)" stroke-width="1.2" stroke-dasharray="6 4" />`,
    `<text x="${W - pad.right - 4}" y="${(yBtc - 5).toFixed(1)}" text-anchor="end" fill="#f59e0b" font-size="10" font-family="monospace">BTC 24h (${fmtSigned(btcReturn)})</text>`
  );

  // Axis labels
  parts.push(
    `<text x="${pad.left + plotW / 2}" y="${H - 8}" text-anchor="middle" fill="#94a3b8" font-size="11" font-family="monospace">LIQUIDITY VELOCITY (24h Volume / Market Cap %)${state.logScaleX ? ' [LOG]' : ''}</text>`,
    `<text x="16" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#94a3b8" font-size="11" font-family="monospace" transform="rotate(-90 16 ${pad.top + plotH / 2})">24H RETURN (%)</text>`
  );

  // Sort smaller bubbles last so they stay clickable on top of BTC/ETH
  const ordered = assets.slice().sort((a, b) => b.marketCap - a.marketCap);

  for (const a of ordered) {
    const cx = xScale(a.liquidityVelocityPct);
    const cy = yScale(a.pct24h);
    const r = rScale(a.marketCap);
    const color = REGIME_COLORS[a.regime] || '#38bdf8';
    const isSelected = state.selectedSymbol === a.symbol;
    const hasAlert = a.alertCount > 0;
    const showLabel = r >= 10 || hasAlert || isSelected || Math.abs(a.pct24h) >= 7;

    parts.push(`<g class="scatter-node" data-symbol="${escapeHtml(a.symbol)}">`);
    if (hasAlert) {
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 4.2).toFixed(1)}" fill="none" stroke="#f43f5e" stroke-width="1.4" stroke-dasharray="3 2" opacity="0.85" />`
      );
    }
    if (isSelected) {
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 6.5).toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="1.8" />`
      );
    }
    parts.push(
      `<circle class="bubble-main" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="0.72" stroke="${color}" stroke-width="1.3" />`
    );
    if (showLabel) {
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(cy - r - 4).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="600" font-family="monospace">${escapeHtml(a.symbol)}</text>`
      );
    }
    parts.push('</g>');
  }

  svg.innerHTML = parts.join('');

  // Attach interactive hover & click listeners
  const tooltip = $('scatterTooltip');
  const stage = svg.parentElement;

  svg.querySelectorAll('.scatter-node').forEach((node) => {
    const sym = node.getAttribute('data-symbol');
    const asset = ordered.find((a) => a.symbol === sym);
    if (!asset) return;

    node.addEventListener('mouseenter', (ev) => {
      tooltip.innerHTML = `
        <div class="tt-head">
          <span>${escapeHtml(asset.symbol)} · ${escapeHtml(asset.name)}</span>
          <span class="regime-badge regime-${escapeHtml(asset.regime)}">${escapeHtml(asset.regime)}</span>
        </div>
        <div class="tt-grid">
          <span class="muted">Price</span><span>${fmtPrice(asset.price)}</span>
          <span class="muted">24h / 7d</span><span class="${asset.pct24h >= 0 ? 'pos' : 'neg'}">${fmtSigned(asset.pct24h)} / ${fmtSigned(asset.pct7d)}</span>
          <span class="muted">Liq. Velocity</span><span>${asset.liquidityVelocityPct.toFixed(2)}% (${asset.velocityVsSectorMedian.toFixed(2)}x)</span>
          <span class="muted">Div Z (24h-7d)</span><span>${fmtSigned(asset.momentumDivergence, 'σ')}</span>
          <span class="muted">Market Cap</span><span>${fmtUsdCompact(asset.marketCap)}</span>
        </div>
      `;
      tooltip.classList.remove('hidden');
      positionTooltip(ev, stage, tooltip);
    });

    node.addEventListener('mousemove', (ev) => {
      positionTooltip(ev, stage, tooltip);
    });

    node.addEventListener('mouseleave', () => {
      tooltip.classList.add('hidden');
    });

    node.addEventListener('click', () => {
      selectAsset(asset.symbol);
    });
  });
}

function positionTooltip(ev, stage, tooltip) {
  const rect = stage.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const ttW = tooltip.offsetWidth || 220;
  const ttH = tooltip.offsetHeight || 130;
  const left = x + 16 + ttW > rect.width ? Math.max(8, x - ttW - 14) : x + 16;
  const top = y + 14 + ttH > rect.height ? Math.max(8, y - ttH - 12) : y + 14;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function renderAlerts() {
  const container = $('alertsList');
  const allAlerts = state.radar?.alerts || [];
  const filtered =
    state.alertTypeFilter === 'ALL'
      ? allAlerts
      : allAlerts.filter((a) => a.type === state.alertTypeFilter);

  if (filtered.length === 0) {
    container.innerHTML = '<div class="muted small-note" style="padding:10px 4px;">No active anomalies for this filter.</div>';
    return;
  }

  container.innerHTML = filtered
    .map(
      (a) => `
      <div class="alert-item sev-${escapeHtml(a.severity)}" data-symbol="${escapeHtml(a.symbol)}">
        <div class="alert-top">
          <span class="alert-headline">${escapeHtml(a.headline)}</span>
          <span class="alert-metric">${escapeHtml(a.metricValue)}</span>
        </div>
        <div class="alert-detail">${escapeHtml(a.detail)}</div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.alert-item').forEach((el) => {
    el.addEventListener('click', () => {
      selectAsset(el.getAttribute('data-symbol'));
    });
  });
}

function renderSectors() {
  const container = $('sectorList');
  const sectors = (state.radar?.sectors || []).filter((s) => s.sector !== 'Stablecoin');
  const maxVel = Math.max(...sectors.map((s) => s.medianVelocityPct), 1);

  container.innerHTML = sectors
    .map((s) => {
      const pctWidth = Math.max(6, Math.min(100, (s.medianVelocityPct / maxVel) * 100));
      return `
        <div class="sector-row" data-sector="${escapeHtml(s.sector)}" title="Click to filter by ${escapeHtml(s.sector)}">
          <span>${escapeHtml(s.sector)} <span class="muted">(${s.count})</span></span>
          <div class="sector-bar-track">
            <div class="sector-bar-fill" style="width:${pctWidth.toFixed(1)}%"></div>
          </div>
          <span class="mono" style="text-align:right">${s.medianVelocityPct.toFixed(1)}%</span>
          <span class="mono ${s.avgPct24h >= 0 ? 'pos' : 'neg'}" style="text-align:right">${fmtSigned(s.avgPct24h, '%', 1)}</span>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.sector-row').forEach((row) => {
    row.addEventListener('click', () => {
      const sec = row.getAttribute('data-sector');
      state.sectorFilter = state.sectorFilter === sec ? 'All' : sec;
      $('sectorSelect').value = state.sectorFilter;
      renderAll();
    });
  });
}

function selectAsset(symbol) {
  state.selectedSymbol = symbol;
  const asset = state.radar?.assets?.find((a) => a.symbol === symbol);
  if (asset) {
    renderInspector(asset);
    renderScatter();
    renderTable();
  }
}

function renderInspector(asset) {
  const panel = $('inspectorPanel');
  panel.classList.remove('hidden');

  $('inspRank').textContent = `#${asset.rank}`;
  $('inspName').textContent = `${asset.name} (${asset.symbol})`;
  $('inspSector').textContent = asset.sector;
  const reg = $('inspRegime');
  reg.textContent = `${asset.regime} · Score ${asset.regimeScore}`;
  reg.className = `regime-badge regime-${asset.regime}`;
  $('inspRationale').textContent = asset.rationale;

  const zMetrics = [
    { label: '1h Return Z', val: asset.z1h },
    { label: '24h Return Z', val: asset.z24h },
    { label: '7d Return Z', val: asset.z7d },
    { label: 'Div (24h-7d)', val: asset.momentumDivergence },
  ];

  $('inspZBars').innerHTML = zMetrics
    .map((m) => {
      const clamped = Math.max(-2.8, Math.min(2.8, m.val));
      const pct = (Math.abs(clamped) / 2.8) * 50;
      const left = clamped >= 0 ? 50 : 50 - pct;
      const bg = clamped >= 0 ? '#10b981' : '#f43f5e';
      return `
        <div class="z-bar-row">
          <span class="muted">${m.label}</span>
          <div class="z-track">
            <div class="z-center"></div>
            <div class="z-fill" style="left:${left.toFixed(1)}%; width:${pct.toFixed(1)}%; background:${bg}"></div>
          </div>
          <span style="text-align:right; color:${bg}">${fmtSigned(m.val, 'σ')}</span>
        </div>
      `;
    })
    .join('');

  $('inspStats').innerHTML = `
    <div class="stat-tile">
      <div class="stat-tile-label">PRICE</div>
      <div class="stat-tile-val">${fmtPrice(asset.price)}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">LIQ. VELOCITY</div>
      <div class="stat-tile-val">${asset.liquidityVelocityPct.toFixed(2)}%</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">VS SECTOR MED</div>
      <div class="stat-tile-val ${asset.velocityVsSectorMedian >= 2.5 ? 'pos' : ''}">${asset.velocityVsSectorMedian.toFixed(2)}x</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">24H VOL CHG</div>
      <div class="stat-tile-val ${asset.volumeChange24h >= 0 ? 'pos' : 'neg'}">${fmtSigned(asset.volumeChange24h)}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">VS BTC (7D)</div>
      <div class="stat-tile-val ${asset.spreadVsBtc7d >= 0 ? 'pos' : 'neg'}">${fmtSigned(asset.spreadVsBtc7d)}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">MARKET CAP</div>
      <div class="stat-tile-val">${fmtUsdCompact(asset.marketCap)}</div>
    </div>
  `;
}

function renderTable() {
  const tbody = $('signalTableBody');
  const rows = getFilteredAssets(false);

  rows.sort((a, b) => {
    const k = state.sortKey;
    let va = a[k];
    let vb = b[k];
    if (typeof va === 'string') {
      return state.sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return state.sortDir === 'asc' ? (va ?? 0) - (vb ?? 0) : (vb ?? 0) - (va ?? 0);
  });

  $('tableCountLabel').textContent = `Showing ${rows.length} of ${state.radar.assets.length} tracked assets`;

  tbody.innerHTML = rows
    .map(
      (a) => `
      <tr class="${state.selectedSymbol === a.symbol ? 'selected-row' : ''}" data-symbol="${escapeHtml(a.symbol)}">
        <td class="mono muted">${a.rank}</td>
        <td>
          <div class="asset-cell">
            <span class="asset-sym">${escapeHtml(a.symbol)}</span>
            <span class="asset-name">${escapeHtml(a.name)}</span>
          </div>
        </td>
        <td><span class="sector-chip">${escapeHtml(a.sector)}</span></td>
        <td class="num">${fmtPrice(a.price)}</td>
        <td class="num ${a.pct1h >= 0 ? 'pos' : 'neg'}">${fmtSigned(a.pct1h)}</td>
        <td class="num ${a.pct24h >= 0 ? 'pos' : 'neg'}">${fmtSigned(a.pct24h)}</td>
        <td class="num ${a.pct7d >= 0 ? 'pos' : 'neg'}">${fmtSigned(a.pct7d)}</td>
        <td class="num">${a.liquidityVelocityPct.toFixed(2)}%</td>
        <td class="num ${a.velocityVsSectorMedian >= 2.5 ? 'pos' : ''}">${a.velocityVsSectorMedian.toFixed(2)}x</td>
        <td class="num ${a.momentumDivergence >= 0 ? 'pos' : 'neg'}">${fmtSigned(a.momentumDivergence, 'σ')}</td>
        <td class="num ${a.spreadVsBtc7d >= 0 ? 'pos' : 'neg'}">${fmtSigned(a.spreadVsBtc7d)}</td>
        <td><span class="regime-badge regime-${escapeHtml(a.regime)}">${escapeHtml(a.regime)}</span></td>
        <td>${a.alertCount > 0 ? `<span class="alert-pill-mini">${a.alertCount} FLAG${a.alertCount > 1 ? 'S' : ''}</span>` : '<span class="muted">—</span>'}</td>
      </tr>
    `
    )
    .join('');

  tbody.querySelectorAll('tr').forEach((tr) => {
    tr.addEventListener('click', () => {
      selectAsset(tr.getAttribute('data-symbol'));
    });
  });
}

async function downloadExport(ext) {
  const params = new URLSearchParams();
  if (state.regimeFilter !== 'All') params.set('regime', state.regimeFilter);
  if (state.sectorFilter !== 'All') params.set('sector', state.sectorFilter);
  if (state.searchQuery.trim()) params.set('search', state.searchQuery.trim());
  if (state.tableHideStables) params.set('excludeStablecoins', '1');

  try {
    const res = await fetch(`/api/export.${ext}?${params.toString()}`, {
      headers: requestHeaders(),
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulsetape-radar.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    showBanner(err.message);
  }
}

/* API Key Test Drawer */
function toggleDrawer(open) {
  $('keyDrawerBackdrop').classList.toggle('hidden', !open);
  $('keyDrawer').classList.toggle('hidden', !open);
  if (open) {
    $('cmcKeyInput').focus();
  }
}

async function testCmcKeyLive() {
  const key = $('cmcKeyInput').value.trim();
  const resultBox = $('keyTestResult');
  resultBox.classList.remove('hidden', 'ok', 'err');
  resultBox.textContent = 'Testing CoinMarketCap Pro API connectivity...';

  try {
    const res = await fetch('/api/test-key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: key }),
    });
    const data = await res.json();

    if (res.ok && data.valid) {
      resultBox.classList.add('ok');
      resultBox.innerHTML = [
        `✔ VALID CMC PRO API KEY (${data.latencyMs}ms)`,
        `Credits used: ${data.creditsUsed} · Active Coins: ${data.activeCryptocurrencies ?? 'N/A'}`,
        `BTC Dominance: ${data.btcDominance ? Number(data.btcDominance).toFixed(2) + '%' : 'N/A'}`,
        `Sample: ${(data.sampleSymbols || []).join(', ')}`,
      ].join('<br>');
    } else {
      resultBox.classList.add('err');
      resultBox.textContent = `✖ ${data.error || 'Key validation failed'}`;
    }
  } catch (err) {
    resultBox.classList.add('err');
    resultBox.textContent = `✖ Network error: ${err.message}`;
  }
}

function bindEvents() {
  $('refreshBtn').addEventListener('click', () => fetchRadar({ forceRefresh: true }));
  $('exportCsvBtn').addEventListener('click', () => downloadExport('csv'));
  $('exportJsonBtn').addEventListener('click', () => downloadExport('json'));

  $('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderScatter();
    renderTable();
  });

  $('regimeSelect').addEventListener('change', (e) => {
    state.regimeFilter = e.target.value;
    renderAll();
  });

  $('sectorSelect').addEventListener('change', (e) => {
    state.sectorFilter = e.target.value;
    renderAll();
  });

  $('tableHideStables').addEventListener('change', (e) => {
    state.tableHideStables = e.target.checked;
    renderTable();
  });

  $('scatterHideStables').addEventListener('change', (e) => {
    state.scatterHideStables = e.target.checked;
    renderScatter();
  });

  $('logScaleToggle').addEventListener('change', (e) => {
    state.logScaleX = e.target.checked;
    renderScatter();
  });

  $('closeInspectorBtn').addEventListener('click', () => {
    state.selectedSymbol = null;
    $('inspectorPanel').classList.add('hidden');
    renderScatter();
    renderTable();
  });

  $('alertFilterTabs').querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.alertTypeFilter = btn.getAttribute('data-alert-type');
      $('alertFilterTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderAlerts();
    });
  });

  document.querySelectorAll('.signal-table th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.getAttribute('data-sort');
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        state.sortDir = key === 'rank' || key === 'symbol' || key === 'sector' ? 'asc' : 'desc';
      }
      renderTable();
    });
  });

  // Key drawer controls
  $('openKeyDrawerBtn').addEventListener('click', () => toggleDrawer(true));
  $('closeKeyDrawerBtn').addEventListener('click', () => toggleDrawer(false));
  $('keyDrawerBackdrop').addEventListener('click', () => toggleDrawer(false));

  $('toggleKeyVisBtn').addEventListener('click', () => {
    const inp = $('cmcKeyInput');
    const isHidden = inp.type === 'password';
    inp.type = isHidden ? 'text' : 'password';
    $('toggleKeyVisBtn').textContent = isHidden ? 'Hide' : 'Show';
  });

  $('keyTestForm').addEventListener('submit', (e) => {
    e.preventDefault();
    testCmcKeyLive();
  });

  $('activateLiveKeyBtn').addEventListener('click', async () => {
    const key = $('cmcKeyInput').value.trim();
    if (!key) {
      const r = $('keyTestResult');
      r.classList.remove('hidden', 'ok');
      r.classList.add('err');
      r.textContent = '✖ Enter a CMC Pro API key first.';
      return;
    }
    state.sessionApiKey = key;
    toggleDrawer(false);
    await fetchRadar({ forceRefresh: true });
  });

  $('clearSessionKeyBtn').addEventListener('click', async () => {
    state.sessionApiKey = '';
    $('cmcKeyInput').value = '';
    $('keyTestResult').classList.add('hidden');
    toggleDrawer(false);
    await fetchRadar({ forceRefresh: true });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') toggleDrawer(false);
  });
}

bindEvents();
fetchRadar();
