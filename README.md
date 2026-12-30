# Wender Feng

Wender Feng 的个人主页与博客，发布在 [yfengup.github.io/wenderfeng](https://yfengup.github.io/wenderfeng/)。

全站采用 Markdown + 静态站点构建，所有文章与配图保存在本仓库内，通过 GitHub Actions 自动构建并部署到 GitHub Pages。

## 目录结构

- `site.config.json`：站点标题、签名、邮箱、头条文章、片刻随想与旧文拾遗配置
- `content/posts/`：所有 Markdown 文章（带 YAML frontmatter）
- `content/pages/about.md`：关于页面正文
- `content/gallery.json`：相册照片索引
- `content/links.json`：友链列表
- `assets/`：样式、脚本、图标与全部本地图片
- `scripts/build.js`：静态站点构建脚本（输出至 `dist/`）

## 如何发布新文章

1. 在 `content/posts/` 新建 Markdown 文件，例如 `2026-12-31-my-note.md`：

```markdown
---
title: "文章标题"
date: "2026-12-31"
slug: "2026-12-31-my-note"
category: "Experience"
tags: ["生活", "随笔"]
summary: "一句话摘要，用于列表与 RSS 展示。"
---

正文内容……
```

`category` 可选：`Experience`（生活）、`Learning`（学习）、`Tech`（技术）。

2. 如需配图，放到 `assets/images/posts/<slug>/`，正文通过 `![图片说明](/assets/images/posts/<slug>/pic.webp)` 引用。
3. 推送到 `main` 分支后，GitHub Actions 自动重建上线。

## 更新首页「片刻」或「本期头条」

直接编辑 `site.config.json` 中的 `moments`（片刻短句数组）或 `leadSlug`（头条文章 slug）并推送即可。

## 本地预览

```bash
npm install
npm run build
npm run serve
```

## 绑定自定义域名

若后续绑定自定义域名（例如 `example.com`）：

1. 在 `site.config.json` 中把 `siteUrl` 改为 `https://example.com`，把 `basePath` 改为 `""`。
2. 在仓库 `Settings → Pages` 中配置自定义域名并完成 DNS 解析即可。
