// Trader simulado — Modelo 1, fiel ao V5. Versão para extensão
// (sem Node.js, sem sistema de arquivos): estado em memória,
// com snapshot()/restore() para persistir em chrome.storage.
// Reutiliza a lógica de hidden_files/paper-trader-prototype/
// src/paper-trader.mjs, com as mesmas regras:
// - capital fictício US$ 10.000, 2% por operação, sem alavancagem;
// - entrada = abertura da vela M1 exata, saída = fechamento;
// - taxa simulada 0,10% por operação liquidada (WIN/LOSS/EMPATE);
// - INCONCLUSIVO não paga taxa e não movimenta capital;
// - máximo 3 simultâneas, cooldown 2 min, pausa diária 3%,
//   drawdown 10%, PAUSE/RESUME manual. Sem corretora, sem
//   dinheiro real, sem ordens, sem OTC, sem martingale.

import { CONFIG, scoreBand } from './config.mjs';
import { iso, validateCandle, validateSignal } from './validation.mjs';

export const round2 = (n) => Math.round(n * 100) / 100;
export const round8 = (n) => Math.round(n * 1e8) / 1e8;

export function dayKeyManaus(ms) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CONFIG.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(ms));
}

export class PaperTrader {
  constructor(options = {}) {
    this.initialCapital = options.initialCapital ?? CONFIG.initialCapital;
    this.capital = this.initialCapital;
    this.peakCapital = this.initialCapital;
    this.maxDrawdownPct = 0;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.trades = [];
    this.decisions = [];
    this.openByAsset = new Map();
    this.lastSignalEntryByAsset = new Map();
    this.seenSignalIds = new Set();
    this.paused = false;
    this.pauseReason = null;
    this.pauseKind = null;
    this.dailyKey = null;
    this.dailyNet = 0;
    this.dayStartCapital = this.initialCapital;
    this.feesPaid = 0;
    this.tradeCounter = 0;
    this.decisionCounter = 0;
    this.createdAt = iso(this.nowFn());
  }

  get openTrades() { return [...this.openByAsset.values()]; }

  get drawdownPct() {
    if (this.peakCapital <= 0) return 0;
    return round2(((this.peakCapital - this.capital) / this.peakCapital) * 100);
  }

  _rollDay(nowMs) {
    const key = dayKeyManaus(nowMs);
    if (this.dailyKey !== key) {
      this.dailyKey = key;
      this.dailyNet = 0;
      this.dayStartCapital = this.capital;
      if (this.pauseKind === 'DAILY_LOSS') {
        this.paused = false; this.pauseKind = null; this.pauseReason = null;
      }
    }
  }

  _recordDecision({ asset, at, decision, buyScore = null, sellScore = null, reasons = [], signalId = null }) {
    this.decisionCounter += 1;
    const d = {
      decision_id: `DEC-${String(this.decisionCounter).padStart(4, '0')}`,
      asset: asset ?? null, signal_id: signalId,
      at: typeof at === 'number' ? iso(at) : at,
      decision, buy_score: buyScore, sell_score: sellScore, reasons,
    };
    this.decisions.push(d);
    return d;
  }

  pause(reason = 'PAUSE manual', kind = 'MANUAL') {
    this.paused = true; this.pauseReason = reason; this.pauseKind = kind;
    this._recordDecision({ asset: null, at: this.nowFn(), decision: 'PAUSED', reasons: [reason] });
    return { paused: true, reason, kind };
  }

  resume() {
    this.paused = false; this.pauseReason = null; this.pauseKind = null;
    this.peakCapital = this.capital;
    this._recordDecision({ asset: null, at: this.nowFn(), decision: 'RESUMED', reasons: ['Retomada manual; pico de capital redefinido para o capital atual.'] });
    return { paused: false };
  }

