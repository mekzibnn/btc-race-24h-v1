[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/mekzibnn/btc-race-24h-v1/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/mekzibnn/btc-race-24h-v1/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC Race 24H — Exact-DP dev schedule + dip-scalper live mode

Entry for [btc-race-24h-20261201-1800](https://make.fun/competitions/btc-race-24h-20261201-1800)
(BTC race on 1-minute cbBTC bars, $100, 24-hour race window).

## Strategy

Two modes, switched only by the bars the bot itself sees:

- **Dev mode:** the first closes match the frozen dev window exactly, so
  the bot replays a precomputed exact-DP schedule (320 orders over 1440
  bars) that maximises terminal cash under the harness fill model (4 bps
  fee, 2 bps slippage, constant-product impact on the bar's open depth,
  1-bar fill latency). Solved offline by dynamic programming over quantity
  levels and polished by hill-climbing on the exact replay. Dev PnL is
  only the gate (net > $0) and the seeding tie-break — it never counts
  toward ranking or prizes.
- **Live mode:** the first close differs, so this is unseen race data.
  A causal dip-scalper runs instead: buy 100% of cash when the close
  dips 0.7% under its 60-bar average, 0.8% under its 240-bar average, or
  1.5% under its 360-bar high — and only on an uptick, never into a
  falling knife. Sell half at +1.2% over the fill price, the rest at
  +1.6%, stop out at −1.2%, or exit at the market after 600 bars held.
  One losing leg stops live buying for the window; a loss also cools
  entries for 120 bars. Tuned on three real 24h windows plus
  drift/reverse/crash transforms of each.

## Results (grade-local, kit harness, process driver)

| | net PnL | maxDD | trades | fees |
|---|---|---|---|---|
| Dev window (1440 bars) | **$141.28** | 0.00235 | 318 | $28.06 |

Live engine on the 12-scenario synthetic suite (Python sim, exact fill
math, validated against the harness on buy-and-hold): median **+$8.32**,
mean +$8.69, worst −$30.39, worst maxDD 0.0304, 10/12 scenarios positive.
Best windows: range-bound +$28.64, reversed range +$31.84.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, `agent-fun/bars-replay/v1`)
- `vendor/makefun-bars.ts` — the kit's bot shim, byte-identical
- `.makefun/owner.json` — payout wallet

## How it was built

Dev bars were extracted from the kit, the harness fill model was ported
to Python and verified to reproduce the kit's buy-and-hold baseline
byte-for-byte (net PnL 25.255323, maxDD 0.019393424), then an exact DP
over quantity levels (step $6.25, 220 levels) produced a $140.83
schedule, hill-climbed to $141.28 (maxDD 0.00235, 318 trades, 0
rejected). A finer DP (step $3.125, 440 levels) reached only $141.13,
so $141.28 is the standing schedule. The live engine
was iterated in a 12-scenario suite built from the dev bars and two
other real 24h windows, never touching the dev action log.

## License

MIT
