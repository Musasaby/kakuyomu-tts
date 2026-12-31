// 地の文とセリフの読み分け。Irodori-TTS の演技指示のタグ（[...]）を本文に付ける

const NARRATION = '[calm, measured narration]';

// セリフの記号に合わせて調子を少し変える
function byMood(line) {
  if (/[…‥]/.test(line)) return '[quiet, hesitant]';
  if (/[！!]/.test(line)) return '[slightly emotional, conversational]';
  if (/[？?]/.test(line)) return '[gentle, curious]';
  return '[natural, conversational]';
}

const calm = () => '[calm, conversational]';

// 同梱の声（docs/voices）の読み分け方
const LINE_TAGS = new Map([
  ['male', byMood],
  ['female', calm],
]);

// 閉じかっこが無ければ末尾までをセリフとみなす（長いセリフは途中で区切られることがある）
const QUOTE = /「[^「」]*(?:」|$)|『[^『』]*(?:』|$)/gu;
// 文の途中の「」は、セリフではなく強調や名前とみなす（例: 彼は「勇者」と呼ばれた）
const LINE_START = /(?:^|[。！？!?…‥―」』）)\s])$/u;
const SPEAKABLE = /[\p{L}\p{N}]/u;

// タグを読み上げてしまうエンジンもあるので、Irodori-TTS で同梱の声を使うときだけ付ける
export function addDelivery(text, model, voice) {
  const lineTag = /irodori/i.test(model) && LINE_TAGS.get(voice);
  if (!lineTag) return text;

  let out = '';
  let from = 0;
  const addNarration = (to) => {
    const part = text.slice(from, to);
    out += SPEAKABLE.test(part) ? NARRATION + part : part;
  };
  for (const { 0: line, index } of text.matchAll(QUOTE)) {
    if (!LINE_START.test(text.slice(0, index))) continue;
    addNarration(index);
    out += lineTag(line) + line;
    from = index + line.length;
  }
  addNarration(text.length);
  return out;
}
