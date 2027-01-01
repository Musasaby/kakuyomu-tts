// 先読みしておく文字数を、合成と再生にかかった時間の実測から決める
import { MAX_CHARS } from './text.js';

// 上限。合成が再生に追いつかないエンジンでも、止めたときに無駄になる合成と、ためる音声の量を抑える
export const MAX_PREFETCH_CHARS = MAX_CHARS * 10;
// 見込みより合成が遅くなっても間に合うように、必要な量に掛ける余裕
const MARGIN = 2;
// 実測が無い間に仮定する、再生時間に対する合成時間の割合
const DEFAULT_LOAD = 0.5;
// 平均をとる直近の件数。エンジンの混み具合や速度の設定が変わったら、追従させる
const RECENT = 10;

const average = (samples) => {
  const total = (key) => samples.reduce((sum, sample) => sum + sample[key], 0);
  return total('ms') / total('chars');
};

function add(samples, sample) {
  samples.push(sample);
  if (samples.length > RECENT) samples.shift();
}

export class PrefetchMeter {
  constructor() {
    this.synthesis = [];
    this.playback = [];
  }

  recordSynthesis(chars, ms) {
    add(this.synthesis, { chars, ms });
  }

  recordPlayback(chars, ms) {
    add(this.playback, { chars, ms });
  }

  // 再生時間に対する合成時間の割合。1 以上なら合成が再生に追いつかない
  get load() {
    if (this.synthesis.length === 0 || this.playback.length === 0) return DEFAULT_LOAD;
    const synthesis = average(this.synthesis);
    return synthesis === 0 ? 0 : synthesis / average(this.playback);
  }

  // 合成中の 1 単位 + その合成が終わるまでに再生する分。
  // 割合が 1 に近いほど、一度減った先読みを取り戻すのに時間がかかるので多めにためる
  get chars() {
    const { load } = this;
    if (load >= 1) return MAX_PREFETCH_CHARS;
    return Math.min(MAX_PREFETCH_CHARS, Math.ceil(MAX_CHARS * (1 + (MARGIN * load) / (1 - load))));
  }
}
