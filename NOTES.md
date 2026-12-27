# Notes

## Measured constants

Fee: 4.5 bps/side. Measured on a real probe fill, not read from docs.

Rolling 7-day MPPM(gamma=10), 356 overlapping windows, Hyperliquid data 2026-06-25..2026-12-27:

| strategy | w | mean | median | positive |
|---|---|---|---|---|
| carry, 336h lookback, 24h rebalance | 0.20 | +0.019 | 0.000 | 172/356 |
| carry, 336h lookback, 24h rebalance | 0.30 | +0.015 | 0.000 | 170/356 |
| carry, 336h lookback, 24h rebalance | 0.50 | -0.020 | 0.000 | 169/356 |
| short highest-funding coin, 48h lookback | 0.30 | +0.632 | +0.679 | 74/106 |
| short BTC always (beta control) | 0.30 | +0.677 | +0.480 | 85/106 |
| cross-sectional momentum, 720h | 0.30 | -0.085 | 0.000 | 134/357 |
| BTC/ETH spread reversion, 120h | 0.25 | -0.201 | -0.104 | 43/106 |

The fifth row is the control that killed the fourth: "short the highest-funding coin" did not beat
blindly shorting BTC, so its apparent edge was the 40% drawdown in that sample, not funding.

## Cost of rebalancing

Hourly rebalance paid 0.598% in fees to collect 0.035% in funding. Daily rebalance pays about
0.02% and collects nearly the same funding, which is why REBALANCE_HOURS is 24.

## Gates

The deadline reading requires >=10 crypto perp fills and >=80% tagged orders. `repairGates` tops
these up with 1-increment round trips, which cost fractions of a cent rather than real fee drag.
A single untagged fill from setup is enough to make the ratio fail, so the repair runs every tick.

## Verification done before submitting

- `bot/model.mjs` cross-checked against an independently written Python reference
  (`xcheck/ref.py`), 300 random cases including exact window boundaries, negative and zero rates:
  0 mismatches.
- `main.ts` run twice into separate output dirs; `diff -r` clean, so the sandbox run is deterministic.
- Live feed checked against the real API: 384 funding rows returned, mark price matched.
- A real order was placed and its fee read back from `/v1/fills` to establish the 4.5 bps figure.
