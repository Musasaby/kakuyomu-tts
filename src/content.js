import { createControls } from './controls.js';
import { createSender } from './messenger.js';
import {
  episodeEndAction,
  extractParagraphs,
  findEpisodeBody,
  findIndexAt,
  findNextEpisodeUrl,
  findStartIndex,
  findVisibleArea,
  findWork,
  needsScroll,
} from './episode.js';
import { createRowButtons, ROW_BUTTON_REACH } from './row-buttons.js';

const HIGHLIGHT_CLASS = 'kakuyomu-tts-reading';
const START_CLASS = 'kakuyomu-tts-start';
const LAST_CLASS = 'kakuyomu-tts-last';
const STYLE = `
  .${HIGHLIGHT_CLASS} { background-color: rgba(255, 214, 0, 0.3); }
  .${LAST_CLASS} { background-color: rgba(128, 128, 128, 0.16); }
  .${START_CLASS} { background-color: rgba(76, 159, 254, 0.18); box-shadow: -4px 0 0 #4c9ffe; }
`;
const RELOAD_NEEDED = '拡張機能が更新されました。このページを再読み込みしてから、もう一度お試しください';

let paragraphs = [];
let current = null;
let playing = false;
let lastIndex = null; // 読んでいる段落。止めた後は、前回の停止位置として残す
let targetIndex = null; // 青い印の段落。▶ を押すとここから読む
let pointer = null; // マウスの位置
let updateRequest = null;
let rowButtons = null;
const marks = new Map(); // クラス名 → いま付いている要素

const controls = createControls({
  onPlay: playTarget,
  onStop: stop,
  onSettings: () => send({ type: 'openSettings', work: findWork(document) }),
});

const send = createSender(
  () => globalThis.chrome?.runtime,
  () => {
    showStopped();
    controls.showMessage(RELOAD_NEEDED, { sticky: true });
  },
);

function setMark(className, index) {
  const el = paragraphs[index]?.el;
  const marked = marks.get(className);
  if (marked === el) return;
  marked?.classList.remove(className);
  el?.classList.add(className);
  marks.set(className, el);
}

// マウスが乗っている段落。左のボタンへ動かす途中も、段落の上とみなす
function pointedIndex(area) {
  const hit = pointer && document.elementFromPoint(pointer.x, pointer.y);
  if (!hit) return null;
  const body = findEpisodeBody(document);
  // ヘッダーやサイドバーなど、本文に重なっているものの上では反応しない
  if (hit !== rowButtons.host && !hit.contains(body) && !body.contains(hit)) return null;
  const { left, right } = body.getBoundingClientRect();
  if (pointer.x < left - ROW_BUTTON_REACH || pointer.x > right) return null;
  return findIndexAt(paragraphs, pointer.y, area);
}

// 印と段落の左のボタンを、いまのマウス・スクロール・再生の状態に合わせる
function updateMarks() {
  if (!rowButtons) return;
  const area = findVisibleArea(document);
  const pointed = pointedIndex(area);
  if (playing) targetIndex = pointed === lastIndex ? null : pointed;
  else targetIndex = pointed ?? findStartIndex(paragraphs, area);
  setMark(START_CLASS, targetIndex);
  setMark(LAST_CLASS, playing || lastIndex === targetIndex ? null : lastIndex);
  const rectOf = (index) => paragraphs[index]?.el.getBoundingClientRect() ?? null;
  rowButtons.update({ playRect: rectOf(targetIndex), stopRect: playing ? rectOf(lastIndex) : null, area });
}

// マウスの移動やスクロールでは何度も呼ばれるので、1 フレームに 1 回だけ合わせる
function requestUpdate() {
  updateRequest ??= requestAnimationFrame(() => {
    updateRequest = null;
    updateMarks();
  });
}

function movePointer(event) {
  pointer = { x: event.clientX, y: event.clientY };
  requestUpdate();
}

function playTarget() {
  updateMarks();
  if (targetIndex !== null) play(targetIndex);
}

function highlight(index) {
  lastIndex = index;
  current?.classList.remove(HIGHLIGHT_CLASS);
  current = paragraphs[index]?.el ?? null;
  if (!current) return;
  current.classList.add(HIGHLIGHT_CLASS);
  updateMarks();
  if (needsScroll(current, findVisibleArea(document))) {
    current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function clearHighlight() {
  current?.classList.remove(HIGHLIGHT_CLASS);
  current = null;
}

function showStopped() {
  playing = false;
  controls.setPlaying(false);
  clearHighlight();
  updateMarks();
}

function play(index) {
  // 送れなかったときに send が ▶ に戻すので、先に ■ にしておく
  playing = true;
  lastIndex = index;
  clearHighlight(); // 読み上げ中に別の段落へ飛んだとき
  updateMarks();
  controls.setPlaying(true);
  controls.startLoading();
  send({
    type: 'play',
    texts: paragraphs.map((p) => p.text),
    startIndex: index,
    workId: findWork(document)?.workId ?? null,
  });
}

function stop() {
  send({ type: 'stop' });
  showStopped();
}

async function finishEpisode(autoAdvance) {
  lastIndex = null; // 最後まで読み終えたので、止めた段落は無い
  const { url, message } = episodeEndAction(findNextEpisodeUrl(document), autoAdvance);
  if (!url) {
    stop();
    if (message) controls.showMessage(message);
    return;
  }
  if (!(await send({ type: 'advance', url }))) return;
  location.href = url;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {
    case 'getWork':
      // 設定画面が、いま開いている作品の辞書を表示するために問い合わせる
      sendResponse(findWork(document));
      break;
    case 'waiting':
      controls.startLoading();
      break;
    case 'reading':
      if (!playing) break; // ■ と行き違いに届いた知らせ
      controls.stopLoading();
      highlight(msg.index);
      break;
    case 'episodeEnd':
      finishEpisode(msg.autoAdvance);
      break;
    case 'notice':
      controls.showMessage(msg.message);
      break;
    case 'error':
      showStopped();
      controls.showMessage(msg.message, { sticky: true });
      break;
    case 'stopped':
      showStopped();
      break;
  }
});

async function init() {
  if (!findEpisodeBody(document)) {
    controls.hideButton();
    controls.showMessage('本文が見つかりません。カクヨムのページ構造が変わった可能性があります', {
      sticky: true,
    });
    // 自動遷移の途中ならここで止める（再生中の目印を残さない）
    const response = await send({ type: 'query' });
    if (response?.resume) send({ type: 'stop' });
    return;
  }
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  paragraphs = extractParagraphs(document);
  rowButtons = createRowButtons({ onPlay: playTarget, onStop: stop });

  const response = await send({ type: 'query' });
  if (response?.resume) play(0);
  else updateMarks();

  document.addEventListener('mousemove', movePointer, { passive: true });
  document.addEventListener('mouseover', movePointer, { passive: true }); // 広告などの iframe に入ったとき
  document.documentElement.addEventListener('mouseleave', () => {
    pointer = null;
    requestUpdate();
  });
  document.addEventListener('scroll', requestUpdate, { capture: true, passive: true });
  window.addEventListener('resize', requestUpdate);
  // 文字の大きさの変更などで、スクロールせずに段落の位置が変わったとき
  new ResizeObserver(requestUpdate).observe(findEpisodeBody(document));
}

init();
