import { diffRefs, parseData, rawPath, record, revisions, type Revisions, type Route } from './context';
import { diagnose, json, ReadError, readText } from './request';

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
  revisionError?: string;
  fileListError?: string;
  headInTarget?: boolean;
  source?: string;
  sourceId?: string;
  targetId?: string;
  incomplete: boolean;
}

type Payload = Record<string, unknown>;
type JsonResult = { data: Payload; error?: ReadError };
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

const comparisonKeys = ['diff_id', 'start_sha', 'commit_id', 'commit_sha', 'only_context_commits'];

function nativeUrl(value: unknown, pathname: string): URL | undefined {
  const address = path(value);
  if (!address) return;
  try {
    const url = new URL(address, location.origin);
    if (url.origin === location.origin && url.pathname === pathname && !url.username && !url.password) return url;
  } catch {
    // Older GitLab versions may omit or return an invalid native endpoint.
  }
}

function selectedVersion(value: unknown): Payload {
  return Array.isArray(value) ? record(value.find((item) => record(item).selected === true)) : {};
}

function classicEndpoint(root: HTMLElement, route: Route, kind: 'metadata' | 'batch'): URL {
  const mrPath = route.pathname + '/-/merge_requests/' + route.iid;
  const mount = root.closest<HTMLElement>('#js-diffs-app') ?? root.querySelector<HTMLElement>('#js-diffs-app');
  const metadataEndpoint = mount?.dataset.endpointMetadata ??
    document.querySelector<HTMLElement>('#js-vue-mr-discussions[data-endpoint-metadata]')?.dataset.endpointMetadata;
  const native = kind === 'batch' ? mount?.dataset.endpointBatch ?? metadataEndpoint : metadataEndpoint;
  const endpoint = new URL(mrPath + '/diffs_' + kind + '.json', location.origin);
  const url = nativeUrl(native, endpoint.pathname) ?? nativeUrl(native, mrPath + '/diffs_metadata.json');
  if (url) endpoint.search = url.search;
  for (const [key, value] of route.params) if (key !== 'view') endpoint.searchParams.set(key, value);
  if (kind === 'batch') {
    endpoint.searchParams.set('page', '0');
    endpoint.searchParams.set('per_page', '1');
  }
  return endpoint;
}

function sameRefs(left: Revisions, right: Revisions): boolean {
  return left.base === right.base && left.head === right.head;
}

async function loadJson(endpoint: string, signal: AbortSignal): Promise<JsonResult> {
  try {
    return { data: await json(endpoint, signal) };
  } catch (error) {
    if (signal.aborted || !(error instanceof ReadError)) throw error;
    return { data: {}, error };
  }
}

const unconfirmed = '无法确认当前比较版本的提交 SHA';
const unsupported = '当前比较方式暂不支持完整代码，无法确认两端提交';

