// Relatório de verificação em português.
// Regras: taxa WIN/(WIN+LOSS) só sobre publicações confirmadas e
// válidas; EMPATE, INCONCLUSIVO e PENDENTE ficam fora do denominador,
// igual ao app vinsett-sinais. Score não é probabilidade e resultado
// passado não garante resultado futuro.

import { CONFIG, SCORE_BANDS, scoreBand } from './config.mjs';

const money = (n) => `US$ ${(n ?? 0).toFixed(2)}`;

export function generateReport(trader) {
  const settled = trader.trades.filter((t) => t.state === 'LIQUIDADA');
  const count = (outcome) => settled.filter((t) => t.outcome === outcome).length;
  const wins = count('WIN');
  const losses = count('LOSS');
  const draws = count('EMPATE');
  const inconclusive = count('INCONCLUSIVO');
  const winRate = wins + losses > 0 ? wins / (wins + losses) : null;
  const netPnl = settled.reduce((s, t) => s + (t.net_pnl ?? 0), 0);
  const grossPnl = settled.reduce((s, t) => s + (t.gross_pnl ?? 0), 0);
  const fees = settled.reduce((s, t) => s + (t.fee ?? 0), 0);
  const nets = settled.filter((t) => t.net_pnl !== null).map((t) => t.net_pnl);
  const byAsset = {};
  const byScore = {};
  for (const band of SCORE_BANDS) byScore[band.label] = { trades: 0, wins: 0, losses: 0, net_pnl: 0 };
  byScore['sem score'] = { trades: 0, wins: 0, losses: 0, net_pnl: 0 };
  for (const t of settled) {
    byAsset[t.asset] ??= { trades: 0, wins: 0, losses: 0, draws: 0, inconclusive: 0, net_pnl: 0 };
    byAsset[t.asset].trades += 1;
    byAsset[t.asset].net_pnl = Math.round((byAsset[t.asset].net_pnl + (t.net_pnl ?? 0)) * 100) / 100;
    if (t.outcome === 'WIN') byAsset[t.asset].wins += 1;
    if (t.outcome === 'LOSS') byAsset[t.asset].losses += 1;
    if (t.outcome === 'EMPATE') byAsset[t.asset].draws += 1;
    if (t.outcome === 'INCONCLUSIVO') byAsset[t.asset].inconclusive += 1;
    const band = scoreBand(t.score);
    byScore[band].trades += 1;
    byScore[band].net_pnl = Math.round((byScore[band].net_pnl + (t.net_pnl ?? 0)) * 100) / 100;
    if (t.outcome === 'WIN') byScore[band].wins += 1;
    if (t.outcome === 'LOSS') byScore[band].losses += 1;
  }
  return {
    strategy_version: CONFIG.strategyVersion,
    generated_at: new Date().toISOString(),
    timezone: CONFIG.timezone,
    capital_inicial: trader.initialCapital,
    capital_atual: trader.capital,
    capital_pico: trader.peakCapital,
    total_operacoes: settled.length,
    abertas: trader.openTrades.length,
    win: wins,
    loss: losses,
    empate: draws,
    inconclusivo: inconclusive,
    taxa_win: winRate,
    taxa_win_pct: winRate === null ? null : Math.round(winRate * 10000) / 100,
    pnl_bruto: Math.round(grossPnl * 100) / 100,
    taxas: Math.round(fees * 100) / 100,
    pnl_liquido: Math.round(netPnl * 100) / 100,
    maior_ganho: nets.length ? Math.max(...nets) : null,
    maior_perda: nets.length ? Math.min(...nets) : null,
    drawdown_max_pct: trader.maxDrawdownPct,
    drawdown_atual_pct: trader.drawdownPct,
    pnl_por_ativo: byAsset,
    pnl_por_faixa_score: byScore,
    pausado: trader.paused,
    motivo_pausa: trader.pauseReason,
    decisoes_registradas: trader.decisions.length,
    aviso: 'Score não é probabilidade. Taxa e P&L passados não garantem resultado futuro. Valores fictícios, em simulação.',
  };
}

export function reportText(report) {
  const lines = [];
  lines.push('RELATÓRIO DE VERIFICAÇÃO — TRADER SIMULADO');
  lines.push(`Estratégia: ${report.strategy_version}`);
  lines.push(`Gerado em: ${report.generated_at} (${report.timezone})`);
  lines.push('');
  lines.push(`Capital inicial (fictício): ${money(report.capital_inicial)}`);
  lines.push(`Capital atual (fictício): ${money(report.capital_atual)}`);
  lines.push(`Capital pico: ${money(report.capital_pico)}`);
  lines.push(`Pausado: ${report.pausado ? `sim — ${report.motivo_pausa ?? ''}` : 'não'}`);
  lines.push('');
  lines.push(`Operações liquidadas: ${report.total_operacoes} (abertas: ${report.abertas})`);
  lines.push(`WIN: ${report.win} | LOSS: ${report.loss} | EMPATE: ${report.empate} | INCONCLUSIVO: ${report.inconclusivo}`);
  lines.push(`Taxa WIN/(WIN+LOSS): ${report.taxa_win_pct === null ? 'sem amostra' : `${report.taxa_win_pct.toFixed(2)}%`}`);
  lines.push(`P&L bruto: ${money(report.pnl_bruto)}`);
  lines.push(`Taxas simuladas (0,10% por operação): ${money(report.taxas)}`);
  lines.push(`P&L líquido: ${money(report.pnl_liquido)}`);
  lines.push(`Maior ganho: ${report.maior_ganho === null ? '—' : money(report.maior_ganho)}`);
  lines.push(`Maior perda: ${report.maior_perda === null ? '—' : money(report.maior_perda)}`);
  lines.push(`Drawdown máximo: ${report.drawdown_max_pct}% | Drawdown atual: ${report.drawdown_atual_pct}%`);
  lines.push('');
  lines.push('P&L por ativo:');
  for (const [asset, r] of Object.entries(report.pnl_por_ativo)) {
    lines.push(`  ${asset}: ${r.trades} operações, ${r.wins} WIN, ${r.losses} LOSS, ${money(r.net_pnl)}`);
  }
  lines.push('P&L por faixa de score:');
  for (const [band, r] of Object.entries(report.pnl_por_faixa_score)) {
    if (r.trades > 0) lines.push(`  ${band}: ${r.trades} operações, ${r.wins} WIN, ${r.losses} LOSS, ${money(r.net_pnl)}`);
  }
  lines.push('');
  lines.push(`Decisões registradas (inclui não operar): ${report.decisoes_registradas}`);
  lines.push(report.aviso);
  return lines.join('\n');
}
