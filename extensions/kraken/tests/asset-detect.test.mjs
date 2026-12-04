import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAssetFromText } from '../src/asset-detect.mjs';

test('detecção: URL da Kraken Pro /app/trade/btc-usd detecta BTC', () => {
  const r = detectAssetFromText('https://pro.kraken.com/app/trade/btc-usd Kraken Pro');
  assert.equal(r.asset, 'BTC');
  assert.equal(r.detected, true);
  assert.equal(r.source, 'pair');
});

test('detecção: URLs /eth-usd e /sol-usd detectam ETH e SOL', () => {
  assert.equal(detectAssetFromText('https://pro.kraken.com/app/trade/eth-usd').asset, 'ETH');
  assert.equal(detectAssetFromText('https://pro.kraken.com/app/trade/sol-usd').asset, 'SOL');
});

test('detecção: XBT na URL detecta BTC (código da Kraken)', () => {
  const r = detectAssetFromText('https://pro.kraken.com/app/trade/xbtusd');
  assert.equal(r.asset, 'BTC');
  assert.equal(r.detected, true);
});

test('detecção: nome completo BITCOIN/ETHEREUM/SOLANA', () => {
  assert.equal(detectAssetFromText('Bitcoin price chart').asset, 'BTC');
  assert.equal(detectAssetFromText('Ethereum (ETH)').asset, 'ETH');
  assert.equal(detectAssetFromText('Solana SOL').asset, 'SOL');
});

test('detecção: título com BTC/ETH/SOL isolado', () => {
  assert.equal(detectAssetFromText('BTC/USD — TradingView').asset, 'BTC');
  assert.equal(detectAssetFromText('SOL USD Kraken Pro').asset, 'SOL');
});

test('detecção: sem ativo, mantém fallback e marca não detectado', () => {
  const r = detectAssetFromText('https://pro.kraken.com/app/trade', 'ETH');
  assert.equal(r.asset, 'ETH');
  assert.equal(r.detected, false);
  assert.equal(r.source, null);
});

test('detecção: não dá falso positivo com SOL dentro de SOLID nem ETH dentro de METHOD', () => {
  assert.equal(detectAssetFromText('Solid method page').detected, false);
  assert.equal(detectAssetFromText('https://example.com/solidity').detected, false);
});
