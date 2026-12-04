import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

test('painel: posição padrão é sobre o gráfico, à esquerda — não no canto superior direito', () => {
  const css = read('src/content.css');
  // top-right ocupado no Kraken Pro (Sign in/Sign up, Advanced, Order form)
  assert.match(css, /left:\s*16px/);
  assert.ok(!/right:\s*12px/.test(css), 'CSS não deve fixar o painel em right: 12px');
  assert.ok(css.includes('canto superior direito'), 'CSS deve documentar por que o canto superior direito não serve');
});

test('painel: arrastar pelo cabeçalho com posição persistida', () => {
  const js = read('src/content.js');
  assert.ok(js.includes('mousedown'), 'content.js deve iniciar o arraste com mousedown');
  assert.ok(js.includes('mousemove'), 'content.js deve acompanhar o mouse');
  assert.ok(js.includes('mouseup'), 'content.js deve encerrar o arraste com mouseup');
  assert.ok(js.includes('vinsett-panel-pos-v1'), 'posição deve ser persistida em chrome.storage.local');
  assert.ok(js.includes('vinsett-dragging'), 'deve marcar o painel durante o arraste');
  // fechar e trocar de ativo continuam existindo
  assert.ok(js.includes('vinsett-close'), 'botão fechar deve existir');
  assert.ok(js.includes('data-asset'), 'abas de ativo devem existir');
});

test('painel: detecção sem ativo não força BTC silenciosamente', () => {
  const js = read('src/content.js');
  assert.ok(js.includes('Ativo não detectado'), 'deve avisar quando o ativo não for detectado');
  assert.ok(js.includes('vinsett-panel-asset-v1'), 'seleção do usuário deve ser persistida');
  // content.js espelha src/asset-detect.mjs
  const detect = read('src/asset-detect.mjs');
  assert.ok(detect.includes('detectAssetFromText'));
  assert.ok(js.includes('SOLID') || detect.includes('SOLID'), 'falso positivo SOL/SOLID deve ser tratado');
});

test('manifest: ícones PNG referenciados existem e têm o tamanho certo', async () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  for (const size of [16, 32, 48, 128]) {
    const rel = manifest.icons[String(size)];
    assert.ok(rel, `manifest deve declarar ícone ${size}`);
    assert.ok(existsSync(path.join(root, rel)), `ícone ${rel} deve existir`);
    const buf = readFileSync(path.join(root, rel));
    // assinatura PNG
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(buf.readUInt32BE(16), size, `largura do ícone ${size}`);
    assert.equal(buf.readUInt32BE(20), size, `altura do ícone ${size}`);
  }
});
