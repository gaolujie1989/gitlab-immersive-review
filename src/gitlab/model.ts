import { comparable, parseData, rawPath, record, revisions, type Revisions, type Route } from './context';
import { json, ReadError, readText } from './request';

export interface ChangedFile {
  id?: string;
  oldPath: string;
  newPath: string;
  status: 'A' | 'D' | 'R' | 'M';
  added?: number;
  removed?: number;
  special: boolean;
}

export interface Model {
  files: ChangedFile[];
  revisions?: Revisions;
  source?: string;
  sourceId?: string;
  targetId?: string;
  incomplete: boolean;
}

type Payload = Record<string, unknown>;
export const rapidRoot = '.rd-app[data-rapid-diffs]';
export const nativeFile = 'diff-file[data-file-data], .diff-file[id], [data-testid="diff-file"][id]';

function number(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return;
  if (typeof value === 'string' && !/^\d+$/.test(value)) return;
  const result = Number(value);
  if (Number.isSafeInteger(result) && result >= 0) return result;
}

const id = (value: unknown) => number(value)?.toString();
const path = (value: unknown) => typeof value === 'string' && value.length > 0 ? value : undefined;

export function changedFile(value: unknown): ChangedFile | undefined {
  const item = record(value);
  const oldPath = path(item.old_path);
  const newPath = path(item.new_path);
  if (!oldPath || !newPath) return;
  return {
    id: path(item.file_hash),
    oldPath,
    newPath,
    status: item.new_file === true ? 'A' : item.deleted_file === true ? 'D'
      : item.renamed_file === true || oldPath !== newPath ? 'R' : 'M',
    added: number(item.added_lines),
    removed: number(item.removed_lines),
    special: item.submodule === true || item.binary === true
      || item.a_mode === '160000' || item.b_mode === '160000',
  };
}

function filesFrom(values: unknown): ChangedFile[] {
  return Array.isArray(values) ? values.map(changedFile).filter((file) => file !== undefined) : [];
}

export function findNativeRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>(rapidRoot)
    ?? document.querySelector<HTMLElement>('#diffs .diffs.tab-pane, #diffs.tab-pane, #js-diffs-app, #diffs');
}

function classicFilePath(el: HTMLElement): string | undefined {
  return el.dataset.newPath ?? el.dataset.filePath ?? el.dataset.path ?? el.querySelector<HTMLElement>(
    '[data-file-path], [data-testid="diff-file-title"] [title], [data-testid="file-title"] [title]',
  )?.getAttribute('data-file-path') ?? el.querySelector<HTMLElement>(
    '[data-testid="diff-file-title"] [title], [data-testid="file-title"] [title]',
  )?.title;
}

export function nativeFiles(root: HTMLElement): ChangedFile[] {
  return Array.from(root.querySelectorAll<HTMLElement>(nativeFile)).flatMap((el) => {
    const data = parseData(el.dataset.fileData);
    const name = classicFilePath(el);
    const file = changedFile({ old_path: name, new_path: name, ...data, file_hash: el.id });
    return file ? [file] : [];
  });
}

function readyRapid(root: HTMLElement, route: Route): Payload {
  const app = parseData(root.dataset.appData);
  const mrPath = route.pathname + '/-/merge_requests/' + route.iid;
  const declared = path(app.mr_path);
  const endpoint = path(app.diff_files_endpoint);
  const url = endpoint ? new URL(endpoint, location.origin) : undefined;
  const requested = route.params.get('diff_id');
  if (declared && new URL(declared, location.origin).pathname !== mrPath) return {};
  if (!url || url.origin !== location.origin || url.pathname !== mrPath + '/diff_files_metadata'
      || requested && url.searchParams.get('diff_id') !== requested) return {};
  return app;
}

