import type { ChangedFile } from '../gitlab/model';

export function filePath(file: ChangedFile): string {
  return file.status === 'D' ? file.oldPath : file.newPath;
}

export function button(label: string, action: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', action);
  return element;
}

export function fileTree(files: ChangedFile[], select: (index: number) => void): HTMLElement {
  const tree = document.createElement('div');
  tree.className = 'gir-file-tree';
  const directories = new Map<string, HTMLElement>([['', tree]]);
  for (const [index, file] of files.entries()) {
    const segments = filePath(file).split('/');
    const name = segments.pop()!;
    let parent: HTMLElement = tree;
    let path = '';
    for (const segment of segments) {
      path += '/' + segment;
      const existing = directories.get(path);
      if (existing) {
        parent = existing;
        continue;
      }
      const folder = document.createElement('details');
      folder.dataset.directory = segment;
      folder.open = true;
      const summary = document.createElement('summary');
      summary.textContent = segment + '/';
      folder.append(summary);
      parent.append(folder);
      directories.set(path, folder);
      parent = folder;
    }
    const item = button('', () => select(index));
    item.className = 'gir-file';
    item.dataset.fileIndex = String(index);
    item.title = file.status === 'R' ? file.oldPath + ' → ' + file.newPath : filePath(file);
    const status = document.createElement('span');
    status.className = 'gir-status';
    status.dataset.status = file.status;
    status.textContent = file.status;
    const label = document.createElement('span');
    label.className = 'gir-file-label';
    label.textContent = name;
    item.append(status, label);
    if (file.added !== undefined && file.removed !== undefined) {
      const stats = document.createElement('small');
      stats.textContent = '+' + file.added + ' −' + file.removed;
      item.append(stats);
    }
    parent.append(item);
  }
  return tree;
}

export function updateTreeFilters(panel: HTMLElement, hiddenFolders: ReadonlySet<string>): void {
  for (const folder of panel.querySelectorAll<HTMLDetailsElement>('.gir-file-tree details[data-directory]')) {
    const hidden = hiddenFolders.has(folder.dataset.directory!);
    if (hidden === folder.classList.contains('gir-filtered-folder')) continue;
    folder.classList.toggle('gir-filtered-folder', hidden);
    folder.open = !hidden;
  }
}
