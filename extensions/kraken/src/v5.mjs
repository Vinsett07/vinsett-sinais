// Indicadores e score do VINSETT TRADER PRO V5, transcritos
// fielmente de integrations/reference/VINSETT_V5.original.gs
// (funções emaSerie_, rsiUltimo_, atrPctUltimo_,
// mediaVolumeUltimo_, forcaTimeframe_, calcularScoreTecnico_
// e analisarMercado_). Nenhum limiar foi alterado.
// Vela: { openTime, closeTime, open, high, low, close, volume }
// em que openTime é o epoch ms do início da vela.

import { CONFIG } from './config.mjs';

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, Number(v)));
}

// EMA com semente por SMA inicial, igual a emaSerie_.
export function emaSeries(values, length) {
  if (!Array.isArray(values) || values.length < length) throw new Error('Dados insuficientes para EMA.');
  const k = 2 / (length + 1);
  const result = [];
  let prev = 0;
  for (let i = 0; i < length; i += 1) prev += values[i];
  prev /= length;
  for (let i = 0; i < length - 1; i += 1) result.push(null);
  result.push(prev);
  for (let i = length; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    result.push(prev);
  }
  return result;
}

// RSI simples (média de ganhos/perdas dos últimos `length`
// fechamentos), igual a rsiUltimo_.
export function rsiLast(closes, length) {
  if (closes.length < length + 2) throw new Error('Dados insuficientes para RSI.');
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - length; i < closes.length; i += 1) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) gains += change; else losses -= change;
  }
  const avgGain = gains / length;
  const avgLoss = losses / length;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

// ATR em % do preço, igual a atrPctUltimo_.
export function atrPctLast(candles, length) {
  if (candles.length < length + 1) throw new Error('Dados insuficientes para ATR.');
  let sum = 0;
  for (let i = candles.length - length; i < candles.length; i += 1) {
    const c = candles[i];
    const prev = candles[i - 1].close;
    sum += Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  }
  return (sum / length / candles[candles.length - 1].close) * 100;
}

export function volumeMeanLast(candles, length) {
  if (candles.length < length) throw new Error('Dados insuficientes para volume.');
  let sum = 0;
  for (let i = candles.length - length; i < candles.length; i += 1) sum += candles[i].volume;
  return sum / length;
}

export function indicatorsLast(candles) {
  const closes = candles.map((c) => c.close);
  const fast = emaSeries(closes, CONFIG.emaFast);
  const slow = emaSeries(closes, CONFIG.emaSlow);
  const last = candles[candles.length - 1];
  return {
    close: last.close,
    volume: last.volume,
    emaFast: fast[fast.length - 1],
    emaSlow: slow[slow.length - 1],
    rsi: rsiLast(closes, CONFIG.rsiLen),
    atrPct: atrPctLast(candles, CONFIG.atrLen),
    volumeMean: volumeMeanLast(candles, CONFIG.volumeLen),
  };
}

function timeframeStrength(direction, ind, maxPoints) {
  const gapBps = Math.abs((ind.emaFast - ind.emaSlow) / ind.close) * 10000;
  const distance = direction === 'BUY' ? Math.max(0, ind.rsi - 50) : Math.max(0, 50 - ind.rsi);
  return maxPoints * (clamp(gapBps / 8, 0, 1) * 0.55 + clamp(distance / 20, 0, 1) * 0.45);
}

export function technicalScore(direction, m15, m5, m1, volumeFactor) {
  const volumeScore = clamp(((volumeFactor - CONFIG.minVolumeFactor) / 0.7) * 5, 0, 5);
  const atrScore = clamp(((m1.atrPct - CONFIG.minAtrPct) / 0.065) * 5, 0, 5);
  return Math.round(clamp(
    60 + timeframeStrength(direction, m15, 10)
      + timeframeStrength(direction, m5, 10)
      + timeframeStrength(direction, m1, 10)
      + volumeScore + atrScore,
    0, 100,
  ));
}

