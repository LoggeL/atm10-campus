import { copyText } from '../assets/campus-client.js?v=20261214-hive-2';
import { toast } from '../assets/ui.js?v=20261214-hive-2';

const embedded = self !== top;
const $ = s => document.querySelector(s);

export function sceneAddress(url) {
  history.replaceState(null, '', url);
  if (embedded) parent.postMessage({ type: 'campus:scene', href: location.href }, location.origin);
}

export function changeView(url) {
  if (embedded) location.replace(url);
  else location.assign(url);
}

function closeView() {
  if (embedded) parent.postMessage('campus:close', location.origin);
  else location.assign($('#project-link')?.href || '/projects');
}

export function setViewBar(scene) {
  const params = new URLSearchParams(location.search);
  const room = params.get('room');
  const current = scene.project?.id || '';
  const area = room === 'E25' || room === 'E26';
  const active = current === 'erebor' && room ? (area ? 'water' : 'rooms') : current;
  const destinations = [];
  if (scene.projects.some(p => p.id === 'erebor')) {
    destinations.push(
      ['erebor', 'Erebor', '/viewer?project=erebor'],
      ['rooms', 'Räume', '/viewer?project=erebor&room=E05'],
      ['water', 'Wasserstadt', '/viewer?project=erebor&room=E25']
    );
  }
  for (const p of scene.projects)
    if (p.id !== 'erebor')
      destinations.push([p.id, p.id === 'campus' ? 'Campus' : p.title, '/viewer?project=' + encodeURIComponent(p.id)]);
  destinations.push(['', 'Alle Baupläne', '/viewer']);
  const select = $('#project'),
    nav = $('#view-switch');
  select.replaceChildren();
  nav.replaceChildren();
  for (const [id, title, url] of destinations) {
    const link = document.createElement('a');
    link.textContent = title;
    link.href = url;
    link.dataset.view = id;
    if (id === active) link.setAttribute('aria-current', 'page');
    nav.append(link);
    const option = new Option(title, url, false, id === active);
    select.add(option);
  }
  select.onchange = () => changeView(select.value);
  const projectLink = $('#project-link');
  if (projectLink)
    projectLink.href = area
      ? '/erebor/wasserstadt'
      : current
        ? '/projects?id=' + encodeURIComponent(current)
        : '/projects';
  if (current && $('#blueprints-link'))
    $('#blueprints-link').href = '/app?project=' + encodeURIComponent(current) + '#overview';
  const name = scene.project?.title || 'Alle Baupläne';
  document.title = name + ' · 3D · ATM10 Campus';
  $('#scene').setAttribute('aria-label', '3D-Ansicht · ' + name);
  if (embedded) parent.postMessage({ type: 'campus:scene', href: location.href }, location.origin);
}

export function highlightRoom(room) {
  const water = room === 'E25' || room === 'E26';
  for (const a of document.querySelectorAll('#view-switch a')) {
    if (a.dataset.view === (water ? 'water' : 'rooms')) {
      a.setAttribute('aria-current', 'page');
      $('#project').value = a.getAttribute('href');
    } else a.removeAttribute('aria-current');
  }
  if ($('#project-link')) $('#project-link').href = water ? '/erebor/wasserstadt' : '/projects?id=erebor';
}

$('#leave-view').onclick = closeView;
$('#leave-error').onclick = closeView;
$('#retry-scene').onclick = () => location.reload();
$('#share-view').onclick = async () => {
  try {
    if (await copyText(location.href)) {
      toast('Link zur Ansicht kopiert');
      return;
    }
  } catch {
    /* use a selectable link on browsers without clipboard access */
  }
  prompt('Link zur 3D-Ansicht', location.href);
};

if (embedded) {
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.hasAttribute('download') || a.target === '_blank') return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    e.preventDefault();
    if (url.pathname === '/viewer') changeView(url.href);
    else top.location.assign(url.href);
  });
}
