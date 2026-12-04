// Validação de sinais, espelhando Vinsett07/vinsett-sinais/lib/domain.mjs
// (sem a dependência zod: as mesmas regras, em JavaScript puro).
// Regras reproduzidas aqui:
// - ativos só BTC, ETH, SOL; par BTC/USD, ETH/USD ou SOL/USD;
// - id no formato ATIVO_<epoch_ms com 13 dígitos>;
// - entrada sempre no início de um minuto (entry % 60000 === 0);
// - fim = entrada + 60 s;
// - id === ativo + '_' + epoch da entrada;
// - par e símbolo consistentes com a fonte (COINBASE ou KRAKEN);
// - score 0–100, buyScore/sellScore 0–100 quando informados;
// - direção BUY ou SELL;
// - vela M1 exata: openTime === entrada, endTime === fim, OHLC válido;
// - resultado WIN/LOSS/EMPATE só com vela confirmada e apuração
//   no mínimo 5 s após o fim; resultado precisa bater com a vela
//   (BUY: close > open = WIN, close < open = LOSS, igual = EMPATE;
//   SELL é o inverso);
// - score mínimo do V5: 78. Score não é probabilidade.

import { ASSET_CODES, CONFIG, assetByCode, symbolFor } from './config.mjs';

export const ID_RE = /^(BTC|ETH|SOL)_[0-9]{13}$/;

export function parseTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function iso(ms) {
  return new Date(ms).toISOString();
}

/**
 * Valida um sinal no formato do app. Retorna { ok, errors, signal }
 * com o sinal normalizado (tempos em ms e em ISO) quando válido.
 * Não lança exceção: sinais inválidos são registrados como decisão,
 * nunca como operação.
 */
export function validateSignal(input) {
  const errors = [];
  const s = input && typeof input === 'object' ? input : {};

  if (!ASSET_CODES.includes(s.asset)) errors.push(`Ativo inválido: ${s.asset}. Ativos permitidos: BTC, ETH, SOL.`);
  if (!['BUY', 'SELL'].includes(s.direction)) errors.push(`Direção inválida: ${s.direction}. Use BUY ou SELL.`);
  if (!CONFIG.sources.includes(s.source ?? 'COINBASE')) errors.push(`Fonte inválida: ${s.source}. Use COINBASE ou KRAKEN.`);
  const source = s.source ?? 'COINBASE';

  if (typeof s.score !== 'number' || !Number.isFinite(s.score) || s.score < 0 || s.score > 100) {
    errors.push(`Score inválido: ${s.score}. Score precisa estar entre 0 e 100.`);
  }
  for (const key of ['buyScore', 'sellScore']) {
    if (s[key] !== undefined && s[key] !== null && (typeof s[key] !== 'number' || s[key] < 0 || s[key] > 100)) {
      errors.push(`${key} inválido: ${s[key]}. Precisa estar entre 0 e 100.`);
    }
  }
  if (s.strategyVersion && typeof s.strategyVersion !== 'string') errors.push('strategyVersion precisa ser texto.');

  const entryMs = parseTime(s.entryAt ?? s.entry);
  const endMs = parseTime(s.endAt ?? s.end);
  if (entryMs === null) errors.push(`entryAt inválido: ${s.entryAt ?? s.entry}.`);
  if (endMs === null) errors.push(`endAt inválido: ${s.endAt ?? s.end}.`);

  if (entryMs !== null && endMs !== null) {
    if (entryMs % 60000 !== 0) errors.push('Entrada precisa ser no início de um minuto cheio (entry % 60000 === 0).');
    if (endMs !== entryMs + 60000) errors.push('Fim precisa ser entrada + 60 segundos.');
    if (typeof s.id !== 'string' || !ID_RE.test(s.id)) {
      errors.push(`ID inválido: ${s.id}. Formato esperado: ATIVO_<epoch_ms com 13 dígitos>.`);
    } else if (s.id !== `${s.asset}_${entryMs}`) {
      errors.push(`ID inconsistente com ativo e entrada: esperado ${s.asset}_${entryMs}, recebido ${s.id}.`);
    }
  }

  const asset = assetByCode(s.asset);
  if (asset) {
    if (s.pair && s.pair !== asset.pair) errors.push(`Par inconsistente: ${s.pair} para ${s.asset}, esperado ${asset.pair}.`);
    const expectedSymbol = symbolFor(s.asset, source);
    if (s.symbol && s.symbol !== expectedSymbol) errors.push(`Símbolo inconsistente: ${s.symbol} para ${s.asset} em ${source}, esperado ${expectedSymbol}.`);
  }
  if (s.referencePrice !== undefined && s.referencePrice !== null && (typeof s.referencePrice !== 'number' || !Number.isFinite(s.referencePrice) || s.referencePrice <= 0)) {
    errors.push(`referencePrice inválido: ${s.referencePrice}. Precisa ser um número positivo.`);
  }

  if (errors.length > 0) return { ok: false, errors, signal: null };

  const normalized = {
    id: s.id,
    asset: s.asset,
    pair: asset.pair,
    direction: s.direction,
    source,
    symbol: symbolFor(s.asset, source),
    score: s.score,
    buyScore: s.buyScore ?? null,
    sellScore: s.sellScore ?? null,
    strategyVersion: s.strategyVersion ?? CONFIG.strategyVersion,
    entryMs,
    endMs,
    entryAt: iso(entryMs),
    endAt: iso(endMs),
    referencePrice: s.referencePrice ?? null,
    analyzedAt: s.analyzedAt ?? null,
  };
  return { ok: true, errors: [], signal: normalized };
}