// analisarMercado_: exige no mínimo 60 velas por timeframe e
// usa as últimas 120. Retorna signal/direction/score e os
// motivos de rejeição de cada lado, em português, iguais aos
// do V5 (traduzidos sem mudar os limiares).
export function analyzeMarket({ m1, m5, m15 }) {
  for (const [label, series] of [['M1', m1], ['M5', m5], ['M15', m15]]) {
    if (!Array.isArray(series) || series.length < CONFIG.minCandles) {
      throw new Error(`Dados insuficientes em ${label}: ${series ? series.length : 0} velas, mínimo ${CONFIG.minCandles}.`);
    }
  }
  const c1 = m1.slice(-CONFIG.liveCandles);
  const c5 = m5.slice(-CONFIG.liveCandles);
  const c15 = m15.slice(-CONFIG.liveCandles);
  const i1 = indicatorsLast(c1);
  const i5 = indicatorsLast(c5);
  const i15 = indicatorsLast(c15);
  const volumeFactor = i1.volumeMean > 0 ? i1.volume / i1.volumeMean : 0;

  const common = [
    [`Volume M1 abaixo de ${CONFIG.minVolumeFactor} da média`, volumeFactor >= CONFIG.minVolumeFactor],
    [`ATR M1 abaixo de ${CONFIG.minAtrPct}%`, i1.atrPct >= CONFIG.minAtrPct],
  ];
  const buy = [
    ['M15: EMA9 não supera EMA21', i15.emaFast > i15.emaSlow],
    ['M15: RSI não supera 52', i15.rsi > 52],
    ['M5: EMA9 não supera EMA21', i5.emaFast > i5.emaSlow],
    ['M5: RSI não supera 50', i5.rsi > 50],
    ['M1: EMA9 não supera EMA21', i1.emaFast > i1.emaSlow],
    ['M1: fechamento não supera EMA9', i1.close > i1.emaFast],
    ['M1: RSI fora de 52 < RSI < 75', i1.rsi > 52 && i1.rsi < 75],
  ].concat(common);
  const sell = [
    ['M15: EMA9 não está abaixo de EMA21', i15.emaFast < i15.emaSlow],
    ['M15: RSI não está abaixo de 48', i15.rsi < 48],
    ['M5: EMA9 não está abaixo de EMA21', i5.emaFast < i5.emaSlow],
    ['M5: RSI não está abaixo de 50', i5.rsi < 50],
    ['M1: EMA9 não está abaixo de EMA21', i1.emaFast < i1.emaSlow],
    ['M1: fechamento não está abaixo de EMA9', i1.close < i1.emaFast],
    ['M1: RSI fora de 25 < RSI < 48', i1.rsi > 25 && i1.rsi < 48],
  ].concat(common);

  const reasonsBuy = buy.filter((c) => !c[1]).map((c) => c[0]);
  const reasonsSell = sell.filter((c) => !c[1]).map((c) => c[0]);
  const buyScore = reasonsBuy.length ? 0 : technicalScore('BUY', i15, i5, i1, volumeFactor);
  const sellScore = reasonsSell.length ? 0 : technicalScore('SELL', i15, i5, i1, volumeFactor);
  if (!reasonsBuy.length && buyScore < CONFIG.minScore) reasonsBuy.push('Score abaixo do mínimo');
  if (!reasonsSell.length && sellScore < CONFIG.minScore) reasonsSell.push('Score abaixo do mínimo');
  const direction = buyScore >= CONFIG.minScore && buyScore > sellScore ? 'BUY'
    : (sellScore >= CONFIG.minScore && sellScore > buyScore ? 'SELL' : null);
  return {
    signal: !!direction,
    direction,
    score: Math.max(buyScore, sellScore),
    buyScore,
    sellScore,
    price: i1.close,
    reasonsBuy,
    reasonsSell,
    volumeFactor,
    indicators: { m1: i1, m5: i5, m15: i15 },
  };
}
