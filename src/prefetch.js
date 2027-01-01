// 先読みしておく文字数を、合成と再生にかかった時間の実測から決める
import { MAX_CHARS } from './text.js';

// 上限。合成が再生に追いつかないエンジンでも、止めたときに無駄になる合成と、ためる音声の量を抑える
export const MAX_PREFETCH_CHARS = MAX_CHARS * 10;
// 見込みより合成が遅くなっても間に合うように、必要な量に掛ける余裕
const MARGIN = 2;
// 実測が無い間に仮定する、再生時間に対する合成時間の割合
const DEFAULT_LOAD = 0.5;
// 平均をとる直近の件数。エンジンの混み具合が変わったら、追従させる
const RECENT = 10;

const perChar = (samples, key) => {
  const total = (k) => samples.reduce((sum, sample) => sum + sample[k], 0);
  return total(key) / total('chars');
};

function add(samples, sample) {
  samples.push(sample);
  if (samples.length > RECENT) samples.shift();
}

// 時間は等速のときの長さで記録し、今の速度と段落の間は計算するときに当てはめる（変えても測り直さずに済む）
export class PrefetchMeter {
  constructor() {
    this.synthesis = [];
    this.playback = [];
  }

  recordSynthesis(chars, ms) {
    add(this.synthesis, { chars, ms });
  }

  // pauses: 直後に段落の間を空けるなら 1、空けないなら 0
  recordPlayback(chars, ms, pauses) {
    add(this.playback, { chars, ms, pauses });
  }

  // 読み進むのにかかる時間に対する、合成時間の割合。1 以上なら合成が追いつかない。
  // speeds は engine.js の timeSpeeds を参照
  load(speeds, pauseMs) {
    if (this.synthesis.length === 0 || this.playback.length === 0) return DEFAULT_LOAD;
    const synthesis = perChar(this.synthesis, 'ms') / speeds.synthesis;
    if (synthesis === 0) return 0;
    const playback = perChar(this.playback, 'ms') / speeds.playback;
    return synthesis / (playback + perChar(this.playback, 'pauses') * pauseMs);
  }

  // 先読みする文字数。合成中の 1 単位 + その合成が終わるまでに再生する分。
  // 割合が 1 に近いほど、一度減った先読みを取り戻すのに時間がかかるので多めにためる
  chars(speeds, pauseMs) {
    const load = this.load(speeds, pauseMs);
    if (load >= 1) return MAX_PREFETCH_CHARS;
    return Math.min(MAX_PREFETCH_CHARS, Math.ceil(MAX_CHARS * (1 + (MARGIN * load) / (1 - load))));
  }
}
