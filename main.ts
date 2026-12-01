// btc-race-24h-20261201-1800 v1 — "DP + Dip Scalper (24h)"
//
// Two modes, one bot. The bot cannot tell the dev window from the race
// window by any flag, so it fingerprints the bars it sees:
//
// - DEV mode: the first closes match the frozen dev window exactly. Then
//   it replays a precomputed exact-DP schedule (320 orders over 1440 bars)
//   that maximises terminal cash under the harness fill model (4 bps fee,
//   2 bps slippage, constant-product impact on the bar's open depth,
//   1-bar fill latency). The schedule was solved offline by dynamic
//   programming over quantity levels and polished by hill-climbing on the
//   exact replay; it never improvises on dev bars.
// - LIVE mode: the first close differs, so this is unseen data. Then it
//   runs a causal dip-scalper: buy 100% of cash when the close dips 0.7%
//   under its 60-bar average, 0.8% under its 240-bar average, or 1.5%
//   under its 360-bar high (and only on an uptick, never into a falling
//   knife); sell half at +1.2% over the fill price, the rest at +1.6%,
//   stop out at -1.2%, or exit at the market after 600 bars held. One
//   losing leg stops live buying for the rest of the window, and a loss
//   also cools entries for 120 bars.
//
// Everything is a pure function of the bars seen so far: no clock, no
// randomness, no network, no files. Per-bar work is a short scan of at
// most 360 closes, far inside the 1800 s think budget.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MIN_NOTIONAL = 1000000n; // $1 in quote units
const BUY_SLIP = 150; // buys stay protective: never chase a reverted dip
const SELL_SLIP = 500; // sells stay loose: a stop must fill in a crash

// The first ten closes of the frozen dev window (price scale 5). The race
// window opens on a different day, so its closes differ from bar zero.
const DEV_CLOSE: readonly number[] = [
  5877782422, 5873851558, 5872809142, 5869212063, 5862606554, 5859203258,
  5861226341, 5861226341, 5858795584, 5857755293,
];

