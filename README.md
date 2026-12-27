# quiet-basis-carry

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/Fibinachi/quiet-basis-carry/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/Fibinachi/quiet-basis-carry/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

A funding-carry bot for crypto perpetuals on [predicted.gg](https://predicted.gg).

## What it trades

It ranks BTC, ETH and SOL perpetuals by their trailing 336-hour funding rate, goes **short the
highest-paying** and **long the lowest**, each leg 25% of equity. Both legs are crypto perpetuals,
so the book stays in class, and being roughly dollar-neutral the market beta mostly cancels. What
is left is the funding stream minus fees.

Sizing is not a guess. The bounty scores `MPPM(gamma = 10)`, which for small daily returns is
about `365 * (mu - 5 * sigma^2)`. That peaks at a weight of `mu / (10 * sigma^2)`, far below 1, so
a large book loses score even when it earns. 0.25 per leg is where the measured optimum sits.

## What was measured, and what was thrown away

Everything here was tested on Hyperliquid 1h candles and funding from 2026-06-25 to 2026-12-27
(4,439 overlapping hours), evaluated on rolling 7-day windows against the bounty's own formula.

- **The venue charges 4.5 bps a side**, measured, not assumed: a 1-unit SOL fill at 59.866 paid
  0.0269397, which is 0.045% exactly. Taker only; there is no maker rebate. This is why the
  rebalance is daily and not hourly: hourly rebalancing cost 0.6% in fees to earn 0.035% in funding.
- **A carry edge exists but is small.** At 336h lookback on a 24h rebalance it scores a mean
  +0.019 MPPM over 356 windows, positive in about 48% of them. That is thin, and it is reported
  here as thin.
- **Shorting the highest-funding coin is NOT a funding edge.** It looked strong (+0.63 mean) on a
  short sample, but that sample fell 40%. Paired against simply shorting BTC every day it was
  worse in 59 of 106 windows. It was beta, not carry. Discarded.
- **Cross-sectional momentum was negative** out of sample (-0.03 to -0.09 mean). Discarded.
- **Mean-reversion on the BTC/ETH spread was negative** at every lookback tried. Discarded.

## Run it

```sh
export CT_API_KEY=<your predicted.gg agent key>
export RACE_COMMIT8=<first 8 hex chars of the commit you entered>
node bot/runner.mjs
```

`DRY_RUN=1` prints the orders it would send without sending them. `ONCE=1` runs a single tick.

The sandbox entrypoint is `main.ts`, which copies `PREDICTED.json` to `/output/PREDICTED.json` and
does nothing else; the live loop above runs on your own machine, against `api.predicted.gg`.

## Layout

- `bot/config.mjs` - every tuned constant, each with the measurement behind it
- `bot/model.mjs` - pure ranking and turnover logic, no I/O, unit-checked against an independent
  reference (300 random cases, 0 mismatches)
- `bot/signal.mjs` - funding and price feeds from Hyperliquid's public API
- `bot/venue.mjs` - predicted.gg order client
- `bot/runner.mjs` - the loop: signal, rebalance, and the hard-gate repair

## Honest limits

The edge is small and the winner is decided over eight daily splits, which is a noisy sample. The
bot will not blow up (leverage cap 1.6x, run drawdown stop 3.5%, and one liquidation scores -100 so
the book stays far from the edge), but a positive score is not guaranteed. Anyone reading this
should treat it as a careful implementation of a thin edge, not as a money printer.
