// Pure tab/topic mapping and editor/focus refresh guards for /app live sync.
// Exported separately so unit tests exercise the exact logic without booting DOM.

export function topicsForWorkspace({ tab, project, site = 'K01' }) {
  const safeSite = /^K(?:0[1-9]|[12]\d|3[0-7])$/.test(site) ? site : 'K01';
  if (tab === 'overview' || tab === 'coordinates') {
    return project === 'erebor'
      ? [`erebor.queue:${safeSite}`, 'erebor.catalog', 'projects']
      : ['blueprints', 'snapshots'];
  }
  if (tab === 'cannons') {
    return project === 'erebor'
      ? ['erebor.fleet', 'cannons', 'stock']
      : ['cannons', 'stock', 'blueprints', 'snapshots'];
  }
  if (tab === 'cannon-coordinates') {
    return ['projects', 'erebor.fleet', 'erebor.catalog'];
  }
  if (tab === 'snapshots') return ['snapshots'];
  if (tab === 'activity' || tab === 'agent' || tab === 'admin') return ['activity'];
  return ['blueprints', 'snapshots'];
}

export function canRefreshWorkspace({
  tab,
  hidden = false,
  authenticated = false,
  editDialogOpen = false,
  drawerOpen = false,
  activeElement = null,
}) {
  if (hidden || !authenticated || editDialogOpen) return false;
  if (['overview', 'coordinates'].includes(tab)) {
    if (drawerOpen || activeElement?.closest?.('#bpRows,#coordinateRows')) return false;
  }
  if (['snapshots', 'admin'].includes(tab)) {
    if (activeElement?.closest?.(`[data-pane="${tab}"] input,[data-pane="${tab}"] select`)) return false;
  }
  return true;
}
