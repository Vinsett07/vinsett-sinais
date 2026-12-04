# VINSETT Sinais — Kraken (Simulado)

Protótipo de extensão do Chrome (Manifest V3, sem dependências externas)
para o projeto do Gustavo: **AI para operar BTC, ETH e SOL em simulado**
(`goal_abebdfd9f3ab`).

> **Ícones:** os PNGs `icons/icon16|32|48|128.png` existem no protótipo local, mas o conector do GitHub usado para subir esta branch só envia arquivos de texto — por isso eles ainda não estão aqui e o `manifest.json` desta branch não os referencia (um manifest apontando para ícones ausentes não carrega no Chrome). Para publicar a extensão a partir da branch, adicione os PNGs por git normal e restaure a chave `"icons"` no manifest.

## O que ela faz

- A cada 1 minuto, o service worker busca o **OHLC público** da Kraken
  para BTC, ETH e SOL em USD, nos tempos M1, M5 e M15.
- Calcula o **VINSETT TRADER PRO V5** exatamente como no projeto original:
  EMA 9/21, RSI 14, ATR 14 e volume médio 20, com as mesmas portas
  (M15/M5/M1) e o mesmo score (mínimo **78**). O score **não é
  probabilidade** e não é garantia de acerto.
- Mostra um painel em português em sobreposição ao gráfico com: ativo,
  direção (COMPRA/VENDA), score V5, entrada do próximo minuto e o motivo
  quando não há sinal. O painel nasce sobre o gráfico, no lado esquerdo
  (topo 72 px, esquerda 16 px) — o canto superior direito NÃO serve no
  Kraken Pro, pois é ocupado por Sign in/Sign up, pelo botão Advanced e
  pelo painel lateral Order form. Arraste o painel pelo cabeçalho para
  movê-lo; a posição é salva no navegador e restaurada na próxima vez.
- Cada sinal aceito vira uma **operação simulada** no paper-trader:
  capital fictício de **US$ 10.000**, 2% por operação, saída na vela M1
  exata, taxa simulada de 0,10%. Nada de dinheiro real.
- O popup mostra PAUSE/RESUME, o capital fictício atual e as últimas
  operações e decisões (inclusive os sinais recusados).

## O que ela NÃO faz

- **Não executa ordens.** Não clica em comprar/vender, não preenche nada
  na página da corretora.
- **Não lê nem toca na conta do usuário** na Kraken (nem demo, nem real).
- **Não usa chave de API, login, senha ou qualquer credencial.** Só usa a
  API pública da Kraken, que não exige autenticação.
- **Não automatiza nada na corretora.** É somente análise e indicação de
  sinais, com simulação local.
- Não promete retorno nem acerto. Resultado passado não garante resultado
  futuro.

## Permissões (mínimas)

| Permissão | Para quê |
|---|---|
| `storage` | Guardar o estado do simulador (capital, operações, decisões) no navegador. |
| `alarms` | Rodar a análise a cada 1 minuto. |
| `https://api.kraken.com/*` | Buscar o OHLC público (M1/M5/M15) de XBTUSD, ETHUSD e SOLUSD. |
| `https://pro.kraken.com/*` | Injetar o painel de sobreposição no gráfico da Kraken Pro. |
| `https://www.tradingview.com/*` | Injetar o painel no gráfico do TradingView (mesmo motor de gráfico da Kraken Pro). |

Nenhuma outra permissão. Nenhum dado sai do navegador.

## Escopo congelado

- Estratégia: VINSETT TRADER PRO V5 (v5.0.0), determinística.
- Ativos: somente BTC, ETH e SOL, em USD, "por enquanto".
- Capital fictício: US$ 10.000. Modelo 1: 2% por operação, saída no
  fechamento da vela M1, taxa simulada de 0,10%.
- Limites: no máximo 3 operações simultâneas, pausa com perda diária de
  3% e pausa com drawdown de 10%, PAUSE/RESUME manual, sem martingale,
  sem alavancagem, sem OTC.

## Como instalar (extensão não empacotada)

1. Abra o Chrome e vá em `chrome://extensions`.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha esta pasta
   (`kraken-extension-prototype`).
4. A extensão aparece como **VINSETT Sinais — Kraken (Simulado)**.

## Como testar

1. Abra o gráfico da Kraken Pro (`https://pro.kraken.com`) ou um gráfico
   no TradingView (`https://www.tradingview.com/chart/`).
2. O painel aparece sobre o gráfico, no lado esquerdo. Troque de ativo (BTC/ETH/
   SOL) nas abas do painel. O ativo é detectado pela URL e pelo título da
   página: URLs confirmadas do Kraken Pro são
   `https://pro.kraken.com/app/trade/btc-usd`, `/eth-usd` e `/sol-usd`
   (código minúsculo btc/eth/sol, não XBT na URL). Se a página não indicar
   o ativo, o painel avisa "Ativo não detectado" e mantém sua última
   seleção, sem forçar BTC silenciosamente.
