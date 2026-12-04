// Gerador de velas sintéticas para os testes (sem valor preditivo).
// `steps` é um padrão de variação fracionária por vela, repetido.
// Ex.: alta com pullbacks: [0.005 x4, -0.005 x3] dá RSI ~57,
// dentro da faixa 52–75 do V5; queda espelhada dá RSI ~43.
export function makeCandles({ start = 100, drift = 0.004, count = 120, intervalMs = 60000, startMs = 1796300000000, steps = null } = {}) {
  const candles = [];
  let close = start;
  for (let i = 0; i < count; i += 1) {
    const wobble = steps ? 0 : Math.sin(i * 1.7) * 0.0015;
    const step = steps ? steps[i % steps.length] : (i === 0 ? 0 : drift + wobble);
    const prev = close;
    close = prev * (1 + step);
    const open = prev;
    candles.push({
      openTime: startMs + i * intervalMs,
      closeTime: startMs + (i + 1) * intervalMs - 1,
      open, high: Math.max(open, close) * 1.001, low: Math.min(open, close) * 0.999,
      close, volume: 10 + (i % 5),
    });
  }
  return candles;
}

export const STEPS_UP = [0.005, 0.005, 0.005, 0.005, -0.005, -0.005, -0.005];
export const STEPS_DOWN = [-0.005, -0.005, -0.005, -0.005, 0.005, 0.005, 0.005];
export const STEPS_FLAT = [0.003, -0.003];
export const STEPS_WEAK = [0.001, 0.001, -0.001, 0.001, -0.001, 0.001, -0.001];
