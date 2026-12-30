// acaOS renderer - view model and markup builders. The selector
// functions (vault, tasks, actions, counts...) read the snapshot `S`;
// VUES turns each view into markup. Called only after boot: state
// (`S`, filters...) and the i18n runtime live in
// renderer.js, loaded last.
function dateLabel(value, options = { day: 'numeric', month: 'short' }) {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? value + 'T12:00:00' : value);
  return Number.isNaN(date.getTime()) ? String(value || '') : new Intl.DateTimeFormat(locale(), options).format(date);
}
function periodInfo() {
  const period = S?.objectives?.period;
  if (!period?.end) return { label: period?.name || t('period.ownPace'), remaining: t('period.openHorizon') };
  const end = new Date(String(period.end).slice(0, 10) + 'T00:00:00');
  const start = new Date(String(period.start || '').slice(0, 10) + 'T00:00:00');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((end - today) / 86400000);
  if (!Number.isFinite(days)) return { label: period.name || t('period.ownPace'), remaining: t('period.openHorizon') };
  return {
    label: period.name || t('period.current'),
    remaining: start > today ? fmt('period.startsOn', { date: dateLabel(period.start) }) : days < 0 ? t('period.over') : days === 0 ? t('period.lastDay') : fmt('period.daysLeft', { n: num(days) }),
  };
}
function vault() {
  const v = S?.vault?.identities?.[currentIdentity] || {};
  return { notes: Number(v.notes) || 0, zones: list(v.zones), recent: list(v.recent), grid: list(v.grid) };
}
function tasks() {
  // The identity is a column, no longer a guess from the tags. A task whose
  // identity was never settled appears in no space: it shows in the dedicated
  // counter, not silently broadcast to both.
  return list(S?.tasks?.tasks).filter((task) => {
    const value = normalize(task.identity);
    return value === currentIdentity || value === 'common';
  });
}
function tasksWithoutIdentity() {
  return Number(S?.tasks?.unassigned) || 0;
}
function openTasks() {
  const priorities = { urgent: 0, high: 1, haute: 1, medium: 2, normal: 2, low: 3 };
  return tasks().filter((task) => !['completed', 'cancelled', 'canceled'].includes(task.status))
    .sort((a, b) => (priorities[normalize(a.priority)] ?? 4) - (priorities[normalize(b.priority)] ?? 4)
      || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')));
}
function objectives() {
  // The objectives come from the shared computation: the same values as the
  // command line and the tests, never recomputed here.
  return list(S?.measures?.objectives).filter((o) => o.identity === currentIdentity)
    .sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9));
}
function actions() {
  return list(S?.actions?.[currentIdentity]?.actions);
}
function counts() {
  return {
    open: openTasks().length, done: tasks().filter((task) => task.status === 'completed').length,
  };
}
function resolveKpis(objective) {
  return list(objective?.kpis);
}
function empty(title, detail = '', symbol = '◇') {
  return '<div class="empty"><span class="empty-symbol" aria-hidden="true">' + symbol + '</span><strong>' + esc(title) + '</strong>' + esc(detail) + '</div>';
}
function action(label, attrs = '', primary = false) {
  return '<button class="button' + (primary ? ' primary' : '') + '" ' + attrs + '>' + esc(label) + '<span aria-hidden="true">↗</span></button>';
}
function section(title, note = '') {
  return '<div class="section-title"><h2>' + esc(title) + '</h2><small>' + esc(note) + '</small></div>';
}
function panel(title, content, link = '', number = '') {
  return '<section class="panel"><div class="panel-head"><h2>' + (number ? '<span class="section-number">' + number + '</span>' : '') + esc(title) + '</h2>' + link + '</div>' + content + '</section>';
}
function viewLink(view, label) {
  return '<button class="text-button" data-view="' + view + '">' + esc(label || t('page.seeAll')) + ' <span aria-hidden="true">↗</span></button>';
}
function header(title, subtitle, eyebrow) {
  const p = periodInfo();
  return '<div class="page-header"><div><div class="eyebrow"><span aria-hidden="true">▣</span>' + esc(eyebrow || name() + ' / ' + viewName(currentView)) + '</div><h1>' + esc(title) + '</h1><p class="page-subtitle">' + esc(subtitle) + '</p></div>'
    + '<div class="header-aside"><div class="date-label">' + esc(dateLabel(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })) + '</div><div class="period-label">' + esc(p.label) + '</div><span class="period-pill">' + esc(p.remaining) + '</span></div></div>';
}
function segments(value, target, label) {
  const percent = Math.max(0, Math.min(100, Math.round(value / target * 100)));
  return '<div class="segment-bar" role="progressbar" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '" aria-valuetext="' + esc(fmt('segments.of', { a: num(value), b: num(target) })) + '">'
    + Array.from({ length: 24 }, (_, i) => '<i aria-hidden="true"' + (i < Math.round(percent / 100 * 24) ? ' class="on"' : '') + '></i>').join('') + '</div>';
}
// A target “to confirm” is a default figure, not an arbitrated commitment. It
// reads as such, and the progress bar does not show for it: a gauge gives the
// illusion of a decided objective.
function targetLabel(kpi) {
  if (kpi.target == null) return '';
  return kpi.target_status === 'to_confirm'
    ? ' <small class="cible-a-confirmer" title="' + esc(t('kpi.targetTitle')) + '">' + esc(fmt('kpi.targetMark', { n: num(kpi.target) })) + '</small>'
    : ' <small>/ ' + esc(num(kpi.target)) + '</small>';
}
function kpiBlock(kpi) {
  const label = esc(kpi.label);
  // An unrecorded value is not zero: it reads “not measured”.
  if (kpi.measured === false || kpi.value === null || kpi.value === undefined) {
    return '<div class="kpi"><div class="kpi-row"><span>' + label + '</span><span class="value"><small>' + esc(t('kpi.notMeasured')) + '</small></span></div><p class="kpi-note">'
      // A manual source's note is the script's own English wording: the UI
      // says it in the user's language instead.
      + esc((kpi.source !== 'manual' && kpi.note) || (kpi.target == null ? t('kpi.freeTracking') : t('kpi.noSource'))) + '</p></div>';
  }
  if (kpi.type === 'stock' && Number(kpi.target) === 0 && kpi.target != null) {
    const note = kpi.value ? t('kpi.bufferTitle')
      : t('kpi.bufferEmpty');
    return '<div class="kpi stock-kpi"><div><div class="kpi-row">' + label + '</div><p class="kpi-note">' + note + '</p></div><span class="value">' + num(kpi.value) + '</span></div>';
  }
  const committed = kpi.committed && kpi.target > 0;
  return '<div class="kpi"><div class="kpi-row"><span>' + label + '</span><span class="value">' + num(kpi.value) + targetLabel(kpi) + '</span></div>'
    + (committed ? segments(kpi.value, kpi.target, kpi.label) : '')
    + (kpi.period_bounded ? '<p class="kpi-note">' + esc(t('kpi.periodBounded')) + '</p>' : '') + '</div>';
}
function objectiveCard(objective) {
  const destination = objective.final_goal;
  const marker = destination && destination.target_status === 'to_confirm' ? t('objective.toConfirm') : '';
  return '<article class="panel objective' + (objective.priority === 1 ? ' priority' : '') + '"><span class="badge ' + (objective.priority === 1 ? 'active' : '') + '">' + (objective.priority === 1 ? t('objective.priority') : t('objective.parallel')) + '</span><h2>' + esc(objective.title) + '</h2>'
    + '<p class="objective-description">' + esc(objective.description || '') + '</p>' + resolveKpis(objective).map(kpiBlock).join('')
    + (destination?.label ? '<div class="objective-destination"><span aria-hidden="true">⚑</span><span>' + esc(fmt('objective.finalGoal', { label: destination.label })) + esc(marker) + '</span></div>' : '') + '</article>';
}
function landscape() {
  // Code-native pixel scenery, decorative and independent of user metrics.
  return '<svg class="mission-art" viewBox="0 0 280 180" aria-hidden="true" shape-rendering="crispEdges"><g fill="currentColor"><path opacity=".09" d="M0 180V130h20v-15h20v-25h20V70h20V55h20V40h20v15h20v20h20v20h20v15h30v20h70v50z"/><path opacity=".2" d="M70 180v-35h20v-20h20v-15h20V90h20v20h20v20h20v-15h20v-20h20V75h20v20h20v85z"/><path opacity=".4" d="M0 176h280v4H0zM20 162h40v4H20zM80 150h40v4H80zM150 142h50v4h-50zM210 128h40v4h-40z"/><path opacity=".85" d="M208 27h8v-8h8v8h8v8h-8v8h-8v-8h-8zM155 44h4v-4h4v4h4v4h-4v4h-4v-4h-4z"/><path d="M230 112V55h3v57zM233 55h24v16h-24z"/><path opacity=".3" d="M108 22h3v3h-3zM260 42h3v3h-3zM183 14h3v3h-3z"/></g></svg>';
}
function nextAction() {
  // The very next action is the one the steering ranked first, not a
  // navigation shortcut chosen here.
  const first = actions()[0];
  if (first) return { label: first.action, attrs: 'data-view="objectives"' };
  return { label: t('actions.seeObjectives'), attrs: 'data-view="objectives"' };
}
function stat(value, label, foot, view, style = '') {
  return '<button class="panel stat ' + style + '" data-view="' + view + '"><span class="stat-label">' + esc(label) + '</span><span class="stat-symbol" aria-hidden="true">↗</span><span class="stat-value">' + esc(value) + '</span><span class="stat-foot">' + esc(foot) + '</span></button>';
}
function actionRows(limit) {
  const all = actions();
  if (!all.length) return empty(t('actions.emptyTitle'), t('actions.emptyDetail'), '✓');
  const visible = limit ? all.slice(0, limit) : all;
  const today = dayKey(new Date());
  return visible.map((a, i) => {
    const overdue = a.deadline && a.deadline < today;
    const meta = [a.title, a.deadline ? (overdue ? fmt('actions.overdue', { date: dateLabel(a.deadline) }) : fmt('actions.deadline', { date: dateLabel(a.deadline) })) : null, a.detail]
      .filter(Boolean).join(' · ');
    return '<div class="action-row"><span class="action-index">' + String(i + 1).padStart(2, '0') + '</span>'
      + '<div class="action-copy"><strong>' + esc(a.action) + '</strong><div class="meta">' + esc(meta) + '</div></div>'
      + '<span class="badge' + (overdue ? ' warm' : '') + '">' + esc(kindName(a.kind)) + '</span></div>';
  }).join('')
    + (limit && all.length > limit ? '<div class="action-row">' + viewLink('objectives', fmt('actions.seeAll', { n: num(all.length) })) + '</div>' : '');
}
function taskRows(limit) {
  if (S?.tasks?.error) return empty(t('tasks.unavailable'), t('tasks.readFailed'));
  const all = openTasks();
  const visible = limit ? all.slice(0, limit) : all;
  const priorities = { high: 'prio.high', urgent: 'prio.urgent', medium: 'prio.medium', low: 'prio.low' };
  const orphans = tasksWithoutIdentity();
  const orphanNote = orphans
    ? '<p class="kpi-note">' + fmt('tasks.unattached', { n: num(orphans) }) + '</p>'
    : '';
  if (!all.length) return empty(t('tasks.clearField'), t('tasks.emptyDetail'), '✓') + orphanNote;
  return visible.map((task, i) => '<div class="action-row"><span class="action-index">' + String(i + 1).padStart(2, '0') + '</span><div class="action-copy"><strong>' + esc(task.title) + '</strong><div class="meta">' + esc(task.project || t('tasks.noProject')) + (task.due_date ? ' · ' + esc(t('actions.deadline', { date: dateLabel(task.due_date) })) : '') + '</div></div><span class="badge">' + esc(priorities[task.priority] ? t(priorities[task.priority]) : task.priority || t('prio.todo')) + '</span></div>').join('')
    + (limit && all.length > limit ? '<div class="action-row">' + viewLink('objectives', fmt('tasks.seeAll', { n: num(all.length) })) + '</div>' : '')
    + orphanNote;
}
// Deliberately minimal Markdown rendering (headings, lists, quotes, bold,
// code, fenced code blocks, links): enough to read a note without leaving the application.
function mdInline(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/https?:\/\/[^\s<)]+/g, (u) => '<button type="button" class="text-button md-link" data-url="' + u + '">' + u + '</button>');
}
function markdown(source) {
  const lines = String(source || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/);
  const out = [];
  let para = [], quote = [], bulletList = null, fence = null;
  const flush = () => {
    if (para.length) { out.push('<p>' + mdInline(para.join(' ')) + '</p>'); para = []; }
    if (quote.length) { out.push('<blockquote>' + quote.map((l) => mdInline(l)).join('<br>') + '</blockquote>'); quote = []; }
    if (bulletList) { out.push('<' + bulletList.tag + '>' + bulletList.items.map((i) => '<li>' + mdInline(i) + '</li>').join('') + '</' + bulletList.tag + '>'); bulletList = null; }
  };
  for (const line of lines) {
    let m;
    // A fenced code block (chat replies carry them): kept verbatim, escaped.
    if (fence) {
      if (/^\s*```/.test(line)) { out.push('<pre class="md-code"><code>' + esc(fence.join('\n')) + '</code></pre>'); fence = null; }
      else fence.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { flush(); fence = []; continue; }
    if ((m = line.match(/^(#{1,4})\s+(.+)$/))) {
      flush();
      const n = Math.min(6, m[1].length + 2);
      out.push('<h' + n + ' class="md-h">' + mdInline(m[2]) + '</h' + n + '>');
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      if (para.length || bulletList) flush();
      quote.push(m[1]);
    } else if ((m = line.match(/^\s*([-*]|\d+\.)\s+(.+)$/))) {
      const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (para.length || quote.length || (bulletList && bulletList.tag !== tag)) flush();
      bulletList = bulletList || { tag, items: [] };
      bulletList.items.push(m[2]);
    } else if (!line.trim()) {
      // An empty line inside a quote stays in the quote (a lone `>`).
      if (!quote.length) flush();
    } else if (bulletList && /^\s+/.test(line)) {
      bulletList.items[bulletList.items.length - 1] += ' ' + line.trim();
    } else {
      if (quote.length || bulletList) flush();
      para.push(line.trim());
    }
  }
  flush();
  if (fence) out.push('<pre class="md-code"><code>' + esc(fence.join('\n')) + '</code></pre>');
  return '<div class="markdown">' + out.join('') + '</div>';
}
function activityBlock() {
  const dates = new Set(list(S?.logs?.dates));
  const today = new Date();
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() - 13 + i); return { date: dayKey(d), active: dates.has(dayKey(d)) }; });
  const active = days.filter((d) => d.active).length;
  return '<div class="panel-body"><p class="activity-summary">' + fmt('activity.summary', { n: num(active), s: active > 1 ? 's' : '' }) + '</p><div class="activity-grid" role="img" aria-label="' + fmt('activity.aria', { n: num(active) }) + '">' + days.map((d) => '<i class="' + (d.active ? 'on' : '') + '" title="' + esc(dateLabel(d.date)) + ' : ' + (d.active ? esc(t('activity.present')) : esc(t('activity.absent'))) + '"></i>').join('') + '</div><div class="activity-labels"><span>' + esc(dateLabel(days[0].date)) + '</span><span>' + esc(t('activity.today')) + '</span></div><p class="kpi-note">' + esc(t('activity.shared')) + '</p></div>';
}
function vaultSummary() {
  const v = vault();
  const zones = v.zones.filter((z) => z.notes > 0);
  return '<div class="panel-body"><p class="activity-summary"><strong>' + num(v.notes) + ' ' + esc(t('preview.notes')) + '</strong> ' + esc(fmt('vault.in', { space: name() })) + '</p>'
    + (zones.length ? '<div class="mini-zones" aria-hidden="true">' + zones.map((z, i) => '<span style="flex:' + Number(z.notes) + ';--zone-color:' + ZONE_COLORS[i % ZONE_COLORS.length] + '"></span>').join('') + '</div><div class="zone-key">' + zones.map((z, i) => '<span><i style="--zone-color:' + ZONE_COLORS[i % ZONE_COLORS.length] + '"></i>' + esc(z.name) + '</span>').join('') + '</div>' : '<p class="kpi-note">' + esc(t('vault.emptyZones')) + '</p>') + '</div>';
}
function toolbar(placeholder, note = '') {
  return '<div class="toolbar"><label class="sr-only" for="filter-input">' + esc(placeholder) + '</label><input class="filter-input" id="filter-input" type="search" autocomplete="off" placeholder="' + esc(placeholder) + '" value="' + esc(filters.query) + '" />'
    + '<span class="filter-count" id="filter-count">' + esc(note) + '</span></div>';
}
function noteRows() {
  const notes = vault().recent.filter((n) => normalize(n.name + ' ' + n.cat).includes(normalize(filters.query)));
  return {
    count: notes.length,
    html: notes.length ? '<div class="panel note-list">' + notes.map((n) => '<div class="note-row"><span aria-hidden="true">▤</span><div class="action-copy"><strong>' + esc(n.name) + '</strong><div class="meta">' + esc(n.cat) + ' · ' + esc(dateLabel(n.modified)) + '</div></div><button class="text-button" data-path="' + esc(n.path) + '">' + esc(t('noteList.open')) + '</button></div>').join('') + '</div>' : empty(t('noteList.none'), t('noteList.noneDetail')),
  };
}
function toolRows() {
  const tools = list(S?.skills).filter((s) => normalize(s.name + ' ' + s.description).includes(normalize(filters.query)));
  return { count: tools.length, html: tools.length ? '<div class="cards-grid">' + tools.map((s) => '<article class="panel tool-card"><div class="tool-heading"><span class="tool-symbol" aria-hidden="true">/</span><h3>' + esc(s.name) + '</h3></div><p>' + esc(s.description || t('tools.noDescription')) + '</p><button class="text-button" data-copy="/' + esc(s.name) + '">' + esc(t('tools.copy')) + ' <span aria-hidden="true">⧉</span></button></article>').join('') + '</div>' : empty(t('tools.none'), t('tools.noneDetail')) };
}

// --- Recognition pane of the home menu ----------------------------------
// It computes nothing new: it reads the same functions as the views, so the
// number announced in the menu is the one found when entering.
// The numbers stay those of the rail (Alt 1-8): 03 is free since the
// application view left (D37), and no other section moves.
const SECTION_INDEX = { resume: '01', objectives: '02', vault: '04', journal: '05', notes: '06', tools: '07', audits: '08' };
const sectionTitle = (key) => (key === 'resume' ? t('section.resume') : viewName(key));
const valueText = (x) => x === null || x === undefined ? '-' : num(x);
function clip(text, max = 66) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}
function previewStats(entries) {
  return '<div class="preview-stats" data-size="' + entries.length + '">' + entries.map(([value, label]) =>
    '<div class="preview-stat"><span class="preview-stat-value">' + esc(value) + '</span><span class="preview-stat-label">' + esc(label) + '</span></div>').join('') + '</div>';
}
function previewList(items, fallback) {
  if (!items.length) return '<p class="preview-empty">' + esc(fallback) + '</p>';
  return '<ul class="preview-list">' + items.slice(0, 3).map((item) =>
    '<li><span class="preview-bullet"></span><span class="preview-line"><strong>' + esc(clip(item.title, 46)) + '</strong><small>' + esc(clip(item.meta || '', 52)) + '</small></span></li>').join('') + '</ul>';
}
function previewGauge(value, total, label) {
  const cells = 18;
  const on = total > 0 ? Math.max(0, Math.min(cells, Math.round(value / total * cells))) : 0;
  return '<div class="preview-foot"><div class="preview-gauge">'
    + Array.from({ length: cells }, (_, i) => '<i' + (i < on ? ' class="on"' : '') + '></i>').join('')
    + '</div><span>' + esc(clip(label, 54)) + '</span></div>';
}
function previewNote(text) {
  return '<div class="preview-foot is-note"><span>' + esc(clip(text, 78)) + '</span></div>';
}
function journalDays() {
  const dates = new Set(list(S?.logs?.dates));
  const today = new Date();
  return Array.from({ length: 14 }, (_, i) => {
    const day = new Date(today); day.setDate(day.getDate() - 13 + i);
    return { date: dayKey(day), active: dates.has(dayKey(day)) };
  });
}
// --- Notes -------------------------------------------------------------
// memory/notes.md, split by main.js. The cockpit only displays it: a note is
// written in the editor, never here.
function noteGroups() { return list(S?.notes?.groups); }
function notesTotal() { return Number(S?.notes?.total) || 0; }
function flatNotes() { return noteGroups().flatMap((g) => g.notes.map((n) => ({ ...n, group: g.title }))); }

function previewBody(key) {
  const c = counts(), v = vault();
  const actionItems = actions().slice(0, 3).map((a) => ({ title: a.action, meta: a.title || kindName(a.kind) || '' }));
  if (key === 'objectives') {
    const objective = objectives()[0];
    const kpis = resolveKpis(objective);
    const kpi = kpis.find((k) => k.committed && k.target > 0 && k.measured !== false && k.value != null);
    return {
      stats: [[num(objectives().length), t('preview.objectives')], [num(actions().length), t('preview.actions')], [S?.tasks?.error ? '?' : num(c.open), t('preview.tasks')]],
      list: previewList(actionItems, t('actions.emptyDetail')),
      foot: kpi ? previewGauge(kpi.value, kpi.target, kpi.label + ' · ' + num(kpi.value) + ' / ' + num(kpi.target))
        : previewNote(objective?.title || t('preview.noObjective')),
    };
  }
  if (key === 'vault') {
    const zones = v.zones.filter((z) => z.notes > 0).slice(0, 5);
    return {
      stats: [[num(v.notes), t('preview.notes')], [num(v.zones.length), t('preview.folders')], [num(v.recent.length), t('preview.recent')]],
      list: previewList(v.recent.slice(0, 3).map((n) => ({ title: n.name, meta: n.cat + ' · ' + dateLabel(n.modified) })), t('preview.noRecentNote')),
      foot: zones.length
        ? '<div class="preview-foot"><div class="preview-zones">' + zones.map((z, i) => '<span style="flex:' + Number(z.notes) + ';--zone-color:' + ZONE_COLORS[i % ZONE_COLORS.length] + '"></span>').join('')
          + '</div><span>' + esc(clip(zones.map((z) => z.name).join(' · '), 54)) + '</span></div>'
        : previewNote(t('vault.emptyZones')),
    };
  }
  if (key === 'journal') {
    const days = journalDays();
    const active = days.filter((d) => d.active).length;
    const latest = list(S?.logs?.latest);
    return {
      stats: [[num(S?.logs?.days || 0), t('preview.daysArchived')], [num(active), t('preview.over14')], [num(latest.length), t('preview.entriesRead')]],
      list: previewList(latest.slice(0, 3).map((log) => ({
        title: dateLabel(log.name, { weekday: 'long', day: 'numeric', month: 'long' }),
        meta: String(log.content ?? '').split('\n').find((line) => line.trim()) || t('preview.journalEntry'),
      })), t('preview.journalEmpty')),
      foot: '<div class="preview-foot"><div class="preview-days">' + days.map((d) => '<i' + (d.active ? ' class="on"' : '') + '></i>').join('') + '</div><span>' + esc(t('preview.last14')) + '</span></div>',
    };
  }
  if (key === 'audits') {
    const all = audits().filter((a) => !a.unreadable), latest = latestAudit();
    return {
      stats: [[latest ? num(latest.note) : '-', t('preview.scoreOf100')], [num(audits().length), t('preview.audits')], [latest ? num(fixesDone(latest)) : '-', t('preview.fixes')]],
      list: previewList(all.slice(0, 3).map((a) => ({ title: dateLabel(a.date, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + (a.heure || ''), meta: a.bareme ? fmt('preview.auditScore', { n: num(a.note) }) : fmt('preview.oldScale', { a: num(a.note_avant), b: num(a.note_apres) }) })), t('preview.firstAudit')),
      foot: latest ? previewGauge(Number(latest.note) || 0, 100, fmt('preview.osScore', { n: num(latest.note) })) : previewNote(t('preview.newScale')),
    };
  }
  if (key === 'notes') {
    const plates = flatNotes();
    return {
      stats: [[num(notesTotal()), notesTotal() > 1 ? t('preview.notes') : t('preview.note')], [num(noteGroups().length), t('preview.groups')]],
      list: previewList(plates.slice(0, 3).map((n) => ({ title: n.title, meta: n.group })), t('preview.noNotes')),
      foot: previewNote(t('preview.notesFoot')),
    };
  }
  if (key === 'tools') {
    const tools = list(S?.skills);
    return {
      stats: [[num(tools.length), t('preview.capabilities')]],
      list: previewList(tools.slice(0, 3).map((s) => ({ title: '/' + s.name, meta: s.description || '' })), t('preview.noTools')),
      foot: previewNote(t('preview.toolsFoot')),
    };
  }
  const p = periodInfo();
  return {
    stats: [[num(actions().length), t('preview.actions')], [num(objectives().length), t('preview.objectives')], [num(v.notes), t('preview.notes')]],
    list: previewList(actionItems, t('preview.nothingWaiting')),
    foot: previewNote(p.label + ' · ' + p.remaining),
  };
}
function renderHomePreview() {
  const previewPanel = $('#console-preview');
  if (!previewPanel || $('#console-home').hidden) return;
  const choice = $('.console-choice.is-selected') || $('.console-choice[data-resume]');
  const section = choice?.dataset.section || 'resume';
  const key = section === 'resume' ? currentView : section;
  const glyph = choice?.querySelector('.console-glyph')?.innerHTML || '';
  const head = '<div class="preview-head"><span class="preview-glyph">' + glyph + '</span>'
    + '<span class="preview-title"><small>' + esc(t('preview.tag')) + '</small><strong>' + esc(sectionTitle(key) || section) + '</strong></span>'
    + '<span class="preview-index">' + esc(SECTION_INDEX[section] || '') + '</span></div>';
  if (!S) {
    previewPanel.innerHTML = '<div class="preview-frame">' + head + '<p class="preview-empty">' + esc(t('preview.reading')) + '</p></div>';
    return;
  }
  const body = previewBody(key);
  previewPanel.innerHTML = '<div class="preview-frame">' + head + previewStats(body.stats) + body.list + body.foot + '</div>';
  previewPanel.dataset.section = section;
  animateNumbers(previewPanel);
}
// Same principle as the rail: a single highlight sliding from one entry to
// the next, measured afterwards since the counters change its height.
function positionConsoleBeam() {
  const menu = $('.console-menu'), choice = $('.console-choice.is-selected');
  if (!menu) return;
  menu.dataset.section = choice?.dataset.section || 'resume';
  // Measuring a hidden element costs a layout sync for a null result: wait
  // until the menu is on screen.
  if (!choice || $('#console-home').hidden) return;
  if (!choice.offsetHeight) return;
  menu.style.setProperty('--beam-y', choice.offsetTop + 'px');
  menu.style.setProperty('--beam-h', choice.offsetHeight + 'px');
}
function homeCounts() {
  const v = vault();
  return {
    objectives: [objectives().length, objectives().length > 1 ? t('preview.objectives') : t('preview.objective')],
    vault: [v.notes, v.notes > 1 ? t('preview.notes') : t('preview.note')],
    journal: [Number(S?.logs?.days) || 0, Number(S?.logs?.days) > 1 ? t('preview.days') : t('preview.day')],
    notes: [notesTotal(), notesTotal() > 1 ? t('preview.notes') : t('preview.note')],
    tools: [list(S?.skills).length, t('preview.tools')],
    audits: [audits().length, audits().length > 1 ? t('preview.audits') : t('preview.audit')],
  };
}
function updateHomeCounts() {
  if ($('#console-home').hidden) return;
  const data = S ? homeCounts() : {};
  document.querySelectorAll('.console-count').forEach((element) => {
    const entry = data[element.dataset.count];
    element.innerHTML = entry ? '<b>' + esc(num(entry[0])) + '</b><small>' + esc(entry[1]) + '</small>' : '';
  });
  if (document.body.dataset.surface === 'home') animateNumbers($('.console-menu'));
}
// The numbers land instead of appearing. The final value stays the one
// computed elsewhere: the count only joins it, and the exact string is
// rewritten on arrival, separators included. One token per container, so two
// zones animating at the same time never cancel each other.
const countTokens = new WeakMap();
function animateNumbers(root) {
  if (!root) return;
  const token = (countTokens.get(root) || 0) + 1;
  countTokens.set(root, token);
  // A flourish specific to “Infini”: elsewhere it would make the layout work
  // on every frame without bringing anything to the art direction.
  if (!window.acaMotion?.enabled) return;
  const targets = [];
  root.querySelectorAll('.stat-value, .zone-count, .pipeline-summary strong, .preview-stat-value, .console-count b').forEach((element) => {
    const node = [...element.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
    if (!node) return;
    const value = Number(String(node.nodeValue).replace(/[^0-9]/g, ''));
    if (!Number.isFinite(value) || value < 2) return;
    // The spaces around the number carry the layout; only the number changes,
    // num() rewriting the thousands separators on the way.
    const before = node.nodeValue.match(/^\s*/)[0];
    const after = node.nodeValue.match(/\s*$/)[0];
    targets.push({ node, value, before, after, final: node.nodeValue });
    node.nodeValue = before + '0' + after;
  });
  if (!targets.length) return;
  const start = performance.now(), duration = 520;
  const step = (now) => {
    if (token !== countTokens.get(root)) return;
    // A frame timestamp can precede `start`: bound to 0, otherwise the first
    // display shows a negative number.
    const progress = Math.max(0, Math.min(1, (now - start) / duration));
    const eased = 1 - (1 - progress) ** 3;
    targets.forEach((target) => {
      target.node.nodeValue = progress >= 1 ? target.final : target.before + num(Math.round(target.value * eased)) + target.after;
    });
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// The active rail line follows the current tile instead of being redrawn
// under each one: a single piece sliding, measured on the real layout.
function positionRailBeam() {
  const beam = $('#rail-beam'), rail = $('#rail'), active = $('#rail .tile.is-active');
  if (!beam || !rail) return;
  if ($('#shell').hidden || !active || active.hidden || !active.offsetHeight) { beam.dataset.idle = 'true'; return; }
  rail.style.setProperty('--beam-y', active.offsetTop + 'px');
  rail.style.setProperty('--beam-h', active.offsetHeight + 'px');
  rail.style.setProperty('--beam-x', active.offsetLeft + 'px');
  rail.style.setProperty('--beam-w', active.offsetWidth + 'px');
  delete beam.dataset.idle;
}

// --- Automatic routines: OS audits ------------------------------------------
// The interface reads the JSON reports written by scripts/routines_claude.py.
// It recomputes nothing: the score, the findings and the fixes are those of
// the report, and the routine state comes from data/runs.json via
// automations.py. The report files keep their own JSON schema (data keys).
function audits() { return list(S?.audits); }
function fixesDone(audit) { return list(audit?.fixes || audit?.correctifs).filter((c) => (c.status || c.statut) === 'done' || (c.status || c.statut) === 'fait').length; }
// Scale of 2026-09-19 (config/prompts/audit-os.md): a single score, on
// evidence, before the fixes. Reports without `scale` follow the old one
// (self-scored before and after) and do not compare with the new ones.
function latestAudit() { return audits().find((a) => !a.unreadable && a.scale); }
function routineState(state) {
  const key = 'routine.' + state;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : state;
}
// Audit axis keys come from the report JSON; an unknown key shows raw.
function axisLabel(axe) {
  if (!axe) return '';
  const key = 'axis.' + axe;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : axe;
}
// Nothing is irreversible: the latest snapshot that is not an undo's own is
// the start of the last session or routine; one button brings everything
// back to it (lib/acaos/snapshots.py).
function undoPanel() {
  const snaps = list(S?.snapshots);
  const target = snaps.find((s) => s.source !== 'undo');
  if (!target) return panel(t('undo.title'), '<p class="meta">' + esc(t('undo.none')) + '</p>');
  const when = dateLabel(String(target.created).slice(0, 10)) + ' ' + String(target.created).slice(11, 16);
  const changes = target.changes_since == null ? '' : ' · ' + fmt('undo.changes', { n: num(target.changes_since) });
  return panel(t('undo.title'), '<div class="report-block"><p>' + esc(fmt('undo.since', { label: target.label, when })) + esc(changes) + '</p>'
    + '<p class="meta">' + esc(t('undo.explain')) + '</p>'
    + '<button type="button" class="button" data-undo="' + esc(target.id) + '"' + (target.changes_since === 0 ? ' disabled' : '') + '>' + esc(t('undo.button')) + '</button></div>');
}
// Demo mode (foundations D22): until the user's onboarding, what the cockpit
// shows is the template's example data, and it says so on every page.
function demoBanner() {
  if (S?.onboarded !== false) return '';
  return '<div class="panel demo-banner" role="note"><strong>' + esc(t('demo.title')) + '</strong> ' + esc(t('demo.detail')) + '</div>';
}
// No space configured (config/spaces.yaml missing or empty): say how to
// create one rather than inventing example spaces.
function noSpacePage() {
  return header(t('space.noneTitle'), t('space.noneSubtitle')) + empty(t('space.none'), t('space.noneDetail'));
}
function routineLine(name_, schedule) {
  const r = list(S?.automations).find((a) => a.name === name_);
  const state = r ? routineState(r.run_state) : t('routine.notDeclared');
  const when = r?.last_success ? fmt('routine.lastSuccess', { date: dateLabel(String(r.last_success).slice(0, 10)), time: String(r.last_success).slice(11, 16) }) : '';
  return '<p class="info-line"><strong>' + esc(t('routine.name')) + '</strong> · ' + esc(schedule) + ' · ' + esc(state + when) + '</p>';
}
function fileLinks(files) {
  const all = list(files).filter(Boolean);
  return all.length ? '<div class="report-files">' + all.map((f) => '<button class="text-button" data-path="' + esc(f) + '">' + esc(String(f).split(/[\\/]/).slice(-2).join('/')) + ' ↗</button>').join('') + '</div>' : '';
}
// The axis/verdict/fix keys below are the audit report JSON schema
// (config/prompts/audit-os.md): data, not payload keys. The French keys
// remain recognized for the reports of the earlier, French-speaking era.
const AXES = ['reliability', 'memory', 'skills', 'efficiency', 'security', 'knowledge'];
const AXES_ANCIENS = ['memoire', 'process', 'connaissance'];
const VERDICT = {
  'holds': ['verdict.holds', 'active'], 'fails': ['verdict.fails', 'warm'], 'not yet observable': ['verdict.notYet', ''],
  'tient': ['verdict.holds', 'active'], 'ne tient pas': ['verdict.fails', 'warm'], 'pas encore observable': ['verdict.notYet', ''],
};
const FIX_STATUS = {
  deferred: ['fix.deferred', ''],
  fait: ['fix.done', 'active'], partiel: ['fix.partial', 'warm'], echec: ['fix.failed', 'warm'], reporte: ['fix.postponed', ''],
};
function delta(before, after) {
  const d = Number(after) - Number(before);
  return Number.isFinite(d) ? (d > 0 ? '+' : '') + num(d) : '-';
}
function reportDate(r) {
  const day = r.date || String(r.creneau || '').slice(0, 10);
  const time = r.time || r.heure || '';
  return dateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' }) + (time ? ' · ' + time : '');
}
function unreadable(r) {
  return '<details class="panel journal-entry"><summary>' + esc(r.slot) + '<small>' + esc(t('audit.unreadableTag')) + '</small></summary><div class="report-block"><p class="kpi-note">' + esc(t('audit.unreadable')) + '</p>' + fileLinks([r.file]) + '</div></details>';
}
function reportRow(item, badges) {
  const title = item.title || item.titre || '';
  const files = item.files || item.fichiers;
  return '<div class="action-row"><div class="action-copy"><strong>' + esc(title) + '</strong><div class="meta">' + esc(item.detail || '') + '</div>' + fileLinks(files) + '</div>' + badges + '</div>';
}
function auditEntry(a, open) {
  if (a.unreadable) return unreadable(a);
  const current = Boolean(a.scale), keys = current ? AXES : AXES_ANCIENS;
  const axes = keys.map((k) => {
    const x = a.axes?.[k] || {};
    const value = current ? x.score : x.apres;
    const outOf = current ? x.out_of : x.sur;
    const detail = current ? (x.capped ? t('audit.capped') : '') : fmt('audit.before', { n: num(x.avant) });
    const proofs = current ? x.proofs : x.preuves;
    return '<div class="kpi"><div class="kpi-row"><span>' + esc(t('axis.' + k)) + '</span><span class="value">' + num(value) + ' <small>/ ' + num(outOf) + esc(detail) + '</small></span></div>' + (Number(outOf) > 0 ? segments(Number(value) || 0, Number(outOf), t('axis.' + k)) : '')
      + (list(proofs).length ? '<ul class="vigilance">' + proofs.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '</div>';
  }).join('');
  const findings = list(a.findings || a.constats), fixes = list(a.fixes || a.correctifs), verifs = list(a.verification), wiki = a.wiki || {};
  const wikiPages = current ? [wiki.total_pages, wiki.created_pages, wiki.updated_pages] : [wiki.pages_total, wiki.pages_creees, wiki.pages_modifiees];
  const titleNote = current
    ? fmt('batch.scoreNote', { n: num(a.score) }) + (a.previous_score == null ? '' : fmt('batch.previous', { n: num(a.previous_score), d: delta(a.previous_score, a.score) }))
    : fmt('batch.oldScale', { a: num(a.note_avant), b: num(a.note_apres) });
  return '<details class="panel journal-entry"' + (open ? ' open' : '') + '><summary>' + esc(reportDate(a)) + '<small>' + esc(titleNote) + '</small></summary>'
    + (current ? '' : '<div class="report-block"><p class="kpi-note">' + esc(t('audit.oldScaleNote')) + '</p></div>')
    + ((a.summary || a.resume) ? '<div class="report-block"><p>' + esc(a.summary || a.resume) + '</p></div>' : '')
    + '<div class="report-block report-axes">' + axes + '</div>'
    + (verifs.length ? '<div class="report-block"><h3>' + esc(t('audit.verifiedFixes')) + '</h3>' + verifs.map((v) => { const st = VERDICT[v.verdict] || [null, '']; return reportRow({ title: v.title, detail: v.proof }, '<span class="badge ' + st[1] + '">' + esc(st[0] ? t(st[0]) : v.verdict || '?') + '</span>'); }).join('') + '</div>' : '')
    + '<div class="report-block"><h3>' + esc(fmt('audit.findings', { n: num(findings.length) })) + '</h3>' + (findings.length ? findings.map((c) => reportRow(c, '<span class="badge">' + esc(axisLabel(c.axis || c.axe)) + '</span><span class="badge' + ((c.severity === 'high' || c.gravite === 'haute') ? ' warm' : '') + '">' + esc(c.severity || c.gravite || '') + (c.points == null ? '' : ' · ' + num(c.points)) + '</span>')).join('') : '<p class="kpi-note">' + esc(t('audit.noFindings')) + '</p>') + '</div>'
    + '<div class="report-block"><h3>' + esc(fmt('audit.fixes', { f: num(fixesDone(a)), t: num(fixes.length) })) + '</h3>' + (fixes.length ? fixes.map((c) => { const st = FIX_STATUS[c.status || c.statut] || [null, '']; return reportRow(c, '<span class="badge">' + esc(axisLabel(c.axis || c.axe)) + '</span><span class="badge ' + st[1] + '">' + esc(st[0] ? t(st[0]) : c.status || c.statut || '?') + '</span>'); }).join('') : '<p class="kpi-note">' + esc(t('audit.noFixes')) + '</p>') + '</div>'
    + '<div class="report-block"><h3>' + esc(t('audit.wiki')) + '</h3><p class="meta">' + esc(fmt('audit.wikiLine', { n: num(wikiPages[0]), c: num(list(wikiPages[1]).length), m: num(list(wikiPages[2]).length) })) + '</p>' + fileLinks([...list(wikiPages[1]), ...list(wikiPages[2])]) + '</div>'
    + ((a.economics || a.economie) ? '<div class="report-block"><h3>' + esc(t('audit.savings')) + '</h3><p class="meta">' + esc(a.economics || a.economie) + '</p></div>' : '')
    + (list(a.next || a.suite).length ? '<div class="report-block"><h3>' + esc(t('audit.next')) + '</h3><ul>' + list(a.next || a.suite).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '')
    + '<div class="report-block">' + fileLinks([a.file]) + '</div></details>';
}

// --- goal loops ------------------------------------------------------------
// One loop per objective carrying a family (lib/acaos/loops.py, read through
// `scripts/loops.py cockpit`). The view knows no family and no deliverable:
// it shows what each loop's own loop.yaml says it prepares, and each case
// with the form it was prepared with. The answers go back through
// scripts/loops.py, and the next routine run learns from them.
function loops() {
  return list(S?.loops).filter((l) => !l.identity || l.identity === currentIdentity || l.identity === 'common');
}
function loopsAwaitingFeedback() {
  return loops().reduce((n, l) => n + list(l.cases).filter((c) => !c.answered).length, 0);
}
const LOOP_CASE_STATUS = { ready: '', done: 'active', partial: 'warm', late: 'warm', skipped: 'warm' };
function loopCase(loop, c, open) {
  const state = c.learned ? t('loop.learned') : c.answered ? t('loop.answered') : t('loop.toAnswer');
  const fields = list(c.form).map((q) => {
    const id = 'loop-' + c.id + '-' + q.key;
    return '<div class="feedback-field"><label for="' + esc(id) + '">' + esc(q.ask) + '</label>'
      + '<textarea id="' + esc(id) + '" rows="' + (q.key === 'remarks' || String(q.answer).includes('\n') ? 3 : 1) + '" data-loop-case="' + esc(c.id) + '" data-key="' + esc(q.key) + '">' + esc(q.answer) + '</textarea></div>';
  }).join('');
  return '<details class="panel journal-entry loop-case"' + (open ? ' open' : '') + '><summary>' + esc(c.title)
    + '<small>' + esc([dateLabel(c.created), state].filter(Boolean).join(' · ')) + '</small></summary>'
    + (c.data ? '<div class="report-block case-data">' + caseData(c) + '</div>' : '')
    + '<div class="report-block">' + markdown(String(c.body || '').replace(/^#\s+.+\r?\n/, '')) + '</div>'
    + '<div class="report-block feedback-form">'
    + (fields || '<p class="kpi-note">' + esc(t('loop.noForm')) + '</p>')
    + '<div class="dossier-actions">' + (fields ? '<button type="button" class="button" data-loop-save="' + esc(c.id) + '">' + esc(t('loop.save')) + '</button>' : '')
    + (c.folder ? '<button type="button" class="text-button" data-path="' + esc(c.folder) + '">' + esc(t('loop.openFolder')) + ' <span aria-hidden="true">↗</span></button>' : '')
    + '<span class="meta" role="status" data-loop-state="' + esc(c.id) + '"></span></div></div></details>';
}
// The curve of the feedback key the loop's own view names (its weight, its
// minutes...), oldest first. Values come computed from scripts/loops.py.
function loopChart(loop) {
  const points = list(loop.series).filter((p) => Number.isFinite(Number(p.value)));
  const key = loop.view?.chart;
  if (!key) return '';
  if (points.length < 2) return '<p class="kpi-note">' + esc(fmt('loop.chartWaiting', { key })) + '</p>';
  const values = points.map((p) => Number(p.value));
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const w = 600, h = 120, pad = 14;
  const x = (i) => pad + i * (w - 2 * pad) / (points.length - 1);
  const y = (v) => h - pad - (v - min) / span * (h - 2 * pad);
  const line = points.map((p, i) => x(i).toFixed(1) + ',' + y(Number(p.value)).toFixed(1)).join(' ');
  const last = points[points.length - 1], first = points[0];
  const label = fmt('loop.chartAria', { key, first: num(first.value), last: num(last.value), n: num(points.length) });
  return '<figure class="loop-chart"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(label) + '" preserveAspectRatio="none">'
    + '<polyline points="' + line + '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>'
    + points.map((p, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(Number(p.value)).toFixed(1) + '" r="3" fill="currentColor"><title>' + esc(dateLabel(p.date) + ' : ' + num(p.value)) + '</title></circle>').join('')
    + '</svg><figcaption>' + esc(key) + ' · ' + esc(dateLabel(first.date)) + ' ' + esc(num(first.value)) + ' → ' + esc(dateLabel(last.date)) + ' ' + esc(num(last.value)) + '</figcaption></figure>';
}
function loopCases(loop, cases) {
  const firstOpen = cases.findIndex((c) => !c.answered);
  if (loop.view?.layout !== 'board') return cases.map((c, i) => loopCase(loop, c, i === firstOpen)).join('');
  const columns = [
    [t('loop.toAnswer'), cases.filter((c) => !c.answered)],
    [t('loop.answered'), cases.filter((c) => c.answered && !c.learned)],
    [t('loop.learned'), cases.filter((c) => c.learned)],
  ];
  return '<div class="loop-board">' + columns.map(([title, items]) => '<div class="loop-column"><h3>' + esc(title) + ' <small>' + num(items.length) + '</small></h3>'
    + items.map((c) => loopCase(loop, c, c === cases[firstOpen])).join('') + '</div>').join('') + '</div>';
}
function loopPanel(loop) {
  const cases = list(loop.cases);
  const badges = '<span class="badge active">' + esc(t('family.' + loop.family) === 'family.' + loop.family ? loop.family : t('family.' + loop.family)) + '</span>'
    + (loop.due ? ' <span class="badge warm">' + esc(t('loop.due')) + '</span>' : '')
    + (loop.pending_feedback ? ' <span class="badge">' + esc(fmt('loop.pending', { n: num(loop.pending_feedback) })) + '</span>' : '');
  const rules = list(loop.rules);
  // A sub-goal is named under its goal (lib/acaos/loops.py leaves()).
  const title = (loop.parent_title ? esc(loop.parent_title) + ' › ' : '') + esc(loop.title || loop.objective);
  return '<section class="panel loop"><div class="panel-head"><h2>' + title + '</h2><div>' + badges + '</div></div>'
    + '<div class="report-block"><p><b>' + esc(t('loop.prepares')) + '</b> ' + esc(list(loop.deliverables).join(' · ')) + '</p>'
    + '<p class="meta">' + esc(fmt('loop.rhythm', { d: num(loop.cadence_days), b: num(loop.batch) })) + (loop.spec_written ? '' : ' · ' + esc(t('loop.seedOnly'))) + '</p>'
    + (rules.length ? '<h3>' + esc(t('loop.rules')) + '</h3><ul>' + rules.map((r) => '<li>' + esc(r.rule) + '</li>').join('') + '</ul>' : '')
    + (list(loop.screens).some((s) => s.type === 'curve' || s.type === 'indicators') ? '' : loopChart(loop))
    + '</div>'
    // The screens this loop picked among the templates of the four verbs
    // (computed by lib/acaos/templates.py, drawn by src/templates.js).
    + loopScreens(loop)
    + (cases.length ? loopCases(loop, cases) : '<div class="report-block"><p class="kpi-note">' + esc(t('loop.noCase')) + '</p></div>')
    + '</section>';
}
function loopsBlock() {
  const all = loops();
  if (S?.loopsError && !all.length) return section(t('loop.section'), t('page.readingUnavailable')) + '<p class="kpi-note">' + esc(t('loop.readError')) + '</p>';
  return section(t('loop.section'), fmt('loop.count', { n: num(all.length), w: num(loopsAwaitingFeedback()) }))
    + '<p class="kpi-note">' + esc(t('loop.note')) + '</p>'
    + (all.length ? all.map(loopPanel).join('') : empty(t('loop.none'), t('loop.noneDetail'), '∞'));
}

// --- the space's screen ----------------------------------------------------
// What the Overview shows first, and which standard blocks it hides: data
// written per user (lib/acaos/screen.py), never app code. A widget is the
// user's own page, run in a sandboxed frame: scripts only, no bridge, no
// disk, no access to this page. It receives its data.json by message.
function screen() {
  const own = S?.screens?.[currentIdentity];
  return { panels: list(own?.panels), hide: list(own?.hide), widgets: list(own?.widgets), error: own?.error || null };
}
const hidden = (block) => screen().hide.includes(block);
function screenPanel(item) {
  if (item.loop) {
    const loop = list(S?.loops).find((l) => l.objective === item.loop);
    if (!loop) return panel(item.title || item.loop, '<div class="panel-body"><p class="kpi-note">' + esc(t('screen.loopGone')) + '</p></div>');
    const next = list(loop.cases).find((c) => !c.answered);
    return panel(item.title || loop.title || loop.objective, '<div class="panel-body">'
      + '<p>' + (next ? esc(fmt('screen.nextCase', { title: next.title })) : esc(t('screen.allAnswered'))) + '</p>'
      + loopChart(loop) + '<div class="dossier-actions">' + viewLink('objectives', t('screen.openLoop')) + '</div></div>');
  }
  if (item.widget) {
    const widget = screen().widgets.find((w) => w.name === item.widget);
    const title = item.title || item.widget;
    if (!widget || !widget.url || widget.error) return panel(title, '<div class="panel-body"><p class="kpi-note">' + esc(fmt('screen.widgetBroken', { error: widget?.error || t('screen.widgetMissing') })) + '</p></div>');
    const height = Math.max(80, Math.min(900, Number(item.height) || 240));
    return panel(title, '<iframe class="widget-frame" sandbox="allow-scripts" title="' + esc(title) + '" src="' + esc(widget.url) + '" data-widget-name="' + esc(widget.name) + '" style="height:' + height + 'px"></iframe>');
  }
  if (item.text) return panel(item.title || t('screen.pinned'), markdown(item.text));
  return '';
}
function screenBlock() {
  const own = screen();
  return (own.error ? '<p class="kpi-note">' + esc(fmt('screen.specError', { error: own.error })) + '</p>' : '')
    + (own.panels.length ? '<div class="screen-grid">' + own.panels.map(screenPanel).join('') + '</div>' : '');
}

const VUES = {
  cockpit() {
    const c = counts(), v = vault(), objective = objectives()[0], next = nextAction();
    const kpis = objective ? resolveKpis(objective) : [];
    const taskValue = S?.tasks?.error ? '?' : num(c.open);
    const value = (x) => x === null || x === undefined ? '-' : num(x);
    const statHtml =       stat(value(actions().length), t('stat.openActions'), t('stat.inSpace'), 'objectives', 'attention')
        + stat(value(objectives().length), t('stat.activeObjectives'), t('stat.spaceDirection'), 'objectives')
        + stat(value(S?.tasks?.error ? null : c.open), t('stat.openTasks'), t('stat.freeTasks'), 'objectives')
        + stat(value(v.notes), t('stat.brainNotes'), t('stat.spaceResources'), 'vault', 'accent');
    return header(fmt('page.cockpitTitle', { space: name() }), t('page.cockpitSubtitle'), t('page.yourSpace') + ' / ' + name())
      + '<div class="hero-grid"><section class="panel mission"><span class="mission-marker">' + t('page.focus') + '</span><div class="eyebrow">' + esc(t('page.priorityObjective')) + '</div><h2>' + esc(objective?.title || t('page.spaceToMove')) + '</h2><p>' + esc(objective?.description || t('page.objectivesComing')) + '</p>' + action(next.label, next.attrs, true) + landscape() + '</section><section class="panel progress-panel"><h2 class="progress-title"><span aria-hidden="true">▥</span> ' + esc(t('page.progress')) + '</h2>' + (kpis.length ? kpis.map(kpiBlock).join('') : empty(t('page.noMeasure'), t('page.measureComing'))) + '</section></div>'
      + screenBlock()
      + (hidden('stats') ? '' : '<div class="stats-grid">' + statHtml + '</div>')
      + '<div class="dashboard-bottom"><div class="stack">' + (hidden('actions') ? '' : panel(t('page.nextActions'), '<div class="action-list">' + actionRows(5) + '</div>', viewLink('objectives'), '02')) + '</div><div class="stack">' + (hidden('activity') ? '' : panel(t('page.activityTraces'), activityBlock(), viewLink('journal'), '03')) + (hidden('library') ? '' : panel(t('page.yourLibrary'), vaultSummary(), viewLink('vault', t('page.explore')), '04')) + '</div></div>';
  },
  objectives() {
    return header(t('page.keepCourse'), t('page.objectivesSubtitle'))
      + '<div class="cards-grid">' + (objectives().map(objectiveCard).join('') || empty(t('page.noObjectives'), t('page.objectivesComing2'))) + '</div>'
      + loopsBlock()
      + section(t('page.derived'), fmt('page.actionsCount', { n: num(actions().length) }))
      + '<section class="panel action-list">' + actionRows() + '</section>'
      + '<p class="kpi-note">' + esc(t('page.derivedNote')) + '</p>'
      + section(t('page.freeTasksSection'), S?.tasks?.error ? t('page.readingUnavailable') : fmt('page.openCount', { n: num(openTasks().length) })) + '<section class="panel action-list">' + taskRows() + '</section>';
  },
  vault() {
    const v = vault();
    return header(t('page.vaultTitle'), fmt('page.vaultSubtitle', { n: num(v.notes), space: name() }))
      + '<div class="vault-map">' + (v.zones.map((z, i) => '<button class="zone-card" style="--zone-color:' + ZONE_COLORS[i % ZONE_COLORS.length] + '" data-path="' + esc(z.path) + '"><div class="zone-card-head"><h3>' + esc(z.name) + '</h3><span aria-hidden="true">↗</span></div><div class="zone-count">' + num(z.notes) + ' <small>' + esc(t('preview.notes')) + '</small></div><div class="meta">' + esc(fmt('page.subFolders', { n: num(list(z.subFolders).length), k: num(Math.round((z.bytes || 0) / 1024)) })) + '</div><div class="pixel-grid" aria-hidden="true">' + '<i></i>'.repeat(Math.max(0, Math.min(100, Number(z.notes) || 0))) + '</div></button>').join('') || empty(t('vault.empty'))) + '</div>'
      + section(t('page.resumeWhere'), t('page.recentMax')) + toolbar(t('page.searchNotes')) + '<div id="filtered-content"></div>';
  },
  journal() {
    const logs = list(S?.logs?.latest);
    return header(t('page.journalTitle'), t('page.journalSubtitle'))
      + undoPanel()
      + panel(t('page.lastTwoWeeks'), activityBlock())
      + section(t('page.latestEntries'), fmt('page.daysArchived', { n: num(S?.logs?.days) }))
      + (logs.length ? logs.map((log, i) => '<details class="panel journal-entry"' + (i === 0 ? ' open' : '') + '><summary>' + esc(dateLabel(log.name, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '<small>' + esc(t('page.journalEntryTag')) + '</small></summary><pre class="journal-content">' + esc(log.content) + '</pre></details>').join('') : empty(t('page.journalEmpty'), t('page.journalComing')));
  },
  notes() {
    const groups = noteGroups(), total = notesTotal();
    return header(t('page.notesTitle'), t('page.notesSubtitle'), t('page.notesEyebrow'))
      + '<p class="info-line">' + t('page.readOnly') + '</p>'
      + section(t('page.yourNotes'), fmt('page.notesCount', { n: num(total), s: total > 1 ? 'S' : '', g: num(groups.length), gs: groups.length > 1 ? 'S' : '' }))
      + (groups.length
        ? groups.map((g) => panel(g.title, '<div class="report-block"><ul>'
            + g.notes.map((n) => '<li><strong>' + esc(n.title) + '</strong>' + (n.detail ? ' ' + esc(n.detail) : '') + '</li>').join('')
            + '</ul></div>')).join('')
        : empty(t('page.noNotes'), t('page.writeNote'), '✎'));
  },
  audits() {
    const all = audits(), latest = latestAudit();
    const summary = latest
      ? '<div class="panel pipeline-summary">' + [[num(latest.note), t('audit.currentScore')], [latest.note_precedente == null ? '-' : num(latest.note_precedente), t('audit.previousScore')], [latest.note_precedente == null ? '-' : delta(latest.note_precedente, latest.note), t('audit.gap')], [num(fixesDone(latest)), t('audit.fixesApplied')], [num(all.length), t('audit.archived')]].map(([value, label]) => '<div><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>').join('') + '</div>'
      : '<p class="kpi-note">' + esc(t('audit.newScaleNote')) + '</p>';
    return header(t('audit.title'), t('audit.subtitle'), t('audit.eyebrow'))
      + routineLine('os/continuous_audit', t('audit.schedule'))
      + summary
      + section(t('audit.section'), fmt('audit.count', { n: num(all.length) }))
      + (all.length ? all.map((a, i) => auditEntry(a, i === 0)).join('') : empty(t('audit.none'), t('audit.noneDetail'), '▲'));
  },
  tools() {
    return header(t('page.toolsTitle'), t('page.toolsSubtitle'))
      + '<p class="info-line">' + esc(t('page.toolsNote')) + '</p>'
      + toolbar(t('page.searchTools')) + '<div id="filtered-content"></div>';
  },
};
