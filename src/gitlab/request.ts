const maxTextBytes = 1024 * 1024;

export class ReadError extends Error {
  constructor(message: string, readonly status?: number,
    readonly kind?: 'redirect' | 'response' | 'network') { super(message); }
}

export function diagnose(path: string, error: ReadError): ReadError {
  console.warn('[GitLab Immersive Review]', new URL(path, location.origin).pathname,
    error.status ?? error.kind, error.message);
  return error;
}

export async function get(path: string, signal: AbortSignal): Promise<Response> {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin || url.username || url.password) throw new ReadError('GitLab 请求必须同源');
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', credentials: 'same-origin', redirect: 'manual', signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw diagnose(path, new ReadError('GitLab 请求失败，请检查网络后重试', undefined, 'network'));
  }
  if (response.type === 'opaqueredirect' || response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw diagnose(path, new ReadError('GitLab 返回重定向，请检查登录状态或使用原生查看入口',
      response.status || undefined, 'redirect'));
  }
  const errors: Record<number, string> = {
    401: 'GitLab 登录已失效或此接口需要登录',
    403: '当前 GitLab 账号无权读取此资源',
    404: 'GitLab 接口、版本或文件不存在，或当前账号无权读取',
    429: 'GitLab 限制了读取频率，请稍后重试',
  };
  if (!response.ok) {
    await response.body?.cancel();
    throw diagnose(path, new ReadError(errors[response.status] ?? 'GitLab 请求失败（HTTP ' + response.status + '）', response.status));
  }
  return response;
}

export async function json(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const response = await get(path, signal);
  if (!/\bjson\b/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw diagnose(path, new ReadError('GitLab 接口未返回 JSON，请检查登录状态或实例兼容性',
      response.status, 'response'));
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    throw diagnose(path, error instanceof SyntaxError
      ? new ReadError('GitLab 接口返回的 JSON 无法解析', response.status, 'response')
      : new ReadError('GitLab 接口响应读取中断，请检查网络后重试', response.status, 'network'));
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw diagnose(path, new ReadError('GitLab 接口返回的数据格式不兼容', response.status, 'response'));
  }
  return value as Record<string, unknown>;
}

export async function readText(path: string, signal: AbortSignal): Promise<string> {
  const response = await get(path, signal);
  const kind = (response.headers.get('content-type') ?? '').split(';')[0];
  if (/^(image|audio|video|font)\//i.test(kind) || kind === 'application/pdf'
      || kind === 'text/html' && !response.headers.get('content-disposition')) {
    await response.body?.cancel();
    throw diagnose(path, kind === 'text/html'
      ? new ReadError('GitLab 返回网页，请检查登录状态', response.status, 'response')
      : new ReadError('此文件格式不支持，请使用 GitLab 原生查看'));
  }
  if (Number(response.headers.get('content-length')) > maxTextBytes) {
    await response.body?.cancel();
    throw diagnose(path, new ReadError('文件超过 1 MiB，请使用 GitLab 原生查看'));
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text = '';
  let bytes = 0;
  const decode = (value?: Uint8Array, stream = false) => {
    try {
      return decoder.decode(value, { stream });
    } catch {
      throw new ReadError('此文件不是 UTF-8 文本，请使用 GitLab 原生查看');
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read().catch((error: unknown) => {
        if (signal.aborted) throw error;
        throw new ReadError('GitLab 文件下载中断，请检查网络后重试', undefined, 'network');
      });
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxTextBytes) throw new ReadError('文件超过 1 MiB，请使用 GitLab 原生查看');
      if (value.includes(0)) throw new ReadError('二进制文件请使用 GitLab 原生查看');
      text += decode(value, true);
    }
    return text + decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ReadError && !signal.aborted) diagnose(path, error);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
