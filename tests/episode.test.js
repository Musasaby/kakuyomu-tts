import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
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
} from '../src/episode.js';

const HTML = readFileSync(new URL('./fixtures/episode.html', import.meta.url), 'utf8');
const URL_ = 'https://kakuyomu.jp/works/1/episodes/2';

function load(html = HTML) {
  return new JSDOM(html, { url: URL_ }).window.document;
}

describe('findEpisodeBody', () => {
  it('本文コンテナを返す', () => {
    expect(findEpisodeBody(load()).classList.contains('js-episode-body')).toBe(true);
  });
  it('本文が無いページでは null', () => {
    expect(findEpisodeBody(load('<p>no body</p>'))).toBeNull();
  });
});

describe('extractParagraphs', () => {
  it('空行と空白だけの段落を除き、ルビはふりがなで読む', () => {
    const texts = extractParagraphs(load()).map((p) => p.text);
    expect(texts).toEqual(['吾輩はテストである。', 'なまえはまだ無い。', '「どこで生まれたか」']);
  });

  const textOf = (inner) => extractParagraphs(load(`<div class="js-episode-body"><p>${inner}</p></div>`))[0].text;

  it('rb の無いルビもふりがなで読む', () => {
    expect(textOf('<ruby>本気<rt>マジ</rt></ruby>で言ってる')).toBe('マジで言ってる');
  });

  it('ふりがなが「・」などの記号だけ（傍点としての使い方）なら親文字を読む', () => {
    expect(textOf('<ruby><rb>絶対</rb><rp>（</rp><rt>・・</rt><rp>）</rp></ruby>に')).toBe('絶対に');
  });
  it('要素への参照を保持する', () => {
    const [first] = extractParagraphs(load());
    expect(first.el.id).toBe('p1');
  });
  it('本文が無ければ空配列', () => {
    expect(extractParagraphs(load('<p>x</p>'))).toEqual([]);
  });
});

describe('findVisibleArea', () => {
  const areaWithHeader = (bottom) => {
    const doc = load('<div id="worksEpisodesEpisodeHeader"></div>');
    doc.querySelector('div').getBoundingClientRect = () => ({ top: bottom - 50, bottom });
    return findVisibleArea(doc);
  };

  it('固定ヘッダーの下から画面の下端まで', () => {
    expect(areaWithHeader(50)).toEqual({ top: 50, bottom: 768 });
  });
  it('ヘッダーが画面の外にあるか、無ければ画面の上端から', () => {
    expect(areaWithHeader(-10).top).toBe(0);
    expect(findVisibleArea(load()).top).toBe(0);
  });
});

describe('findStartIndex', () => {
  const start = (boxes) =>
    findStartIndex(
      boxes.map(([top, bottom]) => ({ el: { getBoundingClientRect: () => ({ top, bottom }) } })),
      { top: 50, bottom: 800 },
    );

  it('上が見切れた段落は飛ばし、全体が見えている一番上の段落', () => {
    expect(start([[-100, 0], [0, 100], [100, 200], [200, 300]])).toBe(2);
  });
  it('表示範囲の端にちょうど収まる段落は、全体が見えているとみなす', () => {
    expect(start([[0, 50], [50, 800], [800, 900]])).toBe(1);
  });
  it('全体が見えている段落が無ければ、一部が見えている一番上の段落', () => {
    expect(start([[-100, 50], [50, 900], [900, 1000]])).toBe(1);
    expect(start([[-100, 700], [700, 900]])).toBe(0);
  });
  it('全段落が画面より上なら最後の段落', () => {
    expect(start([[-300, -200], [-200, -100]])).toBe(1);
  });
  it('全段落が画面より下なら最初の段落', () => {
    expect(start([[900, 1000], [1000, 1100]])).toBe(0);
  });
  it('段落が無ければ 0', () => {
    expect(start([])).toBe(0);
  });
});

describe('findIndexAt', () => {
  const at = (y, boxes = [[-100, 40], [100, 200], [260, 300]]) =>
    findIndexAt(
      boxes.map(([top, bottom]) => ({ el: { getBoundingClientRect: () => ({ top, bottom }) } })),
      y,
      { top: 50, bottom: 800 },
    );

  it('その高さにある段落', () => {
    expect(at(150)).toBe(1);
    expect(at(260)).toBe(2);
  });
  it('段落の間では近い方の段落', () => {
    expect(at(220)).toBe(1);
    expect(at(240)).toBe(2);
  });
  it('ヘッダーに隠れた段落は選ばない', () => {
    expect(at(55)).toBe(1);
  });
  it('本文の上下に外れていれば null', () => {
    expect(at(310)).toBe(2);
    expect(at(330)).toBeNull();
    expect(at(60, [[100, 200]])).toBeNull();
  });
  it('段落が無ければ null', () => {
    expect(at(100, [])).toBeNull();
  });
});

describe('needsScroll', () => {
  const needs = (top, bottom) =>
    needsScroll({ getBoundingClientRect: () => ({ top, bottom }) }, { top: 50, bottom: 800 });

  it('段落が画面の中心か、それより上にある間はスクロールしない', () => {
    expect(needs(50, 100)).toBe(false);
    expect(needs(350, 450)).toBe(false);
  });
  it('段落が画面の中心より下に来たらスクロールする', () => {
    expect(needs(352, 452)).toBe(true);
    expect(needs(900, 1000)).toBe(true);
  });
  it('段落が上に見切れていたらスクロールする', () => {
    expect(needs(40, 90)).toBe(true);
    expect(needs(-200, -100)).toBe(true);
  });
});

describe('findNextEpisodeUrl', () => {
  it('次話リンクを絶対 URL で返す', () => {
    expect(findNextEpisodeUrl(load())).toBe('https://kakuyomu.jp/works/1/episodes/3');
  });
  it('最新話（リンク無し）では null', () => {
    const doc = load();
    doc.getElementById('contentMain-readNextEpisode').remove();
    expect(findNextEpisodeUrl(doc)).toBeNull();
  });
});

describe('episodeEndAction', () => {
  const next = 'https://kakuyomu.jp/works/1/episodes/3';

  it('自動で進む設定がオンなら、次の話へ進む', () => {
    expect(episodeEndAction(next, true)).toEqual({ url: next });
  });
  it('オフなら、何も知らせずに止まる', () => {
    expect(episodeEndAction(next, false)).toEqual({});
  });
  it.each([true, false])('次の話が無ければ、設定が %s でも最新話まで読み終えたことを知らせる', (autoAdvance) => {
    expect(episodeEndAction(null, autoAdvance)).toEqual({ message: '最新話まで読み終えました' });
  });
});

describe('findWork', () => {
  it('URL から作品 ID を、作品ページへのリンクから作品名を取る', () => {
    const doc = load(`<div id="worksEpisodesEpisodeHeader-closeButton"><a href="/works/1">閉じる</a></div>
      <h1><a href="/works/1">テスト作品</a></h1><div class="js-episode-body"></div>`);
    expect(findWork(doc)).toEqual({ workId: '1', title: 'テスト作品' });
  });

  it('作品名が見つからなければ title は null', () => {
    expect(findWork(load())).toEqual({ workId: '1', title: null });
  });

  it('エピソードページ以外では null', () => {
    const doc = new JSDOM('<p></p>', { url: 'https://kakuyomu.jp/works/1' }).window.document;
    expect(findWork(doc)).toBeNull();
  });
});
