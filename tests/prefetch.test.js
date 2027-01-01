import { describe, expect, it } from 'vitest';
import { MAX_PREFETCH_CHARS, PrefetchMeter } from '../src/prefetch.js';
import { MAX_CHARS } from '../src/text.js';

// 1 文字あたり、合成に synthesisMs、再生に 100ms かかるエンジン
function measure(synthesisMs, meter = new PrefetchMeter()) {
  for (let i = 0; i < 10; i++) {
    meter.recordSynthesis(50, 50 * synthesisMs);
    meter.recordPlayback(50, 50 * 100);
  }
  return meter.chars;
}

describe('PrefetchMeter', () => {
  it('実測が揃うまでは、合成が再生の半分の時間で済むと仮定する', () => {
    const meter = new PrefetchMeter();
    expect(meter.chars).toBe(MAX_CHARS * 3);
    meter.recordSynthesis(50, 1);
    expect(meter.chars).toBe(MAX_CHARS * 3);
  });

  it('合成が遅いほど多く先読みする', () => {
    const amounts = [0, 10, 30, 50, 80].map((ms) => measure(ms));
    expect(amounts[0]).toBe(MAX_CHARS);
    expect(amounts).toEqual([...new Set(amounts)].sort((a, b) => a - b));
  });

  it('合成が再生に追いつかないときは上限まで先読みする', () => {
    expect(measure(99)).toBe(MAX_PREFETCH_CHARS);
    expect(measure(100)).toBe(MAX_PREFETCH_CHARS);
    expect(measure(500)).toBe(MAX_PREFETCH_CHARS);
  });

  it('エンジンの速さが変わったら、直近の実測に合わせる', () => {
    const meter = new PrefetchMeter();
    measure(500, meter);
    expect(measure(10, meter)).toBe(measure(10));
  });
});
