import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CmcClient } from './lib/cmc.mjs';
import { buildRadarAnalytics, filterAssets, toCsv } from './lib/analytics.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/**
 * Lightweight zero-dependency .env loader (only sets keys not already in process.env).
 */
export function loadDotEnv(envPath = path.join(__dirname, '.env')) {
  if (!existsSync(envPath)) return;
  try {
    const raw = readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendText(res, statusCode, text, contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(text);
}

async function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function parseBool(v) {
  return v === '1' || v === 'true' || v === 'yes';
}

function extractRequestApiKey(req) {
  const headerVal = req.headers['x-pulsetape-cmc-key'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  return undefined;
}

export function createAppServer({
  cmcClient = new CmcClient(),
  publicDir = DEFAULT_PUBLIC_DIR,
} = {}) {
  const startedAt = Date.now();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

      // API Routes
      if (pathname === '/api/health' && method === 'GET') {
        const overrideKey = extractRequestApiKey(req);
        return sendJson(res, 200, {
          status: 'ok',
          service: 'pulsetape-cmc-radar',
          version: '1.0.0',
          mode: cmcClient.getMode(overrideKey),
          hasEnvApiKey: Boolean(cmcClient.defaultApiKey),
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
          nodeVersion: process.version,
          cache: cmcClient.getCacheStats(),
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === '/api/radar' && method === 'GET') {
        const limit = Number(url.searchParams.get('limit') || process.env.CMC_LIMIT || 50);
        const convert = url.searchParams.get('convert') || process.env.CMC_CONVERT || 'USD';
        const forceRefresh = parseBool(url.searchParams.get('refresh'));
        const regime = url.searchParams.get('regime') || '';
        const sector = url.searchParams.get('sector') || '';
        const search = url.searchParams.get('search') || '';
        const excludeStablecoins = parseBool(url.searchParams.get('excludeStablecoins'));
        const apiKey = extractRequestApiKey(req);

        const snapshot = await cmcClient.getMarketSnapshot({
          apiKey,
          limit,
          convert,
          forceRefresh,
        });
        const radar = buildRadarAnalytics(snapshot);
        const filteredAssets = filterAssets(radar.assets, {
          regime,
          sector,
          search,
          excludeStablecoins,
        });

        return sendJson(res, 200, {
          ...radar,
          filters: {
            regime: regime || 'All',
            sector: sector || 'All',
            search,
            excludeStablecoins,
            matchedCount: filteredAssets.length,
            totalCount: radar.assets.length,
          },
          assets: filteredAssets,
        });
      }

      if (pathname === '/api/alerts' && method === 'GET') {
        const limit = Number(url.searchParams.get('limit') || process.env.CMC_LIMIT || 50);
        const convert = url.searchParams.get('convert') || process.env.CMC_CONVERT || 'USD';
        const forceRefresh = parseBool(url.searchParams.get('refresh'));
        const severity = (url.searchParams.get('severity') || '').toUpperCase();
        const type = (url.searchParams.get('type') || '').toUpperCase();
        const apiKey = extractRequestApiKey(req);

        const snapshot = await cmcClient.getMarketSnapshot({
          apiKey,
          limit,
          convert,
          forceRefresh,
        });
        const radar = buildRadarAnalytics(snapshot);

        let alerts = radar.alerts;
        if (severity && severity !== 'ALL') {
          alerts = alerts.filter((a) => a.severity === severity);
        }
        if (type && type !== 'ALL') {
          alerts = alerts.filter((a) => a.type === type);
        }

        return sendJson(res, 200, {
          meta: radar.meta,
          totalAlerts: alerts.length,
          highSeverityCount: alerts.filter((a) => a.severity === 'HIGH').length,
          alerts,
        });
      }

      if ((pathname === '/api/export.csv' || pathname === '/api/export.json') && method === 'GET') {
        const limit = Number(url.searchParams.get('limit') || process.env.CMC_LIMIT || 50);
        const convert = url.searchParams.get('convert') || process.env.CMC_CONVERT || 'USD';
        const regime = url.searchParams.get('regime') || '';
        const sector = url.searchParams.get('sector') || '';
        const search = url.searchParams.get('search') || '';
        const excludeStablecoins = parseBool(url.searchParams.get('excludeStablecoins'));
        const apiKey = extractRequestApiKey(req);

        const snapshot = await cmcClient.getMarketSnapshot({
          apiKey,
          limit,
          convert,
          forceRefresh: false,
        });
        const radar = buildRadarAnalytics(snapshot);
        const filtered = filterAssets(radar.assets, {
          regime,
          sector,
          search,
          excludeStablecoins,
        });

        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        if (pathname === '/api/export.csv') {
          const csv = toCsv(filtered);
          return sendText(res, 200, csv, 'text/csv; charset=utf-8', {
            'Content-Disposition': `attachment; filename="pulsetape-radar-${stamp}.csv"`,
          });
        }

        return sendJson(
          res,
          200,
          {
            exportedAt: new Date().toISOString(),
            meta: radar.meta,
            rotation: radar.rotation,
            regimeSummary: radar.regimeSummary,
            alerts: radar.alerts,
            assets: filtered,
          },
          {
            'Content-Disposition': `attachment; filename="pulsetape-radar-${stamp}.json"`,
          }
        );
      }

      if (pathname === '/api/test-key' && method === 'POST') {
        const body = await readJsonBody(req);
        const candidateKey = typeof body?.apiKey === 'string' ? body.apiKey : '';
        const result = await cmcClient.testApiKey(candidateKey);
        return sendJson(res, result.valid ? 200 : 400, {
          ...result,
          persisted: false,
          note: 'Key tested strictly in-memory and never stored on disk or logged.',
        });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
      }

      // Static frontend file serving
      if (method !== 'GET' && method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method Not Allowed' });
      }

      const requested = pathname === '/' ? '/index.html' : pathname;
      const safeRelative = path.normalize(requested).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.resolve(publicDir, `.${safeRelative.startsWith('/') ? '' : '/'}${safeRelative}`);

      if (!filePath.startsWith(path.resolve(publicDir))) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }

      try {
        const content = await fs.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const mime = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': mime,
          'X-Content-Type-Options': 'nosniff',
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          res.end(content);
        }
      } catch (fsErr) {
        if (fsErr.code === 'ENOENT') {
          return sendJson(res, 404, { error: 'Not Found' });
        }
        throw fsErr;
      }
    } catch (err) {
      const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
      sendJson(res, status, {
        error: err.message || 'Internal Server Error',
        cmcErrorCode: err.cmcErrorCode ?? undefined,
      });
    }
  });

  return server;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  loadDotEnv();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3080);
  const cmcClient = new CmcClient({
    apiKey: process.env.CMC_PRO_API_KEY || '',
    ttlMs: Number(process.env.CMC_CACHE_TTL_MS || 60_000),
  });
  const server = createAppServer({ cmcClient });

  server.listen(port, host, () => {
    const modeLabel = cmcClient.getMode() === 'live' ? 'LIVE CMC PRO API' : 'DEMO / REPLAY MODE';
    console.log(
      `[PulseTape] Listening on http://${host}:${port} | Mode: ${modeLabel} | Cache TTL: ${cmcClient.ttlMs}ms`
    );
  });
}
