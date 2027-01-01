import { describe, expect, it, vi } from 'vitest';
import { Player } from '../src/player.js';
import { MAX_CHARS } from '../src/text.js';

// 再生を手動で終わらせられるフェイク
function createHarness({ failOn } = {}) {
  const log = [];
  let finishCurrent = null;
  const player = new Player({
    synthesize: vi.fn(async (text) => {
      log.push(`synth:${text}`);
      if (text === failOn) throw new Error('合成失敗');
      return `audio:${text}`;
    }),
    play: vi.fn(
      (audio) =>
        new Promise((resolve) => {
          log.push(`play:${audio}`);
          finishCurrent = () => {
            finishCurrent = null;
            resolve();
          };
        }),
    ),
    stopAudio: vi.fn(() => finishCurrent?.()),
    onWaiting: vi.fn(() => log.push('waiting')),
    onReading: vi.fn((index) => log.push(`reading:${index}`)),
    onEnded: vi.fn(() => log.push('ended')),
    onError: vi.fn((e) => log.push(`error:${e.message}`)),
    sleep: vi.fn(async (ms) => log.push(`pause:${ms}`)),
  });
  const finish = async () => {
    await vi.waitFor(() => expect(finishCurrent).not.toBeNull());
    finishCurrent();
  };
  return { player, log, finish };
}

const units = [
  { index: 0, text: 'a' },
  { index: 0, text: 'b' },
  { index: 2, text: 'c' },
];

