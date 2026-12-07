import { readFileSync } from 'node:fs';

export const ASSET_VERSION = '20261207-atm10-v1';

export const THEME_COLOR = '#090b0f';

export const BRAND_MARK_SVG =
  '<svg class="campus-brand-mark" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">' +
  '<polygon points="12,1.5 21.5,7 12,12.5 2.5,7" fill="#ffd166"/>' +
  '<polygon points="2.5,7 12,12.5 12,22.5 2.5,17" fill="#c98a1e"/>' +
  '<polygon points="21.5,7 12,12.5 12,22.5 21.5,17" fill="#8f5d0f"/>' +
  '<polygon points="12,7 15.5,9 12,11 8.5,9" fill="#38d9f5"/>' +
  '<path d="M12 1.5L21.5 7v10L12 22.5 2.5 17V7z" fill="none" stroke="#ffe49e" stroke-opacity=".45" stroke-width="1"/>' +
  '</svg>';

export const FAVICON_HREF =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect width='24' height='24' rx='3' fill='%23090b0f'/><polygon points='12,2.5 20.5,7.4 12,12.3 3.5,7.4' fill='%23ffd166'/><polygon points='3.5,7.4 12,12.3 12,21.5 3.5,16.6' fill='%23c98a1e'/><polygon points='20.5,7.4 12,12.3 12,21.5 20.5,16.6' fill='%238f5d0f'/><polygon points='12,7.3 15.2,9.2 12,11.1 8.8,9.2' fill='%2338d9f5'/></svg>";

const header = readFileSync(new URL('../public/campus-header.html', import.meta.url), 'utf8');
const faviconTag = `<link rel="icon" href="${FAVICON_HREF}">`;
const themeColorTag = `<meta name="theme-color" content="${THEME_COLOR}">`;
const fontsTags =
  '<link rel="preconnect" href="https://fonts.googleapis.com">' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap">';
const tokensLink = `<link rel="stylesheet" href="/assets/campus-tokens.css?v=${ASSET_VERSION}">`;
const uiLink = `<link rel="stylesheet" href="/assets/campus-ui.css?v=${ASSET_VERSION}">`;
const navAssets =
  `<link rel="stylesheet" href="/assets/campus-nav.css?v=${ASSET_VERSION}">` +
  `<script type="module" src="/assets/campus-nav.js?v=${ASSET_VERSION}"></script>`;

const STYLESHEET_LINK_RE = /<link\b[^>]*rel=["']stylesheet["'][^>]*>/i;
const ICON_LINK_RE = /<link\b[^>]*rel=["']icon["'][^>]*>/i;
const THEME_COLOR_RE = /<meta\b[^>]*name=["']theme-color["'][^>]*>/i;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function campusPage(content, actor, section) {
  const session = actor?.via === 'session';
  let navigation = header;
  if (section) {
    navigation = navigation.replace(
      'data-section="' + section + '"',
      'data-section="' + section + '" aria-current="page"',
    );
  }
  navigation = navigation
    .replace(
      '<!-- campus-admin -->',
      session && actor.user.role === 'admin' ? '<a href="/app#admin" data-tab="admin">Verwaltung</a>' : '',
    )
    .replace(
      '<!-- campus-session -->',
      session ? '<button type="button" data-logout>Abmelden</button>' : '<a href="/login">Anmelden</a>',
    );

  let html = content;
  const headPrefix =
    (THEME_COLOR_RE.test(html) ? '' : themeColorTag) +
    (ICON_LINK_RE.test(html) ? '' : faviconTag) +
    (html.includes('fonts.googleapis.com/css2?family=Chakra+Petch') ? '' : fontsTags) +
    (html.includes('campus-tokens.css') ? '' : tokensLink) +
    (html.includes('campus-ui.css') ? '' : uiLink);

  if (headPrefix) {
    if (STYLESHEET_LINK_RE.test(html)) {
      html = html.replace(STYLESHEET_LINK_RE, (match) => headPrefix + match);
    } else {
      html = html.replace('</head>', headPrefix + '</head>');
    }
  }

  return html.replace('</head>', navAssets + '</head>').replace('<!-- campus-navigation -->', navigation);
}

/**
 * Shared SSR shell for server-rendered Campus report/list pages (materials, urn packs, massif, wireless).
 */
export function campusReportPage({
  title,
  eyebrow = '',
  subtitle = '',
  subtitleHtml = '',
  backHref = '',
  backLabel = '',
  actionsHtml = '',
  bodyHtml = '',
  scripts = '',
  stylesheets = [],
  bodyClass = '',
  narrow = false,
  actor = null,
  section = '',
} = {}) {
  const extraStyles = stylesheets
    .map((href) => `<link rel="stylesheet" href="${esc(href)}${href.includes('?') ? '' : `?v=${ASSET_VERSION}`}">`)
    .join('');
  const backLink = backHref ? `<a class="c-btn c-btn--sm" href="${esc(backHref)}">${esc(backLabel || '← Zurück')}</a>` : '';
  const actions = [backLink, actionsHtml].filter(Boolean).join('');
  const sub = subtitleHtml || (subtitle ? esc(subtitle) : '');
  const shellClass = narrow ? 'c-shell c-shell--narrow' : 'c-shell';

  const doc = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(title)} · ATM10 Campus</title>
  ${extraStyles}
</head>
<body${bodyClass ? ` class="${esc(bodyClass)}"` : ''}>
  <a class="skip-link" href="#main">Zum Inhalt</a>
  <!-- campus-navigation -->
  <main id="main" class="${shellClass}">
    <header class="c-page-head">
      <div class="c-page-head-main">
        ${eyebrow ? `<p class="c-eyebrow">${esc(eyebrow)}</p>` : ''}
        <h1>${esc(title)}</h1>
        ${sub ? `<p class="c-page-sub">${sub}</p>` : ''}
      </div>
      ${actions ? `<div class="c-page-actions c-no-print">${actions}</div>` : ''}
    </header>
    ${bodyHtml}
  </main>
  ${scripts}
</body>
</html>`;

  return campusPage(doc, actor, section);
}
