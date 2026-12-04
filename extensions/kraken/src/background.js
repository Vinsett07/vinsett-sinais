// Service worker (Manifest V3) — VINSETT Sinais, Kraken.
// SOMENTE LEITURA pública + simulação. Não lê a conta do usuário,
// não usa chave de API, login ou credencial, não clica em nada
// na página da corretora e não executa ordens.
//
// Fluxo, a cada 1 minuto (chrome.alarms):
// 1. Para BTC, ETH e SOL, busca OHLC M1/M5/M15 públicos da Kraken.
// 2. Calcula o V5 (EMA 9/21, RSI 14, ATR 14, volume 20, score
//    mínimo 78) sobre as velas FECHADAS.
// 3. Se houver sinal, abre uma operação SIMULADA no PaperTrader
//    (entrada = próximo minuto cheio).
// 4. Liquida operações abertas quando a vela M1 exata fecha.
// 5. Salva o estado em chrome.storage.local e avisa o painel/popup.

import { CONFIG, ASSET_CODES, assetByCode } from './config.mjs';
import { fetchKrakenSeries, fetchKrakenCandles } from './kraken.mjs';
import { analyzeMarket } from './v5.mjs';
import { PaperTrader } from './paper-trader.mjs';
import { generateReport } from './report.mjs';

const STORAGE_KEY = 'vinsett-kraken-state-v1';
const ALARM_NAME = 'vinsett-scan-1min';

let trader = new PaperTrader();
let lastAnalysis = {}; // asset -> { at, analysis, signal }
let lastError = null;
let lastScanAt = null;

async function loadState() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    if (stored && stored[STORAGE_KEY]) {
      trader = PaperTrader.restore(stored[STORAGE_KEY].trader);
      lastAnalysis = stored[STORAGE_KEY].lastAnalysis || {};
      lastScanAt = stored[STORAGE_KEY].lastScanAt || null;
    }
  } catch (e) { lastError = String(e); }
}

async function saveState() {
  const payload = {
    trader: trader.serialize(),
    lastAnalysis,
    lastScanAt,
    lastError,
    report: generateReport(trader),
    updatedAt: new Date().toISOString(),
  };
  try { await chrome.storage.local.set({ [STORAGE_KEY]: payload }); } catch (e) { lastError = String(e); }
  return payload;
}

function nextMinuteStart(nowMs) {
  return (Math.floor(nowMs / 60000) + 1) * 60000;
}

function signalInput(assetCode, analysis, nowMs) {
  const entryMs = nextMinuteStart(nowMs);
  return {
    id: `${assetCode}_${entryMs}`,
    asset: assetCode,
    pair: assetByCode(assetCode).pair,
    direction: analysis.direction,
    source: 'KRAKEN',
    symbol: assetByCode(assetCode).kraken,
    score: analysis.score,
    buyScore: analysis.buyScore,
    sellScore: analysis.sellScore,
    strategyVersion: CONFIG.strategyVersion,
    entryAt: new Date(entryMs).toISOString(),
    endAt: new Date(entryMs + 60000).toISOString(),
    referencePrice: analysis.price,
    analyzedAt: new Date(nowMs).toISOString(),
  };
}

async function settleOpenTrades(nowMs) {
  // Para cada operação aberta cuja vela já fechou há >= 5 s,
  // busca a vela M1 exata na Kraken e liquida.
  for (const trade of [...trader.openTrades]) {
    if (nowMs < trade._endMs + CONFIG.assessmentDelayMs) continue;
    try {
      const { candles } = await fetchKrakenCandles(trade.asset, 1);
      const exact = candles.find((c) => c.openTime === trade._entryMs);
      if (!exact) {
        // Vela exata ainda não disponível: deixa para o próximo ciclo.
        // Após 30 min sem vela, o settle marca INCONCLUSIVO.
        if (nowMs > trade._endMs + 30 * 60000) {
          trader.settleTrade(trade.trade_id, { openTime: new Date(trade._entryMs).toISOString(), endTime: new Date(trade._endMs).toISOString(), open: 0, high: 0, low: 0, close: 0, volume: 0 }, { assessedAtMs: nowMs, nowMs });
        }
        continue;
      }
      trader.settleTrade(trade.trade_id, {
        openTime: new Date(exact.openTime).toISOString(),
        endTime: new Date(exact.openTime + 60000).toISOString(),
        open: exact.open, high: exact.high, low: exact.low, close: exact.close, volume: exact.volume,
      }, { assessedAtMs: nowMs, nowMs });
    } catch (e) {
      lastError = `Liquidação ${trade.trade_id} falhou: ${String(e)}`;
    }
  }
}

export async function scanOnce(nowMs = Date.now()) {
  lastScanAt = new Date(nowMs).toISOString();
  lastError = null;
  await settleOpenTrades(nowMs);
  for (const code of ASSET_CODES) {
    try {
      const series = await fetchKrakenSeries(code);
      const analysis = analyzeMarket(series);
      lastAnalysis[code] = { at: lastScanAt, analysis, signal: analysis.signal };
      if (!analysis.signal) continue;
      // Regra de latência (M1): se a entrada já passou ou falta
      // menos de 8 s, o PaperTrader rejeita como INSUFFICIENT_LEAD
      // e registra a decisão — nunca opera sabendo o resultado.
      trader.ingestSignal(signalInput(code, analysis, nowMs), { nowMs });
    } catch (e) {
      lastError = `${code}: ${String(e)}`;
      lastAnalysis[code] = { at: lastScanAt, analysis: null, signal: false, error: String(e) };
    }
  }
  return saveState();
}

// --- eventos do Chrome ------------------------------------------------
chrome.runtime.onInstalled.addListener(async () => {
  await loadState();
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  await scanOnce();
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await loadState();
  await scanOnce();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === 'vinsett:getState') {
      await loadState();
      sendResponse(await saveState());
    } else if (message?.type === 'vinsett:pause') {
      await loadState();
      trader.pause(message.reason || 'PAUSE manual pelo popup');
      sendResponse(await saveState());
    } else if (message?.type === 'vinsett:resume') {
      await loadState();
      trader.resume();
      sendResponse(await saveState());
    } else if (message?.type === 'vinsett:scanNow') {
      await loadState();
      sendResponse(await scanOnce());
    } else {
      sendResponse({ ok: false, error: 'Mensagem desconhecida.' });
    }
  })();
  return true; // resposta assíncrona
});
