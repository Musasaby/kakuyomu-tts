// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

let onMessage;
let sent;
let button;
let rowPlay;
let rowStop;
let pointed;
let scrollY;
let scrolledTo;

const marked = () => [...document.querySelectorAll('.kakuyomu-tts-start')].map((el) => el.id);
const reading = () => [...document.querySelectorAll('.kakuyomu-tts-reading')].map((el) => el.id);
const last = () => [...document.querySelectorAll('.kakuyomu-tts-last')].map((el) => el.id);
const receive = (msg) => onMessage(msg, {}, () => {});

function scrollTo(y) {
  scrollY = y;
  document.dispatchEvent(new Event('scroll'));
}

// 段落 index の真ん中にマウスを乗せる。null なら本文の外
function point(index, clientX = 200) {
  pointed = index === null ? null : document.getElementById(`p${index}`);
  const clientY = index === null ? 0 : index * 100 - scrollY + 50;
  document.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }));
}

// 高さ 100 の段落が 20 個並び、画面の高さは 500
beforeEach(async () => {
  vi.resetModules();
  vi.restoreAllMocks();
  scrollY = 0;
  sent = [];
  scrolledTo = [];
  pointed = null;
  document.elementFromPoint = () => pointed;
  document.head.innerHTML = '';
  document.body.innerHTML = `<div class="js-episode-body">${Array.from(
    { length: 20 },
    (_, i) => `<p id="p${i}">段落${i}</p>`,
  ).join('')}</div>`;
  document.querySelectorAll('p').forEach((el, i) => {
    el.getBoundingClientRect = () => ({ top: i * 100 - scrollY, bottom: (i + 1) * 100 - scrollY, left: 100 });
    el.scrollIntoView = () => scrolledTo.push(el.id);
  });
  document.querySelector('.js-episode-body').getBoundingClientRect = () => ({ left: 100, right: 600 });
  window.innerHeight = 500;
  vi.stubGlobal('requestAnimationFrame', (fn) => {
    fn(); // その場で呼ぶので、予約の番号は返さない
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'ext',
      sendMessage: async (msg) => {
        sent.push(msg);
        return {};
      },
      onMessage: { addListener: (fn) => (onMessage = fn) },
    },
  });
  const attachShadow = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (init) {
    const root = attachShadow.call(this, init);
    queueMicrotask(() => {
      button = root.querySelector('.play') ?? button;
      rowPlay = root.querySelector('.row-play') ?? rowPlay;
      rowStop = root.querySelector('.row-stop') ?? rowStop;
    });
    return root;
  });
  await import('../src/content.js');
  await vi.waitFor(() => expect(marked()).toEqual(['p0']));
});

describe('読み上げ中のスクロール', () => {
  it('読み上げ中の段落が画面の中心より下に来てから始める', () => {
    button.click();
    for (const index of [0, 1, 2]) receive({ type: 'reading', index });
    expect(scrolledTo).toEqual([]);
    receive({ type: 'reading', index: 3 });
    expect(scrolledTo).toEqual(['p3']);
  });
});

const startIndexes = () => sent.filter((m) => m.type === 'play').map((m) => m.startIndex);

