import { api } from './campus-client.js?v=20261214-hive-1';

const head = document.querySelector('.campus-head');
const menu = head?.querySelector('.campus-more');
const nav = head?.querySelector('.campus-nav');
if (location.pathname === '/app') {
  for (const link of nav.querySelectorAll('[data-tab]')) link.href = '#' + link.dataset.tab;
}
if (menu) {
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) || event.target.closest('a')) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
  menu.querySelector('[data-logout]')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api('/api/auth/logout', { method: 'POST' });
      location.assign('/login');
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Abmelden erneut versuchen';
      button.title = error.message;
    }
  });
}
function revealSection() {
  const active = nav?.querySelector('.campus-building [aria-current="page"]');
  if (!active) return;
  const strip = active.parentElement,
    parent = strip.getBoundingClientRect(),
    item = active.getBoundingClientRect();
  if (item.right > parent.right) strip.scrollLeft += item.right - parent.right + 16;
  if (item.left < parent.left) strip.scrollLeft -= parent.left - item.left + 16;
}
revealSection();
window.addEventListener('hashchange', () => requestAnimationFrame(revealSection));

if (head?.classList.contains('has-building') && !document.body.classList.contains('viewer-page')) {
  import('./world-panel.js?v=20261214-hive-1').then(({ installWorldPanel }) => installWorldPanel(head));
}
