async function request(body) {
  const res = await fetch('/api/projects/erebor/architecture/prepare', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-campus-csrf': '1' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.message || data.error || 'HTTP ' + res.status);
  return data;
}

function bind(button, result, packages) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    const messages = [];
    for (const [site, id] of packages) {
      try {
        result.textContent = [...messages, site + ' wird geprüft …'].join(' · ');
        const body = { baseVersion: 12, package: id };
        const check = await request({ ...body, dryRun: true });
        if (check.unchanged) {
          messages.push(site + ' bereits veröffentlicht');
          continue;
        }
        if (!check.preview) throw Error('Vorschau fehlt');
        const saved = await request({ ...body, dryRun: false, preview: check.preview });
        if (!saved.saved && !saved.unchanged) throw Error('Keine Bestätigung');
        messages.push(site + ' veröffentlicht');
      } catch (e) {
        messages.push(site + ' – ' + e.message);
      }
    }
    result.textContent = messages.join(' · ');
    button.disabled = false;
  });
}

bind(document.querySelector('#publish'), document.querySelector('#result'), [
  ['K10', 'E38_903'],
  ['K15 → K22', 'E36_903'],
]);

bind(document.querySelector('#neighbors'), document.querySelector('#neighbors-result'), [
  ['K04 → K08', 'E31_904'],
  ['K10 → K11', 'E14_904'],
  ['K16 → K22', 'E10_904'],
  ['K22 → K23', 'E11_904'],
  ['K29 → K34', 'E30_904'],
  ['K37 → K26', 'E20_904'],
]);

bind(document.querySelector('#gate'), document.querySelector('#gate-result'), [
  ['Nordflanke des Tors · K14 → K19', 'E02_906'],
]);
