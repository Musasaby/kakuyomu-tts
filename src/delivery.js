// 地の文とセリフの読み分け。Irodori-TTS の演技指示のタグ（[...]）を本文に付ける

const NARRATION = '[calm, measured narration]';

// 同梱の声（docs/voices）ごとの、セリフの読み方
const LINE_TAGS = new Map([
  ['male', '[natural, conversational]'],
  ['female', '[calm, conversational]'],
]);

// 閉じかっこが無ければ末尾までをセリフとみなす（長いセリフは途中で区切られることがある）
const QUOTE = /「[^「」]*(?:」|$)|『[^『』]*(?:』|$)/gu;
// 文の途中の「」は、セリフではなく強調や名前とみなす（例: 彼は「勇者」と呼ばれた）
const LINE_START = /(?:^|[。！？!?…‥―」』）)\s])$/u;
// 全体が 1 つのセリフ
const WHOLE_LINE = /^(?:「([^「」]*)」|『([^『』]*)』)$/u;
const SPEAKABLE = /[\p{L}\p{N}]/u;

// タグを読み上げてしまうエンジンもあるので、Irodori-TTS で同梱の声を使うときだけ付ける
export function addDelivery(text, model, voice) {
  const lineTag = /irodori/i.test(model) && LINE_TAGS.get(voice);
  if (!lineTag) return text;

  // Irodori-TTS は全体を囲む「」を外して読むが、先頭にタグがあると外さない。「」が残ると短いセリフの
  // 長さが余分に見積もられ、余った時間に雑音が入るので、こちらで外す
  const whole = text.match(WHOLE_LINE);
  if (whole) return lineTag + (whole[1] ?? whole[2]);

  let out = '';
  let from = 0;
  const addNarration = (to) => {
    const part = text.slice(from, to);
    out += SPEAKABLE.test(part) ? NARRATION + part : part;
  };
  for (const { 0: line, index } of text.matchAll(QUOTE)) {
    if (!LINE_START.test(text.slice(0, index))) continue;
    addNarration(index);
    out += lineTag + line;
    from = index + line.length;
  }
  addNarration(text.length);
  return out;
}
