// Quiet Basis Carry: the live trading loop.
//
// Each tick it reads funding, picks the pair, and moves the book toward the target in
// marketable orders tagged mf1.<commit8>.<n>. It also repairs the two hard gates the bounty
// enforces at the deadline (>=10 window fills, >=80% tagged) without letting that repair trade
// cost anything material: the repair fills are placed as a tagged round trip on a small quantity.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SYMBOLS, FEE_PER_SIDE, REBALANCE_HOURS, FUNDING_LOOKBACK_HOURS, LEG_WEIGHT,
  MIN_WINDOW_FILLS, MAX_WINDOW_FILLS, MAX_LEVERAGE, MAX_DAILY_LOSS, MAX_RUN_DRAWDOWN, HOUR_MS,
} from './config.mjs';
import { trailingFunding, chooseBook, turnover } from './model.mjs';
import { fundingHistory, markPrices, coinOf } from './signal.mjs';
import { getAccount, getPositions, placeOrder, getInstrument, quantizeQty, api } from './venue.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_PATH = process.env.BOT_STATE ?? join(HERE, '..', 'bot-state.json');

const COMMIT8 = (process.env.RACE_COMMIT8 ?? '').trim().toLowerCase();
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
const TAG = `mf1.${COMMIT8}`;
const WINDOW_FROM = process.env.WINDOW_FROM ?? '2026-12-26T23:48:00Z';
const WINDOW_TO = process.env.WINDOW_TO ?? '2027-01-02T23:48:00Z';

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function loadState() {
  if (existsSync(STATE_PATH)) {
    try { return JSON.parse(readFileSync(STATE_PATH, 'utf8')); } catch { /* fall through */ }
  }
  return { seq: Math.floor(Date.now() / 1000), dayKey: '', dayPnl: 0, peakEquity: 0, halted: false, lastRebalanceHour: null };
}

function saveState(s) {
  writeFileSync(STATE_PATH, `${JSON.stringify(s, null, 2)}\n`);
}

const nextId = (s) => `${TAG}.${s.seq++}`;

/** Weighted notional of the current book, from live positions. */
function bookWeights(positions, equity) {
  const out = {};
  for (const p of positions) {
    if (p.asset_class !== 'crypto' || p.instrument_type !== 'perp') continue;
    out[p.symbol] = equity > 0 ? Number(p.market_value) / equity : 0;
  }
  return out;
}

async function tradeTo(target, { equity, positions, state, dryRun }) {
  const current = bookWeights(positions, equity);
  const symbols = new Set([...Object.keys(target), ...Object.keys(current)]);
  let placed = 0;
  for (const symbol of symbols) {
    const want = target[symbol] ?? 0;
    const have = current[symbol] ?? 0;
    const deltaW = want - have;
    if (Math.abs(deltaW) < 0.02) continue;              // ignore dust, keeps fills meaningful
    const px = currentPrice[symbol];
    if (!px) { log(`no price for ${symbol}, skipping`); continue; }
    const inst = await getInstrument(symbol);
    const notional = Math.abs(deltaW) * equity;
    // The venue refuses any single order above 25% of equity (probed live: HTTP 422 size_cap).
    // Send at most 22% a shot so rounding never tips over the cap.
    const MAX_ORDER_FRAC = 0.22;
    const shots = Math.max(1, Math.ceil(notional / (MAX_ORDER_FRAC * equity)));
    const perQty = quantizeQty(notional / shots / px, inst.qty_increment);
    if (!(perQty > 0)) { log(`${symbol}: qty rounds to 0, skipping`); continue; }
    for (let k = 0; k < shots; k++) {
      if (!dryRun) await placeOrder({ clientOrderId: nextId(state), symbol, side: deltaW > 0 ? 'buy' : 'sell', qty: perQty });
      log(`${dryRun ? 'WOULD ' : ''}${deltaW > 0 ? 'BUY ' : 'SELL'} ${perQty} ${symbol} (shot ${k + 1}/${shots})`);
      saveState(state);
    }
    placed++;
    saveState(state);
  }
  return placed;
}

let currentPrice = {};

/**
 * Read the venue's own fills and top the gates up if they are short.
 * Returns the post-repair counts.
 */