describe('停止中', () => {
  it('マウスが本文の外なら、全体が見えている一番上の段落に印と ▶ が付く', () => {
    scrollTo(350);
    expect(marked()).toEqual(['p4']);
    expect(rowPlay.hidden).toBe(false);
    expect(rowStop.hidden).toBe(true);
    button.click();
    expect(startIndexes()).toEqual([4]);
  });

  it('印と ▶ がマウスに付いて動き、外れると上の段落に戻る', () => {
    point(3);
    expect(marked()).toEqual(['p3']);
    expect(rowPlay.style.top).toBe('334px');
    point(null);
    expect(marked()).toEqual(['p0']);
  });

  it('マウスを動かさずにスクロールしても、マウスの下の段落に付く', () => {
    point(3);
    scrollTo(200);
    expect(marked()).toEqual(['p5']);
  });

  it('段落の左の ▶ へマウスを動かす間も印は動かず、押すとその段落から読む', () => {
    point(3, 62);
    expect(marked()).toEqual(['p3']);
    rowPlay.click();
    expect(startIndexes()).toEqual([3]);
  });

  it.each(['■', 'error', 'stopped'])('%s で止まると停止位置がグレーで残り、右下の ▶ は青い段落から読む', (how) => {
    button.click();
    receive({ type: 'reading', index: 2 });
    if (how === '■') button.click();
    else receive({ type: how, message: '' });
    expect(reading()).toEqual([]);
    expect(last()).toEqual(['p2']);
    expect(marked()).toEqual(['p0']);
    scrollTo(1000);
    expect(last()).toEqual(['p2']);
    scrollTo(0);
    button.click();
    expect(startIndexes()).toEqual([0, 0]);
    expect(last()).toEqual([]);
  });

  it('停止位置にマウスを乗せると青になり、そこから再開できる', () => {
    button.click();
    receive({ type: 'reading', index: 2 });
    button.click();
    point(2);
    expect(marked()).toEqual(['p2']);
    expect(last()).toEqual([]);
    rowPlay.click();
    expect(startIndexes()).toEqual([0, 2]);
  });

  it('最後まで読み終えたら、停止位置は残らない', () => {
    button.click();
    receive({ type: 'reading', index: 19 });
    receive({ type: 'episodeEnd', autoAdvance: true });
    expect(last()).toEqual([]);
    expect(marked()).toEqual(['p0']);
  });

  it('■ の後に遅れて届いた知らせでは強調しない', () => {
    button.click();
    button.click();
    receive({ type: 'reading', index: 1 });
    expect(reading()).toEqual([]);
  });
});

describe('次の話があるときに読み終える', () => {
  beforeEach(() => {
    document.body.insertAdjacentHTML('beforeend', '<a id="contentMain-readNextEpisode" href="#next">次</a>');
    location.hash = '';
    button.click();
    receive({ type: 'reading', index: 19 });
  });

  it('自動で進む設定がオンなら、次の話へ移動する', async () => {
    receive({ type: 'episodeEnd', autoAdvance: true });
    await vi.waitFor(() => expect(location.hash).toBe('#next'));
    expect(sent.at(-1)).toEqual({ type: 'advance', url: location.href });
    expect(button.textContent).toBe('■');
  });

  it('オフなら移動せずに止まり、メッセージは出さない', async () => {
    receive({ type: 'episodeEnd', autoAdvance: false });
    await new Promise((resolve) => setTimeout(resolve));
    expect(location.hash).toBe('');
    expect(sent.at(-1)).toEqual({ type: 'stop' });
    expect(sent.some((m) => m.type === 'advance')).toBe(false);
    expect(button.textContent).toBe('▶');
    expect(button.getRootNode().querySelector('.msg').hidden).toBe(true);
    expect(reading()).toEqual([]);
    expect(last()).toEqual([]);
  });
});

describe('読み上げ中', () => {
  beforeEach(() => {
    button.click();
    receive({ type: 'reading', index: 1 });
  });

  it('マウスが本文の外なら、読んでいる段落の ■ だけが出る', () => {
    expect(marked()).toEqual([]);
    expect(rowPlay.hidden).toBe(true);
    expect(rowStop.hidden).toBe(false);
    rowStop.click();
    expect(sent.at(-1)).toEqual({ type: 'stop' });
    expect(last()).toEqual(['p1']);
  });

  it('別の段落にマウスを乗せて ▶ を押すと、そこへ飛ぶ', () => {
    point(4);
    expect(marked()).toEqual(['p4']);
    expect(reading()).toEqual(['p1']);
    rowPlay.click();
    expect(startIndexes()).toEqual([0, 4]);
    expect(reading()).toEqual([]);
    expect(rowPlay.hidden).toBe(true);
    receive({ type: 'reading', index: 4 });
    expect(reading()).toEqual(['p4']);
  });

  it('読んでいる段落にマウスを乗せても ▶ は出ない', () => {
    point(1);
    expect(marked()).toEqual([]);
    expect(rowPlay.hidden).toBe(true);
  });
});
