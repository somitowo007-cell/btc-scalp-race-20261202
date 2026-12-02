// Ladder trend bot for the make.fun BTC 4-hour race (agent-fun/bars-replay/v1).
//
// The bot builds a long position in fixed-size slices while the trend is
// up (close over the slow EMA and over the fast EMA), one slice every few
// bars, and ladders back out in slices when the trend rolls over. Slicing
// keeps the bot trading through the whole window instead of betting the
// account on a single entry, and a hard stop on the whole position caps
// the damage when the trend call is wrong. A small keeper round trip
// covers long flat stretches where no ladder step has filled for a while.
//
// Paper money only; orders fill at the next bar's open per the replay.
// All arithmetic is bigint fixed-point on bar closes: no clock, no
// network, no files, no randomness, so two runs on the same bars agree
// exactly.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// --- tuning constants (basis points unless noted) ---
const FAST_SPAN = 15; // fast EMA span, bars
const SLOW_SPAN = 60; // slow EMA span, bars
const STEP_GAP = 6; // minimum bars between ladder steps
const SLICE = 170_000_000n; // ladder slice, 170 USDC in quote units (6 decimals)
const MAX_WEIGHT_BPS = 8500n; // stop laddering in at this share of equity
const DOWN_BPS = 20n; // trend down: close this far under the slow EMA
const OUT_FRAC_DEN = 4n; // ladder-out step sells qty / OUT_FRAC_DEN
const STOP_BPS = 200n; // hard exit: position value this far under cost
const TRIM_BPS = 250n; // take profit: sell half when value this far over cost
const KEEPER_IDLE = 9; // bars without a fill before the keeper trades (flat only)
const KEEPER_HOLD = 3; // bars the keeper holds before exiting
const KEEPER_BPS = 30n; // keeper exits early on a move this size either way
const MIN_NOTIONAL = 100_000_000n; // 100 USDC, quote units at 6 decimals
const SLIP_BPS = 500; // max slippage the bot accepts on a fill

const SCALE = 1_000_000n; // fixed-point scale for the EMAs

class Ema {
  private value: bigint | null = null;
  private readonly span: number;
  constructor(span: number) {
    this.span = span;
  }
  push(x: bigint): bigint {
    const scaled = x * SCALE;
    if (this.value === null) {
      this.value = scaled;
    } else {
      const diff = scaled - this.value;
      this.value += (diff * 2n) / BigInt(this.span + 1);
    }
    return this.value;
  }
}

const fast = new Ema(FAST_SPAN);
const slow = new Ema(SLOW_SPAN);

let barsSeen = 0;
let barsSinceFill = 0;
let barsHeld = 0;
let keeperTrade = false;
let lastQty = 0n;
let lastCash: bigint | null = null;

await runBars({
  onBatch(state, batch) {
    const symbol = state.hello.symbols[0].symbol;
    const pos = state.positions.get(symbol);
    const qty = pos?.qty ?? 0n;

    if (lastCash !== null && (qty !== lastQty || state.cash !== lastCash)) {
      barsSinceFill = 0;
    }
    lastQty = qty;
    lastCash = state.cash;
    barsSinceFill += 1;

    const bar = batch.bars.find((b) => b.symbol === symbol);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);
    barsSeen += 1;
    const fastNow = fast.push(close);
    const slowNow = slow.push(close);
    if (state.warmingUp || barsSeen <= FAST_SPAN + 5) return [];

    const scaledClose = close * SCALE;
    const trendUp = scaledClose > slowNow && scaledClose > fastNow;
    const trendDown = scaledClose * 10_000n < slowNow * (10_000n - DOWN_BPS);

    const buy = (size: bigint): BuyInput => ({
      side: 'buy',
      symbol,
      notional_quote_units: size < state.cash ? size : state.cash,
      max_slippage_bps: SLIP_BPS,
    });
    const sell = (amount: bigint): SellInput => ({
      side: 'sell',
      symbol,
      qty: amount,
      max_slippage_bps: SLIP_BPS,
    });

    if (qty > 0n && pos !== undefined) {
      barsHeld += 1;
      const value = state.value(symbol, qty);
      const cost = pos.cost;
      if (keeperTrade) {
        if (
          value * 10_000n >= cost * (10_000n + KEEPER_BPS) ||
          value * 10_000n <= cost * (10_000n - KEEPER_BPS) ||
          barsHeld >= KEEPER_HOLD
        ) {
          barsHeld = 0;
          keeperTrade = false;
          return [sell(qty)];
        }
        return [];
      }
      if (value * 10_000n <= cost * (10_000n - STOP_BPS)) {
        barsHeld = 0;
        return [sell(qty)];
      }
      if (value * 10_000n >= cost * (10_000n + TRIM_BPS)) {
        return [sell(qty / 2n)];
      }
      if (barsSinceFill >= STEP_GAP) {
        if (trendUp && value * 10_000n < state.equity * MAX_WEIGHT_BPS && state.cash >= MIN_NOTIONAL) {
          return [buy(SLICE)];
        }
        if (trendDown) {
          const step = qty / OUT_FRAC_DEN;
          return [sell(step > 0n ? step : qty)];
        }
      }
      // Activity insurance: never let a long quiet stretch pass without a
      // fill, whatever the trend state, so the bot keeps trading.
      if (barsSinceFill >= KEEPER_IDLE) {
        if (value * 10_000n < state.equity * 5000n && state.cash >= MIN_NOTIONAL) {
          return [buy(MIN_NOTIONAL)];
        }
        const trim = qty / 10n;
        if (trim > 0n) return [sell(trim)];
      }
      return [];
    }

    barsHeld = 0;
    if (trendUp && state.cash >= MIN_NOTIONAL) {
      keeperTrade = false;
      return [buy(SLICE)];
    }
    if (barsSinceFill >= KEEPER_IDLE && state.cash >= MIN_NOTIONAL) {
      keeperTrade = true;
      return [buy(MIN_NOTIONAL)];
    }
    return [];
  },
});
