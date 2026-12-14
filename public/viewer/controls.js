const $ = s => document.querySelector(s);

function installTouchControls(nav) {
  const pad=$('#movement');
  if (!pad) return;
  const held=new Map();
  function release(pointerId) {
    const button=held.get(pointerId);
    if (!button) return;
    held.delete(pointerId);
    if ([...held.values()].includes(button)) return;
    button.classList.remove('pressed');
    nav.keys.delete(button.dataset.key);
  }
  function reset() { for (const id of held.keys()) release(id); }
  pad.addEventListener('pointerdown',event=>{
    const button=event.target.closest('button');
    if (!button || event.button!==0 || nav.mode==='orbit') return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    held.set(event.pointerId,button);
    button.classList.add('pressed');
    nav.keys.add(button.dataset.key);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']) {
    pad.addEventListener(type,event=>release(event.pointerId));
  }
  pad.addEventListener('contextmenu',event=>event.preventDefault());
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',reset);
  const sync=()=>{
    reset();
    pad.dataset.mode=nav.mode;
    if (nav.mode!=='orbit' && $('#panel')?.classList.contains('open')) $('#panel-toggle').click();
  };
  nav.on(type=>{ if(type==='mode') sync(); });
  sync();
}

// Shared navigation and display controls for blueprint and planning scenes.
export function installViewerControls({view,nav,home,saveHash,syncNavButtons,onEscape,filename='campus',canWalk=true,enterWalk=null}) {
  installTouchControls(nav);
  const walk = $('#nav-mode [data-mode="walk"]');
  walk.disabled = !canWalk;
  if (!canWalk) walk.title = 'Laufen benötigt einen blockgenauen Weltbestand. Für diesen Masterplan ist Fliegen verfügbar.';
  const setMode=mode=>{if(mode==='walk'&&enterWalk)enterWalk();else nav.setMode(mode);syncNavButtons();};
  $('#nav-mode').onclick = e => { const b = e.target.closest('[data-mode]'); if (b && !b.disabled) setMode(b.dataset.mode); };
  nav.on(type => { if (type === 'moved') saveHash(); });
  const tod = $('#tod');
  tod.oninput = () => {
    const h = Number(tod.value);
    view.setTimeOfDay(h);
    $('#tod-val').textContent = `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  };
  const toggle = (id, fn) => { const b = $(id); b.onclick = () => { b.classList.toggle('active'); b.setAttribute('aria-pressed', String(b.classList.contains('active'))); fn(b.classList.contains('active')); }; };
  toggle('#t-shadows', on => view.setShadows(on));
  toggle('#t-bloom', on => { view.bloomEnabled = on; });
  toggle('#t-grid', on => { view.grid.visible = on; });
  $('#reset-cam').onclick = () => { if (nav.mode !== 'orbit') { nav.setMode('orbit'); syncNavButtons(); } nav.flyTo(home().pos, home().target); };
  $('#shot').onclick = () => {
    view.render(0);
    view.canvas.toBlob(blob => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${filename}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  };
  $('#panel-toggle').onclick = () => { const open = $('#panel').classList.toggle('open'); $('#panel-toggle').setAttribute('aria-expanded', String(open)); };
  const moreMenu = $('.viewer-more');
  if (moreMenu) {
    document.addEventListener('click', e => { if (moreMenu.open && !moreMenu.contains(e.target)) moreMenu.open = false; });
  }
  addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (moreMenu?.open) moreMenu.open = false;
      onEscape();
      return;
    }
    if (e.target.closest?.('input, select, textarea, button')) return;
    const mode = {'1':'orbit','2':'fly','3':'walk'}[e.key];
    if (mode && (mode !== 'walk' || canWalk)) setMode(mode);
  });
}
