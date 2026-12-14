// Quest definitions come from the server pack. Only a team's saved FTB IDs
// are authoritative for progress. A completed task isn't a completed quest.
const objectId = /^[A-F0-9]{16}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function teamFile(names, override) {
  if (override) {
    if (!uuidPattern.test(override)) throw Error('Invalid quest team');
    return override.toLowerCase();
  }
  const parties = names
    .filter(n => n.endsWith('.snbt'))
    .map(n => n.slice(0, -5))
    .filter(n => uuidPattern.test(n));
  if (parties.length !== 1) throw Error('Select one FTB party with QUEST_TEAM');
  return parties[0];
}

// Do not load player_data, names, reward claims or session information into the API.
export function readProgress(text, team) {
  const uuid = text.match(/^\s*uuid:\s*"([\da-f-]+)"/im)?.[1];
  if (
    !uuid ||
    uuid.replaceAll('-', '').toLowerCase() !== team.replaceAll('-', '').toLowerCase() ||
    !text.trimStart().startsWith('{') ||
    !/\n\}\s*$/.test(text)
  )
    throw Error('Incomplete quest save');
  function numbers(key) {
    const field = new RegExp('^\\s*' + key + ':\\s*\\{([^{}]*)\\}', 'm').exec(text);
    if (!field) throw Error('Missing quest field ' + key);
    const values = new Map();
    const entry = /([a-f0-9]{16})\s*:\s*(\d+)L?(?:\s*,?\s*|$)/iy;
    const block = field[1].trim();
    while (entry.lastIndex < block.length) {
      const match = entry.exec(block);
      if (!match) throw Error('Invalid quest field ' + key);
      values.set(match[1].toUpperCase(), Number(match[2]));
    }
    return values;
  }
  return { completed: numbers('completed'), started: numbers('started'), progress: numbers('task_progress') };
}

export function prepareBook(pack) {
  if (pack.format !== 1 || !pack.chapters?.length || !/^[a-f0-9]{16}$/.test(pack.atlas?.revision)) {
    throw Error('Unknown quest pack');
  }
  const byId = new Map(),
    taskOwner = new Map();
  const chapters = pack.chapters.map(({ quests, ...chapter }, index) => {
    for (const q of quests) {
      if (!objectId.test(q.id) || !q.tasks?.length || byId.has(q.id)) throw Error('Invalid quest');
      byId.set(q.id, { ...q, chapter: index, icon: q.icon ?? chapter.icon });
      for (const task of q.tasks) {
        if (!objectId.test(task.id) || taskOwner.has(task.id)) throw Error('Invalid task');
        taskOwner.set(task.id, q.id);
      }
    }
    return chapter;
  });
  const children = new Map();
  for (const q of byId.values()) {
    for (const id of q.dependencies) {
      const parent = taskOwner.get(id) ?? id;
      if (!byId.has(parent)) throw Error('Unresolved quest prerequisite');
      if (!children.has(parent)) children.set(parent, new Set());
      children.get(parent).add(q.id);
    }
  }
  return { byId, taskOwner, children, chapters, version: pack.version, atlas: pack.atlas };
}

function requirement(q, save) {
  const started = q.requirement?.endsWith('_started') || false;
  const satisfied = id => (started ? save.started : save.completed).has(id);
  const target = q.minimum || (q.requirement?.startsWith('one_') ? 1 : q.dependencies.length);
  const pending = q.dependencies.filter(id => !satisfied(id));
  const needed = Math.max(0, target - (q.dependencies.length - pending.length));
  return { started, target, pending, needed };
}

