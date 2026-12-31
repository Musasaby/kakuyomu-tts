// OpenAI 互換の音声合成 API（POST /v1/audio/speech）のクライアント
import { request } from './http.js';

// 最初の合成でモデルを読み込むエンジンがあるので長めに待つ
const SYNTHESIS_TIMEOUT_MS = 300_000;

// 一覧の API が無いエンジンもある。繋がらないときだけエラーにし、それ以外は「一覧なし」とする
async function getList(url) {
  try {
    return await (await request(url)).json();
  } catch (error) {
    if (error.unreachable) throw error;
    return null;
  }
}

const toIds = (items) =>
  Array.isArray(items) ? items.map((v) => (typeof v === 'string' ? v : (v?.id ?? v?.name))).filter(Boolean) : [];

export async function getModels(engineUrl) {
  return toIds((await getList(`${engineUrl}/v1/models`))?.data);
}

// 声の一覧は OpenAI の仕様に無く、エンジンごとに形が違う（{data: [...]} / {voices: [...]}）
export async function getVoices(engineUrl) {
  const body = await getList(`${engineUrl}/v1/audio/voices`);
  return toIds(body?.data ?? body?.voices);
}

// [...] や <...> を演技指示のタグとして解釈し、読まないエンジンがある（Irodori-TTS など）。
// 本文の「［ステータス］」などが読み飛ばされないよう置き換える
export function escapeTags(text) {
  return text.replace(/[[［]/g, '（').replace(/[\]］]/g, '）').replace(/[<＜>＞]/g, ' ');
}

// 速度は渡さない。エンジンによって効き方が違うので、等速で合成して再生するときに速くする
export async function synthesize(engineUrl, text, model, voice) {
  const res = await request(`${engineUrl}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, voice, input: escapeTags(text), response_format: 'wav' }),
    timeoutMs: SYNTHESIS_TIMEOUT_MS,
  });
  return res.blob();
}
