import { describe, expect, it } from 'vitest';
import { comparable, parseRoute, rawPath, revisions } from '../src/gitlab/context';
import { changedFile, fileRequests, rapidRevisions, type Model } from '../src/gitlab/model';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);

describe('GitLab route and revisions', () => {
  it('identifies self-managed subpaths and nested namespaces', () => {
    const url = new URL('https://git.example/gitlab/org/tools/review/-/merge_requests/17/diffs?diff_id=4&view=parallel');
    const route = parseRoute(url, 'org/tools/review')!;
    expect(route.root).toBe('/gitlab');
    expect(route.iid).toBe('17');
    expect(route.key).not.toContain('parallel');
    expect(parseRoute(url, 'other/tools/review')).toBeNull();
    expect(parseRoute(new URL(url.href.replace('/diffs', '/commits')), 'org/tools/review')).toBeNull();
  });

  it('rejects ambiguous ranges and abbreviated SHAs', () => {
    expect(revisions('1234abcd', head)).toBeUndefined();
    expect(comparable(new URLSearchParams('start_sha=' + base))).toBe(false);
    expect(comparable(new URLSearchParams('commit_id=5'))).toBe(false);
    expect(comparable(new URLSearchParams('diff_head=false'))).toBe(false);
    expect(comparable(new URLSearchParams('diff_id=8'))).toBe(true);
  });

  it('uses only the Rapid version named by the metadata endpoint', () => {
    const selected = { id: 4, base_sha: base, head_sha: head, selected: true };
    const target = { selected: true, is_base: true };
    const app = { diff_files_endpoint: '/metadata?diff_id=4',
      versions: { source_versions: [selected], target_versions: [target] } };
    expect(rapidRevisions(app)).toEqual({ base, head });
    expect(rapidRevisions({ ...app, diff_files_endpoint: '/metadata?diff_id=5' })).toBeUndefined();
    expect(rapidRevisions({ ...app, versions: { ...app.versions, target_versions: [{ ...target, is_base: false }] } })).toBeUndefined();
  });

  it('uses distinct rename paths and the pinned source/target project for fork MRs', () => {
    const route = parseRoute(new URL('https://git.example/gitlab/org/tools/review/-/merge_requests/17/diffs'), 'org/tools/review')!;
    const model: Model = { files: [], revisions: { base, head }, source: 'dev team/fork', sourceId: '15', targetId: '16', incomplete: false };
    const file = changedFile({ old_path: 'old path/#.ts', new_path: '新文件.ts' })!;
    expect(file.status).toBe('R');
    expect(fileRequests(route, model, file, 'before')[0]).toBe('/gitlab/org/tools/review/-/raw/' + base + '/old%20path/%23.ts?lfs=false');
    expect(fileRequests(route, model, file, 'after')[0]).toBe('/gitlab/dev%20team/fork/-/raw/' + head + '/%E6%96%B0%E6%96%87%E4%BB%B6.ts?lfs=false');
    expect(() => rawPath('/gitlab', 'org/tools/review', head, '../file')).toThrow();
  });
});
