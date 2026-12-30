import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Marked } from 'marked';
import hljs from 'highlight.js';
import katex from 'katex';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const BASE = (CONFIG.basePath || '').replace(/\/$/, '');
const SITE_URL = (CONFIG.siteUrl || '').replace(/\/$/, '');

const ICONS = {
  moon: '<svg class="theme-icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>',
  sun: '<svg class="theme-icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  rss: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.2" fill="currentColor" stroke="none"/></svg>'
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeEntities(str) {
  return String(str ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function xmlEsc(str) {
  return esc(str).replace(/'/g, '&apos;');
}

function fmtDate(d) {
  return String(d || '').replace(/-/g, '.');
}

function withBase(p) {
  if (!p) return BASE || '/';
  if (/^https?:\/\//.test(p) || p.startsWith('mailto:') || p.startsWith('#')) return p;
  const clean = p.startsWith('/') ? p : `/${p}`;
  return `${BASE}${clean}`;
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, content: raw };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!key) continue;
    try {
      data[key] = JSON.parse(val);
    } catch {
      data[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return { data, content: m[2] };
}

function stripMarkdown(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_~\-|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function calcReadingStats(md) {
  const text = stripMarkdown(md);
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const words = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  const total = cjk + words;
  const minutes = Math.max(1, Math.round(cjk / 380 + words / 220));
  return { total, minutes, plain: text };
}

function renderMathInMarkdown(md) {
  let hasMath = false;
  const codeTokens = [];
  let safe = md.replace(/(```[\s\S]*?```|~~~~[\s\S]*?~~~~|`[^`\n]+`)/g, (m) => {
    const key = `@@CODE_TOKEN_${codeTokens.length}@@`;
    codeTokens.push(m);
    return key;
  });

  safe = safe.replace(/\$\$\r?\n([\s\S]*?)\r?\n\$\$/g, (_, expr) => {
    hasMath = true;
    try {
      return `\n${katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })}\n`;
    } catch {
      return `\n<pre>${esc(expr)}</pre>\n`;
    }
  });

  safe = safe.replace(/(^|[^\w\\$])\$([^\n$]+?)\$(?!\d)/g, (full, prefix, expr) => {
    if (!expr.trim() || /^\d+([.,]\d+)?$/.test(expr.trim())) return full;
    hasMath = true;
    try {
      return `${prefix}${katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false })}`;
    } catch {
      return full;
    }
  });

  safe = safe.replace(/@@CODE_TOKEN_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)]);
  return { md: safe, hasMath };
}

function renderMarkdown(rawMd) {
  const { md, hasMath } = renderMathInMarkdown(rawMd);
  const toc = [];
  const usedIds = new Map();

  const slugifyHeading = (text) => {
    const clean = text.replace(/<[^>]+>/g, '').trim();
    const base = clean
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fff\s-]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 48) || 'section';
    const n = usedIds.get(base) || 0;
    usedIds.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };

  const instance = new Marked({ gfm: true, breaks: false });
  const renderer = {
    heading({ tokens, depth }) {
      const inner = this.parser.parseInline(tokens);
      const plain = decodeEntities(inner.replace(/<[^>]+>/g, '').trim());
      const id = slugifyHeading(plain);
      if (depth >= 2 && depth <= 3) {
        toc.push({ id, text: plain, depth });
      }
      return `<h${depth} id="${esc(id)}">${inner}</h${depth}>\n`;
    },
    code({ text, lang }) {
      const cleanLang = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      const highlighted = cleanLang && hljs.getLanguage(cleanLang)
        ? hljs.highlight(text, { language: cleanLang }).value
        : esc(text);
      const label = cleanLang || '';
      return `<div class="code-block"><div class="code-head">${label ? `<span>${esc(label)}</span>` : ''}<button class="copy-btn" type="button">复制</button></div><pre><code class="hljs">${highlighted}</code></pre></div>\n`;
    },
    image({ href, title, text }) {
      const src = withBase(href || '');
      const alt = esc(text || '');
      const titleAttr = title ? ` title="${esc(title)}"` : '';
      return `<img src="${esc(src)}" alt="${alt}"${titleAttr} loading="lazy" decoding="async">`;
    },
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens);
      const url = href || '#';
      const isExt = /^https?:\/\//.test(url);
      const finalUrl = isExt ? url : withBase(url);
      const titleAttr = title ? ` title="${esc(title)}"` : '';
      const extAttr = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${esc(finalUrl)}"${titleAttr}${extAttr}>${inner}</a>`;
    },
    table(token) {
      let header = '';
      let cell = '';
      for (let j = 0; j < token.header.length; j++) {
        cell += `<th>${this.parser.parseInline(token.header[j].tokens)}</th>`;
      }
      header = `<tr>${cell}</tr>`;
      let body = '';
      for (let j = 0; j < token.rows.length; j++) {
        const row = token.rows[j];
        cell = '';
        for (let k = 0; k < row.length; k++) {
          cell += `<td>${this.parser.parseInline(row[k].tokens)}</td>`;
        }
        body += `<tr>${cell}</tr>`;
      }
      return `<div class="table-wrap"><table><thead>${header}</thead><tbody>${body}</tbody></table></div>\n`;
    }
  };
  instance.use({ renderer });
  const html = instance.parse(md);
  return { html, toc, hasMath };
}

function catInfo(catKey) {
  return CONFIG.categories[catKey] || { label: catKey || '生活', fullLabel: catKey || '随笔与生活', en: catKey || 'Note', desc: '' };
}

function layout({ title, description, pageKey, body, hasMath = false, canonicalPath = '/', showProgress = false }) {
  const fullTitle = title ? `${title} · ${CONFIG.title}` : `${CONFIG.title} · ${CONFIG.subtitle}`;
  const desc = description || CONFIG.description;
  const canonical = `${SITE_URL}${canonicalPath}`;
  const nav = [
    { key: 'home', label: '首页', href: '/' },
    { key: 'posts', label: '文章', href: '/posts/' },
    { key: 'gallery', label: '相册', href: '/gallery/' },
    { key: 'links', label: '友链', href: '/links/' },
    { key: 'about', label: '关于', href: '/about/' }
  ];
  const nowYear = new Date().getFullYear();

  return `<!doctype html>
<html lang="zh-CN" data-base="${esc(BASE)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:title" content="${esc(fullTitle)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:type" content="${pageKey === 'article' ? 'article' : 'website'}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(`${SITE_URL}${CONFIG.avatar}`)}">
  <link rel="icon" href="${esc(withBase('/assets/favicon.svg'))}" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="${esc(CONFIG.title)} RSS" href="${esc(withBase('/rss.xml'))}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css">
  <link rel="stylesheet" href="${esc(withBase('/assets/style.css'))}">
  ${hasMath ? `<link rel="stylesheet" href="${esc(withBase('/assets/katex/katex.min.css'))}">` : ''}
  <script defer src="https://events.vercount.one/js"></script>
  <script>
    (function(){
      try {
        var s = localStorage.getItem('wf-theme');
        var d = s || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        document.documentElement.dataset.theme = d;
      } catch(e) {}
    })();
  </script>
</head>
<body class="page-${esc(pageKey)}">
  ${showProgress ? '<div class="reading-progress" aria-hidden="true"></div>' : ''}
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="${esc(withBase('/'))}">${esc(CONFIG.title)}</a>
      <nav aria-label="主导航">
        <ul class="main-nav">
          ${nav.map(n => `<li><a href="${esc(withBase(n.href))}"${pageKey === n.key ? ' aria-current="page"' : ''}>${esc(n.label)}</a></li>`).join('\n          ')}
        </ul>
      </nav>
      <div class="header-tools">
        <button id="theme-toggle" class="tool-btn" type="button" aria-label="切换浅色或深色主题">${ICONS.moon}${ICONS.sun}</button>
        <button id="search-open" class="tool-btn" type="button" aria-label="搜索文章（快捷键 /）" title="搜索 (/)">${ICONS.search}</button>
        <a class="tool-btn" href="${esc(withBase('/rss.xml'))}" aria-label="RSS 订阅" title="RSS 订阅">${ICONS.rss}</a>
      </div>
    </div>
  </header>

  <main id="main">
    ${body}
  </main>

  <footer class="site-footer">
    <div class="wrap footer-inner">
      <div>
        © ${CONFIG.since}–${nowYear} ${esc(CONFIG.author)} · ${esc(CONFIG.subtitle)}
        <span class="visit-stats" id="vercount_container_site_pv" style="display:none"> · 总访问 <span id="vercount_value_site_pv"></span></span>
        <span class="visit-stats" id="vercount_container_site_uv" style="display:none"> · 访客 <span id="vercount_value_site_uv"></span></span>
      </div>
      <div class="footer-links">
        <a href="mailto:${esc(CONFIG.email)}">${esc(CONFIG.email)}</a>
        <a href="${esc(withBase('/rss.xml'))}">RSS</a>
        <a href="${esc(withBase('/posts/'))}">归档</a>
      </div>
    </div>
  </footer>

  <div id="search-modal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="全站搜索">
    <div class="search-modal">
      <div class="search-modal-head">
        <input type="search" placeholder="搜索文章标题、标签或正文…" autocomplete="off">
        <kbd>Esc</kbd>
      </div>
      <div class="search-results"></div>
    </div>
  </div>

  <div id="lightbox" class="lightbox" role="dialog" aria-modal="true" aria-label="图片预览">
    <button class="lightbox-close" type="button" aria-label="关闭">×</button>
    <button class="lightbox-prev" type="button" aria-label="上一张">‹</button>
    <img src="" alt="">
    <div class="lightbox-caption"></div>
    <button class="lightbox-next" type="button" aria-label="下一张">›</button>
  </div>

  <script defer src="${esc(withBase('/assets/app.js'))}"></script>
</body>
</html>`;
}

function writeOut(relPath, content) {
  const full = path.join(DIST, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function build() {
  const t0 = Date.now();
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Copy static assets
  copyDir(path.join(ROOT, 'assets'), path.join(DIST, 'assets'));

  // 2. Load & render all posts
  const postsDir = path.join(ROOT, 'content', 'posts');
  const files = fs.readdirSync(postsDir).filter(f => f.endsWith('.md'));
  const posts = files.map(file => {
    const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
    const { data, content } = parseFrontmatter(raw);
    if (data.draft === true || data.hidden === true) return null;
    const slug = data.slug || file.replace(/\.md$/, '');
    const stats = calcReadingStats(content);
    const rendered = renderMarkdown(content);
    const category = data.category || 'Experience';
    const summary = data.summary || stats.plain.slice(0, 120) + (stats.plain.length > 120 ? '…' : '');
    const proseOnly = stripMarkdown(content.replace(/^(?:>.*|#+.*|---|\s)*\r?\n/gm, ''));
    const leadSource = proseOnly.length > 40 ? proseOnly : stats.plain;
    const leadExcerpt = data.leadExcerpt || (leadSource.slice(0, 175) + (leadSource.length > 175 ? '…' : ''));
    return {
      slug,
      title: data.title || slug,
      date: String(data.date || '2023-01-01'),
      year: String(data.date || '2023-01-01').slice(0, 4),
      monthDay: String(data.date || '2023-01-01').slice(5).replace('-', '.'),
      category,
      categoryLabel: catInfo(category).label,
      categoryFullLabel: catInfo(category).fullLabel,
      tags: Array.isArray(data.tags) ? data.tags : [],
      summary,
      leadExcerpt,
      cover: data.cover || '',
      wordCount: stats.total,
      readMinutes: stats.minutes,
      excerpt: stats.plain.slice(0, 260),
      html: rendered.html,
      toc: rendered.toc,
      hasMath: rendered.hasMath
    };
  }).filter(Boolean);

  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

  const anyMath = posts.some(p => p.hasMath);
  if (anyMath) {
    const katexDist = path.join(ROOT, 'node_modules', 'katex', 'dist');
    const target = path.join(DIST, 'assets', 'katex');
    fs.mkdirSync(path.join(target, 'fonts'), { recursive: true });
    fs.copyFileSync(path.join(katexDist, 'katex.min.css'), path.join(target, 'katex.min.css'));
    for (const f of fs.readdirSync(path.join(katexDist, 'fonts')).filter(n => n.endsWith('.woff2'))) {
      fs.copyFileSync(path.join(katexDist, 'fonts', f), path.join(target, 'fonts', f));
    }
  }

  const catCounts = {};
  const tagCounts = {};
  for (const p of posts) {
    catCounts[p.category] = (catCounts[p.category] || 0) + 1;
    for (const t of p.tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
  }
  const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  // Load gallery early so home navigation shows photo count
  const galleryPath = path.join(ROOT, 'content', 'gallery.json');
  const gallery = fs.existsSync(galleryPath) ? JSON.parse(fs.readFileSync(galleryPath, 'utf8')) : [];
  const allPhotos = gallery.flatMap(a => (a.photos || []).map(ph => ({ ...ph, albumKey: a.key, albumLabel: a.label })));

  // 3. Home page (Magazine Broadsheet)
  const leadPost = posts.find(p => p.slug === CONFIG.leadSlug) || posts[0];
  const recentPosts = posts.filter(p => p.slug !== leadPost.slug).slice(0, 6);
  const picks = (CONFIG.archivePicks || [])
    .map(s => posts.find(p => p.slug === s))
    .filter(Boolean);
  const moments = (CONFIG.moments || []).slice(0, 3);
  const leadThumb = leadPost.cover || CONFIG.cover;

  const homeBody = `
    <div class="wrap">
      <section class="masthead">
        <img class="masthead-avatar" src="${esc(withBase(CONFIG.avatar))}" alt="${esc(CONFIG.author)}" width="72" height="72">
        <div>
          <h1>${esc(CONFIG.title)}</h1>
          <p class="masthead-motto">${esc(CONFIG.tagline)}</p>
        </div>
      </section>

      <section class="editorial-split">
        <div>
          <div class="eyebrow-row">
            <span class="eyebrow">本期头条</span>
          </div>
          <div class="lead-grid">
            <div>
              <h2 class="lead-title">
                <a href="${esc(withBase(`/posts/${leadPost.slug}/`))}">${esc(leadPost.title)} <span class="arr">↗</span></a>
              </h2>
              <p class="lead-excerpt">${esc(leadPost.leadExcerpt)}</p>
              <div class="lead-meta">${esc(fmtDate(leadPost.date))} · <span>${esc(leadPost.categoryLabel)}</span></div>
            </div>
            <a class="lead-thumb" href="${esc(withBase(`/posts/${leadPost.slug}/`))}" aria-label="${esc(leadPost.title)}">
              <img src="${esc(withBase(leadThumb))}" alt="${esc(leadPost.title)}" loading="eager">
            </a>
          </div>
        </div>

        <div>
          <div class="eyebrow-row">
            <span class="eyebrow">最近写作</span>
            <a class="eyebrow-link" href="${esc(withBase('/posts/'))}">旧文 <span class="arr">↗</span></a>
          </div>
          <ul class="recent-list">
            ${recentPosts.map(p => `
            <li>
              <a class="recent-item" href="${esc(withBase(`/posts/${p.slug}/`))}">
                <time class="recent-date" datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time>
                <span class="recent-title">${esc(p.title)}</span>
                <span class="arr">↗</span>
              </a>
            </li>`).join('')}
          </ul>
          <a class="recent-more" href="${esc(withBase('/posts/'))}">往前翻 →</a>
        </div>
      </section>

      <section class="discovery-band">
        <div>
          <div class="eyebrow-row">
            <span class="eyebrow">站内漫游</span>
          </div>
          <ul class="roam-grid">
            <li><a href="${esc(withBase('/posts/?cat=Experience'))}">随笔 <span class="roam-count">${catCounts.Experience || 0}</span> <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/about/'))}">关于 <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/posts/?cat=Learning'))}">学习 <span class="roam-count">${catCounts.Learning || 0}</span> <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/gallery/'))}">相册 <span class="roam-count">${allPhotos.length}</span> <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/posts/?cat=Tech'))}">技术 <span class="roam-count">${catCounts.Tech || 0}</span> <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/links/'))}">友链 <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/posts/'))}">归档 <span class="roam-count">${posts.length}</span> <span class="arr">↗</span></a></li>
            <li><a href="${esc(withBase('/rss.xml'))}">RSS <span class="arr">↗</span></a></li>
          </ul>
        </div>

        <div>
          <div class="eyebrow-row">
            <span class="eyebrow">片刻</span>
            <a class="eyebrow-link" href="${esc(withBase('/about/'))}">更多 <span class="arr">↗</span></a>
          </div>
          <ul class="moments-list">
            ${moments.map(m => `
            <li>
              <p class="moment-text">${esc(m.text)}</p>
              <div class="moment-date">${esc(m.date)}</div>
            </li>`).join('')}
          </ul>
        </div>

        <div>
          <div class="eyebrow-row">
            <span class="eyebrow">旧文拾遗</span>
            <a class="eyebrow-link" href="${esc(withBase('/posts/'))}">全部 <span class="arr">↗</span></a>
          </div>
          <ul class="picks-list">
            ${picks.map(p => `
            <li>
              <a class="pick-link" href="${esc(withBase(`/posts/${p.slug}/`))}">
                <span class="pick-title">${esc(p.title)}</span>
                <span class="pick-year">${esc(p.year)}</span>
              </a>
            </li>`).join('')}
          </ul>
        </div>
      </section>
    </div>
  `;
  writeOut('index.html', layout({
    title: '',
    description: CONFIG.description,
    pageKey: 'home',
    canonicalPath: '/',
    body: homeBody
  }));

  // 4. Posts Archive page (Book-index style)
  const byYear = new Map();
  for (const p of posts) {
    if (!byYear.has(p.year)) byYear.set(p.year, []);
    byYear.get(p.year).push(p);
  }
  const archiveBody = `
    <div class="wrap-medium">
      <header class="page-head">
        <h1>文章</h1>
        <p>收录 ${CONFIG.since} 年以来的 ${posts.length} 篇公开记录。</p>
      </header>

      <div class="archive-controls">
        <div class="text-tabs" role="tablist" aria-label="专栏筛选">
          <button class="text-tab active" type="button" data-filter-cat="all">全部<span>${posts.length}</span></button>
          ${Object.entries(CONFIG.categories).map(([key, meta]) => `
          <button class="text-tab" type="button" data-filter-cat="${esc(key)}">${esc(meta.label)}<span>${catCounts[key] || 0}</span></button>`).join('')}
        </div>
        <div class="archive-right-tools">
          <input id="archive-search" class="underline-search" type="search" placeholder="筛选标题、标签…" aria-label="筛选文章">
          <button id="tag-drawer-toggle" class="drawer-toggle" type="button" aria-expanded="false">标签 ▾</button>
        </div>
      </div>

      <div id="tag-drawer" class="tag-drawer" hidden aria-label="按标签筛选">
        ${sortedTags.map(([tag, cnt]) => `<button class="tag-link-btn" type="button" data-filter-tag="${esc(tag)}">#${esc(tag)} (${cnt})</button>`).join('')}
      </div>

      <div id="filter-status" class="filter-status">共 ${posts.length} 篇</div>

      <div id="posts-archive">
        ${[...byYear.entries()].map(([year, list]) => `
        <section class="year-group">
          <h2 class="year-label">${esc(year)} <span>${list.length} 篇</span></h2>
          <ul class="book-list">
            ${list.map(p => `
            <li class="book-row"
                data-cat="${esc(p.category)}"
                data-tags="${esc(p.tags.join('|'))}"
                data-search="${esc(`${p.title} ${p.summary} ${p.tags.join(' ')} ${p.categoryLabel}`)}">
              <time class="book-date" datetime="${esc(p.date)}">${esc(p.monthDay)}</time>
              <div class="book-main">
                <a class="book-title" href="${esc(withBase(`/posts/${p.slug}/`))}">${esc(p.title)}</a>
                ${p.summary ? `<div class="book-summary">${esc(p.summary)}</div>` : ''}
              </div>
              <span class="book-cat">${esc(p.categoryLabel)}</span>
            </li>`).join('')}
          </ul>
        </section>`).join('')}
      </div>
    </div>
  `;
  writeOut('posts/index.html', layout({
    title: '文章',
    description: `${CONFIG.title} 的全部文章归档，共 ${posts.length} 篇。`,
    pageKey: 'posts',
    canonicalPath: '/posts/',
    body: archiveBody
  }));

  // 5. Individual Post Pages
  posts.forEach((p, idx) => {
    const newer = idx > 0 ? posts[idx - 1] : null;
    const older = idx < posts.length - 1 ? posts[idx + 1] : null;
    const hasToc = p.toc.length >= 2;
    const body = `
      <div class="article-wrap">
        <div class="article-grid">
          <article class="article-column">
            <header class="article-head">
              <div class="article-kicker">
                <a href="${esc(withBase('/posts/'))}">文章</a>
                <span>/</span>
                <a href="${esc(withBase(`/posts/?cat=${encodeURIComponent(p.category)}`))}">${esc(p.categoryFullLabel)}</a>
              </div>
              <h1>${esc(p.title)}</h1>
              <div class="article-meta">
                <time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time>
                <span>·</span>
                <span>约 ${p.wordCount} 字</span>
                <span>·</span>
                <span>阅读约 ${p.readMinutes} 分钟</span>
                <span class="visit-stats" id="vercount_container_page_pv" style="display:none"> · 浏览 <span id="vercount_value_page_pv"></span> 次</span>
              </div>
              ${p.tags.length ? `<div class="article-tags">${p.tags.map(t => `<a href="${esc(withBase(`/posts/?tag=${encodeURIComponent(t)}`))}">#${esc(t)}</a>`).join('')}</div>` : ''}
            </header>
            ${p.cover ? `<figure class="article-cover"><img src="${esc(withBase(p.cover))}" alt="${esc(p.title)}"></figure>` : ''}
            <div class="prose">
              ${p.html}
            </div>
            <nav class="post-nav" aria-label="相邻文章">
              <div>
                ${newer ? `<a class="post-nav-link" href="${esc(withBase(`/posts/${newer.slug}/`))}"><span class="post-nav-label">← 较新一篇</span><span class="post-nav-title">${esc(newer.title)}</span></a>` : ''}
              </div>
              <div>
                ${older ? `<a class="post-nav-link post-nav-next" href="${esc(withBase(`/posts/${older.slug}/`))}"><span class="post-nav-label">较早一篇 →</span><span class="post-nav-title">${esc(older.title)}</span></a>` : ''}
              </div>
            </nav>
          </article>
          ${hasToc ? `
          <aside class="toc-aside" aria-label="文章目录">
            <div class="toc-title">目录</div>
            <ul class="toc-list">
              ${p.toc.map(h => `<li class="toc-l${h.depth}"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('\n              ')}
            </ul>
          </aside>` : ''}
        </div>
      </div>
    `;
    writeOut(`posts/${p.slug}/index.html`, layout({
      title: p.title,
      description: p.summary,
      pageKey: 'article',
      canonicalPath: `/posts/${p.slug}/`,
      hasMath: p.hasMath,
      showProgress: true,
      body
    }));
  });

  // 6. Gallery Page
  const galleryBody = `
    <div class="wrap">
      <header class="page-head">
        <h1>相册</h1>
        <p>走过的山海与日常一角，点击照片可放大浏览。</p>
      </header>
      <div class="text-tabs" style="margin-bottom: 1.8rem;">
        <button class="text-tab active" type="button" data-album="all">全部<span>${allPhotos.length}</span></button>
        ${gallery.filter(a => (a.photos || []).length > 0).map(a => `
        <button class="text-tab" type="button" data-album="${esc(a.key)}">${esc(a.label)}<span>${a.photos.length}</span></button>`).join('')}
      </div>
      ${allPhotos.length ? `
      <div id="gallery-grid" class="gallery-grid">
        ${allPhotos.map(ph => `
        <figure class="gallery-item" data-album="${esc(ph.albumKey)}" data-caption="${esc(ph.caption)}">
          <div class="gallery-frame">
            <img src="${esc(withBase(ph.src))}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
          </div>
          <figcaption><span>${esc(ph.caption)}</span><span class="gallery-album-tag">${esc(ph.albumLabel)}</span></figcaption>
        </figure>`).join('')}
      </div>` : '<p class="filter-status">相册整理中。</p>'}
    </div>
  `;
  writeOut('gallery/index.html', layout({
    title: '相册',
    description: `${CONFIG.title} 的相册与影像记录。`,
    pageKey: 'gallery',
    canonicalPath: '/gallery/',
    body: galleryBody
  }));

  // 7. Links Page
  const linksPath = path.join(ROOT, 'content', 'links.json');
  const rawLinks = fs.existsSync(linksPath) ? JSON.parse(fs.readFileSync(linksPath, 'utf8')) : [];
  const activeLinks = rawLinks.filter(l => !l.archived);
  const archivedLinks = rawLinks.filter(l => l.archived);
  const linksBody = `
    <div class="wrap-medium">
      <header class="page-head">
        <h1>友链</h1>
        <p>在独立博客世界里偶遇的一些同行者。如需交换友链或更新地址，欢迎来信 <a href="mailto:${esc(CONFIG.email)}" style="border-bottom:1px solid var(--line-strong);">${esc(CONFIG.email)}</a>。</p>
      </header>
      <div class="links-grid">
        ${activeLinks.map(l => {
          let host = l.url;
          try { host = new URL(l.url).hostname; } catch {}
          return `
        <a class="link-row" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
          <div class="link-row-head">
            <span class="link-title">${esc(l.title)}</span>
            <span class="arr">↗</span>
          </div>
          ${l.description ? `<div class="link-desc">${esc(l.description)}</div>` : ''}
          <div class="link-host">${esc(host)}</div>
        </a>`;
        }).join('')}
      </div>
      ${archivedLinks.length ? `
      <details class="archive-links-details">
        <summary>历史友链记录（${archivedLinks.length} 个站点迁移时暂无法访问，折叠保留）</summary>
        <ul>
          ${archivedLinks.map(l => `<li>${esc(l.title)} — ${esc(l.url)}</li>`).join('')}
        </ul>
      </details>` : ''}
      <div class="site-exchange-note">
        <div>本站名称：<code>${esc(CONFIG.title)}</code></div>
        <div>站点简介：<code>${esc(CONFIG.tagline)}</code></div>
        <div>站点地址：<code>${esc(SITE_URL)}/</code></div>
        <div>联系邮箱：<code>${esc(CONFIG.email)}</code></div>
      </div>
    </div>
  `;
  writeOut('links/index.html', layout({
    title: '友链',
    description: `${CONFIG.title} 的友情链接。`,
    pageKey: 'links',
    canonicalPath: '/links/',
    body: linksBody
  }));

  // 8. About Page
  const aboutRaw = fs.readFileSync(path.join(ROOT, 'content', 'pages', 'about.md'), 'utf8');
  const { data: aboutMeta, content: aboutMd } = parseFrontmatter(aboutRaw);
  const aboutRendered = renderMarkdown(aboutMd);
  const aboutBody = `
    <div class="wrap-reading">
      <header class="page-head">
        <h1>${esc(aboutMeta.title || '关于')}</h1>
        <p>${esc(aboutMeta.subtitle || CONFIG.tagline)}</p>
      </header>
      <div class="prose" style="padding-bottom: 2.5rem;">
        ${aboutRendered.html}
      </div>
    </div>
  `;
  writeOut('about/index.html', layout({
    title: '关于',
    description: `关于 ${CONFIG.title} 与这个个人主页。`,
    pageKey: 'about',
    canonicalPath: '/about/',
    body: aboutBody
  }));

  // 9. 404 Page
  writeOut('404.html', layout({
    title: '页面未找到',
    description: '页面未找到',
    pageKey: '404',
    canonicalPath: '/404.html',
    body: `
      <div class="wrap-reading" style="padding: 6rem 0; text-align: center;">
        <h1 style="font-size: 2.6rem; margin-bottom: 0.7rem;">404</h1>
        <p style="color: var(--muted); margin-bottom: 1.6rem;">这页文字似乎不在原地了。</p>
        <a href="${esc(withBase('/'))}" style="color: var(--accent); border-bottom: 1px solid var(--accent);">返回首页 →</a>
      </div>
    `
  }));

  // 10. Search index, RSS, Sitemap, robots.txt, .nojekyll
  const searchIndex = posts.map(p => ({
    slug: p.slug,
    title: p.title,
    date: p.date,
    category: p.category,
    categoryLabel: p.categoryLabel,
    tags: p.tags,
    summary: p.summary,
    excerpt: p.excerpt
  }));
  writeOut('search-index.json', JSON.stringify(searchIndex));

  const rssItems = posts.slice(0, 30).map(p => `
    <item>
      <title>${xmlEsc(p.title)}</title>
      <link>${xmlEsc(`${SITE_URL}/posts/${p.slug}/`)}</link>
      <guid isPermaLink="true">${xmlEsc(`${SITE_URL}/posts/${p.slug}/`)}</guid>
      <pubDate>${new Date(`${p.date}T08:00:00+08:00`).toUTCString()}</pubDate>
      <category>${xmlEsc(p.categoryLabel)}</category>
      <description>${xmlEsc(p.summary)}</description>
    </item>`).join('');
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEsc(CONFIG.title)}</title>
    <link>${xmlEsc(`${SITE_URL}/`)}</link>
    <description>${xmlEsc(CONFIG.description)}</description>
    <language>zh-cn</language>
    <atom:link href="${xmlEsc(`${SITE_URL}/rss.xml`)}" rel="self" type="application/rss+xml" />
    ${rssItems}
  </channel>
</rss>`;
  writeOut('rss.xml', rss);

  const sitemapUrls = [
    `${SITE_URL}/`,
    `${SITE_URL}/posts/`,
    `${SITE_URL}/gallery/`,
    `${SITE_URL}/links/`,
    `${SITE_URL}/about/`,
    ...posts.map(p => `${SITE_URL}/posts/${p.slug}/`)
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map(u => `  <url><loc>${xmlEsc(u)}</loc></url>`).join('\n')}
</urlset>`;
  writeOut('sitemap.xml', sitemap);
  writeOut('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  writeOut('.nojekyll', '');

  // Audit: verify local /assets/ image references exist
  const missingAssets = [];
  const walkHtml = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walkHtml(full);
      else if (e.name.endsWith('.html')) {
        const html = fs.readFileSync(full, 'utf8');
        for (const m of html.matchAll(/src="([^"]+)"/g)) {
          const src = m[1];
          if (src.startsWith(`${BASE}/assets/`)) {
            const local = path.join(DIST, src.slice(BASE.length + 1));
            if (!fs.existsSync(local)) missingAssets.push({ page: path.relative(DIST, full), src });
          }
        }
      }
    }
  };
  walkHtml(DIST);

  console.log(`Built ${posts.length} posts, ${allPhotos.length} gallery photos, ${activeLinks.length} active links in ${Date.now() - t0} ms.`);
  console.log(`Missing assets: ${missingAssets.length}`);
  if (missingAssets.length) {
    console.error({ missingAssets });
    process.exit(1);
  }
}

build();