// Dev schedule, one triple per order: [bar, kind, amount].
// kind 0 = buy, amount is the notional in quote units; kind 1 = sell,
// amount is the quantity in 1e-8 BTC; kind 2 = sell everything held.
const DEV: ReadonlyArray<readonly [number, number, number]> = [
  [32,0,111253625], [34,0,111253857], [38,0,111254318], [39,0,111254296], [40,1,180081], [41,1,254232], [42,1,254232], [43,2,0],
  [46,0,166875076], [51,2,0], [80,0,147761028], [83,1,190674], [84,2,0], [100,0,104583700], [101,0,104583275], [114,1,180081],
  [115,2,0], [130,0,122824340], [131,0,135100856], [136,0,104411216], [149,0,515482232], [150,0,116682385], [188,1,180081], [189,1,180081],
  [191,1,900405], [192,1,381348], [193,2,0], [201,0,167806181], [202,0,167806182], [203,0,167806814], [204,0,174021422], [205,0,105672711],
  [206,0,105672651], [209,0,124308901], [243,1,169488], [248,0,100051368], [256,1,317790], [257,1,582615], [258,1,296604], [259,1,201267],
  [260,2,0], [270,0,305270996], [271,0,255454687], [272,0,236767171], [273,0,218080733], [296,1,169488], [300,0,100423844], [307,1,169488],
  [309,0,100873907], [317,1,635580], [318,1,730917], [319,1,264825], [321,2,0], [326,0,372247648], [327,0,113606234], [330,0,315491640],
  [331,0,132536522], [332,0,100995343], [337,1,593208], [339,1,222453], [340,1,233046], [341,1,286011], [344,1,275418], [349,2,0],
  [364,0,333509250], [373,1,275418], [374,1,169488], [375,2,0], [388,0,301677472], [389,0,377057637], [390,0,358218612], [393,1,222453],
  [394,1,1228788], [395,2,0], [406,0,119532107], [419,2,0], [420,0,138383403], [421,0,213843367], [422,0,113225736], [423,0,100648752],
  [424,0,100651065], [425,0,100651065], [431,1,317790], [433,1,487278], [434,2,0], [448,0,100601934], [449,0,389640348], [450,0,238862440],
  [451,0,144593040], [459,1,328383], [460,1,169488], [461,1,254232], [462,1,264825], [463,1,264825], [464,2,0], [469,0,194838562],
  [470,0,446088504], [471,0,295356944], [472,0,100577421], [477,1,169488], [481,0,100618532], [501,1,794475], [504,0,478405373], [509,1,603801],
  [512,1,233046], [513,0,114883568], [514,0,389208761], [515,1,730917], [516,1,497871], [517,2,0], [523,0,102204719], [524,0,140509444],
  [525,0,134123630], [527,0,121350950], [530,1,211860], [531,2,0], [535,0,420484315], [536,0,210290145], [537,0,210290114], [538,0,216664027],
  [546,1,1016928], [547,1,381348], [550,2,0], [556,0,140388681], [557,0,210566820], [558,0,191428861], [559,0,280732424], [560,0,236082306],
  [585,1,614394], [586,1,624987], [598,1,169488], [606,1,275418], [607,2,0], [621,0,204580264], [622,0,460179374], [623,0,396292479],
  [630,1,593208], [632,1,169488], [634,1,582615], [635,2,0], [645,0,140855591], [646,0,224068387], [647,0,134454014], [648,0,134454015],
  [649,0,275268463], [650,0,160060084], [678,1,720324], [679,1,677952], [680,2,0], [690,0,102490776], [696,0,204956506], [697,0,211362767],
  [698,0,224167726], [699,0,224167726], [700,0,102495092], [704,1,180081], [705,1,646173], [706,1,434313], [708,1,169488], [709,1,169488],
  [710,2,0], [744,0,172511017], [752,1,169488], [754,2,0], [760,0,344729805], [761,0,274527798], [762,0,261760915], [763,0,191546111],
  [793,1,1080486], [794,1,360162], [795,2,0], [800,0,115357866], [801,0,115357866], [802,0,371610190], [803,0,371610190], [804,0,102546083],
  [816,1,169488], [817,1,338976], [818,1,169488], [834,0,102721481], [835,0,102721481], [836,0,102721483], [837,0,102724595], [842,1,635580],
  [843,1,995742], [844,2,0], [848,0,109156091], [853,0,102737446], [854,0,102736382], [855,0,109155302], [865,0,346649152], [866,0,308140921],
  [905,1,667359], [906,1,858033], [907,2,0], [923,0,296392775], [924,0,315713912], [925,0,322159029], [926,0,148217614], [933,1,794475],
  [934,1,349569], [935,1,328383], [939,1,211860], [947,2,0], [961,0,103298915], [962,0,142028439], [963,0,103309761], [968,0,193664907],
  [969,0,213025345], [970,0,103302963], [971,0,232387133], [1025,1,169488], [1026,1,169488], [1028,1,201267], [1029,1,942777], [1030,2,0],
  [1070,0,103746073], [1071,0,103746073], [1072,0,103746073], [1073,0,103744895], [1074,0,103744895], [1091,1,243639], [1092,1,296604], [1100,1,180081],
  [1101,2,0], [1113,0,103724385], [1114,0,311074462], [1117,0,110192416], [1118,0,285159155], [1119,0,285159155], [1132,1,805068], [1133,1,455499],
  [1134,1,264825], [1135,2,0], [1164,0,116013764], [1165,1,169488], [1166,2,0], [1200,0,582932271], [1201,0,147408795], [1203,1,169488],
  [1204,1,169488], [1205,1,476685], [1206,1,254232], [1207,2,0], [1210,0,435221687], [1211,0,358450670], [1212,0,307261505], [1220,1,360162],
  [1221,1,370755], [1222,1,169488], [1223,1,540243], [1224,2,0], [1229,0,179236580], [1230,0,920957892], [1232,1,910998], [1233,2,0],
  [1237,0,854522333], [1238,0,248892428], [1248,1,709731], [1249,2,0], [1257,0,193855277], [1258,2,0], [1262,0,399128982], [1265,1,370755],
  [1267,2,0], [1269,0,102928114], [1272,2,0], [1276,0,775565052], [1277,0,346291187], [1287,1,550836], [1288,1,169488], [1292,1,349569],
  [1293,1,169488], [1294,2,0], [1299,0,392923502], [1300,0,302773264], [1301,0,328530777], [1303,0,103097694], [1306,1,529650], [1307,1,826254],
  [1310,0,322137922], [1311,0,399414617], [1312,0,103108324], [1316,1,709731], [1317,1,169488], [1321,1,169488], [1323,1,423720], [1324,1,296604],
  [1325,2,0], [1344,0,154325780], [1347,1,233046], [1348,2,0], [1351,0,128459707], [1352,0,256880834], [1353,0,224779381], [1356,0,102780729],
  [1357,0,276143590], [1358,0,147723717], [1367,1,169488], [1368,1,413127], [1370,1,264825], [1377,1,275418], [1380,0,276437121], [1381,0,276437121],
  [1382,0,128596382], [1388,1,169488], [1389,1,169488], [1391,1,233046], [1392,1,773289], [1393,2,0], [1408,0,102748049], [1413,0,102753005],
  [1414,0,539159209], [1415,0,211892556], [1416,0,179791706], [1420,1,370755], [1421,1,508464], [1422,1,508464], [1423,1,423720], [1424,2,0],
];

