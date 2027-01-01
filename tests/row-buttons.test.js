// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rowButtonPosition } from '../src/row-buttons.js';

describe('rowButtonPosition', () => {
  const area = { top: 50, bottom: 800 };

  it('段落の左、上下の中央に置く', () => {
    expect(rowButtonPosition({ top: 100, bottom: 200, left: 195 }, area)).toEqual({ left: 155, top: 134 });
  });
  it('左の余白が狭ければ、画面の左端に収める', () => {
    expect(rowButtonPosition({ top: 100, bottom: 200, left: 37.5 }, area).left).toBe(0);
  });
  it('段落が見切れていても、ヘッダーの下と画面の下端の間に収める', () => {
    expect(rowButtonPosition({ top: -100, bottom: 60, left: 195 }, area).top).toBe(50);
    expect(rowButtonPosition({ top: 790, bottom: 900, left: 195 }, area).top).toBe(768);
  });
});