async function resolveRevisions(
  root: HTMLElement, route: Route, mr: string, app: Payload, metadataResult: JsonResult,
  detail: JsonResult, endpoint: URL, batchUrl: URL | undefined,
  rapidReady: boolean, signal: AbortSignal,
) {
  const mrPath = route.pathname + '/-/merge_requests/' + route.iid;
  const { data: metadata, error: metadataError } = metadataResult;
  const params = endpoint.searchParams;
  const versions = record(app.versions);
  const selected = selectedVersion(versions.source_versions);
  const target = selectedVersion(versions.target_versions);
  const nativeVersion = record(metadata.merge_request_diff);
  const versionUrl = nativeUrl(nativeVersion.version_path, mrPath + '/diffs')
    ?? nativeUrl(nativeVersion.base_version_path, mrPath + '/diffs');
  const explicitId = route.params.get('diff_id');
  const displayedId = id(selected.id) ?? versionUrl?.searchParams.get('diff_id');
  const endpointId = params.get('diff_id');
  const versionId = explicitId ?? endpointId ?? displayedId;
  const start = params.get('start_sha')?.toLowerCase();
  const commitParam = (params.get('commit_id') ?? params.get('commit_sha'))?.toLowerCase();
  const commit = record(versions.commit ?? metadata.commit);
  const contextOnly = ['1', 'true'].includes(params.get('only_context_commits') ?? '') ||
    record(versions.context_commits).selected === true;
  const mergeHead = selected.is_merge_head === true || target.is_merge_head === true || target.is_head === true ||
    (!explicitId && !endpointId && Boolean(nativeVersion.head_version_path) && !start && !commitParam);
  const implicitHead = !versionId && ['true', '1'].includes(
    batchUrl?.searchParams.get('diff_head') ?? params.get('diff_head') ?? '',
  ) && metadata.latest_diff !== true;
  const special = Boolean(start !== undefined || commitParam !== undefined || metadata.commit || commit.id || metadata.start_version ||
    target.selected === true && target.is_base === false || contextOnly || mergeHead || implicitHead ||
    ['false', '0'].includes(params.get('diff_head') ?? ''));
  const historical = explicitId !== null || selected.latest === false || nativeVersion.latest === false ||
    metadata.latest_diff === false ||
    (endpointId && selected.latest !== true && nativeVersion.latest !== true && metadata.latest_diff !== true);
  const mode = special ? 'special' : historical ? 'version' : 'latest';

  // If GitLab is still rendering a different version, wait for the native page to catch up.
  const validId = versionId == null || /^[1-9]\d*$/.test(versionId);
  const conflictId = [explicitId, endpointId, displayedId].some((value) => value != null && value !== versionId);
  const rapidStale = Boolean(app.diff_files_endpoint) && !rapidReady;
  const batchMismatch = batchUrl && comparisonKeys.some((key) => batchUrl.searchParams.get(key) !== params.get(key));
  const finish = (source: string, exact?: Revisions, revisionError?: string, versionData: Payload = {}) => {
    console.debug('[GitLab Immersive Review] compare', {
      mr: route.iid, mode, version: /^[1-9]\d*$/.test(versionId ?? '') ? versionId : undefined,
      source, base: exact?.base, head: exact?.head, error: revisionError,
    });
    return { exact, revisionError, versionData, headInTarget: mergeHead || implicitHead || contextOnly };
  };
  if (!validId || rapidStale || conflictId || batchMismatch) return finish('page', undefined, unconfirmed + '。');

  const pageRefs = special
    ? diffRefs(commit.diff_refs) ?? (contextOnly && record(versions.context_commits).selected === true
      ? diffRefs(record(versions.context_commits).diff_refs) : undefined)
    : rapidReady && displayedId && displayedId === versionId ? diffRefs(selected) : undefined;
  const nativeRefs = [
    metadata.diff_refs,
    ...(Array.isArray(metadata.diff_files) ? metadata.diff_files.map((file) => record(file).diff_refs) : []),
    ...(rapidReady ? Array.from(root.querySelectorAll<HTMLElement>('diff-file[data-file-data]'),
      (file) => parseData(file.dataset.fileData).diff_refs) : []),
  ].map(diffRefs).filter((refs) => refs !== undefined);

  const latest = diffRefs(detail.data.diff_refs);
  const headHint = path(selected.head_sha) ?? path(nativeVersion.short_commit_sha);
  const agreesWithHead = (refs: Revisions) => !headHint || refs.head.startsWith(headHint.toLowerCase());
  const matchesNative = (refs: Revisions) => [pageRefs, ...nativeRefs].every((value) => !value || sameRefs(value, refs));
  if (mode === 'latest' && latest && agreesWithHead(latest) && matchesNative(latest)) {
    return finish('REST MR', latest);
  }

  let versionData: Payload = {};
  let versionError: ReadError | undefined;
  if (!special && versionId && detail.error?.status !== 429) {
    const versionUrl = mr + '/versions/' + versionId;
    const { data, error } = await loadJson(versionUrl, signal);
    versionError = error;
    if (!error) {
      const refs = revisions(data.base_commit_sha, data.head_commit_sha);
      if (id(data.id) === versionId && refs) {
        if (agreesWithHead(refs) && matchesNative(refs)) return finish('REST version', refs, undefined, data);
        return finish('REST version disagrees with page', undefined, unconfirmed + '。');
      }
      versionError = diagnose(versionUrl, new ReadError('GitLab 版本接口响应不兼容或缺少提交 SHA', 200, 'response'));
    }
    if (id(data.id) === versionId) versionData = data;
  }

  let batchError: ReadError | undefined;
  if (!pageRefs && nativeRefs.length === 0 && batchUrl && metadataError?.status !== 429 &&
      metadata.real_size !== 0 && metadata.real_size !== '0') {
    const batch = await loadJson(batchUrl.href, signal);
    if (Array.isArray(batch.data.diff_files)) {
      for (const file of batch.data.diff_files) {
        const refs = diffRefs(record(file).diff_refs);
        if (refs) nativeRefs.push(refs);
      }
    }
    batchError = batch.error;
  }
  const exact = pageRefs ?? nativeRefs[0];
  if (exact && matchesNative(exact) &&
    (special
      ? (start === undefined || exact.base === start && (!id(selected.id) || agreesWithHead(exact))) &&
        (commitParam === undefined || /^[0-9a-f]{7,64}$/.test(commitParam) && exact.head.startsWith(commitParam))
      : agreesWithHead(exact))) {
    return finish(pageRefs ? 'native page' : 'native diff', exact, undefined, versionData);
  }

  const error = versionError ?? detail.error ?? metadataError ?? batchError;
  const message = special ? unsupported : error?.status === 404
    ? unconfirmed + '。GitLab 版本接口或资源不可用（HTTP 404）'
    : error?.message ?? unconfirmed + '。';
  return finish('unresolved', undefined, message, versionData);
}

