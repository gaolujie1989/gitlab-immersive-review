export interface Route {
  key: string;
  iid: string;
  project: string;
  root: string;
  pathname: string;
  params: URLSearchParams;
}

export interface Revisions { base: string; head: string }

export function parseRoute(url: URL, projectPath: string): Route | null {
  const match = /^(.*)\/-\/merge_requests\/([1-9]\d*)\/diffs\/?$/.exec(url.pathname);
  if (!match || !projectPath) return null;
  try {
    const path = match[1].slice(1).split('/');
    const projectSegments = projectPath.split('/');
    if (path.slice(-projectSegments.length).map(decodeURIComponent).join('/') !== projectPath) return null;
    const root = path.slice(0, -projectSegments.length).join('/');
    const params = new URLSearchParams(url.search);
    const identity = new URLSearchParams(params);
    identity.delete('view');
    identity.sort();
    return { key: match[1] + '!' + match[2] + '?' + identity, iid: match[2],
      project: projectPath, root: root ? '/' + root : '', pathname: match[1], params };
  } catch {
    return null;
  }
}

export function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function parseData(value?: string): Record<string, unknown> {
  try { return record(JSON.parse(value ?? 'null')); }
  catch { return {}; }
}

export function revisions(base: unknown, head: unknown): Revisions | undefined {
  const sha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40,64}$/i.test(value)
    && (value.length === 40 || value.length === 64);
  if (sha(base) && sha(head)) return { base: base.toLowerCase(), head: head.toLowerCase() };
}

export function diffRefs(value: unknown): Revisions | undefined {
  const refs = record(value);
  return revisions(refs.base_sha, refs.head_sha);
}

export function rawPath(root: string, project: string, ref: string, filePath: string): string {
  const encodePath = (path: string) => path.split('/').map((part) => {
    if (!part || part === '.' || part === '..') throw new Error('无效的 GitLab 文件路径');
    return encodeURIComponent(part);
  }).join('/');
  return root + '/' + encodePath(project) + '/-/raw/' + ref + '/' + encodePath(filePath) + '?lfs=false';
}