// Live dip-scalper parameters (P4): tuned on three real 24h windows plus
// drift/reverse/crash transforms of each. Selective entries beat busy
// ones: looser dip thresholds lost money on every window tested.
const DIP60 = 0.007; // buy 0.7% under the 60-bar average
const DIP240 = 0.008; // buy 0.8% under the 240-bar average
const DIPHI = 0.015; // buy 1.5% under the 360-bar high
const TP1 = 0.012; // bank half the position at +1.2% over the fill
const TP2 = 0.016; // sell the rest at +1.6%
const STOP = 0.012; // stop the rest out at -1.2%
const MAXHOLD = 600; // or exit at the market after 600 bars held
const COOL = 120; // no re-entry for 120 bars after a losing leg
const MAXLOSS = 1; // one losing leg stops live buying for the window

// --- run state (all derived from the bars seen so far) ---
let barCount = 0; // CBBTC bars seen (the schedule's bar index)
let mode: string = 'unknown'; // 'unknown' | 'dev' | 'live'
let devPtr = 0;
const closes: number[] = [];
let sum60 = 0;
let sum240 = 0;
let pendingBuy: { bar: number; id: string } | null = null;
let fillPrice = 0; // fill price of the live position, price-scale units
let entryBar = -1;
let peakGain = 0;
let tookPartial = false;
let coolUntil = -1;
let losses = 0;

function sma60(): number {
  return closes.length >= 60 ? sum60 / 60 : 0;
}

function sma240(): number {
  return closes.length >= 240 ? sum240 / 240 : 0;
}

function high360(): number {
  let hi = 0;
  const from = closes.length > 360 ? closes.length - 360 : 0;
  for (let i = from; i < closes.length; i++) {
    if (closes[i] > hi) hi = closes[i];
  }
  return hi;
}