function hasContextCommits(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

function isRapidComparison(app: Payload): boolean {
  const versions = record(app.versions);
  const targets = versions.target_versions;
  return hasContextCommits(versions.context_commits) || Array.isArray(targets)
    && targets.some((item) => record(item).selected === true && record(item).is_base === false);
}

export function rapidRevisions(app: Payload): Revisions | undefined {
  const versions = record(app.versions);
  if (isRapidComparison(app) || !Array.isArray(versions.source_versions)) return;
  const selected = record(versions.source_versions.find((item) => record(item).selected === true));
  if (selected.is_merge_head === true) return;
  const endpoint = path(app.diff_files_endpoint);
  if (!endpoint || new URL(endpoint, 'https://gitlab.invalid').searchParams.get('diff_id') !== id(selected.id)) return;
  return revisions(selected.base_sha, selected.head_sha);
}

function classicEndpoint(root: HTMLElement, route: Route, kind: 'metadata' | 'batch'): URL {
  const mrPath = route.pathname + '/-/merge_requests/' + route.iid;
  const mount = root.closest<HTMLElement>('#js-diffs-app') ?? root.querySelector<HTMLElement>('#js-diffs-app');
  const metadataEndpoint = mount?.dataset.endpointMetadata ??
    document.querySelector<HTMLElement>('#js-vue-mr-discussions[data-endpoint-metadata]')?.dataset.endpointMetadata;
  const native = kind === 'batch' ? mount?.dataset.endpointBatch ?? metadataEndpoint : metadataEndpoint;
  const endpoint = new URL(mrPath + '/diffs_' + kind + '.json', location.origin);
  if (native) {
    const url = new URL(native, location.origin);
    if (url.origin === endpoint.origin && [mrPath + '/diffs_metadata.json', endpoint.pathname].includes(url.pathname)) {
      endpoint.search = url.search;
    }
  }
  for (const [key, value] of route.params) if (key !== 'view') endpoint.searchParams.set(key, value);
  if (kind === 'batch') {
    endpoint.searchParams.set('page', '0');
    endpoint.searchParams.set('per_page', '1');
  }
  return endpoint;
}

function consistentFileRefs(files: unknown[]): Revisions | undefined {
  let exact: Revisions | undefined;
  for (const entry of files) {
    const refs = record(record(entry).diff_refs);
    const candidate = revisions(refs.base_sha, refs.head_sha);
    if (!candidate) continue;
    if (exact && (candidate.base !== exact.base || candidate.head !== exact.head)) return;
    exact = candidate;
  }
  return exact;
}

async function optionalJson(endpoint: string, signal: AbortSignal): Promise<Payload> {
  try { return record(await json(endpoint, signal)); }
  catch (error) {
    if (signal.aborted || error instanceof ReadError && error.status === 429) throw error;
    return {};
  }
}

export async function loadModel(root: HTMLElement, route: Route, signal: AbortSignal): Promise<Model> {
  const isRapid = root.matches(rapidRoot);
  const app = isRapid ? readyRapid(root, route) : {};
  const api = route.root + '/api/v4/projects/';
  const mr = api + encodeURIComponent(route.project) + '/merge_requests/' + route.iid;
  const metadataUrl = classicEndpoint(root, route, 'metadata');
  const rapidMetadata = path(app.diff_files_endpoint);
  const [metadata, detail] = await Promise.all([
    optionalJson(rapidMetadata ?? metadataUrl.href, signal),
    optionalJson(mr, signal),
  ]);
  const stats = record(metadata.diffs_stats);
  const estimated = number(stats.real_size ?? metadata.real_size);
  let files = filesFrom(metadata.diff_files);
  let exact: Revisions | undefined;
  let versionData: Payload = {};
  const explicitVersion = route.params.get('diff_id');
  if (comparable(route.params) && comparable(metadataUrl.searchParams) &&
      !metadata.commit && !metadata.start_version && !hasContextCommits(metadata.context_commits)) {
    if (isRapid && Object.keys(app).length > 0 && !isRapidComparison(app)) {
      const rendered = Array.from(root.querySelectorAll<HTMLElement>('diff-file[data-file-data]'),
        (file) => parseData(file.dataset.fileData));
      exact = rendered.some((file) => file.diff_refs)
        ? consistentFileRefs(rendered) : rapidRevisions(app);
    } else if (!isRapid) {
      const batchUrl = classicEndpoint(root, route, 'batch');
      const batch = comparable(batchUrl.searchParams) && estimated !== 0
        ? await optionalJson(batchUrl.href, signal) : {};
      if (Array.isArray(batch.diff_files)) exact = consistentFileRefs(batch.diff_files);
      const metadataVersion = record(metadata.merge_request_diff);
      const possibleMergeHead = !explicitVersion
        && ['1', 'true'].includes(batchUrl.searchParams.get('diff_head') ?? '')
        && Boolean(metadataVersion.head_version_path || !metadataVersion.version_path);
      if (!exact && !possibleMergeHead && comparable(batchUrl.searchParams)) {
        const versionPath = path(metadataVersion.version_path) ?? path(metadataVersion.base_version_path);
        const displayed = versionPath ? new URL(versionPath, location.origin).searchParams.get('diff_id') : null;
        const version = explicitVersion ?? displayed;
        if (version && /^[1-9]\d*$/.test(version) && (!displayed || displayed === version)) {
          versionData = await optionalJson(mr + '/versions/' + version, signal);
          if (id(versionData.id) === version) exact = revisions(versionData.base_commit_sha, versionData.head_commit_sha);
        }
      }
    }
  }
  if (files.length === 0) files = filesFrom(versionData.diffs);
  const confirmedCount = estimated ?? number(versionData.real_size);
  const fromDom = files.length === 0 && confirmedCount !== 0;
  if (fromDom) files = nativeFiles(root);
  const versionState = path(versionData.state);
  const declaredSource = path(app.source_project_default_url);
  let source: string | undefined;
  if (declaredSource) {
    const url = new URL(declaredSource, location.origin);
    if (url.origin === location.origin && url.pathname.startsWith(route.root + '/')) {
      source = url.pathname.slice(route.root.length + 1).replace(/\.git$/, '').split('/').map(decodeURIComponent).join('/');
    }
  }
  return { files, revisions: exact, source, sourceId: id(detail.source_project_id),
    targetId: id(detail.target_project_id) ?? id(document.body.dataset.projectId),
    incomplete: fromDom || metadata.render_overflow_warning === true
      || metadata.overflow === true || (typeof stats.real_size === 'string' && stats.real_size.endsWith('+'))
      || (typeof metadata.real_size === 'string' && metadata.real_size.endsWith('+'))
      || (confirmedCount !== undefined && confirmedCount > files.length)
      || (versionState !== undefined && !['collected', 'without_files'].includes(versionState)) };
}

export function fileRequests(route: Route, model: Model, file: ChangedFile, side: 'before' | 'after'): string[] {
  const ref = model.revisions?.[side === 'before' ? 'base' : 'head'];
  if (!ref) return [];
  const filePath = side === 'before' ? file.oldPath : file.newPath;
  const api = (project: string) => route.root + '/api/v4/projects/' + project + '/repository/files/'
    + encodeURIComponent(filePath) + '/raw?ref=' + ref + '&lfs=false';
  const target = rawPath(route.root, route.project, ref, filePath);
  if (side === 'before') return [target, ...(model.targetId ? [api(model.targetId)] : [])];
  return [...new Set([
    ...(model.source ? [rawPath(route.root, model.source, ref, filePath)] : []),
    ...(model.sourceId && model.sourceId !== model.targetId ? [api(model.sourceId)] : []),
    target,
    ...(model.targetId ? [api(model.targetId)] : []),
  ])];
}

export async function readFile(urls: string[], signal: AbortSignal): Promise<string> {
  let lastError: unknown;
  for (const url of urls) {
    try {
      const text = await readText(url, signal);
      if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/.test(text)) {
        throw new ReadError('此文件由 Git LFS 管理，请使用 GitLab 原生查看');
      }
      return text;
    } catch (error) {
      if (signal.aborted || !(error instanceof ReadError)
        || ![401, 403, 404].includes(error.status ?? 0)) throw error;
      lastError ??= error;
    }
  }
  throw lastError ?? new ReadError('未能确认当前比较版本的提交 SHA');
}
