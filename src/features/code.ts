import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

for (const [name, language] of Object.entries({ bash, css, dockerfile, javascript, json, markdown,
  python, scss, sql, typescript, xml, yaml })) hljs.registerLanguage(name, language);

const languages: Record<string, string> = { sh: 'bash', bash: 'bash', zsh: 'bash', css: 'css',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', json: 'json', md: 'markdown',
  py: 'python', scss: 'scss', sql: 'sql', ts: 'typescript', tsx: 'typescript', mts: 'typescript',
  cts: 'typescript', vue: 'xml', html: 'xml', xml: 'xml', svg: 'xml', yaml: 'yaml', yml: 'yaml' };

export function renderCode(value: string, path: string): HTMLElement {
  const output = document.createElement('div');
  output.className = 'gir-source';
  output.setAttribute('role', 'region');
  output.setAttribute('aria-label', path);
  const name = path.split('/').at(-1)!.toLowerCase();
  const language = /^dockerfile(?:\.|$)/.test(name) ? 'dockerfile' : languages[name.split('.').at(-1)!];
  const normalized = value.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  if (lines.length > 30_000) throw new Error('文件超过 30,000 行，请使用 GitLab 原生查看');

  const code: HTMLElement[] = [];
  const fragment = document.createDocumentFragment();
  for (const [index, line] of lines.entries()) {
    const row = document.createElement('div');
    row.className = 'gir-source-row';
    const number = document.createElement('span');
    number.className = 'gir-line-number';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String(index + 1);
    const content = document.createElement('code');
    content.textContent = line;
    row.append(number, content);
    code.push(content);
    fragment.append(row);
  }
  if (language && normalized.length < 300_000 && lines.every((line) => line.length < 10_000)) {
    try {
      const tokens = document.createElement('template');
      tokens.innerHTML = hljs.highlight(normalized, { language, ignoreIllegals: true }).value;
      const formatted = lines.map(() => document.createDocumentFragment());
      let index = 0;
      const paint = (node: Node, spans: string[]) => {
        if (node instanceof Element) {
          node.childNodes.forEach((child) => paint(child, [...spans, node.className]));
        } else if (node.nodeType === Node.TEXT_NODE) {
          const parts = (node.textContent ?? '').split('\n');
          for (const [offset, part] of parts.entries()) {
            if (offset) index++;
            if (!part || !formatted[index]) continue;
            let content: Node = document.createTextNode(part);
            for (const name of [...spans].reverse()) {
              const span = document.createElement('span');
              span.className = name;
              span.append(content);
              content = span;
            }
            formatted[index].append(content);
          }
        }
      };
      tokens.content.childNodes.forEach((node) => paint(node, []));
      if (formatted.every((line, index) => line.textContent === lines[index])) {
        code.forEach((element, index) => element.replaceChildren(formatted[index]));
      }
    } catch {
      // The plain-text rows already contain the original source.
    }
  }
  output.append(fragment);
  return output;
}
