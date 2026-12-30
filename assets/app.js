(() => {
  const BASE = document.documentElement.dataset.base || '';

  // 1. Header subtle hairline on scroll
  const header = document.querySelector('.site-header');
  const syncHeader = () => {
    if (header) header.classList.toggle('scrolled', window.scrollY > 12);
  };
  window.addEventListener('scroll', syncHeader, { passive: true });
  syncHeader();

  // 2. Theme toggle
  const themeBtn = document.getElementById('theme-toggle');
  const setTheme = (t) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('wf-theme', t); } catch {}
    if (themeBtn) {
      themeBtn.setAttribute('aria-label', t === 'dark' ? '切换到浅色模式' : '切换到深色模式');
    }
  };
  setTheme(document.documentElement.dataset.theme || 'light');
  themeBtn?.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });

  // 3. Reading progress & TOC scrollspy
  const progressBar = document.querySelector('.reading-progress');
  const tocLinks = [...document.querySelectorAll('.toc-list a')];
  const headings = tocLinks
    .map(a => document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1))))
    .filter(Boolean);

  const onScroll = () => {
    if (progressBar) {
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      const pct = total > 0 ? Math.min(100, Math.max(0, (window.scrollY / total) * 100)) : 0;
      progressBar.style.width = `${pct}%`;
    }
    if (headings.length) {
      let activeId = headings[0].id;
      const threshold = window.scrollY + 120;
      for (const el of headings) {
        if (el.offsetTop <= threshold) activeId = el.id;
      }
      tocLinks.forEach(a => {
        const target = decodeURIComponent(a.getAttribute('href').slice(1));
        a.classList.toggle('active', target === activeId);
      });
    }
  };
  if (progressBar || headings.length) {
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // 4. Copy code buttons
  document.querySelectorAll('.copy-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.code-block')?.querySelector('pre code')?.textContent || '';
      try {
        await navigator.clipboard.writeText(code);
        const orig = btn.textContent;
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = orig; }, 1600);
      } catch {}
    });
  });

  // 5. Image Lightbox (for prose & gallery)
  const lightbox = document.getElementById('lightbox');
  if (lightbox) {
    const lbImg = lightbox.querySelector('img');
    const lbCap = lightbox.querySelector('.lightbox-caption');
    const lbPrev = lightbox.querySelector('.lightbox-prev');
    const lbNext = lightbox.querySelector('.lightbox-next');
    const lbClose = lightbox.querySelector('.lightbox-close');
    let group = [];
    let idx = 0;

    const show = (i) => {
      idx = (i + group.length) % group.length;
      const item = group[idx];
      lbImg.src = item.src;
      lbImg.alt = item.caption || '';
      lbCap.textContent = item.caption || '';
      lbPrev.style.display = group.length > 1 ? 'grid' : 'none';
      lbNext.style.display = group.length > 1 ? 'grid' : 'none';
      lightbox.classList.add('open');
      document.body.style.overflow = 'hidden';
    };
    const close = () => {
      lightbox.classList.remove('open');
      document.body.style.overflow = '';
    };

    document.addEventListener('click', (e) => {
      const fig = e.target.closest('.gallery-item');
      if (fig) {
        const visible = [...document.querySelectorAll('.gallery-item:not([hidden])')];
        group = visible.map(el => ({
          src: el.querySelector('img').src,
          caption: el.dataset.caption || ''
        }));
        show(visible.indexOf(fig));
        return;
      }
      const img = e.target.closest('.prose img');
      if (img) {
        const imgs = [...document.querySelectorAll('.prose img')];
        group = imgs.map(el => ({ src: el.src, caption: el.alt || '' }));
        show(imgs.indexOf(img));
      }
    });

    lbClose?.addEventListener('click', close);
    lbPrev?.addEventListener('click', () => show(idx - 1));
    lbNext?.addEventListener('click', () => show(idx + 1));
    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) close(); });
    document.addEventListener('keydown', (e) => {
      if (!lightbox.classList.contains('open')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft' && group.length > 1) show(idx - 1);
      else if (e.key === 'ArrowRight' && group.length > 1) show(idx + 1);
    });
  }

  // 6. Global Search Modal
  const searchModal = document.getElementById('search-modal');
  const searchOpen = document.getElementById('search-open');
  if (searchModal) {
    const input = searchModal.querySelector('input');
    const resultsEl = searchModal.querySelector('.search-results');
    let indexData = null;

    const loadIndex = async () => {
      if (indexData) return indexData;
      const res = await fetch(`${BASE}/search-index.json`);
      indexData = await res.json();
      return indexData;
    };

    const renderResults = (q) => {
      if (!indexData) return;
      const kw = q.trim().toLowerCase();
      const matched = kw
        ? indexData.filter(p =>
            p.title.toLowerCase().includes(kw) ||
            (p.summary || '').toLowerCase().includes(kw) ||
            (p.tags || []).some(t => t.toLowerCase().includes(kw)) ||
            (p.excerpt || '').toLowerCase().includes(kw)
          ).slice(0, 20)
        : indexData.slice(0, 8);

      if (!matched.length) {
        resultsEl.innerHTML = '<div class="search-empty">没有找到匹配的文章</div>';
        return;
      }
      resultsEl.innerHTML = matched.map(p => `
        <a class="search-item" href="${BASE}/posts/${p.slug}/">
          <div class="search-item-title">${p.title}</div>
          <div class="search-item-meta">${p.date.replace(/-/g, '.')} · ${p.categoryLabel}${p.summary ? ` · ${p.summary}` : ''}</div>
        </a>
      `).join('');
    };

    const openSearch = async () => {
      searchModal.classList.add('open');
      input.focus();
      input.select();
      await loadIndex();
      renderResults(input.value);
    };
    const closeSearch = () => searchModal.classList.remove('open');

    searchOpen?.addEventListener('click', openSearch);
    searchModal.addEventListener('click', (e) => { if (e.target === searchModal) closeSearch(); });
    input.addEventListener('input', () => renderResults(input.value));
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA')) {
        e.preventDefault();
        openSearch();
      } else if (e.key === 'Escape' && searchModal.classList.contains('open')) {
        closeSearch();
      }
    });
  }

  // 7. Archive filters & collapsible tag drawer
  const archiveRoot = document.getElementById('posts-archive');
  if (archiveRoot) {
    const catBtns = [...document.querySelectorAll('[data-filter-cat]')];
    const tagBtns = [...document.querySelectorAll('[data-filter-tag]')];
    const tagToggle = document.getElementById('tag-drawer-toggle');
    const tagDrawer = document.getElementById('tag-drawer');
    const searchInput = document.getElementById('archive-search');
    const statusEl = document.getElementById('filter-status');
    const rows = [...archiveRoot.querySelectorAll('.book-row')];
    const years = [...archiveRoot.querySelectorAll('.year-group')];

    const params = new URLSearchParams(window.location.search);
    let activeCat = params.get('cat') || 'all';
    let activeTag = params.get('tag') || '';

    if (activeTag && tagDrawer && tagToggle) {
      tagDrawer.hidden = false;
      tagToggle.setAttribute('aria-expanded', 'true');
    }
    tagToggle?.addEventListener('click', () => {
      if (!tagDrawer) return;
      tagDrawer.hidden = !tagDrawer.hidden;
      tagToggle.setAttribute('aria-expanded', String(!tagDrawer.hidden));
    });

    const apply = () => {
      const q = (searchInput?.value || '').trim().toLowerCase();
      let shown = 0;
      rows.forEach(row => {
        const matchCat = activeCat === 'all' || row.dataset.cat === activeCat;
        const tags = (row.dataset.tags || '').split('|').filter(Boolean);
        const matchTag = !activeTag || tags.includes(activeTag);
        const hay = (row.dataset.search || '').toLowerCase();
        const matchQ = !q || hay.includes(q);
        const ok = matchCat && matchTag && matchQ;
        row.hidden = !ok;
        if (ok) shown++;
      });
      years.forEach(sec => {
        const any = [...sec.querySelectorAll('.book-row')].some(r => !r.hidden);
        sec.hidden = !any;
      });
      catBtns.forEach(b => b.classList.toggle('active', b.dataset.filterCat === activeCat));
      tagBtns.forEach(b => b.classList.toggle('active', b.dataset.filterTag === activeTag));
      if (statusEl) {
        const tagNote = activeTag ? ` · 标签 #${activeTag}` : '';
        statusEl.textContent = shown === rows.length && !activeTag
          ? `共 ${shown} 篇`
          : `筛选出 ${shown} / ${rows.length} 篇${tagNote}`;
      }
    };

    catBtns.forEach(btn => btn.addEventListener('click', () => {
      activeCat = btn.dataset.filterCat;
      apply();
    }));
    tagBtns.forEach(btn => btn.addEventListener('click', () => {
      activeTag = activeTag === btn.dataset.filterTag ? '' : btn.dataset.filterTag;
      apply();
    }));
    searchInput?.addEventListener('input', apply);
    apply();
  }

  // 8. Gallery album filter
  const galleryRoot = document.getElementById('gallery-grid');
  if (galleryRoot) {
    const tabs = [...document.querySelectorAll('[data-album]')];
    const items = [...galleryRoot.querySelectorAll('.gallery-item')];
    tabs.forEach(tab => tab.addEventListener('click', () => {
      const target = tab.dataset.album;
      tabs.forEach(t => t.classList.toggle('active', t === tab));
      items.forEach(item => {
        item.hidden = target !== 'all' && item.dataset.album !== target;
      });
    }));
  }
})();