/**
 * Valida a vela M1 exata de apuração e calcula o resultado,
 * exatamente como o V5/app: BUY ganha se close > open, SELL se
 * close < open, empate se close === open.
 */
export function validateCandle(candle, signal, assessedAtMs = null) {
  const errors = [];
  const c = candle && typeof candle === 'object' ? candle : {};
  const openMs = parseTime(c.openTime);
  const endMs = parseTime(c.endTime);
  if (openMs === null || endMs === null) errors.push('Vela sem openTime/endTime válidos.');
  if (openMs !== null && openMs !== signal.entryMs) errors.push(`Vela não é a vela M1 exata do sinal: openTime ${c.openTime} difere da entrada ${signal.entryAt}.`);
  if (endMs !== null && endMs !== signal.endMs) errors.push(`Vela não é a vela M1 exata do sinal: endTime ${c.endTime} difere do fim ${signal.endAt}.`);
  for (const key of ['open', 'high', 'low', 'close']) {
    if (typeof c[key] !== 'number' || !Number.isFinite(c[key]) || c[key] <= 0) errors.push(`Vela com ${key} inválido: ${c[key]}.`);
  }
  if (typeof c.volume === 'number' && c.volume < 0) errors.push('Vela com volume negativo.');
  if (errors.length === 0) {
    if (c.low > Math.min(c.open, c.close) || c.high < Math.max(c.open, c.close) || c.low > c.high) {
      errors.push('OHLC inválido: low/high fora do intervalo entre open e close.');
    }
  }
  if (assessedAtMs !== null && assessedAtMs < signal.endMs + CONFIG.assessmentDelayMs) {
    errors.push(`Apuração antes do encerramento seguro: apure no mínimo 5 s após o fim (${iso(signal.endMs + CONFIG.assessmentDelayMs)}).`);
  }
  if (errors.length > 0) return { ok: false, errors, outcome: null };
  let outcome;
  if (c.close === c.open) outcome = 'EMPATE';
  else if (signal.direction === 'BUY') outcome = c.close > c.open ? 'WIN' : 'LOSS';
  else outcome = c.close < c.open ? 'WIN' : 'LOSS';
  return { ok: true, errors: [], outcome, candle: { open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume ?? null, openTime: iso(openMs), endTime: iso(endMs) } };
}
