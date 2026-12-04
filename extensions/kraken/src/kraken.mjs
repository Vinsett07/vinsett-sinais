// API pública da Kraken — somente leitura, sem autenticação,
// sem chave, sem login. Verificada em 2026-12-04:
// GET https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1
// retorna {"error":[],"result":{"XXBTZUSD":[[time,open,high,low,
// close,vwap,volume,count], ...],"last":...}}.
// - pair: XBTUSD / ETHUSD / SOLUSD (o V5 usa XBTUSD, não BTCUSD).
// - interval: 1, 5, 15 (minutos). Até 720 velas por chamada.
// - A última vela da lista é a vela corrente, ainda não fechada.
// Docs: https://docs.kraken.com/api-reference/market-data/get-ohlc-data

import { CONFIG, assetByCode } from './config.mjs';

export function krakenOhlcUrl(assetCode, intervalMinutes) {
  const asset = assetByCode(assetCode);
  if (!asset) throw new Error(`Ativo inválido: ${assetCode}. Use BTC, ETH ou SOL.`);
  if (!CONFIG.krakenIntervals.includes(intervalMinutes)) {
    throw new Error(`Intervalo inválido: ${intervalMinutes}. Use 1, 5 ou 15.`);
  }
  const url = new URL(CONFIG.krakenOhlcUrl);
  url.searchParams.set('pair', asset.kraken);
  url.searchParams.set('interval', String(intervalMinutes));
  url.searchParams.set('assetVersion', '1');
  return url.toString();
}

// Converte a resposta da Kraken em velas {openTime, closeTime,
// open, high, low, close, volume}. Aceita tanto a chave interna
// (XXBTZUSD, XETHZUSD, SOLUSD) quanto a de exibição (BTC/USD…),
// porque a API devolve a chave interna por padrão.
export function parseKrakenOhlc(json, assetCode, intervalMinutes) {
  const asset = assetByCode(assetCode);
  if (!asset) throw new Error(`Ativo inválido: ${assetCode}.`);
  if (!json || typeof json !== 'object') throw new Error('Resposta da Kraken inválida: não é um objeto JSON.');
  if (Array.isArray(json.error) && json.error.length > 0) {
    throw new Error(`Erro da API Kraken: ${json.error.join('; ')}`);
  }
  const result = json.result;
  if (!result || typeof result !== 'object') throw new Error('Resposta da Kraken sem "result".');
  const key = Object.keys(result).find((k) => k !== 'last' && Array.isArray(result[k]));
  if (!key) throw new Error(`Resposta da Kraken sem velas para ${asset.pair}.`);
  const rows = result[key];
  const ms = intervalMinutes * 60000;
  const candles = rows.map((row) => {
    const [time, open, high, low, close, , volume] = row;
    const openMs = Number(time) * 1000;
    return {
      openTime: openMs,
      closeTime: openMs + ms - 1,
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume),
    };
  }).filter((c) => [c.open, c.high, c.low, c.close, c.volume].every((v) => Number.isFinite(v) && v >= 0) && c.open > 0);
  if (candles.length === 0) throw new Error(`Nenhuma vela válida da Kraken para ${asset.pair}.`);
  candles.sort((a, b) => a.openTime - b.openTime);
  return { candles, resultKey: key, last: result.last ?? null };
}

export async function fetchKrakenCandles(assetCode, intervalMinutes, fetchFn = fetch) {
  const url = krakenOhlcUrl(assetCode, intervalMinutes);
  const response = await fetchFn(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Kraken OHLC falhou: HTTP ${response.status} para ${assetCode} intervalo ${intervalMinutes}.`);
  const json = await response.json();
  return parseKrakenOhlc(json, assetCode, intervalMinutes);
}

// Busca M1/M5/M15 e descarta a última vela de cada série para a
// análise (ela ainda está em formação). A vela corrente só é
// usada para o preço de referência, nunca como vela fechada.
export async function fetchKrakenSeries(assetCode, fetchFn = fetch) {
  const [m1, m5, m15] = await Promise.all(
    CONFIG.krakenIntervals.map((interval) => fetchKrakenCandles(assetCode, interval, fetchFn)),
  );
  const closed = (series) => series.candles.slice(0, -1);
  return { m1: closed(m1), m5: closed(m5), m15: closed(m15) };
}
