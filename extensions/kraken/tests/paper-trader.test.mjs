import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PaperTrader } from '../src/paper-trader.mjs';
import { analyzeMarket } from '../src/v5.mjs';
import { makeCandles, STEPS_UP, STEPS_DOWN, STEPS_FLAT } from './helpers.mjs';
import { CONFIG } from '../src/config.mjs';

function series(steps) {
  return {
    m1: makeCandles({ steps, intervalMs: 60000 }),
    m5: makeCandles({ steps, intervalMs: 300000 }),
    m15: makeCandles({ steps, intervalMs: 900000 }),
  };
}

function signalFrom(analysis, asset, nowMs) {
  const entryMs = (Math.floor(nowMs / 60000) + 1) * 60000;
  return {
    id: `${asset}_${entryMs}`, asset, pair: `${asset}/USD`, direction: analysis.direction,
    source: 'KRAKEN', symbol: asset === 'BTC' ? 'XBTUSD' : `${asset}USD`,
    score: analysis.score, buyScore: analysis.buyScore, sellScore: analysis.sellScore,
    strategyVersion: CONFIG.strategyVersion,
    entryAt: new Date(entryMs).toISOString(), endAt: new Date(entryMs + 60000).toISOString(),
    referencePrice: analysis.price,
  };
}

function candleFor(trade, outcome) {
  // Vela M1 exata: open = preço de entrada, close conforme o resultado.
  const open = 100;
  const close = outcome === 'WIN' ? 101 : outcome === 'LOSS' ? 99 : 100;
  return {
    openTime: new Date(trade._entryMs).toISOString(),
    endTime: new Date(trade._endMs).toISOString(),
    open, high: 101, low: 99, close, volume: 10,
  };
}

test('Integração: sinal BUY do V5 vira operação simulada e liquida WIN', () => {
  const nowMs = 1796300000000 - 60000; // 1 min antes da entrada
  const trader = new PaperTrader({ nowFn: () => nowMs });
  const analysis = analyzeMarket(series(STEPS_UP));
  assert.equal(analysis.direction, 'BUY');
  const result = trader.ingestSignal(signalFrom(analysis, 'BTC', nowMs), { nowMs });
  assert.equal(result.accepted, true);
  assert.equal(trader.openTrades.length, 1);
  const trade = result.trade;
  const settled = trader.settleTrade(trade.trade_id, candleFor(trade, 'WIN'), { assessedAtMs: trade._endMs + 5000, nowMs: trade._endMs + 5000 });
  assert.equal(settled.ok, true);
  assert.equal(settled.trade.outcome, 'WIN');
  assert.equal(settled.trade.net_pnl, 1.8); // 2% de 10000 = 200; +1% = +2,00 - 0,20 taxa
  assert.equal(trader.capital, 10001.8);
});

test('Integração: sinal SELL liquida LOSS quando a vela sobe', () => {
  const nowMs = 1796300000000 - 60000;
  const trader = new PaperTrader({ nowFn: () => nowMs });
  const analysis = analyzeMarket(series(STEPS_DOWN));
  assert.equal(analysis.direction, 'SELL');
  const result = trader.ingestSignal(signalFrom(analysis, 'ETH', nowMs), { nowMs });
  assert.equal(result.accepted, true);
  const settled = trader.settleTrade(result.trade.trade_id, candleFor(result.trade, 'WIN'), { assessedAtMs: result.trade._endMs + 5000, nowMs: result.trade._endMs + 5000 });
  // Para SELL, vela subindo (close > open) é LOSS.
  assert.equal(settled.trade.outcome, 'LOSS');
});

test('Integração: sem sinal do V5 não abre operação', () => {
  const nowMs = 1796300000000 - 60000;
  const trader = new PaperTrader({ nowFn: () => nowMs });
  const analysis = analyzeMarket(series(STEPS_FLAT));
  assert.equal(analysis.signal, false);
  assert.equal(trader.trades.length, 0);
  assert.equal(trader.openTrades.length, 0);
});

test('Integração: PAUSE bloqueia novas operações simuladas', () => {
  const nowMs = 1796300000000 - 60000;
  const trader = new PaperTrader({ nowFn: () => nowMs });
  trader.pause('Teste');
  const analysis = analyzeMarket(series(STEPS_UP));
  const result = trader.ingestSignal(signalFrom(analysis, 'SOL', nowMs), { nowMs });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'PAUSED');
  trader.resume();
  assert.equal(trader.paused, false);
});

test('Integração: serialize/restore preserva capital e operações', () => {
  const nowMs = 1796300000000 - 60000;
  const trader = new PaperTrader({ nowFn: () => nowMs });
  const analysis = analyzeMarket(series(STEPS_UP));
  trader.ingestSignal(signalFrom(analysis, 'BTC', nowMs), { nowMs });
  const restored = PaperTrader.restore(trader.serialize(), { nowFn: () => nowMs });
  assert.equal(restored.capital, 10000);
  assert.equal(restored.openTrades.length, 1);
  assert.equal(restored.openTrades[0].signal_id, trader.openTrades[0].signal_id);
});

test('Integração: score abaixo de 78 é registrado como decisão, não como operação', () => {
  const nowMs = 1796300000000 - 60000;
  const trader = new PaperTrader({ nowFn: () => nowMs });
  const entryMs = (Math.floor(nowMs / 60000) + 1) * 60000;
  const result = trader.ingestSignal({
    id: `BTC_${entryMs}`, asset: 'BTC', pair: 'BTC/USD', direction: 'BUY', source: 'KRAKEN',
    symbol: 'XBTUSD', score: 60, buyScore: 60, sellScore: 10,
    entryAt: new Date(entryMs).toISOString(), endAt: new Date(entryMs + 60000).toISOString(),
  }, { nowMs });
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'SCORE_ABAIXO');
  assert.equal(trader.decisions.length, 1);
  assert.equal(trader.trades.length, 0);
});
