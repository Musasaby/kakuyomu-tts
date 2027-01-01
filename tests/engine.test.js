import { afterEach, describe, expect, it, vi } from 'vitest';
import { connect, playbackRate, sameEngine, savedVoice, synthesize, timeSpeeds } from '../src/engine.js';
import { DEFAULTS } from '../src/settings.js';

const OPENAI = { ...DEFAULTS, engineType: 'openai' };

afterEach(() => vi.unstubAllGlobals());

// パスごとの JSON を返す。無いパスは 404
function stubEngine(routes) {
  const fetch = vi.fn(async (url) => {
    const { pathname } = new URL(url);
    return pathname in routes
      ? new Response(JSON.stringify(routes[pathname]))
      : new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('connect', () => {
  const speakers = { '/speakers': [{ name: 'A', styles: [{ name: 'ノーマル', id: 3 }] }] };

  it('VOICEVOX: 声が未設定なら先頭の声', async () => {
    stubEngine(speakers);
    await expect(connect(DEFAULTS)).resolves.toEqual({ type: 'voicevox', engineUrl: DEFAULTS.engineUrl, voice: 3 });
  });

  it('VOICEVOX: 声の ID 0 も設定済みとして扱う', async () => {
    stubEngine(speakers);
    await expect(connect({ ...DEFAULTS, speaker: 0 })).resolves.toMatchObject({ voice: 0 });
  });

  it('OpenAI 互換: 未設定のモデルと声は一覧の先頭', async () => {
    stubEngine({ '/v1/models': { data: [{ id: 'm' }] }, '/v1/audio/voices': { voices: ['a', 'b'] } });
    await expect(connect(OPENAI)).resolves.toEqual({
      type: 'openai',
      engineUrl: DEFAULTS.openaiUrl,
      model: 'm',
      voice: 'a',
    });
  });

  it('OpenAI 互換: 保存したモデルが一覧にあれば、それを使う', async () => {
    stubEngine({ '/v1/models': { data: [{ id: 'm' }, { id: 'm2' }] } });
    await expect(connect({ ...OPENAI, openaiModel: 'm2', openaiVoice: 'a' })).resolves.toMatchObject({ model: 'm2' });
  });

  it('OpenAI 互換: 保存したモデルがエンジンから無くなっていたら、一覧の先頭を使う', async () => {
    stubEngine({ '/v1/models': { data: [{ id: 'm' }] } });
    await expect(connect({ ...OPENAI, openaiModel: 'gone', openaiVoice: 'a' })).resolves.toMatchObject({ model: 'm' });
  });

  it('OpenAI 互換: 一覧の API が無くても、設定してあれば使える', async () => {
    stubEngine({});
    await expect(connect({ ...OPENAI, openaiModel: 'm2', openaiVoice: 'c' })).resolves.toMatchObject({
      model: 'm2',
      voice: 'c',
    });
  });

  it('OpenAI 互換: 声が決まらなければ設定を促す', async () => {
    stubEngine({ '/v1/models': { data: [{ id: 'm' }] } });
    await expect(connect(OPENAI)).rejects.toThrow('設定画面でモデルと声を指定してください');
  });
});

describe('synthesize / playbackRate', () => {
  it('OpenAI 互換は等速で合成し、再生側で速くする', async () => {
    const fetch = stubEngine({ '/v1/audio/speech': 'audio' });
    const engine = { type: 'openai', engineUrl: DEFAULTS.openaiUrl, model: 'm', voice: 'a', speed: 1.5 };
    await synthesize(engine, '本文');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(playbackRate(engine)).toBe(1.5);
  });

  it('VOICEVOX は合成時に速くし、等速で再生する', async () => {
    const fetch = stubEngine({ '/audio_query': {}, '/synthesis': 'audio' });
    const engine = { type: 'voicevox', engineUrl: DEFAULTS.engineUrl, voice: 3, speed: 1.5 };
    await synthesize(engine, '本文');
    expect(JSON.parse(fetch.mock.calls[1][1].body).speedScale).toBe(1.5);
    expect(playbackRate(engine)).toBe(1);
  });
});

describe('savedVoice', () => {
  it('エンジンごとの声を返す', () => {
    const settings = { speaker: 3, openaiVoice: 'a' };
    expect(savedVoice('voicevox', settings)).toBe(3);
    expect(savedVoice('openai', settings)).toBe('a');
  });
});

describe('timeSpeeds', () => {
  it('OpenAI 互換は再生だけ、VOICEVOX 互換は合成の時間も速度に応じて変わる', () => {
    expect(timeSpeeds({ type: 'openai', speed: 2 })).toEqual({ synthesis: 1, playback: 2 });
    expect(timeSpeeds({ type: 'voicevox', speed: 2 })).toEqual({ synthesis: 2, playback: 2 });
  });
});

describe('sameEngine', () => {
  const base = { type: 'openai', engineUrl: 'http://127.0.0.1:8088', model: 'm', voice: 'v', speed: 1 };

  it.each([
    ['type', 'voicevox'],
    ['engineUrl', 'http://127.0.0.1:9000'],
    ['model', 'm2'],
    ['voice', 'v2'],
  ])('%s が変わったら false', (key, value) => {
    expect(sameEngine(base, { ...base, [key]: value })).toBe(false);
  });

  it('速度・辞書・段落の間だけが変わっても true', () => {
    expect(sameEngine(base, { ...base, speed: 2, dictionary: [['a', 'b']], paragraphPause: 2 })).toBe(true);
  });
});
