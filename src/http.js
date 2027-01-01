// 手元の音声エンジンへの通信（エンジンの種類によらず共通）
export const ENGINE_UNREACHABLE =
  '音声エンジンに接続できません。起動しているか、設定の URL を確認してください';

export class EngineError extends Error {
  // temporary: 少し待ってやり直せば成功するかもしれない
  constructor(message, { unreachable, temporary = false }) {
    super(message);
    this.unreachable = unreachable;
    this.temporary = temporary;
  }
}

export async function request(url, { timeoutMs = 30_000, ...init } = {}) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    // 時間切れは、もう十分に待っているのでやり直さない
    throw new EngineError(ENGINE_UNREACHABLE, { unreachable: true, temporary: error?.name !== 'TimeoutError' });
  }
  if (!res.ok) {
    throw new EngineError(`音声エンジンがエラーを返しました（HTTP ${res.status}）`, { unreachable: false });
  }
  return res;
}
