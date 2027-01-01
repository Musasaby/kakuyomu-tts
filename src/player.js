// 読み上げ単位を「合成 → 再生」の順に処理する。再生中に続きの単位を先に合成しておく。
// 合成・再生の手段は注入する（音声エンジン用と chrome.tts 用で共通に使う）。
import { PrefetchMeter } from './prefetch.js';

export const PLAYBACK_FAILED = '音声を再生できませんでした';

// 一時的に繋がらないとき（PC のスリープで合成中の通信が切れた場合など）に、合成をやり直すまでの待ち時間
const RETRY_DELAYS_MS = [0, 2_000, 4_000, 8_000];

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const defaultNow = () => performance.now();

export class Player {
  constructor({ synthesize, play, stopAudio, onWaiting, onReading, onEnded, onError, sleep = defaultSleep, now = defaultNow }) {
    Object.assign(this, { synthesize, play, stopAudio, onWaiting, onReading, onEnded, onError, sleep, now });
    this.session = 0;
    this.meter = new PrefetchMeter(); // 次の話でも実測を引き継ぐ
    this.meterStale = false;
    this.speeds = { synthesis: 1, playback: 1 };
  }

  // paragraphPauseMs: 段落が変わるところで空ける無音の長さ（同じ段落を分割した部分の間には空けない）
  async start(units, { paragraphPauseMs = 0 } = {}) {
    this.stop();
    this.paragraphPauseMs = paragraphPauseMs;
    this.prefetchStale = false;
    const session = this.session;
    const isCurrent = () => session === this.session;
    // 先読みは 1 つずつ順に合成する（同時に頼むと、次に読む文の合成まで遅くなる）
    const prefetchFrom = (start) => {
      const queue = { items: [], start, nextIndex: start, busy: false, discarded: false };
      fill(queue);
      return queue;
    };
    const fill = (queue) => {
      if (!isCurrent() || this.prefetchStale || queue.discarded || queue.busy || queue.nextIndex >= units.length) return;
      if (queue.items.reduce((sum, { chars }) => sum + chars, 0) >= this.meter.chars(this.speeds, this.paragraphPauseMs)) return;
      const unitIndex = queue.nextIndex++;
      const { text } = units[unitIndex];
      const startedAt = this.now();
      const item = { audio: this.synthesize(text), chars: text.length, speeds: this.speeds, settled: false };
      queue.items.push(item);
      queue.busy = true;
      item.audio.then(
        () => {
          item.settled = true;
          queue.busy = false;
          // 開始や作り直しの直後の合成はモデルや声の読み込みを含むことがあり、
          // 捨てた合成は新しい合成と重なって遅くなるので、実測に入れない
          const measurable = unitIndex !== queue.start && !queue.discarded && isCurrent();
          if (measurable && item.speeds === this.speeds) {
            this.meter.recordSynthesis(text.length, (this.now() - startedAt) * this.speeds.synthesis);
          }
          fill(queue);
        },
        () => {
          item.settled = true; // 失敗はこの文の番が来て await した時点で扱う。その先は合成しない
        },
      );
    };

    let queue = prefetchFrom(0);
    let retries = 0;
    for (let i = 0; i < units.length; i++) {
      if (this.meterStale) {
        this.meterStale = false;
        this.meter = new PrefetchMeter();
      }
      // 再生中に声や速度が変わったら、先読みしておいた音声は古いので作り直す
      if (this.prefetchStale) {
        this.prefetchStale = false;
        queue.discarded = true; // 合成中の文が終わっても、続きを合成させない
        queue = prefetchFrom(i);
      }
      const next = queue.items[0];
      if (!next.settled) this.onWaiting?.();
      let audio;
      try {
        audio = await next.audio;
      } catch (error) {
        if (!isCurrent()) return;
        if (!error.temporary || retries >= RETRY_DELAYS_MS.length) {
          this.onError(error);
          return;
        }
        this.onWaiting?.();
        await this.sleep(RETRY_DELAYS_MS[retries++]);
        if (!isCurrent()) return;
        this.prefetchStale = true; // 同じ文から作り直す
        i--;
        continue;
      }
      if (!isCurrent()) return;
      retries = 0;
      queue.items.shift();
      fill(queue);
      this.onReading(units[i].index);
      const playStartedAt = this.now();
      let audioMs;
      try {
        audioMs = await this.play(audio);
      } catch (error) {
        if (isCurrent()) this.onError(error);
        return;
      }
      if (!isCurrent()) return;
      // 経過時間には PC のスリープなどで止まっていた時間も入るので、音声の長さが分かるならそちらを使う
      const playedMs = Number.isFinite(audioMs) ? audioMs : this.now() - playStartedAt;
      const paragraphEnds = i + 1 < units.length && units[i + 1].index !== units[i].index;
      // 合成から再生までの間に速度が変わった文は、どの速度の時間か決められないので実測に入れない
      if (next.speeds === this.speeds) {
        this.meter.recordPlayback(next.chars, playedMs * this.speeds.playback, paragraphEnds ? 1 : 0);
      }
      if (paragraphEnds && this.paragraphPauseMs > 0) {
        await this.sleep(this.paragraphPauseMs);
        if (!isCurrent()) return;
      }
    }
    this.onEnded();
  }

  // 再生中の設定変更用。段落の間は次の切れ目から反映する
  setParagraphPause(ms) {
    this.paragraphPauseMs = ms;
  }

  // 声や速度が変わったときに呼ぶ。次の単位から新しい設定で合成し直す
  refresh() {
    this.prefetchStale = true;
  }

  // 速度の設定による合成と再生の速さ（engine.js の timeSpeeds）。先読みの量の計算に使う
  setSpeeds(speeds) {
    const { synthesis, playback } = this.speeds;
    if (speeds.synthesis !== synthesis || speeds.playback !== playback) this.speeds = speeds;
  }

  // エンジンや声など、速さを計算で求められない設定を変えたときに呼ぶ。次の単位から（停止中なら次の start から）測り直す
  remeasure() {
    this.meterStale = true;
  }

  stop() {
    this.session++;
    this.stopAudio();
  }
}
