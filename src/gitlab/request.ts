const maxTextBytes = 1024 * 1024;

export class ReadError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export async function get(path: string, signal: AbortSignal): Promise<Response> {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin || url.username || url.password) throw new ReadError('GitLab 请求必须同源');
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', credentials: 'same-origin', redirect: 'manual', signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ReadError('GitLab 请求失败，请检查网络后重试');
  }
  if (response.type === 'opaqueredirect' || response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new ReadError('GitLab 返回重定向，请检查登录状态或使用原生查看入口');
  }
  const errors: Record<number, string> = {
    401: 'GitLab 登录已失效或此接口需要登录',
    403: '当前 GitLab 账号无权读取此资源',
    404: '文件或版本不可用，或当前账号无权读取',
    429: 'GitLab 限制了读取频率，请稍后重试',
  };
  if (!response.ok) {
    await response.body?.cancel();
    throw new ReadError(errors[response.status] ?? 'GitLab 请求失败（HTTP ' + response.status + '）', response.status);
  }
  return response;
}

export async function json(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await get(path, signal);
  if (!/\bjson\b/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw new ReadError('GitLab 接口未返回 JSON，请检查登录状态');
  }
  return response.json();
}

export async function readText(path: string, signal: AbortSignal): Promise<string> {
  const response = await get(path, signal);
  const kind = (response.headers.get('content-type') ?? '').split(';')[0];
  if (/^(image|audio|video|font)\//i.test(kind) || kind === 'application/pdf'
      || kind === 'text/html' && !response.headers.get('content-disposition')) {
    await response.body?.cancel();
    throw new ReadError(kind === 'text/html' ? 'GitLab 返回网页，请检查登录状态' : '此文件请使用 GitLab 原生查看');
  }
  if (Number(response.headers.get('content-length')) > maxTextBytes) {
    await response.body?.cancel();
    throw new ReadError('文件超过 1 MiB，请使用 GitLab 原生查看');
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxTextBytes) throw new ReadError('文件超过 1 MiB，请使用 GitLab 原生查看');
      if (value.includes(0)) throw new ReadError('二进制文件请使用 GitLab 原生查看');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof TypeError && !signal.aborted) {
      throw new ReadError('此文件不是 UTF-8 文本，请使用 GitLab 原生查看');
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}
