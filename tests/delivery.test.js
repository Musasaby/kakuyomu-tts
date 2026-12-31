import { describe, expect, it } from 'vitest';
import { addDelivery } from '../src/delivery.js';

const N = '[calm, measured narration]';
const C = '[calm, conversational]';
const MODEL = 'irodori-tts';

describe('addDelivery', () => {
  it('同梱の声でなければ何も付けない', () => {
    expect(addDelivery('「やあ」と彼は言った。', MODEL, 'none')).toBe('「やあ」と彼は言った。');
  });

  it('Irodori-TTS でなければ、声の名前が同じでも何も付けない', () => {
    expect(addDelivery('「やあ」', 'tts-1', 'female')).toBe('「やあ」');
  });

  it('地の文とセリフに別の指示を付ける', () => {
    expect(addDelivery('夜になった。', MODEL, 'female')).toBe(`${N}夜になった。`);
    expect(addDelivery('「やあ」と彼は言った。「元気？」', MODEL, 'female')).toBe(
      `${C}「やあ」${N}と彼は言った。${C}「元気？」`,
    );
    expect(addDelivery('『聞こえるか』', MODEL, 'female')).toBe(`${C}『聞こえるか』`);
  });

  it('文の途中の「」は地の文のまま', () => {
    expect(addDelivery('彼は「勇者」と呼ばれた。', MODEL, 'female')).toBe(`${N}彼は「勇者」と呼ばれた。`);
  });

  it('入れ子の『』や、閉じていないセリフも一続きで扱う', () => {
    expect(addDelivery('「あの『剣』を取れ」', MODEL, 'female')).toBe(`${C}「あの『剣』を取れ」`);
    expect(addDelivery('「長い話だ。', MODEL, 'female')).toBe(`${C}「長い話だ。`);
  });

  it('文字を含まない残りには指示を付けない', () => {
    expect(addDelivery('「やあ」。', MODEL, 'female')).toBe(`${C}「やあ」。`);
  });

  it.each([
    ['「ああ」', '[natural, conversational]'],
    ['「行くぞ！」', '[slightly emotional, conversational]'],
    ['「本当？」', '[gentle, curious]'],
    ['「……怒ってる？」', '[quiet, hesitant]'],
  ])('男性の声は記号に合わせて調子を変える: %s', (line, tag) => {
    expect(addDelivery(line, MODEL, 'male')).toBe(tag + line);
  });
});
