// Detecção de ativo a partir de texto (URL + título da página).
// Função pura, testável. O content.js (script clássico, sem imports)
// espelha esta mesma lógica — se mudar aqui, mude lá também.
//
// Retorna { asset, detected, source }:
// - source 'pair': par explícito (BTCUSD, XBT/USD, ETH-USD, SOL/USDT...)
// - source 'name': nome completo (BITCOIN, ETHEREUM, SOLANA)
// - source 'code': código isolado por fronteira de palavra (BTC, XBT, ETH, SOL)
// - detected false: nada encontrado; o chamador mantém a seleção do
//   usuário e NÃO força BTC silenciosamente — deve indicar isso no painel.

const ASSETS = ['BTC', 'ETH', 'SOL'];
const NAMES = { BTC: 'BITCOIN', ETH: 'ETHEREUM', SOL: 'SOLANA' };
const PAIR_SUFFIXES = ['USD', 'USDT', 'USDC', 'EUR', 'BRL'];

function pairPattern(code) {
  const alt = code === 'BTC' ? '(?:BTC|XBT)' : code;
  const suffix = PAIR_SUFFIXES.join('|');
  // BTCUSD, XBTUSD, BTC/USD, BTC-USD, BTC_USDT, BTC:USD ...
  return new RegExp(`\\b${alt}[-_/:]?(${suffix})\\b`);
}

function codePattern(code) {
  const alt = code === 'BTC' ? '(?:BTC|XBT)' : code;
  return new RegExp(`\\b${alt}\\b`);
}

export function detectAssetFromText(text, fallback = 'BTC') {
  const upper = String(text ?? '').toUpperCase();
  // 1. Par explícito — o sinal mais forte (ex.: .../trade/XBTUSD).
  for (const code of ASSETS) {
    if (pairPattern(code).test(upper)) return { asset: code, detected: true, source: 'pair' };
  }
  // 2. Nome completo.
  for (const code of ASSETS) {
    if (new RegExp(`\\b${NAMES[code]}\\b`).test(upper)) return { asset: code, detected: true, source: 'name' };
  }
  // 3. Código isolado por fronteira de palavra. Evita falsos positivos
  // como "SOL" dentro de "SOLID" ou "ETH" dentro de "METHOD".
  for (const code of ASSETS) {
    if (codePattern(code).test(upper)) return { asset: code, detected: true, source: 'code' };
  }
  return { asset: fallback, detected: false, source: null };
}

export { ASSETS };
