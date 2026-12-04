// Popup — somente leitura do estado + PAUSE/RESUME/analisar agora.
// Não há login, chave ou acesso à conta aqui.

const STORAGE_KEY = 'vinsett-kraken-state-v1';

function money(n) { return `US$ ${(n ?? 0).toFixed(2)}`; }

async function getState() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'vinsett:getState' }, (response) => resolve(response || null));
  });
}

async function render() {
  const state = await getState();
  const status = document.getElementById('status');
  const capital = document.getElementById('capital');
  const paused = document.getElementById('paused');
  const tradesEl = document.getElementById('trades');
  const decisionsEl = document.getElementById('decisions');
  if (!state || !state.trader) {
    status.textContent = 'Ainda sem análise. Abra o gráfico da Kraken Pro ou do TradingView e aguarde 1 minuto, ou clique em “Analisar agora”.';
    return;
  }
  const trader = state.trader;
  const report = state.report;
  status.textContent = `Última análise: ${state.updatedAt || '—'}${state.lastError ? ` — Erro: ${state.lastError}` : ''}`;
  capital.textContent = money(trader.capital);
  paused.textContent = trader.paused ? `PAUSADO — ${trader.pause_reason || trader.pause_kind || ''}` : 'Em operação simulada.';
  const settled = (trader.paper_trades || []).filter((t) => t.state === 'LIQUIDADA').slice(-5).reverse();
  tradesEl.innerHTML = settled.length
    ? settled.map((t) => `<li>${t.asset} ${t.direction} ${t.outcome} — ${money(t.net_pnl)} — Score ${t.score}</li>`).join('')
    : '<li>Nenhuma operação liquidada ainda.</li>';
  const decisions = (trader.paper_decisions || []).slice(-5).reverse();
  decisionsEl.innerHTML = decisions.length
    ? decisions.map((d) => `<li>${d.asset || '—'} — ${d.decision} — ${(d.reasons || []).join('; ')}</li>`).join('')
    : '<li>Nenhuma decisão registrada ainda.</li>';
  if (report) {
    const rate = document.createElement('p');
    rate.textContent = `WIN ${report.win} • LOSS ${report.loss} • EMPATE ${report.empate} • Taxa WIN/(WIN+LOSS): ${report.taxa_win_pct === null ? '—' : `${report.taxa_win_pct.toFixed(1)}%`} • P&L líquido: ${money(report.pnl_liquido)}`;
    status.after(rate);
  }
}

document.getElementById('pause').addEventListener('click', async () => {
  await new Promise((r) => chrome.runtime.sendMessage({ type: 'vinsett:pause' }, r));
  render();
});
document.getElementById('resume').addEventListener('click', async () => {
  await new Promise((r) => chrome.runtime.sendMessage({ type: 'vinsett:resume' }, r));
  render();
});
document.getElementById('scan').addEventListener('click', async () => {
  await new Promise((r) => chrome.runtime.sendMessage({ type: 'vinsett:scanNow' }, r));
  render();
});

render();
