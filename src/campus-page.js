import { readFileSync } from 'node:fs';

export const ASSET_VERSION = '20261214-hive-2';

export const THEME_COLOR = '#100f17';

const header = readFileSync(new URL('../public/campus-header.html', import.meta.url), 'utf8');
const faviconTag = `<link rel="icon" href="/assets/hive.svg?v=${ASSET_VERSION}">`;
const themeColorTag = `<meta name="theme-color" content="${THEME_COLOR}">`;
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
  const building = ['projects','viewer','dashboard','orders','tech','placement','watercity'].includes(section);
  const username = session ? actor.user.username || 'Konto' : 'Menü';
  let navigation = header
    .replace('<!-- campus-username -->',esc(username))
    .replace('<!-- campus-avatar -->',esc(username[0].toUpperCase()));
  if (building) navigation = navigation.replace('class="campus-head"', 'class="campus-head has-building"')
    .replace('data-section="build"', 'data-section="build" class="selected"');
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
