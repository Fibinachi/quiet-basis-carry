// Fetches funding history from Hyperliquid's public API and shapes it for the model.
// predicted.gg serves no market data by design; Hyperliquid's public API needs no key.

const INFO = 'https://api.hyperliquid.xyz/info';
const HOUR_MS = 3600 * 1000;

/** Hyperliquid names the coin without the venue suffix: BTC-PERP.HYPERLIQUID -> BTC. */
export function coinOf(symbol) {
  const m = /^(.+?)-PERP\.[A-Z]+$/i.exec(symbol);
  return m ? m[1].toUpperCase() : symbol.toUpperCase();
}

async function post(body) {
  const res = await fetch(INFO, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`hyperliquid HTTP ${res.status}`);
  return res.json();
}

/** Hourly funding for one coin, paged forward, covering `lookbackHours` plus slack. */
export async function fundingHistory(coin, lookbackHours, nowMs = Date.now()) {
  const start = nowMs - (lookbackHours + 48) * HOUR_MS;
  const byTime = new Map();
  let cursor = start;
  for (let page = 0; page < 8; page++) {
    const rows = await post({ type: 'fundingHistory', coin, startTime: cursor });
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) byTime.set(Number(r.time), Number(r.fundingRate));
    const last = Math.max(...rows.map((r) => Number(r.time)));
    if (last >= nowMs - HOUR_MS) break;
    cursor = last + 1;
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, rate]) => ({ t, rate }));
}

/** Current mark prices for every coin we might trade. */
export async function markPrices(symbols) {
  const mids = await post({ type: 'allMids' });
  const out = {};
  for (const s of symbols) {
    const m = mids[coinOf(s)];
    if (m !== undefined) out[s] = Number(m);
  }
  return out;
}