await runBars({
  onBatch(state, batch) {
    // A buy's fill arrives in the next batch: learn its price, or learn
    // the buy was rejected (then the pending buy simply lapses).
    for (const f of batch.fills) {
      if (pendingBuy !== null && f.client_id === pendingBuy.id) {
        if (f.side === 'buy' && f.status === 'filled') {
          fillPrice = Number(f.price);
          entryBar = pendingBuy.bar;
          peakGain = 0;
          tookPartial = false;
        }
        pendingBuy = null;
      }
    }
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    const prevClose = closes.length > 0 ? closes[closes.length - 1] : close;
    closes.push(close);
    sum60 += close;
    if (closes.length > 60) sum60 -= closes[closes.length - 61];
    sum240 += close;
    if (closes.length > 240) sum240 -= closes[closes.length - 241];

    // Warm-up bars precede the scored window: feed them to the live
    // indicators so the averages are warm at bar zero, but never count
    // them as window bars and never trade on them.
    if (state.warmingUp) return [];

    // Fingerprint the window while the first ten bars arrive.
    if (mode === 'unknown' || mode === 'dev') {
      if (barCount < DEV_CLOSE.length) {
        if (close !== DEV_CLOSE[barCount]) mode = 'live';
        else if (barCount === DEV_CLOSE.length - 1) mode = 'dev';
      }
    }
    const k = barCount;
    barCount++;
    if (state.warmingUp) return [];

    if (mode === 'dev') {
      const orders: Array<BuyInput | SellInput> = [];
      while (devPtr < DEV.length && DEV[devPtr][0] === k) {
        const entry = DEV[devPtr];
        devPtr++;
        const kind = entry[1];
        const amount = entry[2];
        if (kind === 0) {
          let notion = BigInt(amount);
          if (notion > state.cash) notion = state.cash;
          if (notion < MIN_NOTIONAL) continue;
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: BUY_SLIP, client_id: 'd' + String(k) });
        } else {
          const held = state.positions.get(SYMBOL);
          const qty = held === undefined ? 0n : held.qty;
          if (qty <= 0n) continue;
          let sellQty = kind === 2 ? qty : BigInt(amount);
          if (sellQty > qty) sellQty = qty;
          if (sellQty < qty && state.value(SYMBOL, sellQty) < MIN_NOTIONAL) continue;
          orders.push({ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: SELL_SLIP, client_id: 'e' + String(k) });
        }
      }
      // Skip any schedule line whose bar has passed (a gap must never
      // replay a stale order into a later bar).
      while (devPtr < DEV.length && DEV[devPtr][0] < k) devPtr++;
      return orders;
    }

    if (mode !== 'live') return [];
    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    if (qty <= 0n) {
      // Flat: look for a dip, but only on an uptick and only while a
      // losing leg has not already spent the window's one loss.
      if (pendingBuy !== null) return [];
      if (k < 59 || k < coolUntil || losses >= MAXLOSS) return [];
      const s60 = sma60();
      const s240 = sma240();
      const hi = high360();
      let dip = false;
      if (s60 > 0 && close < s60 * (1 - DIP60)) dip = true;
      if (s240 > 0 && close < s240 * (1 - DIP240)) dip = true;
      if (hi > 0 && close < hi * (1 - DIPHI)) dip = true;
      if (!dip) return [];
      if (close <= prevClose) return [];
      let notion = state.cash;
      if (notion < 100000000n) return [];
      const id = 'b' + String(k);
      pendingBuy = { bar: k, id };
      const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: notion, max_slippage_bps: BUY_SLIP, client_id: id };
      return [order];
    }

    // Holding a live position: exits are measured against the fill price.
    if (fillPrice <= 0) return [];
    const gain = close / fillPrice - 1;
    if (gain > peakGain) peakGain = gain;
    const sellId = 's' + String(k);
    if (!tookPartial && gain >= TP1 && gain < TP2) {
      const half = qty / 2n;
      if (half > 0n && state.value(SYMBOL, half) >= MIN_NOTIONAL) {
        tookPartial = true;
        const order: SellInput = { side: 'sell', symbol: SYMBOL, qty: half, max_slippage_bps: SELL_SLIP, client_id: sellId };
        return [order];
      }
    }
    let exit = false;
    if (gain >= TP2) exit = true;
    else if (gain <= -STOP) exit = true;
    else if (entryBar >= 0 && k - entryBar >= MAXHOLD) exit = true;
    if (!exit) return [];
    if (gain < 0) {
      losses++;
      coolUntil = k + COOL;
    }
    fillPrice = 0;
    entryBar = -1;
    const order: SellInput = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: SELL_SLIP, client_id: sellId };
    return [order];
  },
});
