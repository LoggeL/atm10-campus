// Keep the project, table filters and scroll position mounted while exploring.
// Only the active 3D view owns a WebGL context. Removing the frame ends its
// animation, worker and live subscription together.
export function installWorldPanel(head) {
  let frame, trigger, active, originalScroll, drawer;
  const viewerLink = head.querySelector('#viewerLink');
  const inert = new Set();
  const resize = new ResizeObserver(() => {
    if (frame) place();
  });
  function place() {
    const top = head.offsetHeight;
    frame.style.top = top + 'px';
    frame.style.height = 'calc(100dvh - ' + top + 'px)';
  }
  const click = event =>
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey;

  function hide() {
    if (!frame) return;
    resize.disconnect();
    frame.remove();
    frame = null;
    document.documentElement.classList.remove('world-visible');
    for (const el of inert) el.inert = false;
    inert.clear();
    viewerLink?.removeAttribute('aria-current');
    active?.setAttribute('aria-current', 'page');
    if (drawer?.isConnected && !drawer.open) {
      drawer.showModal();
      drawer.classList.add('open');
    }
    drawer = null;
    trigger?.focus({ preventScroll: true });
    window.scrollTo(0, originalScroll);
  }
  function exit() {
    if (history.state?.campusView) history.back();
    else hide();
  }
  function open(href) {
    if (frame) {
      frame.contentWindow.location.replace(href);
      return;
    }
    originalScroll = scrollY;
    drawer = trigger?.closest('dialog[open]');
    drawer?.close();
    active = head.querySelector('.campus-building [aria-current]');
    active?.removeAttribute('aria-current');
    viewerLink?.setAttribute('aria-current', 'page');
    for (const el of document.body.children) {
      if (el !== head && !el.inert && !['SCRIPT', 'LINK', 'STYLE'].includes(el.tagName)) {
        el.inert = true;
        inert.add(el);
      }
    }
    frame = document.createElement('iframe');
    frame.className = 'world-panel';
    frame.title = 'Bauwelt in 3D';
    frame.src = href;
    frame.allow = 'fullscreen';
    document.documentElement.classList.add('world-visible');
    place();
    document.body.append(frame);
    resize.observe(head);
    frame.focus();
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || !click(event)) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return;
    if (url.pathname === '/viewer') {
      event.preventDefault();
      if (frame && link === viewerLink) return;
      if (!frame) {
        trigger = link;
        history.pushState({ campusView: url.href }, '', location.href);
      }
      open(url.href);
    } else if (frame) {
      if (url.href === location.href) {
        event.preventDefault();
        exit();
      } else {
        hide();
        history.replaceState(null, '', location.href);
      }
    }
  });
  addEventListener('message', event => {
    if (!frame || event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data === 'campus:close') exit();
    if (event.data?.type === 'campus:scene') {
      const current = new URL(event.data.href, location.href);
      if (current.origin === location.origin && current.pathname === '/viewer') {
        history.replaceState({ campusView: current.href }, '', location.href);
      }
    }
  });
  addEventListener('popstate', event => {
    if (!event.state?.campusView) return hide();
    const url = new URL(event.state.campusView, location.href);
    if (url.origin === location.origin && url.pathname === '/viewer') open(url.href);
  });
  addEventListener('keydown', event => {
    if (frame && event.key === 'Escape') exit();
  });
}
