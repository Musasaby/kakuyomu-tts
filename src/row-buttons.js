// 段落の左に出す ▶ と ■。ページと一緒にスクロールするよう、画面ではなくページに固定して置く
const SIZE = 32;
const GAP = 8;
// 段落の左端からボタンの左端までの幅。マウスがここにある間は、段落の上とみなす
export const ROW_BUTTON_REACH = GAP + SIZE;

// z-index はカクヨムのヘッダー（10000）より下にする
const STYLE = `
  :host { all: initial; position: absolute; top: 0; left: 0; z-index: 9999; }
  button {
    position: absolute; width: ${SIZE}px; height: ${SIZE}px; padding: 0; border: none; border-radius: 50%;
    cursor: pointer; color: #fff; font: 14px system-ui, sans-serif;
  }
  button:focus-visible { outline: 3px solid #4c9ffe; outline-offset: 2px; }
  .row-play { background: #2478dc; }
  .row-stop { background: #333; }
  [hidden] { display: none !important; }
`;

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

// 段落の左、上下の中央。左の余白が狭いときや段落が見切れているときは、見える範囲に収める
export function rowButtonPosition(rect, area) {
  return {
    left: Math.max(0, rect.left - GAP - SIZE),
    top: clamp((rect.top + rect.bottom - SIZE) / 2, area.top, area.bottom - SIZE),
  };
}

export function createRowButtons({ onPlay, onStop }) {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>${STYLE}</style>
    <button type="button" class="row-play" title="ここから読み上げ" aria-label="ここから読み上げ" hidden>▶</button>
    <button type="button" class="row-stop" title="読み上げ停止" aria-label="読み上げ停止" hidden>■</button>`;
  const play = root.querySelector('.row-play');
  const stop = root.querySelector('.row-stop');
  // ▶ を押すと同じ場所が ■ に変わるので、ダブルクリックの 2 回目は無視する
  const once = (handler) => (event) => {
    if (event.detail <= 1) handler();
  };
  play.addEventListener('click', once(onPlay));
  stop.addEventListener('click', once(onStop));
  document.body.append(host);

  function place(button, rect, area) {
    button.hidden = !rect || rect.bottom <= area.top || rect.top >= area.bottom;
    if (button.hidden) return;
    const origin = host.getBoundingClientRect();
    const { left, top } = rowButtonPosition(rect, area);
    button.style.left = `${left - origin.left}px`;
    button.style.top = `${top - origin.top}px`;
  }

  return {
    host,
    // それぞれのボタンを出す段落の位置。出さないときは null
    update({ playRect, stopRect, area }) {
      place(play, playRect, area);
      place(stop, stopRect, area);
    },
  };
}
