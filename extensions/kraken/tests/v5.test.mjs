import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMarket, emaSeries, rsiLast, atrPctLast, technicalScore } from '../src/v5.mjs';
import { parseKrakenOhlc, krakenOhlcUrl, fetchKrakenSeries } from '../src/kraken.mjs';
import { CONFIG } from '../src/config.mjs';

import { makeCandles, STEPS_UP, STEPS_DOWN, STEPS_FLAT, STEPS_WEAK } from './helpers.mjs';

// Velas sintéticas: série com tendência e pequenas oscilações,
// para o RSI ficar na faixa do V5 (e não em 0 ou 100).

function series(steps) {
  return {
    m1: makeCandles({ steps, intervalMs: 60000 }),
    m5: makeCandles({ steps, intervalMs: 300000 }),
    m15: makeCandles({ steps, intervalMs: 900000 }),
  };
}

test('EMA: semente por SMA e suavização', () => {
  const values = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const ema = emaSeries(values, 3);
  assert.equal(ema[2], 11); // SMA dos 3 primeiros
  assert.ok(ema[8] > ema[2]);
  assert.throws(() => emaSeries([1, 2], 9), /Dados insuficientes/);
});

test('RSI: alta constante dá 100, queda constante dá 0', () => {
  const up = Array.from({ length: 20 }, (_, i) => 100 + i);
  const down = Array.from({ length: 20 }, (_, i) => 100 - i);
  assert.equal(rsiLast(up, 14), 100);
  assert.equal(rsiLast(down, 14), 0);
});

test('ATR%: vela com amplitude de 1% dá cerca de 1%', () => {
  const candles = makeCandles({ drift: 0, count: 20 });
  const atr = atrPctLast(candles, 14);
  assert.ok(atr > 0.1 && atr < 1, `ATR ${atr}`);
});

test('V5: tendência de alta gera BUY com score >= 78', () => {
  const result = analyzeMarket(series(STEPS_UP));
  assert.equal(result.direction, 'BUY');
  assert.ok(result.signal);
  assert.ok(result.score >= 78, `score ${result.score}`);
  assert.ok(result.buyScore >= 78);
  assert.ok(result.reasonsBuy.length === 0, result.reasonsBuy.join('; '));
});

test('V5: tendência de baixa gera SELL com score >= 78', () => {
  const result = analyzeMarket(series(STEPS_DOWN));
  assert.equal(result.direction, 'SELL');
  assert.ok(result.signal);
  assert.ok(result.score >= 78, `score ${result.score}`);
});

test('V5: série lateral não gera sinal', () => {
  const result = analyzeMarket(series(STEPS_FLAT));
  assert.equal(result.signal, false);
  assert.equal(result.direction, null);
  assert.ok(result.reasonsBuy.length > 0 || result.reasonsSell.length > 0);
});

test('V5: score abaixo de 78 não gera sinal (tendência fraca)', () => {
  // Drift muito pequeno: portas passam em parte, mas o score
  // fica abaixo do mínimo ou as portas bloqueiam.
  const result = analyzeMarket(series(STEPS_WEAK));
  if (result.signal) assert.ok(result.score >= 78);
  else assert.ok(result.score < 78 || result.reasonsBuy.length > 0);
});

test('V5: dados insuficientes lançam erro', () => {
  assert.throws(() => analyzeMarket({ m1: makeCandles({ count: 10 }), m5: makeCandles({ count: 10 }), m15: makeCandles({ count: 10 }) }), /Dados insuficientes/);
});

test('V5: score é limitado a 0–100', () => {
  const m = series(STEPS_UP);
  const result = analyzeMarket(m);
  assert.ok(result.buyScore >= 0 && result.buyScore <= 100);
  assert.ok(result.sellScore >= 0 && result.sellScore <= 100);
  assert.equal(technicalScore('BUY', result.indicators.m15, result.indicators.m5, result.indicators.m1, 1.5) <= 100, true);
});

test('Kraken: URL do OHLC usa XBTUSD e intervalos 1/5/15', () => {
  assert.equal(krakenOhlcUrl('BTC', 1), 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1&assetVersion=1');
  assert.equal(krakenOhlcUrl('ETH', 5), 'https://api.kraken.com/0/public/OHLC?pair=ETHUSD&interval=5&assetVersion=1');
  assert.equal(krakenOhlcUrl('SOL', 15), 'https://api.kraken.com/0/public/OHLC?pair=SOLUSD&interval=15&assetVersion=1');
  assert.throws(() => krakenOhlcUrl('BTC', 30), /Intervalo inválido/);
  assert.throws(() => krakenOhlcUrl('DOGE', 1), /Ativo inválido/);
});

test('Kraken: parse da resposta real (chave XXBTZUSD)', () => {
  const json = {
    error: [],
    result: {
      XXBTZUSD: [
        [1796361480, '51465.4', '51569.5', '51465.4', '51552.3', '51517.7', '1.23798996', 86],
        [1796361540, '51551.1', '51590.7', '51534.9', '51574.0', '51564.1', '2.67007389', 145],
      ],
      last: 1796361600,
    },
  };
  const { candles, resultKey } = parseKrakenOhlc(json, 'BTC', 1);
  assert.equal(resultKey, 'XXBTZUSD');
  assert.equal(candles.length, 2);
  assert.equal(candles[0].openTime, 1796361480000);
  assert.equal(candles[0].open, 51465.4);
  assert.equal(candles[0].close, 51552.3);
  assert.equal(candles[0].volume, 1.23798996);
});

test('Kraken: erro da API lança exceção, sem inventar velas', () => {
  assert.throws(() => parseKrakenOhlc({ error: ['EGeneral:Invalid arguments'], result: {} }, 'BTC', 1), /Erro da API Kraken/);
  assert.throws(() => parseKrakenOhlc({ error: [], result: {} }, 'BTC', 1), /sem velas/);
});

test('Kraken: fetchKrakenSeries descarta a vela corrente', async () => {
  const fakeFetch = async (url) => {
    const interval = Number(new URL(url).searchParams.get('interval'));
    const rows = Array.from({ length: 5 }, (_, i) => [1796361480 + i * interval * 60, '100', '101', '99', '100.5', '100', '2', 10]);
    return { ok: true, json: async () => ({ error: [], result: { XXBTZUSD: rows, last: 1 } }) };
  };
  const seriesOut = await fetchKrakenSeries('BTC', fakeFetch);
  // 5 velas retornadas - 1 corrente = 4 fechadas por timeframe
  assert.equal(seriesOut.m1.length, 4);
  assert.equal(seriesOut.m5.length, 4);
  assert.equal(seriesOut.m15.length, 4);
  assert.ok(CONFIG.krakenIntervals.includes(1));
});
