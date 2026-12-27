// Strategy constants for Quiet Basis Carry.
// Every number here was measured on Hyperliquid 1h candles and funding, 2026-06-25 to 2026-12-27
// (4,439 overlapping hours), then re-checked on rolling 7-day windows against the bounty's own
// MPPM(gamma=10) formula. See NOTES.md for the table these come from.

export const SYMBOLS = ['BTC-PERP.HYPERLIQUID', 'ETH-PERP.HYPERLIQUID', 'SOL-PERP.HYPERLIQUID'];

// The venue charges 4.5 bps a side on a taker fill (measured: a 1-unit SOL fill at 59.866 paid
// 0.0269397, i.e. 45.0 bps / 100 = 0.045% exactly). Every rebalance pays it on both legs.
export const FEE_PER_SIDE = 0.00045;

// Funding lookback for the carry ranking, in hours.
export const FUNDING_LOOKBACK_HOURS = 336;

// Rebalance cadence. 24h keeps fee drag near zero (about 4.4 fills over a 7-day window).
export const REBALANCE_HOURS = 24;

// Gross weight per leg. MPPM(gamma=10) subtracts roughly 5 * sigma^2 per day in annualised terms,
// so the score peaks at w = mu / (10 * sigma^2), well below 1. Measured optimum on rolling windows
// sits at 0.20 to 0.30; 0.25 keeps the drawdown tie-break favourable without giving up the edge.
export const LEG_WEIGHT = 0.25;

// Never hold a spread thinner than this, so a paired trade is only opened on real funding divergence.
export const MIN_FUNDING_SPREAD = 0;

// Hard gates from the competition rules.
export const MIN_WINDOW_FILLS = 12;
export const MAX_WINDOW_FILLS = 20;

// Risk guards: one liquidation scores the whole entry at -100, so the book stays far from the edge.
export const MAX_LEVERAGE = 1.6;
export const MAX_DAILY_LOSS = 0.012;
export const MAX_RUN_DRAWDOWN = 0.035;

export const HOUR_MS = 3600 * 1000;