describe('Player', () => {
  it('順に再生して最後に ended を 1 回出す', async () => {
    const { player, log, finish } = createHarness();
    const done = player.start(units);
    await finish();
    await finish();
    await finish();
    await done;
    expect(log.filter((l) => l.startsWith('reading') || l === 'ended')).toEqual([
      'reading:0',
      'reading:0',
      'reading:2',
      'ended',
    ]);
  });

  it('音声ができていないときだけ waiting を出す', async () => {
    const { player, log, finish } = createHarness();
    const done = player.start(units);
    await finish();
    await finish();
    await finish();
    await done;
    // 2 つ目以降は再生中に先読みが終わっているので出さない
    expect(log.filter((l) => l === 'waiting')).toHaveLength(1);
    expect(log.indexOf('waiting')).toBeLessThan(log.indexOf('reading:0'));
  });

  it('再生中に次の単位を先読みする', async () => {
    const { player, log, finish } = createHarness();
    player.start(units);
    await vi.waitFor(() => expect(log).toContain('play:audio:a'));
    // a の再生が終わる前に b の合成が始まっている
    await vi.waitFor(() => expect(log).toContain('synth:b'));
    expect(log).not.toContain('play:audio:b');
    await finish();
  });

  it('stop したら以後イベントを出さない', async () => {
    const { player, log } = createHarness();
    const done = player.start(units);
    await vi.waitFor(() => expect(log).toContain('play:audio:a'));
    player.stop();
    await done;
    expect(log).not.toContain('ended');
    expect(log).not.toContain('play:audio:b');
  });

  it('合成に失敗したら onError で止まり ended は出さない', async () => {
    const { player, log, finish } = createHarness({ failOn: 'b' });
    const done = player.start(units);
    await finish();
    await done;
    expect(log).toContain('error:合成失敗');
    expect(log).not.toContain('ended');
    expect(log).not.toContain('reading:2');
  });

  it('再生中に start し直すと前の再生は止まり、新しい方だけ進む', async () => {
    const { player, log, finish } = createHarness();
    const first = player.start(units);
    await vi.waitFor(() => expect(log).toContain('play:audio:a'));
    const second = player.start([{ index: 5, text: 'z' }]);
    await first;
    await finish();
    await second;
    expect(log.filter((l) => l === 'ended')).toHaveLength(1);
    expect(log).toContain('reading:5');
    expect(log).not.toContain('reading:2');
  });

  it('再生に失敗したら onError で止まり、次へ進まない', async () => {
    const onError = vi.fn();
    const onEnded = vi.fn();
    const onReading = vi.fn();
    const player = new Player({
      synthesize: async (text) => text,
      play: async () => {
        throw new Error('再生できない');
      },
      stopAudio: () => {},
      onReading,
      onEnded,
      onError,
    });
    await player.start(units);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: '再生できない' }));
    expect(onReading).toHaveBeenCalledTimes(1);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('段落が変わるところでだけ間を空ける（同じ段落の分割部分や最後の後には空けない）', async () => {
    const { player, log, finish } = createHarness();
    const done = player.start(units, { paragraphPauseMs: 700 });
    await finish();
    await finish();
    await finish();
    await done;
    expect(log.filter((l) => /^(play|pause)/.test(l))).toEqual([
      'play:audio:a',
      'play:audio:b',
      'pause:700',
      'play:audio:c',
    ]);
  });

  it('間の長さが 0 なら待たない', async () => {
    const { player, log, finish } = createHarness();
    const done = player.start(units, { paragraphPauseMs: 0 });
    await finish();
    await finish();
    await finish();
    await done;
    expect(log.some((l) => l.startsWith('pause'))).toBe(false);
  });

  it('間を空けている最中に止めたら次の段落へ進まない', async () => {
    let releasePause;
    const onReading = vi.fn();
    const player = new Player({
      synthesize: async (text) => text,
      play: async () => {},
      stopAudio: () => {},
      onReading,
      onEnded: vi.fn(),
      onError: vi.fn(),
      sleep: () => new Promise((resolve) => (releasePause = resolve)),
    });
    const done = player.start(units, { paragraphPauseMs: 700 });
    await vi.waitFor(() => expect(releasePause).toBeDefined());
    player.stop();
    releasePause();
    await done;
    expect(onReading.mock.calls.map(([i]) => i)).toEqual([0, 0]);
  });

  it('再生中に段落の間を変えると、次の段落の切れ目から新しい長さになる', async () => {
    const { player, log, finish } = createHarness();
    const done = player.start(units, { paragraphPauseMs: 700 });
    await finish();
    player.setParagraphPause(1500);
    await finish();
    await finish();
    await done;
    expect(log.filter((l) => l.startsWith('pause'))).toEqual(['pause:1500']);
  });

  it('refresh すると先読み済みの次の単位を作り直し、作り直した方を再生する', async () => {
    const results = { b: ['old-b', 'new-b'] };
    const played = [];
    let finishCurrent = null;
    const player = new Player({
      synthesize: async (text) => (results[text] ? results[text].shift() : text),
      play: (audio) =>
        new Promise((resolve) => {
          played.push(audio);
          finishCurrent = resolve;
        }),
      stopAudio: () => {},
      onReading: () => {},
      onEnded: () => {},
      onError: () => {},
      sleep: async () => {},
    });
    const done = player.start(units);
    await vi.waitFor(() => expect(played).toEqual(['a']));
    player.refresh();
    finishCurrent();
    await vi.waitFor(() => expect(played).toEqual(['a', 'new-b']));
    finishCurrent();
    await vi.waitFor(() => expect(played).toEqual(['a', 'new-b', 'c']));
    finishCurrent();
    await done;
  });

  // 合成を手動で終わらせられるフェイク。再生は finish で終わらせる
  function createManualSynthesis() {
    const started = [];
    const played = [];
    const jobs = new Map();
    let finishCurrent = null;
    let clock = 0;
    const onWaiting = vi.fn();
    const onError = vi.fn();
    const player = new Player({
      synthesize: (text) =>
        new Promise((resolve, reject) => {
          started.push(text);
          jobs.set(text, { resolve: () => resolve(text), reject });
        }),
      play: (audio) =>
        new Promise((resolve) => {
          played.push(audio);
          finishCurrent = resolve;
        }),
      stopAudio: () => finishCurrent?.(),
      onWaiting,
      onReading: () => {},
      onEnded: () => {},
      onError,
      now: () => clock,
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve));
    // ms: 終わるまでに進める時計
    const synthesized = async (text, ms = 0) => {
      clock += ms;
      jobs.get(text).resolve();
      await flush();
    };
    const failed = async (text) => {
      jobs.get(text).reject(new Error('合成失敗'));
      await flush();
    };
    // audioMs: play が返す音声の長さ
    const finish = async (ms = 0, audioMs) => {
      clock += ms;
      finishCurrent(audioMs);
      await flush();
    };
    return { player, started, played, onWaiting, onError, synthesized, failed, finish };
  }

  const long = (char) => char.repeat(MAX_CHARS);
  const toUnits = (texts) => texts.map((text, index) => ({ index, text }));

  it('次が短い文なら、その次の長い文まで再生中に先読みし、短い文の後で待たせない', async () => {
    const h = createManualSynthesis();
    h.player.start(toUnits([long('a'), 'b', long('c')]));
    await h.synthesized(long('a'));
    await h.synthesized('b');
    expect(h.played).toEqual([long('a')]);
    expect(h.started).toEqual([long('a'), 'b', long('c')]);
    await h.synthesized(long('c'));
    await h.finish();
    await h.finish();
    expect(h.played).toEqual([long('a'), 'b', long('c')]);
    expect(h.onWaiting).toHaveBeenCalledTimes(1); // 最初の 1 回だけ
  });

  it('合成は 1 つずつ行い、十分な長さを先読みしたら止める', async () => {
    const h = createManualSynthesis();
    const longs = [long('c'), long('d'), long('e')];
    h.player.start(toUnits(['a', 'b', ...longs, 'f']));
    await h.synthesized('a');
    expect(h.started).toEqual(['a', 'b']);
    for (const text of ['b', ...longs]) await h.synthesized(text);
    expect(h.started).toEqual(['a', 'b', ...longs]);
    for (let i = 0; i < 4; i++) await h.finish();
    expect(h.started).toContain('f'); // 読み進めて先読みが減ったら再開する
  });

  // 合成と再生を実際と同じように並行して進める。再生は 1 文字 150ms、合成は 1 回 baseMs + 1 文字 charMs
  async function simulate(texts, { baseMs = 0, charMs, firstMs = 0 }) {
    vi.useFakeTimers();
    try {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      let calls = 0;
      let synthesized = 0;
      let played = 0;
      let maxAhead = 0;
      const waits = []; // 待ちが出た単位の番号
      const player = new Player({
        synthesize: async (text) => {
          await wait(baseMs + charMs * text.length + (calls++ === 0 ? firstMs : 0));
          synthesized += text.length;
          return text;
        },
        play: async (text) => {
          await wait(150 * text.length);
          played += text.length;
          maxAhead = Math.max(maxAhead, synthesized - played);
        },
        stopAudio: () => {},
        onWaiting: () => waits.push(player.readCount ?? 0),
        onReading: () => (player.readCount = (player.readCount ?? 0) + 1),
        onEnded: () => {},
        onError: () => {},
      });
      const done = player.start(toUnits(texts));
      await vi.runAllTimersAsync();
      await done;
      return { waits, maxAhead };
    } finally {
      vi.useRealTimers();
    }
  }

  it('合成が遅いエンジンほど多く先読みする（最初の合成のモデルの読み込みには影響されない）', async () => {
    const texts = Array(30).fill(long('a'));
    const fast = await simulate(texts, { charMs: 5, firstMs: 300_000 });
    const slow = await simulate(texts, { charMs: 90, firstMs: 300_000 });
    expect(fast.maxAhead).toBeLessThan(slow.maxAhead);
    expect(slow.waits).toEqual([0]);
  });

  it('短いセリフが続いた後の長い文でも待たせない', async () => {
    // 短い文でも 1 回に 1.5 秒かかるエンジン
    const block = [long('a'), long('b'), long('c'), ...Array(16).fill('はい。'), long('d')];
    const { waits } = await simulate([...block, ...block, ...block], { baseMs: 1_500, charMs: 30 });
    expect(waits).toEqual([0]);
  });

  it('stop したら続きの先読みをしない', async () => {
    const h = createManualSynthesis();
    h.player.start(toUnits(['a', 'b', 'c']));
    await h.synthesized('a');
    h.player.stop();
    await h.synthesized('b');
    expect(h.started).toEqual(['a', 'b']);
  });

  it('先の文の合成に失敗しても、その手前までは読んでからエラーにする', async () => {
    const h = createManualSynthesis();
    h.player.start(toUnits(['a', 'b', 'c', 'd']));
    await h.synthesized('a');
    await h.synthesized('b');
    await h.failed('c');
    expect(h.onError).not.toHaveBeenCalled();
    await h.finish();
    expect(h.played).toEqual(['a', 'b']);
    await h.finish();
    expect(h.onError).toHaveBeenCalledTimes(1);
    expect(h.started).not.toContain('d');
  });

  // b の合成が、最初の failures 回だけ失敗する
  async function playWithFailures(failures, error) {
    const log = [];
    let left = failures;
    const player = new Player({
      synthesize: async (text) => {
        if (text === 'b' && left-- > 0) throw Object.assign(new Error('繋がらない'), error);
        return text;
      },
      play: async (audio) => log.push(audio),
      stopAudio: () => {},
      onReading: () => {},
      onEnded: () => log.push('ended'),
      onError: (e) => log.push(`error:${e.message}`),
      sleep: async (ms) => log.push(ms),
    });
    await player.start(toUnits(['a', 'b', 'c']));
    return log;
  }

  it('一時的に繋がらないだけなら、待ってから同じ文をやり直して続ける', async () => {
    expect(await playWithFailures(3, { temporary: true })).toEqual(['a', 0, 2_000, 4_000, 'b', 'c', 'ended']);
  });

  it('やり直しても繋がらなければエラーにする', async () => {
    expect(await playWithFailures(Infinity, { temporary: true })).toEqual(['a', 0, 2_000, 4_000, 8_000, 'error:繋がらない']);
  });

  it('一時的でない失敗はやり直さない', async () => {
    expect(await playWithFailures(1, {})).toEqual(['a', 'error:繋がらない']);
  });

  it('やり直しを待つ間に止めたら、合成し直さない', async () => {
    let release;
    const synthesize = vi.fn(async () => {
      throw Object.assign(new Error('繋がらない'), { temporary: true });
    });
    const onError = vi.fn();
    const player = new Player({
      synthesize,
      play: async () => {},
      stopAudio: () => {},
      onError,
      sleep: () => new Promise((resolve) => (release = resolve)),
    });
    const done = player.start(units);
    await vi.waitFor(() => expect(release).toBeDefined());
    player.stop();
    release();
    await done;
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('refresh すると、先読み済みの文をすべて作り直す', async () => {
    const h = createManualSynthesis();
    h.player.start(toUnits(['a', 'b', 'c', 'd']));
    await h.synthesized('a');
    await h.synthesized('b');
    h.player.refresh();
    await h.synthesized('c');
    expect(h.started).toEqual(['a', 'b', 'c']); // どうせ作り直すので、古い先読みは続けない
    await h.finish();
    await h.synthesized('b');
    await h.synthesized('c');
    expect(h.started).toEqual(['a', 'b', 'c', 'b', 'c', 'd']);
    expect(h.played).toEqual(['a', 'b']);
  });

  it('refresh の時点で合成中だった古い先読みは、作り直した後に続きを合成しない', async () => {
    const h = createManualSynthesis();
    h.player.start(toUnits(['a', 'b', 'c', 'd']));
    await h.synthesized('a');
    await h.synthesized('b');
    const finishOldC = () => h.synthesized('c');
    h.player.refresh();
    await h.finish(); // c の合成中に b から作り直す
    await finishOldC();
    expect(h.started).toEqual(['a', 'b', 'c', 'b']);
  });

  describe('計測', () => {
    const ms = (samples) => samples.map((sample) => sample.ms);

    it('作り直した直後の最初の合成と、捨てた合成は計測しない', async () => {
      const h = createManualSynthesis();
      h.player.start(toUnits(['a', 'b', 'c', 'd']));
      await h.synthesized('a', 1000); // 最初の合成
      await h.synthesized('b', 10);
      const finishOldC = () => h.synthesized('c', 2000);
      h.player.refresh();
      await h.finish();
      await finishOldC(); // 捨てた合成
      await h.synthesized('b', 3000); // 作り直した直後
      await h.synthesized('c', 20);
      expect(ms(h.player.meter.synthesis)).toEqual([10, 20]);
    });

    it('再生の途中で長く止まっても、音声の長さが分かればそちらを記録する', async () => {
      const h = createManualSynthesis();
      h.player.start(toUnits(['a', 'b']));
      await h.synthesized('a');
      await h.synthesized('b');
      await h.finish(600_000, 500);
      await h.finish(700, NaN); // 長さが分からなければ経過時間
      expect(ms(h.player.meter.playback)).toEqual([500, 700]);
    });

    it('止めた後に終わった合成は計測しない', async () => {
      const h = createManualSynthesis();
      h.player.start(toUnits(['a', 'b', 'c']));
      await h.synthesized('a');
      h.player.stop();
      await h.synthesized('b', 10);
      expect(h.player.meter.synthesis).toEqual([]);
    });

    it('remeasure すると、今の文を読み終えてから測り直す', async () => {
      const h = createManualSynthesis();
      h.player.start(toUnits(['a', 'b', 'c']));
      await h.synthesized('a');
      await h.synthesized('b', 10);
      await h.synthesized('c', 10);
      h.player.remeasure();
      await h.finish(500); // 変更前から読んでいた文
      expect(h.player.meter.synthesis).toEqual([]);
      expect(h.player.meter.playback).toEqual([]);
      await h.finish(700);
      expect(ms(h.player.meter.playback)).toEqual([700]);
    });

    it('速度を変えても計測を残し、等速に直した時間で記録する', async () => {
      const h = createManualSynthesis();
      h.player.setSpeeds({ synthesis: 2, playback: 2 });
      h.player.start(toUnits(['a', 'b', 'c', 'd']));
      await h.synthesized('a');
      await h.synthesized('b', 10);
      h.player.setSpeeds({ synthesis: 1, playback: 1 });
      h.player.refresh();
      await h.synthesized('c', 30); // 合成中に速度が変わった文は計測しない
      await h.finish(500); // 再生中に速度が変わった文も計測しない
      await h.synthesized('b');
      await h.synthesized('c', 40);
      await h.finish(700);
      expect(ms(h.player.meter.synthesis)).toEqual([20, 40]);
      expect(ms(h.player.meter.playback)).toEqual([740]); // b の再生中に c を合成した 40ms を含む
    });

    it('次の start には計測を引き継ぎ、remeasure していれば測り直す', async () => {
      const h = createManualSynthesis();
      const playOnce = async () => {
        h.player.start(toUnits(['a', 'b']));
        await h.synthesized('a');
        await h.synthesized('b', 10);
        await h.finish(500);
        await h.finish(500);
      };
      await playOnce();
      await playOnce();
      expect(h.player.meter.synthesis).toHaveLength(2);
      h.player.remeasure();
      await playOnce();
      expect(h.player.meter.synthesis).toHaveLength(1);
      expect(h.player.meter.playback).toHaveLength(2);
    });
  });

  it('単位が空ならすぐ ended', async () => {
    const { player, log } = createHarness();
    await player.start([]);
    expect(log).toEqual(['ended']);
  });
});
