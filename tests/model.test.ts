import { describe, expect, it } from 'vitest';
import { diffRefs, parseRoute, rawPath, revisions } from '../src/gitlab/context';
import { changedFile, fileRequests, type Model } from '../src/gitlab/model';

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

  it('uses the merge base and rejects abbreviated SHAs', () => {
    expect(revisions('1234abcd', head)).toBeUndefined();
    const start = 'c'.repeat(40);
    expect(diffRefs({ base_sha: base.toUpperCase(), head_sha: head, start_sha: start })).toEqual({ base, head });
    expect(diffRefs({ head_sha: head, start_sha: start })).toBeUndefined();
  });

  it('uses distinct rename paths and the pinned source/target project for fork MRs', () => {
    const route = parseRoute(new URL('https://git.example/gitlab/org/tools/review/-/merge_requests/17/diffs'), 'org/tools/review')!;
    const model: Model = { files: [], revisions: { base, head }, source: 'dev team/fork', sourceId: '15', targetId: '16', incomplete: false };
    const file = changedFile({ old_path: 'old path/#.ts', new_path: '新文件.ts' })!;
    expect(file.status).toBe('R');
    expect(fileRequests(route, model, file, 'before').slice(0, 2)).toEqual([
      '/gitlab/api/v4/projects/16/repository/files/old%20path%2F%23.ts/raw?ref=' + base + '&lfs=false',
      '/gitlab/org/tools/review/-/raw/' + base + '/old%20path/%23.ts?lfs=false',
    ]);
    expect(fileRequests(route, model, file, 'after').slice(0, 2)).toEqual([
      '/gitlab/api/v4/projects/15/repository/files/%E6%96%B0%E6%96%87%E4%BB%B6.ts/raw?ref=' + head + '&lfs=false',
      '/gitlab/dev%20team/fork/-/raw/' + head + '/%E6%96%B0%E6%96%87%E4%BB%B6.ts?lfs=false',
    ]);
    expect(fileRequests(route, { ...model, headInTarget: true }, file, 'after')[0]).toContain('/projects/16/');
    expect(() => rawPath('/gitlab', 'org/tools/review', head, '../file')).toThrow();
  });
});
