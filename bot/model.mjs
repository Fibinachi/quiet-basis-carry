// Pure ranking logic. No I/O, so it can be unit-tested against an independent reference.
//
// The trade: rank the three perps by trailing funding, receive funding on the highest-paying one
// (go short), pay it on the lowest (go long). Both legs are crypto perpetuals, so the book stays
// in class and is dollar-neutral enough that market beta mostly cancels; what is left is the
// funding stream minus fees.

import { FUNDING_LOOKBACK_HOURS, REBALANCE_HOURS, LEG_WEIGHT, MIN_FUNDING_SPREAD } from './config.mjs';

/** Mean of a numeric array; null for an empty array. */
export function mean(xs) {
  if (!Array.isArray(xs) || xs.length === 0) return null;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/**
 * Average funding per symbol over the trailing window ending at `nowMs`, given a map of
 * symbol -> [{t, rate}] sorted ascending by t.
 * Returns symbol -> mean rate, or null when a symbol has no observations in the window.
 */
export function trailingFunding(historyBySymbol, nowMs, lookbackHours = FUNDING_LOOKBACK_HOURS) {
  const from = nowMs - lookbackHours * 3600 * 1000;
  const out = {};
  for (const [symbol, rows] of Object.entries(historyBySymbol)) {
    const rates = [];
    for (const r of rows) {
      if (r.t > from && r.t <= nowMs) rates.push(r.rate);
    }
    const m = mean(rates);
    if (m !== null) out[symbol] = m;
  }
  return out;
}

/**
 * Choose the target book.
 *
 * Returns { positions: {symbol: weight}, short, long, spread } where weight is a signed fraction
 * of equity. An empty positions map means go flat (no qualifying spread).
 */
export function chooseBook(avgFunding, legWeight = LEG_WEIGHT) {
  const entries = Object.entries(avgFunding).filter(([, v]) => Number.isFinite(v));
  if (entries.length < 2) return { positions: {}, short: null, long: null, spread: null };

  entries.sort((a, b) => a[1] - b[1]);
  const [longSym, longRate] = entries[0];
  const [shortSym, shortRate] = entries[entries.length - 1];
  const spread = shortRate - longRate;

  if (!(spread > MIN_FUNDING_SPREAD)) {
    return { positions: {}, short: null, long: null, spread };
  }
  return {
    positions: { [shortSym]: -legWeight, [longSym]: +legWeight },
    short: shortSym,
    long: longSym,
    spread,
  };
}

/** True when this bar index is a scheduled rebalance point. */
export function isRebalanceBar(barIndex, rebalanceHours = REBALANCE_HOURS) {
  return Number.isInteger(barIndex) && barIndex >= 0 && barIndex % rebalanceHours === 0;
}

/**
 * Turnover between two books, as the sum of absolute weight changes. This is what the venue
 * charges fees on, so it is the number the cost model uses.
 */
export function turnover(fromPositions, toPositions) {
  const symbols = new Set([...Object.keys(fromPositions), ...Object.keys(toPositions)]);
  let total = 0;
  for (const s of symbols) total += Math.abs((toPositions[s] ?? 0) - (fromPositions[s] ?? 0));
  return total;
}

/** Expected fee cost of a move, in equity fraction. */
export function feeCost(fromPositions, toPositions, feePerSide) {
  return turnover(fromPositions, toPositions) * feePerSide;
}