3. Clique no ícone da extensão para abrir o popup: veja o capital
   fictício, use **Pausar/Retomar** e **Analisar agora**.
4. Para testar sem esperar o mercado, rode os testes automatizados:

```bash
npm test
```

## Testes automatizados

30 testes, 30 passando (`npm test`, Node 22+, sem dependências):

- V5 com velas sintéticas: BUY (score 89), SELL (score 89), série lateral
  sem sinal, score abaixo de 78, dados insuficientes, EMA/RSI/ATR.
- Kraken: URL do OHLC (`XBTUSD`, intervalos 1/5/15), parse da resposta
  real (chave `XXBTZUSD`), erro da API, descarte da vela corrente.
- Integração: sinal BUY vira operação simulada e liquida WIN
  (+US$ 1,80 líquido), SELL liquida LOSS quando a vela sobe, sem sinal
  não abre operação, PAUSE bloqueia novas operações, serialize/restore
  preserva o estado, score < 78 vira decisão registrada.
- Detecção de ativo (`src/asset-detect.mjs`): URLs da Kraken Pro
  `/app/trade/btc-usd`, `/eth-usd`, `/sol-usd`, código XBT, nomes
  completos, sem falso positivo em "SOLID"/"METHOD", e fallback sem
  forçar BTC silenciosamente.
- Painel (`tests/content.test.mjs`): posição padrão à esquerda sobre o
  gráfico (não no canto superior direito), arraste pelo cabeçalho com
  posição persistida, aviso de ativo não detectado, ícones PNG 16/32/48/
  128 referenciados no manifest e com o tamanho certo.

Os testes usam **velas sintéticas** e não têm valor preditivo.

## O que foi verificado na API da Kraken

- `GET https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1`
  respondeu ao vivo (2026-12-04) com `{"error":[]}` e
  `result.XXBTZUSD` com velas `[time, open, high, low, close, vwap,
  volume, count]`. Pares confirmados: `XBTUSD`, `ETHUSD`, `SOLUSD`
  (atenção: na Kraken, Bitcoin é **XBT**, não BTC). Intervalos 1, 5 e 15
  minutos aceitos. Até 720 velas por chamada; a última é a vela corrente,
  ainda não fechada — a extensão a descarta na análise.
- Documentação: `https://docs.kraken.com/api-reference/market-data/get-ohlc-data`

## O que ainda falta validar no gráfico real da Kraken

- **Não validado em navegador ao vivo:** o encaixe do `content_scripts`
  (`https://pro.kraken.com/*` e `https://www.tradingview.com/chart/*`),
  o arraste do painel e a posição padrão sobre o gráfico. A posição
  padrão foi ajustada a partir de uma verificação visual da página
  (sem login): o canto superior direito é ocupado por Sign in/Sign up,
  Advanced e Order form, então o painel nasce à esquerda, sobre o
  gráfico. URLs confirmadas nessa verificação:
  `https://pro.kraken.com/app/trade/btc-usd`, `/eth-usd`, `/sol-usd`.
  Se o painel não aparecer, abra o gráfico, recarregue a página e
  confira em `chrome://extensions` se a extensão está ativa naquela aba.
- **Não validado com dados reais de mercado:** os testes usam velas
  sintéticas. Antes de confiar em qualquer sinal, observe o painel por
  alguns dias em simulação e confira o log de operações/decisões no popup.
- **Latência:** a análise roda a cada 1 minuto; se a entrada do próximo
  minuto estiver a menos de 8 s, o sinal é recusado e registrado como
  decisão (regra de latência do M1).

## Arquivos

- `manifest.json` — Manifest V3, permissões mínimas, ícones PNG.
- `icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png` — ícone
  da extensão ("V" branco com linha de gráfico verde, fundo escuro).
- `src/background.js` — service worker: alarme de 1 min, busca OHLC,
  análise V5, ingestão/liquidação no simulador, persistência.
- `src/content.js` / `src/content.css` — painel em sobreposição ao gráfico
  (arrastável pelo cabeçalho, posição persistida).
- `src/asset-detect.mjs` — detecção de ativo por URL/título (par, nome,
  código), com fallback que não força BTC silenciosamente.
- `src/v5.mjs` — EMA/RSI/ATR/volume, portas e score do V5.
- `src/kraken.mjs` — cliente da API pública de OHLC da Kraken.
- `src/config.mjs` — escopo congelado e parâmetros do V5.
- `src/paper-trader.mjs` / `src/validation.mjs` / `src/report.mjs` —
  simulador, validação e relatório (reutilizados do protótipo).
- `popup.html` / `popup.js` / `popup.css` — popup da extensão.
- `tests/` — testes automatizados (`npm test`).
