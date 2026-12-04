// Escopo congelado — não mudar sem decisão registrada do Gustavo.
// Fonte: VINSETT TRADER PRO V5 v5.0.0 (Vinsett07/vinsett-sinais,
// integrations/reference/VINSETT_V5.original.gs) e protótipo
// paper-trader-prototype/src/config.mjs. O V5 é determinístico:
// score não é probabilidade, não é aprendizado de IA e não é
// garantia de lucro. Somente simulação, sem corretora e sem
// dinheiro real.

export const CONFIG = Object.freeze({
  strategyVersion: 'VINSETT TRADER PRO V5',
  timezone: 'America/Manaus',
  source: 'KRAKEN',
  sources: ['COINBASE', 'KRAKEN'], // validação aceita COINBASE (origem V5) e KRAKEN (esta extensão)
  assets: Object.freeze([
    { code: 'BTC', name: 'Bitcoin', pair: 'BTC/USD', kraken: 'XBTUSD', krakenResultKeys: ['XXBTZUSD', 'XBTUSD', 'BTC/USD', 'XBT/USD'] },
    { code: 'ETH', name: 'Ethereum', pair: 'ETH/USD', kraken: 'ETHUSD', krakenResultKeys: ['XETHZUSD', 'ETHUSD', 'ETH/USD'] },
    { code: 'SOL', name: 'Solana', pair: 'SOL/USD', kraken: 'SOLUSD', krakenResultKeys: ['SOLUSD', 'SOL/USD'] },
  ]),
  // Parâmetros fixos do V5.
  minScore: 78,
  minVolumeFactor: 0.8,
  minAtrPct: 0.015,
  emaFast: 9,
  emaSlow: 21,
  rsiLen: 14,
  atrLen: 14,
  volumeLen: 20,
  liveCandles: 120,
  minCandles: 60,
  minLeadMs: 8000,
  candleMs: 60000,
  assessmentDelayMs: 5000,
  cooldownMs: 2 * 60 * 1000,
  maxSignalsPerCycle: 3,
  maxPending: 30,
  // Simulador — Modelo 1, fiel ao V5.
  initialCapital: 10000,
  leverage: 1,
  sizePct: 0.02,
  feeRate: 0.001,
  maxSimultaneousTrades: 3,
  dailyLossLimitPct: 0.03,
  maxDrawdownPct: 0.1,
  // API pública da Kraken, verificada em 2026-12-04 (docs.kraken.com).
  krakenOhlcUrl: 'https://api.kraken.com/0/public/OHLC',
  krakenIntervals: Object.freeze([1, 5, 15]),
});

export const ASSET_CODES = CONFIG.assets.map((a) => a.code);

export function assetByCode(code) {
  return CONFIG.assets.find((a) => a.code === code) || null;
}

export function symbolFor(assetCode, source) {
  const asset = assetByCode(assetCode);
  if (!asset) return null;
  return source === 'KRAKEN' ? asset.kraken : asset.kraken;
}

export const SCORE_BANDS = Object.freeze([
  { label: '78–84', min: 78, max: 84 },
  { label: '85–89', min: 85, max: 89 },
  { label: '90–94', min: 90, max: 94 },
  { label: '95–100', min: 95, max: 100 },
]);

export function scoreBand(score) {
  if (score === null || score === undefined) return 'sem score';
  const band = SCORE_BANDS.find((b) => score >= b.min && score <= b.max);
  return band ? band.label : 'abaixo de 78';
}
