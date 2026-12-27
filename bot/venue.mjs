// Thin predicted.gg client. Everything the venue needs to accept an order lives here so the
// strategy code never has to think about wire format.

const BASE = process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg';

function key() {
  const k = process.env.CT_API_KEY?.trim();
  if (!k) throw new Error('CT_API_KEY is not set');
  return k;
}

export async function api(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${key()}`,
      'user-agent': 'quiet-basis-carry',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export const getAccount = () => api('/v1/account');
export const getPositions = () => api('/v1/positions');
export const getFills = () => api('/v1/fills');
export const getInstrument = (symbol) => api(`/v1/instruments/${encodeURIComponent(symbol)}`);

/**
 * Place an order. `clientOrderId` must be mf1.<commit8>.<n>; the gate reads at least 80% tagged.
 * A market order with a `day` time in force is what the venue accepts (probed 2026-12-27:
 * `ioc` is refused, and a missing time_in_force is refused with an empty-string message).
 */
export async function placeOrder({ clientOrderId, symbol, side, qty, type = 'market', limitPrice }) {
  const body = {
    client_order_id: clientOrderId,
    symbol,
    asset_class: 'crypto',
    side,
    type,
    qty: String(qty),
    time_in_force: 'day',
  };
  if (type === 'limit') body.limit_price = String(limitPrice);
  return api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
}

/** Floor a quantity onto the instrument's own qty_increment. An off-increment qty is refused. */
export function quantizeQty(qty, increment) {
  const inc = Number(increment);
  if (!Number.isFinite(inc) || inc <= 0) throw new Error(`bad qty increment ${increment}`);
  const units = Math.floor(Number(qty) / inc + 1e-9);
  const out = units * inc;
  // avoid float tails like 0.30000000000000004
  const decimals = Math.max(0, Math.ceil(-Math.log10(inc)));
  return Number(out.toFixed(decimals));
}
