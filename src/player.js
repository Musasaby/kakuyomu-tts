// 読み上げ単位を「合成 → 再生」の順に処理する。再生中に続きの単位を先に合成しておく。
// 合成・再生の手段は注入する（音声エンジン用と chrome.tts 用で共通に使う）。
import { MAX_CHARS } from './text.js';

export const PLAYBACK_FAILED = '音声を再生できませんでした';

// 先読みしておく文字数。次の 1 つだけだと、それが短い文のときに、その次の長い文の合成が間に合わない
const PREFETCH_CHARS = MAX_CHARS;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Player {
  constructor({ synthesize, play, stopAudio, onWaiting, onReading, onEnded, onError, sleep = defaultSleep }) {
    Object.assign(this, { synthesize, play, stopAudio, onWaiting, onReading, onEnded, onError, sleep });
    this.session = 0;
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
      const queue = { items: [], nextIndex: start, busy: false, discarded: false };
      fill(queue);
      return queue;
    };
    const fill = (queue) => {
      if (!isCurrent() || this.prefetchStale || queue.discarded || queue.busy || queue.nextIndex >= units.length) return;
      if (queue.items.reduce((sum, { chars }) => sum + chars, 0) >= PREFETCH_CHARS) return;
      const { text } = units[queue.nextIndex++];
      const item = { audio: this.synthesize(text), chars: text.length, settled: false };
      queue.items.push(item);
      queue.busy = true;
      item.audio.then(
        () => {
          item.settled = true;
          queue.busy = false;
          fill(queue);
        },
        () => {
          item.settled = true; // 失敗はこの文の番が来て await した時点で扱う。その先は合成しない
        },
      );
    };

    let queue = prefetchFrom(0);
    for (let i = 0; i < units.length; i++) {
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
        if (isCurrent()) this.onError(error);
        return;
      }
      if (!isCurrent()) return;
      queue.items.shift();
      fill(queue);
      this.onReading(units[i].index);
      try {
        await this.play(audio);
      } catch (error) {
        if (isCurrent()) this.onError(error);
        return;
      }
      if (!isCurrent()) return;
      const paragraphEnds = i + 1 < units.length && units[i + 1].index !== units[i].index;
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

  stop() {
    this.session++;
    this.stopAudio();
  }
}