export async function loadModel(root: HTMLElement, route: Route, signal: AbortSignal): Promise<Model> {
  const isRapid = root.matches(rapidRoot);
  const app = isRapid ? parseData(root.dataset.appData) : {};
  const mrPath = route.pathname + '/-/merge_requests/' + route.iid;
  const mr = route.root + '/api/v4/projects/' + encodeURIComponent(route.project) + '/merge_requests/' + route.iid;
  const rapidEndpoint = nativeUrl(app.diff_files_endpoint, mrPath + '/diff_files_metadata');
  const rapidReady = Boolean(rapidEndpoint && (!app.mr_path || nativeUrl(app.mr_path, mrPath))
    && comparisonKeys.every((key) => !route.params.has(key) ||
      rapidEndpoint.searchParams.get(key) === route.params.get(key)));
  const endpoint = rapidReady && rapidEndpoint ? rapidEndpoint : classicEndpoint(root, route, 'metadata');
  const [metadataResult, detail] = await Promise.all([
    loadJson(endpoint.href, signal),
    loadJson(mr, signal),
  ]);
  const metadata = metadataResult.data;
  const { exact, revisionError, versionData, headInTarget } = await resolveRevisions(root, route, mr, app,
    metadataResult, detail, endpoint, isRapid ? undefined : classicEndpoint(root, route, 'batch'), rapidReady, signal);

  const stats = record(metadata.diffs_stats);
  const estimated = number(stats.real_size ?? metadata.real_size);
  let files = filesFrom(metadata.diff_files);
  if (files.length === 0) files = filesFrom(versionData.diffs);
  const confirmedCount = estimated ?? number(versionData.real_size);
  const fromDom = files.length === 0 && confirmedCount !== 0;
  if (fromDom) files = nativeFiles(root);
  const versionState = path(versionData.state);
  const classicMount = root.closest<HTMLElement>('#js-diffs-app') ?? root.querySelector<HTMLElement>('#js-diffs-app');
  let source = path(classicMount?.dataset.sourceProjectFullPath);
  const sourceUrl = path(app.source_project_default_url);
  if (!source && sourceUrl) {
    try {
      const url = new URL(sourceUrl, location.origin);
      if (url.origin === location.origin && url.pathname.startsWith(route.root + '/')) {
        source = url.pathname.slice(route.root.length + 1).replace(/\.git$/, '').split('/').map(decodeURIComponent).join('/');
      }
    } catch {
      // Without a source path, the source project ID and the MR's project are still available.
    }
  }
  return { files, revisions: exact, revisionError, fileListError: metadataResult.error?.message,
    headInTarget, source, sourceId: id(detail.data.source_project_id),
    targetId: id(detail.data.target_project_id) ?? id(document.body.dataset.projectId),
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
  const api = (project: string) => route.root + '/api/v4/projects/' + encodeURIComponent(project)
    + '/repository/files/' + encodeURIComponent(filePath) + '/raw?ref=' + ref + '&lfs=false';
  const target = [api(model.targetId ?? route.project), rawPath(route.root, route.project, ref, filePath)];
  const sourcePath = model.source && model.source !== route.project ? model.source : undefined;
  const sourceProject = (model.sourceId !== model.targetId ? model.sourceId : undefined) ?? sourcePath;
  const source = [
    ...(sourceProject ? [api(sourceProject)] : []),
    ...(sourcePath ? [rawPath(route.root, sourcePath, ref, filePath)] : []),
  ];
  // A fork commit may also be reachable in GitLab's target repository via the MR ref.
  return side === 'before' || model.headInTarget ? [...target, ...source] : [...source, ...target];
}

export async function readFile(urls: string[], signal: AbortSignal): Promise<string> {
  let firstError: ReadError | undefined;
  for (const url of urls) {
    try {
      const text = await readText(url, signal);
      if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/.test(text)) {
        throw diagnose(url, new ReadError('此文件由 Git LFS 管理，请使用 GitLab 原生查看'));
      }
      console.debug('[GitLab Immersive Review] file', new URL(url, location.origin).pathname);
      return text;
    } catch (error) {
      if (signal.aborted || !(error instanceof ReadError) || error.status === 429) throw error;
      const status = error.status ?? 0;
      if (!error.kind && status < 500 && ![400, 401, 403, 404, 405].includes(status)) throw error;
      if (!firstError || firstError.status === 404 && error.status !== 404) firstError = error;
    }
  }
  throw firstError ?? new ReadError(unconfirmed + '。');
}