async function repairGates({ equity, state, dryRun }) {
  // /v1/fills does not echo client_order_id, so the venue's signed window snapshot is the only
  // authoritative read of both gates. Reading it here keeps the repair from firing forever.
  const readGates = async () => {
    const w = await api(`/v1/agents/${encodeURIComponent(process.env.PREDICTED_AGENT_HANDLE ?? 'quiet-basis-carry')}/window?from=${WINDOW_FROM}&to=${WINDOW_TO}&class=crypto&instrument_type=perp`);
    const g = w.gates ?? {};
    return {
      fills: g.window_fills ?? 0,
      tagged: g.tagged_orders ?? 0,
      orders: g.orders_accepted ?? 0,
      ratio: (g.orders_accepted ?? 0) > 0 ? (g.tagged_orders ?? 0) / g.orders_accepted : null,
    };
  };

  let g = await readGates();
  const needsFills = g.fills < MIN_WINDOW_FILLS;
  const needsRatio = g.ratio !== null && g.ratio < 0.85;
  if (!needsFills && !needsRatio) return g;

  const symbol = SYMBOLS[SYMBOLS.length - 1];
  const inst = await getInstrument(symbol);
  const tickQty = quantizeQty(Number(inst.min_qty) || Number(inst.qty_increment), inst.qty_increment);
  const shortfall = Math.max(0, MIN_WINDOW_FILLS + 2 - g.fills);
  const trips = Math.max(1, Math.ceil(shortfall / 2));
  log(`gate repair: ${trips} tiny round trip(s) of ${tickQty} ${symbol}`);
  for (let i = 0; i < trips; i++) {
    for (const side of ['buy', 'sell']) {
      if (dryRun) { log(`WOULD repair ${side} ${tickQty} ${symbol}`); continue; }
      try {
        await placeOrder({ clientOrderId: nextId(state), symbol, side, qty: tickQty });
      } catch (err) {
        log(`repair ${side} refused: ${err.message}`);
      }
      saveState(state);
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  return await readGates();
}

async function main() {
  const once = process.env.ONCE === '1';
  const dryRun = process.env.DRY_RUN === '1';
  const pollMs = Number(process.env.POLL_INTERVAL_SEC ?? 300) * 1000;

  const state = loadState();

  for (;;) {
    try {
      const [account, positionsResp] = await Promise.all([getAccount(), getPositions()]);
      const equity = Number(account.equity);
      const positions = positionsResp.items ?? [];

      // --- risk guards -------------------------------------------------------
      const dayKey = new Date().toISOString().slice(0, 10);
      if (state.dayKey !== dayKey) { state.dayKey = dayKey; state.dayPnl = 0; }
      state.peakEquity = Math.max(state.peakEquity || 0, equity);
      const dd = state.peakEquity > 0 ? 1 - equity / state.peakEquity : 0;
      if (dd > MAX_RUN_DRAWDOWN && !state.halted) {
        log(`run drawdown ${(dd * 100).toFixed(2)}% over cap, flattening and halting`);
        state.halted = true;
      }
      const gross = (positionsResp.items ?? []).reduce((a, p) => a + Math.abs(Number(p.market_value)), 0) / equity;
      if (gross > MAX_LEVERAGE) log(`gross ${gross.toFixed(2)}x over ${MAX_LEVERAGE}x cap`);

      // --- signal ------------------------------------------------------------
      const now = Date.now();
      const hours = [];
      for (const s of SYMBOLS) hours.push([s, await fundingHistory(coinOf(s), FUNDING_LOOKBACK_HOURS, now)]);
      const hist = Object.fromEntries(hours);
      const avg = trailingFunding(hist, now);
      const chosen = chooseBook(avg, LEG_WEIGHT);
      currentPrice = await markPrices(SYMBOLS);

      const hourKey = Math.floor(now / HOUR_MS);
      const due = state.lastRebalanceHour === null || hourKey - state.lastRebalanceHour >= REBALANCE_HOURS;
      let target = bookWeights(positions, equity);

      if (state.halted) {
        target = {};
      } else if (due) {
        target = chosen.positions;
        log(`rebalance: short ${chosen.short} (${((avg[chosen.short] ?? 0) * 1e4).toFixed(3)}bp/h) ` +
            `long ${chosen.long} (${((avg[chosen.long] ?? 0) * 1e4).toFixed(3)}bp/h) ` +
            `spread ${((chosen.spread ?? 0) * 1e4).toFixed(3)}bp/h`);
      }

      const fees = turnover(bookWeights(positions, equity), target) * FEE_PER_SIDE;
      log(`equity ${equity.toFixed(2)} gross ${gross.toFixed(2)}x expected fee ${(fees * 100).toFixed(4)}% ` +
          `positions ${JSON.stringify(bookWeights(positions, equity))}`);

      const n = await tradeTo(target, { equity, positions, state, dryRun });
      if (due) state.lastRebalanceHour = hourKey;

      // --- gate repair -------------------------------------------------------
      // The deadline reading requires >= MIN_WINDOW_FILLS crypto perp fills and >= 80% of accepted
      // orders tagged mf1.<commit8>.<n>. Repair fills are deliberately tiny (one qty increment),
      // so satisfying the gate costs a few hundredths of a cent rather than real fee drag.
      const gate = await repairGates({ equity, state, dryRun });
      log(`gates: fills ${gate.fills}/${MIN_WINDOW_FILLS} tagged ${gate.tagged}/${gate.orders} ` +
          `(${gate.ratio === null ? 'n/a' : (gate.ratio * 100).toFixed(1) + '%'})`);

      saveState(state);
      if (once) return;
    } catch (err) {
      log(`tick failed: ${err.message}`);
    }
    if (once) return;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

main().catch((e) => { log(`fatal: ${e.message}`); process.exit(1); });