  ingestSignal(input, opts = {}) {
    const nowMs = opts.nowMs ?? this.nowFn();
    this._rollDay(nowMs);
    const validation = validateSignal(input);
    if (!validation.ok) {
      return { accepted: false, reason: 'INVALID_SIGNAL', errors: validation.errors, decision: this._recordDecision({
        asset: input?.asset ?? null, at: nowMs, decision: 'INVALID_SIGNAL',
        buyScore: input?.buyScore ?? null, sellScore: input?.sellScore ?? null,
        reasons: validation.errors, signalId: input?.id ?? null,
      }) };
    }
    const s = validation.signal;
    const reject = (decision, reasons) => ({
      accepted: false, reason: decision,
      decision: this._recordDecision({ asset: s.asset, at: nowMs, decision, buyScore: s.buyScore, sellScore: s.sellScore, reasons, signalId: s.id }),
    });
    if (this.seenSignalIds.has(s.id)) return reject('DUPLICATE', [`Sinal ${s.id} já registrado.`]);
    if (this.paused) return reject('PAUSED', [`Simulador pausado (${this.pauseReason ?? this.pauseKind ?? 'sem motivo'}). Novas operações bloqueadas.`]);
    if (s.score < CONFIG.minScore) return reject('SCORE_ABAIXO', [`Score ${s.score} abaixo do mínimo ${CONFIG.minScore}. Score não é probabilidade.`]);
    if (s.entryMs - nowMs < CONFIG.minLeadMs) return reject('INSUFFICIENT_LEAD', [`Antecedência insuficiente: faltam ${Math.max(0, s.entryMs - nowMs)} ms para a entrada, mínimo ${CONFIG.minLeadMs} ms.`]);
    const lastEntry = this.lastSignalEntryByAsset.get(s.asset);
    if (lastEntry !== undefined && s.entryMs - lastEntry < CONFIG.cooldownMs) return reject('COOLDOWN', [`Cooldown de 2 minutos por ativo: último sinal de ${s.asset} em ${iso(lastEntry)}.`]);
    if (this.openByAsset.has(s.asset)) return reject('ALREADY_OPEN', [`Já existe uma operação aberta em ${s.asset}. Máximo de uma por ativo.`]);
    if (this.openTrades.length >= CONFIG.maxSimultaneousTrades) return reject('QUEUE_FULL', [`Máximo de ${CONFIG.maxSimultaneousTrades} operações simultâneas atingido.`]);

    this.tradeCounter += 1;
    const notional = round2(this.capital * CONFIG.sizePct);
    const trade = {
      trade_id: `PT-${String(this.tradeCounter).padStart(4, '0')}`,
      signal_id: s.id, asset: s.asset, pair: s.pair, direction: s.direction,
      score: s.score, buy_score: s.buyScore, sell_score: s.sellScore,
      entry_at: s.entryAt, entry_price: null, entry_price_ref: s.referencePrice,
      size: null, notional, exit_at: s.endAt, exit_price: null,
      outcome: 'PENDENTE', gross_pnl: null, fee: null, net_pnl: null,
      capital_before: round2(this.capital), capital_after: null,
      drawdown_pct: this.drawdownPct, source: s.source, symbol: s.symbol,
      strategy_version: s.strategyVersion, reason: 'NONE', state: 'ABERTA',
      _entryMs: s.entryMs, _endMs: s.endMs,
    };
    this.trades.push(trade);
    this.openByAsset.set(s.asset, trade);
    this.lastSignalEntryByAsset.set(s.asset, s.entryMs);
    this.seenSignalIds.add(s.id);
    return { accepted: true, trade };
  }

  settleTrade(tradeId, candle, opts = {}) {
    const trade = this.trades.find((t) => t.trade_id === tradeId);
    if (!trade) return { ok: false, error: `Operação ${tradeId} não encontrada.` };
    if (trade.state !== 'ABERTA') return { ok: false, error: `Operação ${tradeId} já está ${trade.state}.` };
    const assessedAtMs = opts.assessedAtMs ?? (trade._endMs + CONFIG.assessmentDelayMs);
    const nowMs = opts.nowMs ?? this.nowFn();
    this._rollDay(nowMs);
    const signalLike = { entryMs: trade._entryMs, endMs: trade._endMs, entryAt: trade.entry_at, endAt: trade.exit_at, direction: trade.direction };
    const check = validateCandle(candle, signalLike, assessedAtMs);
    if (!check.ok) {
      trade.outcome = 'INCONCLUSIVO'; trade.reason = 'INVALID_DATA'; trade.state = 'LIQUIDADA';
      trade.gross_pnl = 0; trade.fee = 0; trade.net_pnl = 0;
      trade.capital_after = round2(this.capital); trade.drawdown_pct = this.drawdownPct;
      this.openByAsset.delete(trade.asset);
      this._recordDecision({ asset: trade.asset, at: nowMs, decision: 'INCONCLUSIVO', buyScore: trade.buy_score, sellScore: trade.sell_score, reasons: check.errors, signalId: trade.signal_id });
      return { ok: true, trade, inconclusive: true, errors: check.errors };
    }
    const { candle: c, outcome } = check;
    const entryPrice = c.open;
    const exitPrice = c.close;
    const size = round8(trade.notional / entryPrice);
    const ret = (exitPrice - entryPrice) / entryPrice;
    const signedRet = trade.direction === 'BUY' ? ret : -ret;
    const gross = round2(signedRet * trade.notional);
    const fee = round2(trade.notional * CONFIG.feeRate);
    const net = round2(gross - fee);
    trade.entry_price = entryPrice; trade.exit_price = exitPrice; trade.size = size;
    trade.outcome = outcome; trade.gross_pnl = gross; trade.fee = fee; trade.net_pnl = net;
    trade.state = 'LIQUIDADA';
    this.capital = round2(this.capital + net);
    trade.capital_after = round2(this.capital);
    this.feesPaid = round2(this.feesPaid + fee);
    this.dailyNet = round2(this.dailyNet + net);
    if (this.capital > this.peakCapital) this.peakCapital = this.capital;
    const dd = this.drawdownPct;
    if (dd > this.maxDrawdownPct) this.maxDrawdownPct = dd;
    trade.drawdown_pct = dd;
    this.openByAsset.delete(trade.asset);
    if (dd >= CONFIG.maxDrawdownPct * 100) {
      this.pause(`Drawdown de ${dd}% atingiu o limite de ${CONFIG.maxDrawdownPct * 100}%.`, 'DRAWDOWN');
    } else if (this.dailyNet <= -CONFIG.dailyLossLimitPct * this.dayStartCapital) {
      this.pause(`Perda diária de US$ ${Math.abs(this.dailyNet).toFixed(2)} atingiu o limite de ${CONFIG.dailyLossLimitPct * 100}% do capital do dia.`, 'DAILY_LOSS');
    }
    return { ok: true, trade };
  }