export function questSnapshot(book, save, savedAt) {
  const chapters = book.chapters.map(c => ({ ...c, total: 0, done: 0, ready: 0 }));
  const entries = new Map();
  let notices = 0;
  for (const q of book.byId.values()) {
    if (q.notice) {
      notices++;
      continue;
    }
    const gate = requirement(q, save);
    const done = save.completed.has(q.id);
    const missing = q.tasks.some(t => t.missing && !t.optional && !save.completed.has(t.id));
    const state = done ? 'done' : missing ? 'missing' : gate.needed ? 'waiting' : 'ready';
    const required = q.tasks.filter(t => !t.optional);
    // When all tasks are optional, FTB still needs one of them to complete the quest.
    const finished = required.length
      ? required.filter(t => save.completed.has(t.id)).length
      : Number(q.tasks.some(t => save.completed.has(t.id)));
    const active = !done && (save.started.has(q.id) || q.tasks.some(t => save.progress.get(t.id) > 0));
    const chapter = chapters[q.chapter];
    if (!q.hidden) {
      chapter.total++;
      if (done) chapter.done++;
      if (state === 'ready') chapter.ready++;
    }
    entries.set(q.id, {
      id: q.id,
      title: q.title,
      chapter: q.chapter,
      icon: q.icon,
      search: q.search,
      alias: q.alias,
      state,
      total: required.length || 1,
      finished,
      active: active || undefined,
      optional: q.optional,
      hidden: q.hidden,
      needed: gate.needed || undefined,
      completedAt: done ? save.completed.get(q.id) : undefined,
    });
  }
  const follow = id => [...(book.children.get(id) ?? [])].map(key => entries.get(key)).filter(e => e && !e.hidden);
  for (const entry of entries.values()) {
    if (entry.state === 'done') continue;
    const unlocked = follow(entry.id).filter(
      e =>
        e.state === 'waiting' &&
        e.needed === 1 &&
        requirement(book.byId.get(e.id), save).pending.some(
          id => id === entry.id || book.taskOwner.get(id) === entry.id
        )
    );
    if (unlocked.length) entry.unlocks = unlocked.length;
  }
  const quests = [...entries.values()];
  const summary = { version: book.version, atlas: book.atlas, savedAt, chapters, quests, notices };
  // Follow unmet prerequisites breadth first. A route is a suggestion, not a
  // claim that completing one branch satisfies all AND / minimum conditions.
  function startPath(id) {
    if (entries.get(id)?.state !== 'waiting') return [];
    const queue = [id],
      next = new Map([[id, null]]);
    for (const child of queue) {
      const { pending } = requirement(book.byId.get(child), save);
      for (const ref of pending) {
        const key = book.taskOwner.get(ref) ?? ref;
        const candidate = entries.get(key);
        if (!candidate || next.has(key)) continue;
        next.set(key, child);
        if (candidate.state === 'ready' && !candidate.hidden) {
          // A ready direct parent is already listed in the inspector.
          if (child === id) return [];
          const path = [];
          for (let cur = key; cur !== id; cur = next.get(cur)) path.push(cur);
          return path;
        }
        if (candidate.state === 'waiting') queue.push(key);
      }
    }
    return [];
  }
  function detail(id) {
    const entry = entries.get(id);
    if (!entry) return null;
    const q = book.byId.get(id);
    const gate = requirement(q, save);
    const tasks = q.tasks.map(t => ({ ...t, done: save.completed.has(t.id), progress: save.progress.get(t.id) || 0 }));
    // Dependencies may refer to a particular task rather than the parent quest.
    const dependencies = q.dependencies.map(ref => {
      const task = book.taskOwner.has(ref);
      const parent = book.taskOwner.get(ref) ?? ref;
      const title = task ? book.byId.get(parent).tasks.find(t => t.id === ref).title : undefined;
      return { id: parent, task: title, met: !gate.pending.includes(ref) };
    });
    return {
      id,
      tasks,
      dependencies,
      sequential: q.sequential,
      flexible: q.flexible,
      description: q.description,
      subtitle: q.subtitle,
      target: gate.target,
      started: gate.started,
      startPath: startPath(id),
      follow: follow(id).map(row => row.id),
      savedAt,
    };
  }
  return { summary, detail, entries };
}
