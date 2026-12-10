// Search-engine pages, written on every deploy by scripts/build-content.js.
//
// The main site (index.html) draws every booklet, post and case study with JavaScript
// and routes with #hashes. Google treats everything after a # as the same page, so to a
// search engine the whole library looks like one home page. This script writes a plain,
// fast, readable copy of each piece at read/<slug>/ (the full text, no JavaScript needed),
// plus an index at read/, sitemap.xml and robots.txt. Each copy links to the full
// interactive version (charts, decks, calculators) on the main site.
//
// Nothing here is edited by hand: change the content in /admin and redeploy.
const fs = require('fs');
const path = require('path');
const { marked } = require('./vendor/marked.min.js'); // same version the site loads (12.0.2)

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Markdown to plain text, for titles and meta descriptions.
const plain = s => String(s ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);
const list = v => (Array.isArray(v) ? v : []);
const inline = s => marked.parseInline(String(s ?? ''));
const md = s => {
  const text = String(s ?? '');
  return text.includes('\n') ? marked.parse(text) : `<p>${inline(text)}</p>`;
};

// Links inside content point at the interactive site (#booklet, #case-x, #post-x).
// On a read/ page, send them to the matching read/ page instead, or to the main site.
function fixLinks(html, routes, siteUrl) {
  return html.replace(/href="#([^"]*)"/g, (_, hash) => {
    const slug = routes[hash];
    return `href="${slug ? `../${slug}/` : `${siteUrl}#${hash}`}"`;
  }).replace(/(src|href)="(images|content)\//g, `$1="../../$2/`);
}

// The same widgets the site draws ("Build your own" blocks and ```msv-block fences),
// as simple HTML.
function renderBlock(b) {
  switch (b.type) {
    case 'text': return renderMarkdown(b.markdown);
    case 'image': return b.image ? `<figure><img src="${esc(b.image)}" alt="${esc(b.alt)}" loading="lazy" />${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ''}</figure>` : '';
    case 'callout': return `<aside class="callout">${b.heading ? `<strong>${inline(b.heading)}</strong>` : ''}${md(b.text)}</aside>`;
    case 'cards': return `<div class="cards">${list(b.items).map(i => `<div class="card"><h4>${inline(i.title)}</h4>${md(i.text)}</div>`).join('')}</div>`;
    case 'quote': return `<blockquote>${md(b.text)}${b.author ? `<cite>${inline(b.author)}</cite>` : ''}</blockquote>`;
    case 'metrics': return `<dl class="metrics">${list(b.items).map(i => `<div><dt>${inline(i.label)}</dt><dd>${inline(i.value)}</dd></div>`).join('')}</dl>`;
    case 'timeline': return `${b.title ? `<h4>${inline(b.title)}</h4>` : ''}<ol class="timeline">${list(b.steps).map(s => `<li><strong>${inline(s.phase || s.title)}</strong> ${inline(s.text)}</li>`).join('')}</ol>`;
    case 'listbox': return `<div class="listbox">${b.title ? `<h4>${inline(b.title)}</h4>` : ''}<ul>${list(b.items).map(i => `<li>${inline(i)}</li>`).join('')}</ul></div>`;
    case 'table': {
      const rows = list(b.rows).map(r => (Array.isArray(r) ? r : String(r).split('|')).map(c => String(c).trim()));
      return `<div class="table">${b.title ? `<h4>${inline(b.title)}</h4>` : ''}<table><thead><tr>${list(b.headers).map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>`
        + `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    default: return '';
  }
}
const FENCE = /^```msv-block[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm;
function renderMarkdown(text) {
  const widgets = [];
  const src = String(text ?? '').replace(FENCE, (_, json) => `\n<div data-w="${widgets.push(json) - 1}"></div>\n`);
  return marked.parse(src).replace(/<div data-w="(\d+)"><\/div>/g, (_, i) => {
    try { return renderBlock(JSON.parse(widgets[+i])); } catch (_) { return ''; }
  });
}

// Older chapter layouts (intuition, framework, ...) still display on the site; here we
// keep their text so nothing is lost, without their special layouts.
function renderChapter(c) {
  if (c.type === 'blocks') return list(c.blocks).map(renderBlock).join('\n');
  if (c.markdown !== undefined) return renderMarkdown(c.markdown);
  const parts = [];
  const walk = v => {
    if (typeof v === 'string' && v.trim()) parts.push(md(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!['type', 'icon', 'color'].includes(k)) walk(x); });
  };
  Object.entries(c).forEach(([k, v]) => { if (!['type', 'title', 'kicker'].includes(k)) walk(v); });
  return parts.join('\n');
}

const CSS = `:root{color-scheme:light dark;--bg:#f7f7f5;--fg:#1c1b19;--mute:#6b6a65;--line:#e2e0d9;--card:#fff;--accent:#c2410c}
@media (prefers-color-scheme:dark){:root{--bg:#121211;--fg:#ecebe7;--mute:#a3a29c;--line:#2e2d2a;--card:#1c1b19;--accent:#fb923c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.75 Georgia,'Source Serif 4',serif}
header.top,footer{font:14px/1.5 system-ui,sans-serif}header.top{border-bottom:1px solid var(--line);background:var(--card)}
.wrap{max-width:46rem;margin:0 auto;padding:0 1.25rem}header.top .wrap{display:flex;gap:1rem;justify-content:space-between;align-items:center;padding-top:.8rem;padding-bottom:.8rem}
a{color:var(--accent)}header.top a{color:var(--fg);text-decoration:none;font-weight:600}nav.crumbs{font:13px system-ui,sans-serif;color:var(--mute);margin:1.5rem 0 .5rem}nav.crumbs a{color:var(--mute)}
h1{font-size:2.2rem;line-height:1.2;margin:.3rem 0 .6rem}h2{font-size:1.5rem;line-height:1.3;margin:2.6rem 0 .6rem;padding-top:1.4rem;border-top:1px solid var(--line)}
h3,h4{line-height:1.35}.kicker{font:600 12px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.08em;color:var(--accent);margin:2.6rem 0 0}
.kicker+h2{border:0;margin-top:.2rem;padding-top:0}.lede{font-size:1.2rem;color:var(--mute)}.meta{font:13px system-ui,sans-serif;color:var(--mute)}
.cta{display:inline-block;margin:1rem 0;padding:.6rem 1rem;border-radius:999px;background:var(--fg);color:var(--bg)!important;font:600 14px system-ui,sans-serif;text-decoration:none}
img{max-width:100%;height:auto;border-radius:8px}figure{margin:1.5rem 0}figcaption{font:13px system-ui,sans-serif;color:var(--mute)}
table{border-collapse:collapse;width:100%;font:14px/1.5 system-ui,sans-serif}.table{overflow-x:auto;margin:1.5rem 0}th,td{border:1px solid var(--line);padding:.45rem .6rem;text-align:left;vertical-align:top}th{background:var(--card)}
.callout,.listbox,.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:.2rem 1rem;margin:1.2rem 0}
.cards{display:grid;gap:.8rem;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr))}.card h4{margin:.6rem 0 0}
.metrics{display:grid;gap:.8rem;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))}.metrics div{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:.6rem .8rem}
.metrics dt{font:12px system-ui,sans-serif;color:var(--mute)}.metrics dd{margin:0;font-size:1.4rem;font-weight:700}
blockquote{border-left:3px solid var(--accent);margin:1.5rem 0;padding:.1rem 1rem;font-style:italic}cite{font:13px system-ui,sans-serif;color:var(--mute)}
ul.library{list-style:none;padding:0}ul.library li{padding:.8rem 0;border-bottom:1px solid var(--line)}ul.library a{font-weight:600;text-decoration:none}ul.library p{margin:.2rem 0 0;color:var(--mute);font-size:.95rem}
footer{border-top:1px solid var(--line);margin-top:3rem;padding:1.5rem 0 3rem;color:var(--mute)}footer a{color:var(--mute)}`;

function page({ siteUrl, siteName, url, title, desc, image, type, jsonLd, body, depth }) {
  const up = '../'.repeat(depth);
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}" />
<meta name="author" content="Mathew Vadasseril" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="${type}" />
<meta property="og:site_name" content="${esc(siteName)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${siteUrl}${image}" />
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap"><a href="${up}../">${esc(siteName)}</a><a href="${up || './'}">All articles</a></div></header>
<main class="wrap">
${body}
</main>
<footer><div class="wrap">&copy; ${new Date().getFullYear()} Mathew Vadasseril · <a href="${siteUrl}">msvacads.com</a> · <a href="${up || './'}">All articles</a> · <a href="${siteUrl}#about">About</a></div></footer>
</body>
</html>
`;
}

module.exports = function buildSeo({ root, siteUrl, site, booklets, posts, cases, about, firstImage }) {
  const siteName = plain(site.siteName || 'Mathew - Blogs');
  const outDir = path.join(root, 'read');
  fs.rmSync(outDir, { recursive: true, force: true });

  const person = { '@type': 'Person', name: 'Mathew Vadasseril', url: `${siteUrl}read/about/` };
  const items = [
    ...booklets.map(b => ({ kind: 'Strategy booklet', slug: b.id, hash: b.id, title: b.title, desc: b.subtitle, src: b,
      label: b.volume ? (/^vol/i.test(b.volume) ? b.volume : `Vol. ${b.volume}`) : 'Strategy booklet', chapters: list(b.chapters) })),
    ...cases.map(c => ({ kind: 'Case study', slug: c.id, hash: `case-${c.id}`, title: c.title, desc: c.summary, src: c,
      label: [c.kind, c.event, c.year].filter(Boolean).join(' · '), chapters: list(c.chapters) })),
    ...posts.map(p => ({ kind: 'Blog post', slug: p.slug, hash: `post-${p.slug}`, title: p.title, desc: p.summary, src: p,
      label: p.date ? new Date(p.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Blog post',
      date: p.date, body: p.body })),
  ];
  const seen = new Set();
  for (const it of items) {
    if (seen.has(it.slug) || it.slug === 'about') throw new Error(`read/: two items share the slug "${it.slug}"`);
    seen.add(it.slug);
  }
  const routes = Object.fromEntries(items.map(it => [it.hash, it.slug]));
  routes.about = 'about';

  const write = (rel, html) => {
    fs.mkdirSync(path.join(outDir, rel), { recursive: true });
    fs.writeFileSync(path.join(outDir, rel, 'index.html'), html);
  };

  for (const it of items) {
    const url = `${siteUrl}read/${it.slug}/`;
    const desc = clip(plain(it.desc || (it.body || '').slice(0, 400)), 158);
    const full = `${siteUrl}#${it.hash}`;
    const toc = it.chapters && it.chapters.length > 2
      ? `<nav class="meta"><strong>In this ${it.kind.toLowerCase()}:</strong> ${it.chapters.map((c, i) => `<a href="#ch-${i + 1}">${esc(plain(c.title))}</a>`).join(' · ')}</nav>` : '';
    const content = it.body !== undefined
      ? renderMarkdown(it.body)
      : it.chapters.map((c, i) => `<section id="ch-${i + 1}">${c.kicker ? `<p class="kicker">${esc(plain(c.kicker))}</p>` : ''}<h2>${esc(plain(c.title))}</h2>\n${renderChapter(c)}</section>`).join('\n');
    const facts = it.kind === 'Case study'
      ? [['My role', it.src.role], ['Result', it.src.outcome], ['Team', it.src.team]].filter(([, v]) => v).map(([k, v]) => `<strong>${k}:</strong> ${inline(v)}`).join('<br>') : '';
    const more = items.filter(o => o !== it && (o.src.topics || []).some(t => (it.src.topics || []).includes(t))).slice(0, 5);
    const related = (more.length ? more : items.filter(o => o !== it).slice(0, 5))
      .map(o => `<li><a href="../${o.slug}/">${esc(plain(o.title))}</a><p>${esc(clip(plain(o.desc), 140))}</p></li>`).join('');
    const body = `<nav class="crumbs"><a href="../../">Home</a> › <a href="../">All articles</a> › ${esc(it.kind)}</nav>
<article>
<p class="kicker" style="margin-top:0">${esc(plain(it.label))}</p>
<h1>${esc(plain(it.title))}</h1>
${it.desc ? `<p class="lede">${inline(it.desc)}</p>` : ''}
<p class="meta">By Mathew Vadasseril${it.src.readTime ? ` · ${esc(it.src.readTime)} min read` : ''}</p>
${facts ? `<p class="meta">${facts}</p>` : ''}
<a class="cta" href="${full}">${it.body !== undefined ? 'Read it on msvacads.com' : 'Open the full version with charts and slides'}</a>
${toc}
${content}
</article>
<a class="cta" href="${full}">Read it on msvacads.com</a>
<h2>More to read</h2><ul class="library">${related}</ul>`;
    const article = {
      '@context': 'https://schema.org', '@type': it.kind === 'Blog post' ? 'BlogPosting' : 'Article',
      headline: clip(plain(it.title), 110), description: desc, url, mainEntityOfPage: url,
      image: `${siteUrl}${firstImage(it.src)}`, author: person, publisher: person, inLanguage: 'en-GB',
      ...(it.date ? { datePublished: it.date } : {}),
      ...(it.src.topics && it.src.topics.length ? { keywords: it.src.topics.join(', ') } : {}),
    };
    const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
      { '@type': 'ListItem', position: 2, name: 'All articles', item: `${siteUrl}read/` },
      { '@type': 'ListItem', position: 3, name: plain(it.title), item: url },
    ] };
    write(it.slug, fixLinks(page({ siteUrl, siteName, url, title: `${plain(it.title)} | ${siteName}`, desc, image: firstImage(it.src),
      type: 'article', jsonLd: [article, crumbs], body, depth: 1 }), routes, siteUrl));
  }

  // About page: who writes this (search engines weigh the author's experience).
  if (about) {
    const url = `${siteUrl}read/about/`;
    const desc = clip(plain(about.headline + ' ' + about.intro), 158);
    const section = (h, arr) => (list(arr).length ? `<h2>${esc(plain(h))}</h2><ul>${list(arr).map(x => `<li><strong>${inline(x.label)}:</strong> ${inline(x.text)}</li>`).join('')}</ul>` : '');
    const body = `<nav class="crumbs"><a href="../../">Home</a> › About</nav>
<h1>About Mathew Vadasseril</h1><p class="lede">${inline(about.headline)}</p>
${md(about.intro)}${section(about.highlightsHeading || 'Background', about.highlights)}${section(about.workHeading || 'Work', about.work)}${about.closing ? md(about.closing) : ''}
<a class="cta" href="${siteUrl}#about">Open the About page</a>`;
    const ld = { '@context': 'https://schema.org', '@type': 'ProfilePage', url, mainEntity: { ...person, description: plain(about.headline),
      image: `${siteUrl}${about.sharePhoto || about.photo}`, ...(about.linkedin ? { sameAs: [about.linkedin] } : {}) } };
    write('about', fixLinks(page({ siteUrl, siteName, url, title: `About Mathew Vadasseril | ${siteName}`, desc,
      image: about.sharePhoto || about.photo, type: 'profile', jsonLd: ld, body, depth: 1 }), routes, siteUrl));
  }

  // read/ : every piece on one crawlable page.
  const group = (heading, kind) => {
    const these = items.filter(i => i.kind === kind);
    return these.length ? `<h2>${heading}</h2><ul class="library">${these.map(o => `<li><a href="${o.slug}/">${esc(plain(o.title))}</a><p>${esc(clip(plain(o.desc), 160))}</p></li>`).join('')}</ul>` : '';
  };
  const indexUrl = `${siteUrl}read/`;
  write('', page({ siteUrl, siteName, url: indexUrl, title: `All business case studies and strategy booklets | ${siteName}`,
    desc: 'Every strategy booklet, case study and blog post by Mathew Vadasseril: Indian business cases, case competition write-ups and MBA prep, with the numbers.',
    image: 'images/og-default.png', type: 'website',
    jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage', url: indexUrl, name: 'All articles', author: person },
    body: `<nav class="crumbs"><a href="../">Home</a> › All articles</nav><h1>All articles</h1>
<p class="lede">Business strategy booklets, case studies from real projects and case competitions, and short blog posts. Each one defines the idea plainly, breaks it into parts and tests it on a company you know.</p>
${group('Strategy booklets', 'Strategy booklet')}${group('My case studies', 'Case study')}${group('Blog posts', 'Blog post')}`, depth: 0 }));

  // sitemap.xml and robots.txt at the site root.
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: siteUrl, lastmod: today }, { loc: indexUrl, lastmod: today },
    ...items.map(it => ({ loc: `${siteUrl}read/${it.slug}/`, lastmod: it.date ? String(it.date).slice(0, 10) : null })),
    ...(about ? [{ loc: `${siteUrl}read/about/` }] : []),
  ];
  fs.writeFileSync(path.join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
  fs.writeFileSync(path.join(root, 'robots.txt'), `User-agent: *
Allow: /
Disallow: /admin/

Sitemap: ${siteUrl}sitemap.xml
`);
  console.log(`read/: ${items.length} search-friendly pages + index + about; sitemap.xml: ${urls.length} URLs`);
  return { routes };
};