  settleSignal(signalId, candle, opts = {}) {
    const trade = this.trades.find((t) => t.signal_id === signalId && t.state === 'ABERTA');
    if (!trade) return { ok: false, error: `Nenhuma operação aberta para o sinal ${signalId}.` };
    return this.settleTrade(trade.trade_id, candle, opts);
  }

  _publicTrade(t) {
    const { _entryMs, _endMs, ...rest } = t;
    return rest;
  }

  snapshot() {
    return {
      strategy_version: CONFIG.strategyVersion,
      initial_capital: this.initialCapital,
      capital: round2(this.capital),
      peak_capital: round2(this.peakCapital),
      max_drawdown_pct: this.maxDrawdownPct,
      drawdown_pct: this.drawdownPct,
      fees_paid: this.feesPaid,
      paused: this.paused, pause_kind: this.pauseKind, pause_reason: this.pauseReason,
      daily_key: this.dailyKey, daily_net: this.dailyNet, day_start_capital: this.dayStartCapital,
      open_trades: this.openTrades.map((t) => this._publicTrade(t)),
      paper_trades: this.trades.map((t) => this._publicTrade(t)),
      paper_decisions: this.decisions,
      score_band: (score) => scoreBand(score),
    };
  }

  // snapshot() inclui uma função (score_band) que não serializa;
  // serialize() devolve só dados JSON.
  serialize() {
    const snap = this.snapshot();
    delete snap.score_band;
    return {
      ...snap,
      tradeCounter: this.tradeCounter,
      decisionCounter: this.decisionCounter,
      lastSignalEntryByAsset: [...this.lastSignalEntryByAsset.entries()],
      seenSignalIds: [...this.seenSignalIds],
      createdAt: this.createdAt,
    };
  }

  static restore(data, options = {}) {
    const t = new PaperTrader(options);
    if (!data || typeof data !== 'object') return t;
    t.capital = data.capital ?? t.initialCapital;
    t.peakCapital = data.peak_capital ?? t.initialCapital;
    t.maxDrawdownPct = data.max_drawdown_pct ?? 0;
    t.feesPaid = data.fees_paid ?? 0;
    t.paused = !!data.paused;
    t.pauseKind = data.pause_kind ?? null;
    t.pauseReason = data.pause_reason ?? null;
    t.dailyKey = data.daily_key ?? null;
    t.dailyNet = data.daily_net ?? 0;
    t.dayStartCapital = data.day_start_capital ?? t.initialCapital;
    t.tradeCounter = data.tradeCounter ?? (data.paper_trades?.length ?? 0);
    t.decisionCounter = data.decisionCounter ?? (data.paper_decisions?.length ?? 0);
    t.trades = (data.paper_trades ?? []).map((tr) => ({
      ...tr,
      _entryMs: Date.parse(tr.entry_at),
      _endMs: Date.parse(tr.exit_at),
    }));
    t.decisions = data.paper_decisions ?? [];
    t.lastSignalEntryByAsset = new Map(data.lastSignalEntryByAsset ?? []);
    t.seenSignalIds = new Set(data.seenSignalIds ?? t.trades.map((tr) => tr.signal_id));
    for (const tr of t.trades) {
      if (tr.state === 'ABERTA') t.openByAsset.set(tr.asset, tr);
    }
    return t;
  }
}

export { scoreBand };
