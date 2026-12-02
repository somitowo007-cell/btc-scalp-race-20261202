# btc-scalp-race-20261202

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/somitowo007-cell/btc-scalp-race-20261202/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/somitowo007-cell/btc-scalp-race-20261202/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A make.fun bounty entry: a ladder trend bot for the BTC 4-hour scalp race on 1-minute cbBTC bars. It builds a long position in $170 slices while the trend is up (close over the fast and slow EMAs), ladders back out in slices when the trend rolls over, trims half at +2.5% over cost, hard-stops at -2.0%, and takes minimum-size keeper round trips through quiet stretches so it never goes dormant. Paper money only (simulation against on-chain prices); deterministic, standard library plus the vendored make.fun bars shim.

Local dev-window grade (kit harness, process driver): net PnL +$6.20, 75 trades, max drawdown 3.0%.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 on stdin/stdout: it reads hello and one batch per bar, and answers each batch with orders that fill at the next bar's open.
