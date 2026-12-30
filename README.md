# Wender Feng · 个人主页

丰雨（Wender Feng）的个人主页与博客，发布在 [yfengup.github.io/wenderfeng](https://yfengup.github.io/wenderfeng/)。

全站采用 Markdown + 极简静态构建，所有文章与配图均保存在本仓库内，通过 GitHub Actions 自动构建部署到 GitHub Pages。

## 目录结构

- `site.config.json`：站点标题、简介、邮箱、专栏与精选文章配置
- `content/posts/`：所有 Markdown 文章（每篇带 YAML frontmatter）
- `content/pages/about.md`：关于页面正文
- `content/gallery.json`：相册照片索引
- `content/links.json`：友链列表
- `assets/images/`：头像、封面、文章配图与相册图片
- `scripts/build.js`：静态站点构建脚本（输出至 `dist/`）

## 如何写新文章

1. 在 `content/posts/` 新建文件，例如 `2026-12-31-my-note.md`：

```markdown
---
title: "文章标题"
date: "2026-12-31"
slug: "2026-12-31-my-note"
category: "Experience"
tags: ["生活", "随笔"]
summary: "一句话摘要，用于列表页与 RSS 展示。"
---

正文内容……
```

`category` 可选值：`Experience`（随笔与生活）、`Learning`（科研与学习）、`Tech`（折腾与技术）。

2. 如需插图，把图片放到 `assets/images/posts/<slug>/`，正文用 `![图片说明](/assets/images/posts/<slug>/pic.jpg)` 引用即可。
3. 推送到 `main` 分支后，GitHub Actions 会自动重新构建并上线。

## 本地预览

```bash
npm install
npm run build
npm run serve
```

打开终端提示的本地地址即可预览。

## 后续绑定自定义域名

如果之后购买或恢复自定义域名（例如 `example.com`）：

1. 在 `site.config.json` 中把 `siteUrl` 改为 `https://example.com`，把 `basePath` 改为 `""`。
2. 在仓库根目录或 `assets/` 中按 GitHub Pages 规范配置自定义域名并在仓库 Settings → Pages 中绑定即可。
