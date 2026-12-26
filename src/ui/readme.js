// 主页「玩法说明」弹窗：读取项目根目录 README.md，用内置轻量 Markdown 渲染器展示（零依赖）
// 支持：标题、段落、粗体/斜体/行内代码、链接、无序/有序列表（含嵌套）、引用、表格、代码块、分隔线

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 行内格式：先转义 HTML，再用占位符保护行内代码，最后还原
export function renderInline(text) {
  const codes = [];
  let s = escapeHtml(String(text));
  s = s.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000C${codes.length - 1}\u0000`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, url) => {
    if (/^javascript:/i.test(url)) return label;
    const external = /^https?:\/\//i.test(url);
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${url}"${attrs}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
  return s;
}

function isTableSep(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function parseAlign(cell) {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  if (l && r) return 'center';
  if (r) return 'right';
  return '';
}

function isListLine(line) {
  return /^\s*([-*+]|\d+\.)\s+/.test(line);
}

function isBlockStart(lines, i) {
  const line = lines[i];
  if (!line || !line.trim()) return true;
  if (/^\s*(```|~~~)/.test(line)) return true;
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  if (isListLine(line)) return true;
  if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) return true;
  return false;
}

function parseListItems(lines, start) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) break;
    let m = /^(\s*)([-*+])\s+(.*)$/.exec(line);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: false, text: m[3] });
      i++;
      continue;
    }
    m = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: true, text: m[3], num: m[2] });
      i++;
      continue;
    }
    // 列表项的缩进续行
    if (items.length && /^\s{2,}\S/.test(line) && !isBlockStart(lines, i)) {
      items[items.length - 1].text += '\n' + line.trim();
      i++;
      continue;
    }
    break;
  }
  return { items, i };
}

function renderList(items, i, indent, ordered) {
  let html = ordered ? '<ol>' : '<ul>';
  while (i < items.length) {
    const it = items[i];
    if (it.indent !== indent || it.ordered !== ordered) break;
    i++;
    let sub = '';
    if (i < items.length && items[i].indent > indent) {
      const child = items[i];
      const r = renderList(items, i, child.indent, child.ordered);
      sub = r.html;
      i = r.i;
    }
    html += `<li>${renderInline(it.text).replace(/\n/g, '<br>')}${sub}</li>`;
  }
  html += ordered ? '</ol>' : '</ul>';
  return { html, i };
}

export function renderMarkdown(md) {
  // HTML 注释不显示（CHANGELOG.md 末尾的发版模板注释就是靠这里隐藏的）
  const src = String(md || '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const lines = src.split('\n');
  let out = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // 代码块
    const fence = /^\s*(```|~~~)\s*([\w-]*)\s*$/.exec(line);
    if (fence) {
      const mark = fence[1];
      const buf = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${mark}\\s*$`).test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out += `<pre class="readme-pre"><code>${escapeHtml(buf.join('\n'))}</code></pre>`;
      continue;
    }

    // 标题
    const head = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (head) {
      const level = Math.min(6, head[1].length);
      out += `<h${level}>${renderInline(head[2])}</h${level}>`;
      i++;
      continue;
    }

    // 分隔线
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out += '<hr />';
      i++;
      continue;
    }

    // 引用
    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out += `<blockquote>${renderInline(buf.join('\n')).replace(/\n/g, '<br>')}</blockquote>`;
      continue;
    }

    // 表格
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map(parseAlign);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      let html = '<div class="readme-table-wrap"><table class="readme-table"><thead><tr>';
      headers.forEach((h, idx) => {
        const a = aligns[idx] ? ` class="${aligns[idx]}"` : '';
        html += `<th${a}>${renderInline(h)}</th>`;
      });
      html += '</tr></thead><tbody>';
      for (const row of rows) {
        html += '<tr>';
        for (let c = 0; c < headers.length; c++) {
          const a = aligns[c] ? ` class="${aligns[c]}"` : '';
          html += `<td${a}>${renderInline(row[c] ?? '')}</td>`;
        }
        html += '</tr>';
      }
      html += '</tbody></table></div>';
      out += html;
      continue;
    }

    // 列表
    if (isListLine(line)) {
      const { items, i: next } = parseListItems(lines, i);
      let j = 0;
      while (j < items.length) {
        const it = items[j];
        const r = renderList(items, j, it.indent, it.ordered);
        out += r.html;
        j = r.i;
      }
      i = next;
      continue;
    }

    // 段落：合并到空行或下一个块级语法之前
    const buf = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
      buf.push(lines[i].trim());
      i++;
    }
    if (buf.length) {
      out += `<p>${renderInline(buf.join('\n')).replace(/\n/g, '<br>')}</p>`;
    } else {
      // 兜底：避免在某行无法匹配任何语法时死循环
      out += `<p>${renderInline(lines[i].trim())}</p>`;
      i++;
    }
  }
  return out;
}

