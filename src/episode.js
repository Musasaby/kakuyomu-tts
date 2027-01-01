// カクヨムのページ構造に依存するセレクタはここにだけ書く。
// カクヨム側の変更で動かなくなったら、まずここを直す。
export const SELECTORS = {
  body: '.js-episode-body',
  paragraph: 'p',
  blankClass: 'blank',
  nextEpisode: '#contentMain-readNextEpisode',
  // 画面の上端に固定され、本文に重なるヘッダー
  header: '#worksEpisodesEpisodeHeader',
  // 作品名は作品ページへのリンクの文字から取る。ヘッダーの「閉じる」ボタンも同じリンクなので除く
  closeButton: '#worksEpisodesEpisodeHeader-closeButton',
};

export function findEpisodeBody(doc) {
  return doc.querySelector(SELECTORS.body);
}

// 文字か数字を含むか。「・・・」だけのふりがな（傍点の代わり）は読みとして使わない
const SPEAKABLE = /[\p{L}\p{N}]/u;

// ルビはふりがなで読む。ふりがなが記号だけなら親文字を読む
function rubyText(ruby) {
  const reading = [...ruby.querySelectorAll('rt')].map((rt) => rt.textContent).join('');
  if (SPEAKABLE.test(reading)) return reading;
  const base = ruby.cloneNode(true);
  base.querySelectorAll('rt, rp').forEach((node) => node.remove());
  return base.textContent;
}

function paragraphText(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('ruby').forEach((ruby) => ruby.replaceWith(rubyText(ruby)));
  return clone.textContent.replace(/\s+/g, ' ').trim();
}

export function extractParagraphs(doc) {
  const body = findEpisodeBody(doc);
  if (!body) return [];
  return [...body.querySelectorAll(SELECTORS.paragraph)]
    .filter((el) => !el.classList.contains(SELECTORS.blankClass))
    .map((el) => ({ el, text: paragraphText(el) }))
    .filter((p) => p.text !== '');
}

// 画面のうち本文が見える範囲。固定ヘッダーに隠れる部分は除く
export function findVisibleArea(doc) {
  const header = doc.querySelector(SELECTORS.header)?.getBoundingClientRect();
  return { top: Math.max(0, header?.bottom ?? 0), bottom: doc.defaultView.innerHeight };
}

const isPartlyVisible = (rect, area) => rect.bottom > area.top && rect.top < area.bottom;

// 全体が見えている一番上の段落。画面に収まらない長い段落などで、全体が見えている段落が
// 無いときは、一部でも見えている一番上の段落
export function findStartIndex(paragraphs, area) {
  const rects = paragraphs.map((p) => p.el.getBoundingClientRect());
  const whole = rects.findIndex((r) => r.top >= area.top && r.bottom <= area.bottom);
  if (whole !== -1) return whole;
  const partly = rects.findIndex((r) => isPartlyVisible(r, area));
  if (partly !== -1) return partly;
  // 本文がまるごと画面の外にあるとき。下にあれば最初、上に過ぎていれば最後の段落
  const below = rects.findIndex((r) => r.top >= area.bottom);
  return below === -1 ? Math.max(0, rects.length - 1) : below;
}

// 本文の上下の端から、この距離まではみ出しても本文の上とみなす
const POINT_MARGIN = 16;

// 高さ y にある段落。段落の間（空行）なら近い方。本文の上下に外れていれば null
export function findIndexAt(paragraphs, y, area) {
  const rects = paragraphs.map((p) => p.el.getBoundingClientRect());
  if (rects.length === 0) return null;
  if (y < rects[0].top - POINT_MARGIN || y > rects.at(-1).bottom + POINT_MARGIN) return null;
  let nearest = null;
  let distance = Infinity;
  rects.forEach((rect, index) => {
    if (!isPartlyVisible(rect, area)) return;
    const d = Math.max(rect.top - y, y - rect.bottom, 0);
    if (d < distance) {
      nearest = index;
      distance = d;
    }
  });
  return nearest;
}

// 読み上げ中の段落を画面の中央へスクロールするか。中心より下に来るまでは動かさない。
// 手でスクロールして上に見切れているときは、見失わないよう中央へ戻す
export function needsScroll(el, area) {
  const { top, bottom } = el.getBoundingClientRect();
  return top < area.top || (top + bottom) / 2 > area.bottom / 2;
}

export function findNextEpisodeUrl(doc) {
  const href = doc.querySelector(SELECTORS.nextEpisode)?.getAttribute('href');
  return href ? new URL(href, doc.baseURI).href : null;
}

// 話を読み終えたときの動作。次の話へ進むなら url を返す。止まるときに知らせることがあれば message を返す
export function episodeEndAction(nextUrl, autoAdvance) {
  if (!nextUrl) return { message: '最新話まで読み終えました' };
  if (!autoAdvance) return {};
  return { url: nextUrl };
}

export function findWork(doc) {
  const match = new URL(doc.URL).pathname.match(/^\/works\/(\d+)\/episodes\//);
  if (!match) return null;
  const workId = match[1];
  const link = [...doc.querySelectorAll(`a[href$="/works/${workId}"]`)].find(
    (a) => !a.closest(SELECTORS.closeButton) && a.textContent.trim() !== '',
  );
  return { workId, title: link ? link.textContent.trim() : null };
}
