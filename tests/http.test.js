import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from '../src/http.js';

afterEach(() => vi.unstubAllGlobals());

describe('request', () => {
  const failWith = (error) => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));

  it('通信が切れたら、一時的な失敗とみなす', async () => {
    failWith(new TypeError('Failed to fetch'));
    await expect(request('http://127.0.0.1')).rejects.toMatchObject({ unreachable: true, temporary: true });
  });

  it('時間切れと HTTP エラーは、一時的な失敗とみなさない', async () => {
    failWith(new DOMException('timed out', 'TimeoutError'));
    await expect(request('http://127.0.0.1')).rejects.toMatchObject({ unreachable: true, temporary: false });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    await expect(request('http://127.0.0.1')).rejects.toMatchObject({ unreachable: false, temporary: false });
  });
});
