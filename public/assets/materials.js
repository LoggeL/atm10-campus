'use strict';
const search = document.getElementById('materialSearch');
const empty = document.getElementById('materialEmpty');
const rows = [...document.querySelectorAll('tr[data-material]')];

if (search) {
  search.addEventListener('input', () => {
    const q = search.value.trim().toLocaleLowerCase('de-DE');
    let shown = 0;
    for (const row of rows) {
      const label = row.querySelector('.material-label');
      const match = (label ? label.textContent : row.textContent).toLocaleLowerCase('de-DE').includes(q);
      row.classList.toggle('hide', !match);
      if (match) shown++;
    }
    if (empty) empty.classList.toggle('hide', !rows.length || shown > 0);
  });
}

const closeMenus = (target = null) => {
  document.querySelectorAll('.c-menu[open], .menu[open]').forEach((d) => {
    if (!target || !d.contains(target)) {
      d.open = false;
      if (!target) d.querySelector('summary')?.focus();
    }
  });
};

document.addEventListener('click', (e) => closeMenus(e.target));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMenus(null);
  } else if (
    e.key === '/' &&
    search &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.target.closest?.('input, textarea, select')
  ) {
    e.preventDefault();
    search.focus();
  }
});
