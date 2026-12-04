// Content script — painel em sobreposição ao gráfico.
// SOMENTE LEITURA do estado salvo pela extensão e exibição.
// Não lê a página da corretora, não lê a conta, não clica em
// comprar/vender, não preenche nada e não envia nada para a
// página. O painel é um elemento próprio da extensão, sobre o
// gráfico no lado esquerdo (o canto superior direito é ocupado
// no Kraken Pro por Sign in/Sign up, Advanced e Order form),
// e pode ser fechado/movido pelo usuário
// (arrastar pelo cabeçalho; a posição é salva no navegador).
//
// Detecção de ativo: espelho de src/asset-detect.mjs (script
// clássico, sem imports — se mudar a lógica lá, mude aqui).
// Se a URL/título não indicar o ativo, o painel NÃO força BTC
// silenciosamente: mantém a última seleção do usuário e mostra
// um aviso de que o ativo não foi detectado.

(function () {
  if (window.__vinsettPanelInjected) return;
  window.__vinsettPanelInjected = true;

  const STORAGE_KEY = 'vinsett-kraken-state-v1';
  const POS_KEY = 'vinsett-panel-pos-v1';
  const SELECTED_KEY = 'vinsett-panel-asset-v1';
  const ASSETS = ['BTC', 'ETH', 'SOL'];
  const NAMES = { BTC: 'BITCOIN', ETH: 'ETHEREUM', SOL: 'SOLANA' };
  const PAIR_SUFFIXES = ['USD', 'USDT', 'USDC', 'EUR', 'BRL'];
  let selected = 'BTC';
  let userSelected = false;
  let assetDetected = false;
  let state = null;
  let panel = null;

  function detectAsset(text, fallback) {
    const upper = String(text ?? '').toUpperCase();
    for (const code of ASSETS) {
      const alt = code === 'BTC' ? '(?:BTC|XBT)' : code;
      if (new RegExp(`\\b${alt}[-_/:]?(${PAIR_SUFFIXES.join('|')})\\b`).test(upper)) {
        return { asset: code, detected: true, source: 'pair' };
      }
    }
    for (const code of ASSETS) {
      if (new RegExp(`\\b${NAMES[code]}\\b`).test(upper)) return { asset: code, detected: true, source: 'name' };
    }
    for (const code of ASSETS) {
      const alt = code === 'BTC' ? '(?:BTC|XBT)' : code;
      if (new RegExp(`\\b${alt}\\b`).test(upper)) return { asset: code, detected: true, source: 'code' };
    }
    return { asset: fallback, detected: false, source: null };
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
        ${assetDetected ? '' : '<p class="vinsett-warn">Ativo não detectado nesta página — mostrando sua seleção. Toque numa aba (BTC/ETH/SOL) para trocar.</p>'}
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
      btn.addEventListener('click', () => {
        selected = btn.getAttribute('data-asset');
        userSelected = true;
        assetDetected = true;
        try { chrome.storage.local.set({ [SELECTED_KEY]: selected }); } catch (e) { /* seleção segue só na aba */ }
        render();
      });
    });
    enableDrag(panel);
  }

  function clampPos(left, top) {
    const w = panel.offsetWidth || 300;
    const h = panel.offsetHeight || 200;
    return {
      left: Math.max(0, Math.min(left, window.innerWidth - Math.min(w, 120))),
      top: Math.max(0, Math.min(top, window.innerHeight - Math.min(h, 60))),
    };
  }

  function applyPos(pos) {
    if (!pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return;
    const clamped = clampPos(pos.left, pos.top);
    panel.style.left = `${clamped.left}px`;
    panel.style.top = `${clamped.top}px`;
    panel.style.right = 'auto';
  }

  function enableDrag(p) {
    const head = p.querySelector('.vinsett-head');
    if (!head || head.__vinsettDragBound) return;
    head.__vinsettDragBound = true;
    head.addEventListener('mousedown', (e) => {
      if (e.target.closest('.vinsett-close')) return;
      if (e.button !== 0) return;
      const rect = p.getBoundingClientRect();
      const dx = e.clientX - rect.left;
      const dy = e.clientY - rect.top;
      p.classList.add('vinsett-dragging');
      const onMove = (ev) => {
        const pos = clampPos(ev.clientX - dx, ev.clientY - dy);
        p.style.left = `${pos.left}px`;
        p.style.top = `${pos.top}px`;
        p.style.right = 'auto';
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        p.classList.remove('vinsett-dragging');
        const pos = { left: parseInt(p.style.left, 10) || 0, top: parseInt(p.style.top, 10) || 0 };
        try { chrome.storage.local.set({ [POS_KEY]: pos }); } catch (err) { /* posição segue só nesta aba */ }
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();
    });
  }

  async function refresh() {
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      state = stored?.[STORAGE_KEY] || null;
      if (panel) render();
    } catch (e) { /* sem estado ainda; o painel mostra "aguardando" */ }
  }

  async function inject() {
    if (panel) return;
    // Seleção salva pelo usuário tem prioridade sobre a detecção:
    // se ele já escolheu um ativo, não voltamos a forçar BTC.
    let saved = null;
    try {
      const stored = await chrome.storage.local.get([SELECTED_KEY, POS_KEY]);
      saved = stored || {};
      if (saved[SELECTED_KEY] && ASSETS.includes(saved[SELECTED_KEY])) {
        selected = saved[SELECTED_KEY];
        userSelected = true;
      }
    } catch (e) { /* segue com detecção */ }
    if (!userSelected) {
      const found = detectAsset(`${window.location.href} ${document.title}`, selected);
      selected = found.asset;
      assetDetected = found.detected;
    } else {
      assetDetected = true;
    }
    panel = document.createElement('div');
    panel.id = 'vinsett-kraken-panel';
    panel.className = 'vinsett-panel';
    document.body.appendChild(panel);
    if (saved && saved[POS_KEY]) applyPos(saved[POS_KEY]);
    render();
    refresh();
  }

  inject();
  setInterval(refresh, 15000);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) refresh();
  });
})();
