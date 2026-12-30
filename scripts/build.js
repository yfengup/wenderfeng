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
  // Protect fenced code blocks and inline code from math substitution
  const codeTokens = [];
  let safe = md.replace(/(```[\s\S]*?```|~~~~[\s\S]*?~~~~|`[^`\n]+`)/g, (m) => {
    const key = `@@CODE_TOKEN_${codeTokens.length}@@`;
    codeTokens.push(m);
    return key;
  });

  // Block math $$...$$
  safe = safe.replace(/\$\$\r?\n([\s\S]*?)\r?\n\$\$/g, (_, expr) => {
    hasMath = true;
    try {
      return `\n${katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })}\n`;
    } catch {
      return `\n<pre>${esc(expr)}</pre>\n`;
    }
  });

  // Inline math $...$ (avoid matching currency like $100)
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
    let base = clean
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
      let highlighted = '';
      if (cleanLang && hljs.getLanguage(cleanLang)) {
        highlighted = hljs.highlight(text, { language: cleanLang }).value;
      } else {
        highlighted = esc(text);
      }
      const label = cleanLang || 'text';
      return `<div class="code-block"><div class="code-head"><span>${esc(label)}</span><button class="copy-btn" type="button">复制</button></div><pre><code class="hljs">${highlighted}</code></pre></div>\n`;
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
  return CONFIG.categories[catKey] || { label: catKey || '随笔', en: catKey || 'Note', desc: '' };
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
  <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@500;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${esc(withBase('/assets/style.css'))}">
  ${hasMath ? `<link rel="stylesheet" href="${esc(withBase('/assets/katex/katex.min.css'))}">` : ''}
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
<body>
  ${showProgress ? '<div class="reading-progress" aria-hidden="true"></div>' : ''}
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="${esc(withBase('/'))}">
        <img class="brand-avatar" src="${esc(withBase(CONFIG.avatar))}" alt="${esc(CONFIG.author)}" width="28" height="28">
        <span>${esc(CONFIG.title)}</span>
      </a>
      <div class="nav-group">
        <nav aria-label="主导航">
          <ul class="main-nav">
            ${nav.map(n => `<li><a href="${esc(withBase(n.href))}"${pageKey === n.key ? ' aria-current="page"' : ''}>${esc(n.label)}</a></li>`).join('\n            ')}
          </ul>
        </nav>
        <button id="search-open" class="icon-btn" type="button" aria-label="搜索文章">搜索 <kbd>/</kbd></button>
        <button id="theme-toggle" class="icon-btn" type="button" aria-label="切换浅色或深色主题">☾</button>
      </div>
    </div>
  </header>

  <main id="main">
    ${body}
  </main>

  <footer class="site-footer">
    <div class="wrap footer-inner">
      <div>© ${CONFIG.since}–${nowYear} ${esc(CONFIG.author)} (${esc(CONFIG.authorZh)}) · ${esc(CONFIG.tagline)}</div>
      <div class="footer-links">
        <a href="mailto:${esc(CONFIG.email)}">Email</a>
        <a href="${esc(withBase('/rss.xml'))}">RSS</a>
        <a href="${esc(withBase('/posts/'))}">归档</a>
      </div>
    </div>
  </footer>

  <div id="search-modal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="全站搜索">
    <div class="search-modal">
      <div class="search-modal-head">
        <input type="search" placeholder="搜索文章标题、标签或正文关键词…" autocomplete="off">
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
    const slug = data.slug || file.replace(/\.md$/, '');
    const stats = calcReadingStats(content);
    const rendered = renderMarkdown(content);
    const category = data.category || 'Experience';
    const summary = data.summary || stats.plain.slice(0, 120) + (stats.plain.length > 120 ? '…' : '');
    return {
      slug,
      title: data.title || slug,
      date: String(data.date || '2023-01-01'),
      year: String(data.date || '2023-01-01').slice(0, 4),
      category,
      categoryLabel: catInfo(category).label,
      tags: Array.isArray(data.tags) ? data.tags : [],
      summary,
      cover: data.cover || '',
      wordCount: stats.total,
      readMinutes: stats.minutes,
      excerpt: stats.plain.slice(0, 260),
      html: rendered.html,
      toc: rendered.toc,
      hasMath: rendered.hasMath
    };
  });

  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

  // Copy KaTeX assets only if at least one page renders math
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

  // Category & tag counts
  const catCounts = {};
  const tagCounts = {};
  for (const p of posts) {
    catCounts[p.category] = (catCounts[p.category] || 0) + 1;
    for (const t of p.tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
  }
  const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  // 3. Home page
  const featured = [];
  for (const s of (CONFIG.featuredSlugs || [])) {
    const found = posts.find(p => p.slug === s);
    if (found) featured.push(found);
  }
  for (const p of posts) {
    if (featured.length >= 4) break;
    if (!featured.includes(p)) featured.push(p);
  }
  const recentPosts = posts.slice(0, 10);

  const homeBody = `
    <section class="wrap hero-wrap">
      <div class="hero-card">
        <div class="hero-banner">
          <img src="${esc(withBase(CONFIG.cover))}" alt="封面背景">
        </div>
        <div class="hero-body">
          <img class="hero-avatar" src="${esc(withBase(CONFIG.avatar))}" alt="${esc(CONFIG.author)}" width="96" height="96">
          <div class="hero-content">
            <div class="hero-title-row">
              <h1>${esc(CONFIG.author)}</h1>
              <span class="hero-zh">${esc(CONFIG.authorZh)}</span>
            </div>
            <p class="hero-tagline">${esc(CONFIG.tagline)}</p>
            <p class="hero-bio">${esc(CONFIG.bio)}</p>
            <div class="hero-footer">
              <div class="hero-stats">
                <span><strong>${posts.length}</strong> 篇文章</span>
                <span><strong>${Object.keys(catCounts).length}</strong> 个专栏</span>
                <span><strong>${sortedTags.length}</strong> 个标签</span>
                <span>始于 <strong>${CONFIG.since}</strong></span>
              </div>
              <div class="hero-actions">
                <a class="btn btn-primary" href="${esc(withBase('/posts/'))}">浏览全部文章</a>
                <a class="btn" href="${esc(withBase('/about/'))}">关于我</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap home-section">
      <div class="section-head">
        <h2>精选文章</h2>
        <a class="section-more" href="${esc(withBase('/posts/'))}">全部文章 →</a>
      </div>
      <div class="featured-grid">
        ${featured.map(p => `
        <article class="post-card">
          <div class="post-card-meta">
            <span class="cat-pill" data-cat="${esc(p.category)}">${esc(p.categoryLabel)}</span>
            <time datetime="${esc(p.date)}">${esc(p.date)}</time>
            <span>· 约 ${p.readMinutes} 分钟</span>
          </div>
          <h3><a href="${esc(withBase(`/posts/${p.slug}/`))}">${esc(p.title)}</a></h3>
          <p class="post-card-summary">${esc(p.summary)}</p>
        </article>`).join('')}
      </div>
    </section>

    <section class="wrap home-section">
      <div class="section-head">
        <h2>专栏分类</h2>
      </div>
      <div class="cat-grid">
        ${Object.entries(CONFIG.categories).map(([key, meta]) => `
        <a class="cat-card" href="${esc(withBase(`/posts/?cat=${encodeURIComponent(key)}`))}">
          <div class="cat-card-top">
            <h3>${esc(meta.label)}</h3>
            <span class="cat-count">${catCounts[key] || 0} 篇</span>
          </div>
          <p>${esc(meta.desc)}</p>
        </a>`).join('')}
      </div>
    </section>

    <section class="wrap home-section">
      <div class="section-head">
        <h2>最近更新</h2>
        <a class="section-more" href="${esc(withBase('/posts/'))}">查看全部 ${posts.length} 篇 →</a>
      </div>
      <ul class="post-list">
        ${recentPosts.map(p => `
        <li class="post-row">
          <time class="post-row-date" datetime="${esc(p.date)}">${esc(p.date)}</time>
          <div class="post-row-main">
            <a class="post-row-title" href="${esc(withBase(`/posts/${p.slug}/`))}">${esc(p.title)}</a>
            ${p.summary ? `<div class="post-row-sub">${esc(p.summary)}</div>` : ''}
          </div>
          <div class="post-row-right">
            <span class="cat-pill" data-cat="${esc(p.category)}">${esc(p.categoryLabel)}</span>
            <span class="read-time">${p.readMinutes} min</span>
          </div>
        </li>`).join('')}
      </ul>
    </section>

    <section class="wrap home-section">
      <div class="notice-box">
        <p>${esc(CONFIG.notice)}</p>
        <a class="btn" href="mailto:${esc(CONFIG.email)}">发邮件交流</a>
      </div>
    </section>
  `;
  writeOut('index.html', layout({
    title: '',
    description: CONFIG.description,
    pageKey: 'home',
    canonicalPath: '/',
    body: homeBody
  }));

  // 4. Posts Archive page
  const byYear = new Map();
  for (const p of posts) {
    if (!byYear.has(p.year)) byYear.set(p.year, []);
    byYear.get(p.year).push(p);
  }
  const archiveBody = `
    <div class="wrap">
      <header class="page-header">
        <h1>文章归档</h1>
        <p>收录 ${CONFIG.since} 年以来的全部 ${posts.length} 篇公开记录，支持按专栏、标签与关键词实时筛选。</p>
      </header>

      <div class="filter-bar">
        <div class="filter-top">
          <div class="filter-tabs" role="tablist" aria-label="专栏筛选">
            <button class="filter-tab active" type="button" data-filter-cat="all">全部 (${posts.length})</button>
            ${Object.entries(CONFIG.categories).map(([key, meta]) => `
            <button class="filter-tab" type="button" data-filter-cat="${esc(key)}">${esc(meta.label)} (${catCounts[key] || 0})</button>`).join('')}
          </div>
          <div class="search-box">
            <input id="archive-search" type="search" placeholder="筛选标题、摘要或标签…" aria-label="筛选文章">
          </div>
        </div>
        <div class="tag-cloud" aria-label="热门标签">
          ${sortedTags.slice(0, 24).map(([tag, cnt]) => `<button class="tag-chip" type="button" data-filter-tag="${esc(tag)}">#${esc(tag)} (${cnt})</button>`).join('')}
        </div>
        <div id="filter-status" class="filter-status">共 ${posts.length} 篇文章</div>
      </div>

      <div id="posts-archive">
        ${[...byYear.entries()].map(([year, list]) => `
        <section class="year-section">
          <h2 class="year-heading">${esc(year)} <span>${list.length} 篇</span></h2>
          <ul class="post-list">
            ${list.map(p => `
            <li class="post-row"
                data-cat="${esc(p.category)}"
                data-tags="${esc(p.tags.join('|'))}"
                data-search="${esc(`${p.title} ${p.summary} ${p.tags.join(' ')} ${p.categoryLabel}`)}">
              <time class="post-row-date" datetime="${esc(p.date)}">${esc(p.date)}</time>
              <div class="post-row-main">
                <a class="post-row-title" href="${esc(withBase(`/posts/${p.slug}/`))}">${esc(p.title)}</a>
                ${p.summary ? `<div class="post-row-sub">${esc(p.summary)}</div>` : ''}
              </div>
              <div class="post-row-right">
                <span class="cat-pill" data-cat="${esc(p.category)}">${esc(p.categoryLabel)}</span>
                <span class="read-time">${p.readMinutes} min</span>
              </div>
            </li>`).join('')}
          </ul>
        </section>`).join('')}
      </div>
    </div>
  `;
  writeOut('posts/index.html', layout({
    title: '文章',
    description: `Wender Feng 的全部文章归档，共 ${posts.length} 篇。`,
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
      <div class="wrap article-shell">
        <div class="article-layout${hasToc ? '' : ' no-toc'}">
          <article>
            <header class="article-header">
              <div class="breadcrumb">
                <a href="${esc(withBase('/'))}">首页</a>
                <span>/</span>
                <a href="${esc(withBase(`/posts/?cat=${encodeURIComponent(p.category)}`))}">${esc(p.categoryLabel)}</a>
              </div>
              <h1>${esc(p.title)}</h1>
              <div class="article-meta">
                <time datetime="${esc(p.date)}">${esc(p.date)}</time>
                <span>·</span>
                <span class="cat-pill" data-cat="${esc(p.category)}">${esc(p.categoryLabel)}</span>
                <span>·</span>
                <span>约 ${p.wordCount} 字</span>
                <span>·</span>
                <span>阅读约 ${p.readMinutes} 分钟</span>
              </div>
              ${p.tags.length ? `<div class="article-tags">${p.tags.map(t => `<a href="${esc(withBase(`/posts/?tag=${encodeURIComponent(t)}`))}">#${esc(t)}</a>`).join('')}</div>` : ''}
            </header>
            ${p.cover ? `<figure class="article-cover"><img src="${esc(withBase(p.cover))}" alt="${esc(p.title)}"></figure>` : ''}
            <div class="prose">
              ${p.html}
            </div>
            <nav class="post-nav" aria-label="相邻文章">
              <div>
                ${newer ? `<a class="post-nav-card" href="${esc(withBase(`/posts/${newer.slug}/`))}"><span class="post-nav-label">← 较新一篇</span><span class="post-nav-title">${esc(newer.title)}</span></a>` : ''}
              </div>
              <div>
                ${older ? `<a class="post-nav-card post-nav-next" href="${esc(withBase(`/posts/${older.slug}/`))}"><span class="post-nav-label">较早一篇 →</span><span class="post-nav-title">${esc(older.title)}</span></a>` : ''}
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
  const galleryPath = path.join(ROOT, 'content', 'gallery.json');
  const gallery = fs.existsSync(galleryPath) ? JSON.parse(fs.readFileSync(galleryPath, 'utf8')) : [];
  const allPhotos = gallery.flatMap(a => (a.photos || []).map(ph => ({ ...ph, albumKey: a.key, albumLabel: a.label })));
  const galleryBody = `
    <div class="wrap">
      <header class="page-header">
        <h1>相册</h1>
        <p>记录走过的风景与值得留存的生活片段，点击图片可放大浏览。</p>
      </header>
      <div class="filter-tabs" style="margin-bottom: 1.4rem;">
        <button class="filter-tab active" type="button" data-album="all">全部 (${allPhotos.length})</button>
        ${gallery.filter(a => (a.photos || []).length > 0).map(a => `
        <button class="filter-tab" type="button" data-album="${esc(a.key)}">${esc(a.label)} (${a.photos.length})</button>`).join('')}
      </div>
      ${allPhotos.length ? `
      <div id="gallery-grid" class="gallery-grid">
        ${allPhotos.map(ph => `
        <figure class="gallery-item" data-album="${esc(ph.albumKey)}" data-caption="${esc(ph.caption)}">
          <img src="${esc(withBase(ph.src))}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
          <figcaption><span>${esc(ph.caption)}</span><span>${esc(ph.albumLabel)}</span></figcaption>
        </figure>`).join('')}
      </div>` : '<p class="filter-status">相册整理中，稍后补充照片。</p>'}
    </div>
  `;
  writeOut('gallery/index.html', layout({
    title: '相册',
    description: 'Wender Feng 的个人相册与生活影像记录。',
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
    <div class="wrap">
      <header class="page-header">
        <h1>友链</h1>
        <p>在独立博客世界里偶遇的一些同行者。如需交换友链或更新地址，欢迎发邮件至 <a href="mailto:${esc(CONFIG.email)}">${esc(CONFIG.email)}</a>。</p>
      </header>
      <div class="links-grid">
        ${activeLinks.map(l => {
          let host = l.url;
          try { host = new URL(l.url).hostname; } catch {}
          const badge = (l.title || host).trim().slice(0, 1).toUpperCase();
          return `
        <a class="link-card" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
          <div class="link-badge">${esc(badge)}</div>
          <div class="link-info">
            <div class="link-title">${esc(l.title)}</div>
            ${l.description ? `<div class="link-desc">${esc(l.description)}</div>` : ''}
            <div class="link-host">${esc(host)} ↗</div>
          </div>
        </a>`;
        }).join('')}
      </div>
      ${archivedLinks.length ? `
      <details class="toggle-block" style="margin-bottom:2rem;padding:0.85rem 1.1rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);">
        <summary style="cursor:pointer;color:var(--muted);font-size:0.9rem;">历史友链记录（${archivedLinks.length} 个站点迁移时暂无法访问，已折叠保留记录）</summary>
        <ul style="margin:0.8rem 0 0;padding-left:1.3rem;color:var(--muted);font-size:0.86rem;">
          ${archivedLinks.map(l => `<li>${esc(l.title)} — <code>${esc(l.url)}</code></li>`).join('')}
        </ul>
      </details>` : ''}
      <div class="notice-box">
        <p><strong>本站信息</strong>：名称 <code>${esc(CONFIG.title)}</code> · 简介 <code>${esc(CONFIG.tagline)}</code> · 地址 <code>${esc(SITE_URL)}/</code></p>
        <a class="btn" href="mailto:${esc(CONFIG.email)}">申请友链</a>
      </div>
    </div>
  `;
  writeOut('links/index.html', layout({
    title: '友链',
    description: 'Wender Feng 的友情链接页面。',
    pageKey: 'links',
    canonicalPath: '/links/',
    body: linksBody
  }));

  // 8. About Page
  const aboutRaw = fs.readFileSync(path.join(ROOT, 'content', 'pages', 'about.md'), 'utf8');
  const { data: aboutMeta, content: aboutMd } = parseFrontmatter(aboutRaw);
  const aboutRendered = renderMarkdown(aboutMd);
  const aboutBody = `
    <div class="wrap-narrow">
      <header class="page-header">
        <h1>${esc(aboutMeta.title || '关于')}</h1>
        <p>${esc(aboutMeta.subtitle || CONFIG.tagline)}</p>
      </header>
      <div class="about-card">
        <img src="${esc(withBase(CONFIG.avatar))}" alt="${esc(CONFIG.author)}" width="72" height="72">
        <div>
          <h2 style="font-size:1.18rem;margin-bottom:0.2rem;">${esc(CONFIG.author)} · ${esc(CONFIG.authorZh)}</h2>
          <p style="font-size:0.9rem;color:var(--muted);margin:0;">${esc(CONFIG.tagline)}</p>
        </div>
      </div>
      <div class="prose" style="padding-bottom:2rem;">
        ${aboutRendered.html}
      </div>
    </div>
  `;
  writeOut('about/index.html', layout({
    title: '关于',
    description: '关于 Wender Feng（丰雨）与这个个人主页。',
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
      <div class="wrap-narrow" style="padding: 5rem 0; text-align: center;">
        <h1 style="font-size: 3rem; margin-bottom: 0.6rem;">404</h1>
        <p style="color: var(--muted); margin-bottom: 1.6rem;">这个页面可能已经搬家或不存在了。</p>
        <a class="btn btn-primary" href="${esc(withBase('/'))}">返回首页</a>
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
  let missingAssets = [];
  const checkHtmlImages = (htmlFile) => {
    const html = fs.readFileSync(htmlFile, 'utf8');
    const matches = html.matchAll(/src="([^"]+)"/g);
    for (const m of matches) {
      const src = m[1];
      if (src.startsWith(`${BASE}/assets/`)) {
        const local = path.join(DIST, src.slice(BASE.length + 1));
        if (!fs.existsSync(local)) missingAssets.push({ page: path.relative(DIST, htmlFile), src });
      }
    }
  };
  const walkHtml = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walkHtml(full);
      else if (e.name.endsWith('.html')) checkHtmlImages(full);
    }
  };
  walkHtml(DIST);

  console.log(`Built ${posts.length} posts, ${allPhotos.length} gallery photos, ${activeLinks.length} active links in ${Date.now() - t0} ms.`);
  console.log(`KaTeX math used: ${anyMath}, missing local assets: ${missingAssets.length}`);
  if (missingAssets.length) {
    console.error('Missing assets:', missingAssets.slice(0, 10));
    process.exit(1);
  }
}

build();