// 可阅读的根目录文档：玩法说明（README.md）与更新日志（CHANGELOG.md）
const DOCS = {
  readme: {
    id: 'readme',
    file: 'README.md',
    path: './README.md',
    title: '玩法说明',
    sub: '操作键位 · 武器库 · 地图编辑 · 多人联机 · 常见问题',
    loading: '正在加载玩法说明…',
    errorTitle: '无法读取玩法说明',
    emptyError: 'README.md 内容为空',
  },
  changelog: {
    id: 'changelog',
    file: 'CHANGELOG.md',
    path: './CHANGELOG.md',
    title: '更新日志',
    sub: '版本规则与每个版本的改动记录',
    loading: '正在加载更新日志…',
    errorTitle: '无法读取更新日志',
    emptyError: 'CHANGELOG.md 内容为空',
  },
};

export function createReadmeUI() {
  const root = document.getElementById('readme');
  const body = document.getElementById('readme-body');
  const closeBtn = document.getElementById('readme-close');
  const card = root ? root.querySelector('.readme-card') : null;
  const titleEl = document.getElementById('readme-title');
  const subEl = document.getElementById('readme-sub');
  const states = {};
  let open = false;
  let current = 'readme';

  function stateOf(id) {
    if (!states[id]) states[id] = { loaded: false, loading: null, html: '', error: null };
    return states[id];
  }

  function placeholder(doc, cls, text) {
    return `<div class="${cls}">${escapeHtml(text)}</div>`;
  }

  function renderError(err, doc) {
    const detail = err && err.message ? err.message : '未知错误';
    return (
      '<div class="readme-error">' +
      `<b>${doc.errorTitle}</b>` +
      `<p>请确认项目根目录存在 <code>${doc.file}</code>，并通过 <code>start-server.bat</code> 或 <code>npm start</code> 打开的地址访问页面（直接双击 index.html 文件无法读取）。</p>` +
      `<p class="readme-error-detail">${escapeHtml(detail)}</p>` +
      `<p>也可以直接打开项目根目录的 <code>${doc.file}</code> 文件阅读完整内容。</p>` +
      '</div>'
    );
  }

  function paint(id) {
    if (!open || current !== id) return;
    const doc = DOCS[id] || DOCS.readme;
    const st = stateOf(doc.id);
    if (st.error) body.innerHTML = renderError(st.error, doc);
    else if (st.html) body.innerHTML = st.html;
  }

  function load(id) {
    const doc = DOCS[id] || DOCS.readme;
    const st = stateOf(doc.id);
    if (st.loaded) return Promise.resolve();
    if (st.loading) return st.loading;
    st.error = null;
    st.loading = fetch(doc.path, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!text.trim()) throw new Error(doc.emptyError);
        st.html = renderMarkdown(text);
        st.loaded = true;
      })
      .catch((err) => {
        st.error = err;
        st.loaded = false;
      })
      .then(() => {
        st.loading = null;
        paint(doc.id);
      });
    return st.loading;
  }

  // id：'readme'（默认，玩法说明）或 'changelog'（更新日志）
  function show(id = 'readme') {
    if (!root || !body) return;
    const doc = DOCS[id] || DOCS.readme;
    current = doc.id;
    if (!open) {
      open = true;
      root.hidden = false;
      document.body.classList.add('readme-open');
    }
    if (titleEl) titleEl.textContent = doc.title;
    if (subEl) subEl.textContent = doc.sub;
    if (card) card.setAttribute('aria-label', doc.title);
    const st = stateOf(doc.id);
    if (st.loaded && st.html) body.innerHTML = st.html;
    else {
      body.innerHTML = placeholder(doc, 'readme-loading', doc.loading);
      load(doc.id);
    }
    body.scrollTop = 0;
    if (card) {
      try {
        card.focus({ preventScroll: true });
      } catch {
        /* 忽略 */
      }
    }
  }

  function hide() {
    if (!open) return;
    open = false;
    if (root) root.hidden = true;
    document.body.classList.remove('readme-open');
  }

  if (closeBtn) closeBtn.addEventListener('click', hide);
  if (root) {
    root.addEventListener('mousedown', (e) => {
      if (e.target === root) hide();
    });
  }

  return { open: show, close: hide, isOpen: () => open, current: () => current };
}
