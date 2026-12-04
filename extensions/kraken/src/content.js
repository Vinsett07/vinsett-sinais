// Content script — painel em sobreposição ao gráfico.
// SOMENTE LEITURA do estado salvo pela extensão e exibição.
// Não lê a página da corretora, não lê a conta, não clica em
// comprar/vender, não preenche nada e não envia nada para a
// página. O painel é um elemento próprio da extensão, fixo no
// canto superior direito, e pode ser fechado/movido pelo usuário.
// Ativo detectado pela URL/título da página; o usuário pode
// trocar de ativo dentro do painel.

(function () {
  if (window.__vinsettPanelInjected) return;
  window.__vinsettPanelInjected = true;

  const STORAGE_KEY = 'vinsett-kraken-state-v1';
  const ASSETS = ['BTC', 'ETH', 'SOL'];
  let selected = 'BTC';
  let state = null;
  let panel = null;

  function detectAsset() {
    const text = `${window.location.href} ${document.title}`.toUpperCase();
    for (const code of ASSETS) {
      if (text.includes(code) || text.includes(code === 'BTC' ? 'XBT' : code)) return code;
    }
    return 'BTC';
  }

  function money(n) { return `US$ ${(n ?? 0).toFixed(2)}`; }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function render() {
    if (!panel) return;
    const analysis = state?.lastAnalysis?.[selected]?.analysis || null;
    const error = state?.lastAnalysis?.[selected]?.error || null;
    const trader = state?.trader || null;
    const report = state?.report || null;
    const open = (trader?.open_trades || []).filter((t) => t.asset === selected);
    const settled = (trader?.paper_trades || []).filter((t) => t.asset === selected && t.state === 'LIQUIDADA').slice(-3).reverse();
    const paused = trader?.paused;

    const signalHtml = !analysis
      ? `<p class="vinsett-muted">Aguardando primeira análise…${error ? `<br>Erro: ${esc(error)}` : ''}</p>`
      : analysis.signal
        ? `<p class="vinsett-signal ${analysis.direction === 'BUY' ? 'vinsett-buy' : 'vinsett-sell'}">${analysis.direction === 'BUY' ? '▲ COMPRA' : '▼ VENDA'} — Score ${analysis.score}/100</p>
           <p>Entrada: próximo minuto cheio<br>Preço de referência: ${esc(analysis.price)}</p>`
        : `<p class="vinsett-muted">Sem sinal agora — Score BUY ${analysis.buyScore} / SELL ${analysis.sellScore}</p>
           <p class="vinsett-reasons">${esc([...(analysis.reasonsBuy || []), ...(analysis.reasonsSell || [])].slice(0, 3).join(' • ') || 'Aguardando confirmação dos indicadores.')}</p>`;

    panel.innerHTML = `
      <div class="vinsett-head">
        <strong>VINSETT Sinais — Simulado</strong>
        <button type="button" class="vinsett-close" title="Fechar painel">×</button>
      </div>
      <div class="vinsett-tabs">${ASSETS.map((c) => `<button type="button" data-asset="${c}" class="${c === selected ? 'vinsett-active' : ''}">${c}</button>`).join('')}</div>
      <div class="vinsett-body">
        ${signalHtml}
        <p>Capital fictício: <strong>${money(trader?.capital)}</strong>${paused ? ' — <span class="vinsett-paused">PAUSADO</span>' : ''}</p>
        ${open.length ? `<p>Operação simulada aberta: ${esc(open[0].trade_id)} ${esc(open[0].direction)} ${esc(open[0].entry_at)}</p>` : '<p>Nenhuma operação simulada aberta neste ativo.</p>'}
        ${settled.length ? `<p>Últimas liquidadas: ${settled.map((t) => `${esc(t.outcome)} ${money(t.net_pnl)}`).join(' • ')}</p>` : ''}
        ${report ? `<p>WIN ${report.win} • LOSS ${report.loss} • Taxa ${report.taxa_win_pct === null ? '—' : report.taxa_win_pct.toFixed(1) + '%'}</p>` : ''}
        <p class="vinsett-note">Somente simulação. Score não é probabilidade. A extensão não opera na sua conta.</p>
        <p class="vinsett-updated">Atualizado: ${esc(state?.updatedAt || '—')}</p>
      </div>`;

    panel.querySelector('.vinsett-close').addEventListener('click', () => { panel.remove(); panel = null; });
    panel.querySelectorAll('[data-asset]').forEach((btn) => {
      btn.addEventListener('click', () => { selected = btn.getAttribute('data-asset'); render(); });
    });
  }

  async function refresh() {
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      state = stored?.[STORAGE_KEY] || null;
      if (panel) render();
    } catch (e) { /* sem estado ainda; o painel mostra "aguardando" */ }
  }

  function inject() {
    if (panel) return;
    selected = detectAsset();
    panel = document.createElement('div');
    panel.id = 'vinsett-kraken-panel';
    panel.className = 'vinsett-panel';
    document.body.appendChild(panel);
    render();
    refresh();
  }

  inject();
  setInterval(refresh, 15000);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) refresh();
  });
})();
