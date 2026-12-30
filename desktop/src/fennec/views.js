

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
function empty(title, detail = '', symbol = '◇', action = '') {
  // action : préfixe i18n (label + prompt). Une seule par vue ; le bouton pré-remplit le chat sans envoyer (chat.js chatPrefill).
  const button = action ? '<button type="button" class="empty-action" data-chat-prefill="' + esc(t(action + '.prompt')) + '">' + esc(t(action + '.label')) + '</button>' : '';
  return '<div class="empty"><span class="empty-symbol" aria-hidden="true">' + symbol + '</span><strong>' + esc(title) + '</strong>' + esc(detail) + button + '</div>';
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

function targetLabel(kpi) {
  if (kpi.target == null) return '';
  return kpi.target_status === 'to_confirm'
    ? ' <small class="cible-a-confirmer" title="' + esc(t('kpi.targetTitle')) + '">' + esc(fmt('kpi.targetMark', { n: num(kpi.target) })) + '</small>'
    : ' <small>/ ' + esc(num(kpi.target)) + '</small>';
}
function kpiBlock(kpi) {
  const label = esc(kpi.label);

  if (kpi.measured === false || kpi.value === null || kpi.value === undefined) {
    return '<div class="kpi"><div class="kpi-row"><span>' + label + '</span><span class="value"><small>' + esc(t('kpi.notMeasured')) + '</small></span></div><p class="kpi-note">'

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
function nextAction() {
  const first = actions()[0];
  if (first) return { actionable: true, label: first.action, attrs: 'data-view="objectives"' };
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

function mdInline(text) {

  const tokens = /`([^`]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>`]+)/g;
  const format = value => esc(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^\s_](?:[^_\n]*?[^\s_])?)_(?!\w)/g, '$1<em>$2</em>');
  let out = '', start = 0, match;
  while ((match = tokens.exec(String(text)))) {
    out += format(String(text).slice(start, match.index));
    if (match[1]) out += '<code>' + esc(match[1]) + '</code>';
    else {
      const raw = match[3] || match[4];
      const url = match[3] ? raw : raw.replace(/[.,;:!?)}\]]+$/, '');
      out += '<button type="button" class="text-button md-link" data-url="' + esc(url) + '">' + format(match[2] || url) + '</button>' + (match[3] ? '' : esc(raw.slice(url.length)));
    }
    start = tokens.lastIndex;
  }
  return out + format(String(text).slice(start));
}
function markdown(source, { codeTools = false } = {}) {
  const lines = String(source || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/);
  const out = [];
  let para = [], quote = [], bulletList = null, fence = null, language = '', tableRows = [];
  const TABLE_ROW = /^\s*\|.*\|\s*$/;
  const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
  const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const codeBlock = () => {
    const pre = '<pre class="md-code" tabindex="0"><code>' + esc(fence.join('\n')) + '</code></pre>';
    return codeTools ? '<div class="md-code-block"><div class="md-code-head"><span>' + esc(language || t('chat.code')) + '</span><button type="button" class="message-action" data-chat-copy-code>' + esc(t('chat.copyCode')) + '</button></div>' + pre + '</div>' : pre;
  };
  const flush = () => {
    if (tableRows.length) {
      if (tableRows.length >= 2 && TABLE_SEP.test(tableRows[1])) {
        const head = cells(tableRows[0]);
        out.push('<div class="md-table-wrap" tabindex="0" role="region" aria-label="' + esc(t('chat.table')) + '"><table><thead><tr>' + head.map((c) => '<th scope="col">' + mdInline(c) + '</th>').join('') + '</tr></thead><tbody>'
          + tableRows.slice(2).map((row) => { const r = cells(row); return '<tr>' + head.map((_, i) => '<td>' + mdInline(r[i] || '') + '</td>').join('') + '</tr>'; }).join('') + '</tbody></table></div>');
      } else out.push('<p>' + mdInline(tableRows.map((l) => l.trim()).join(' ')) + '</p>');
      tableRows = [];
    }
    if (para.length) { out.push('<p>' + mdInline(para.join(' ')) + '</p>'); para = []; }
    if (quote.length) { out.push('<blockquote>' + quote.map((l) => mdInline(l)).join('<br>') + '</blockquote>'); quote = []; }
    if (bulletList) { out.push('<' + bulletList.tag + '>' + bulletList.items.map((i) => '<li>' + mdInline(i) + '</li>').join('') + '</' + bulletList.tag + '>'); bulletList = null; }
  };
  for (const line of lines) {
    let m;

    if (fence) {
      if (/^\s*```/.test(line)) { out.push(codeBlock()); fence = null; }
      else fence.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { flush(); fence = []; language = line.replace(/^\s*```/, '').trim().slice(0, 40); continue; }
    if (TABLE_ROW.test(line)) { if (!tableRows.length) flush(); tableRows.push(line); continue; }
    if (tableRows.length) flush();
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

      if (!quote.length) flush();
    } else if (bulletList && /^\s+/.test(line)) {
      bulletList.items[bulletList.items.length - 1] += ' ' + line.trim();
    } else {
      if (quote.length || bulletList) flush();
      para.push(line.trim());
    }
  }
  flush();
  if (fence) out.push(codeBlock());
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
  const tools = list(S?.skills).filter((s) => normalize(s.name + ' ' + skillText(s)).includes(normalize(filters.query)));
  return { count: tools.length, html: tools.length ? '<div class="cards-grid">' + tools.map((s) => '<article class="panel tool-card"><div class="tool-heading"><span class="tool-symbol" aria-hidden="true">/</span><h3>' + esc(s.name) + '</h3></div><p>' + esc(skillText(s)) + '</p></article>').join('') + '</div>' : empty(t('tools.none'), t('tools.noneDetail')) };
}

const SECTION_INDEX = { resume: '01', objectives: '02', vault: '03', journal: '04', notes: '05', tools: '06', audits: '07' };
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
    const hand = notesTotal();
    return {
      stats: [[num(v.notes), t('preview.notes')], [num(hand), hand > 1 ? t('preview.handNotes') : t('preview.handNote')], [num(v.zones.length), t('preview.folders')]],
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
      stats: [[latest ? num(latest.score) : '-', t('preview.scoreOf100')], [num(audits().length), t('preview.audits')], [latest ? num(fixesDone(latest)) : '-', t('preview.fixes')]],
      list: previewList(all.slice(0, 3).map((a) => ({ title: dateLabel(a.date, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + (a.heure || ''), meta: a.scale ? fmt('preview.auditScore', { n: num(a.score) }) : fmt('preview.oldScale', { a: num(a.note_avant), b: num(a.note_apres) }) })), t('preview.firstAudit')),
      foot: latest ? previewGauge(Number(latest.score) || 0, 100, fmt('preview.osScore', { n: num(latest.score) })) : previewNote(t('preview.newScale')),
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
      list: previewList(tools.slice(0, 3).map((s) => ({ title: '/' + s.name, meta: skillText(s) })), t('preview.noTools')),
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

function positionConsoleBeam() {
  const menu = $('.console-menu'), choice = $('.console-choice.is-selected');
  if (!menu) return;
  menu.dataset.section = choice?.dataset.section || 'resume';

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

const countTokens = new WeakMap();
function animateNumbers(root) {
  if (!root) return;
  const token = (countTokens.get(root) || 0) + 1;
  countTokens.set(root, token);

  if (!window.acaMotion?.enabled) return;
  const targets = [];
  root.querySelectorAll('.stat-value, .zone-count, .pipeline-summary strong, .preview-stat-value, .console-count b').forEach((element) => {
    const node = [...element.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
    if (!node) return;
    const value = Number(String(node.nodeValue).replace(/[^0-9]/g, ''));
    if (!Number.isFinite(value) || value < 2) return;

    const before = node.nodeValue.match(/^\s*/)[0];
    const after = node.nodeValue.match(/\s*$/)[0];
    targets.push({ node, value, before, after, final: node.nodeValue });
    node.nodeValue = before + '0' + after;
  });
  if (!targets.length) return;
  const start = performance.now(), duration = 520;
  const step = (now) => {
    if (token !== countTokens.get(root)) return;

    const progress = Math.max(0, Math.min(1, (now - start) / duration));
    const eased = 1 - (1 - progress) ** 3;
    targets.forEach((target) => {
      target.node.nodeValue = progress >= 1 ? target.final : target.before + num(Math.round(target.value * eased)) + target.after;
    });
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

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

function audits() { return list(S?.audits); }
function fixesDone(audit) { return list(audit?.fixes || audit?.correctifs).filter((c) => (c.status || c.statut) === 'done' || (c.status || c.statut) === 'fait').length; }

function latestAudit() { return audits().find((a) => !a.unreadable && a.scale); }
function routineState(state) {
  const key = 'routine.' + state;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : state;
}

function axisLabel(axe) {
  if (!axe) return '';
  const key = 'axis.' + axe;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : axe;
}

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

function noSpacePage() {
  if (S?.onboarded === false) {
    return header(t('space.welcomeTitle'), t('space.welcomeSubtitle')) + empty(t('space.welcome'), t('space.welcomeDetail'))
      + '<p><button type="button" class="chat-chip is-primary" data-chat-start>' + esc(t('chat.getStarted')) + '</button></p>';
  }
  return header(t('space.noneTitle'), t('space.noneSubtitle')) + empty(t('space.none'), t('space.noneDetail'))
    + '<p><button type="button" class="chat-chip is-primary" data-chat-prefill="' + esc(t('space.configureRequest')) + '">' + esc(t('space.welcomeGo')) + '</button></p>';
}
function routineLine(name_) {
  const r = list(S?.automations).find((a) => a.name === name_);
  const state = r ? routineState(r.run_state) : t('routine.notDeclared');
  const schedule = r?.schedule || r?.frequency || t('routine.scheduleUnknown');
  const when = r?.last_success ? fmt('routine.lastSuccess', { date: dateLabel(String(r.last_success).slice(0, 10)), time: String(r.last_success).slice(11, 16) }) : '';
  return '<p class="info-line"><strong>' + esc(t('routine.name')) + '</strong> · ' + esc(schedule) + ' · ' + esc(state + when) + '</p>';
}
function fileLinks(files) {
  const all = list(files).filter(Boolean);
  return all.length ? '<div class="report-files">' + all.map((f) => '<button class="text-button" data-path="' + esc(f) + '">' + esc(String(f).split(/[\\/]/).slice(-2).join('/')) + ' ↗</button>').join('') + '</div>' : '';
}

const AXES = ['reliability', 'memory', 'skills', 'efficiency', 'security', 'knowledge'];
const AXES_ANCIENS = ['memoire', 'process', 'connaissance'];
const VERDICT = {
  'holds': ['verdict.holds', 'is-success'], 'fails': ['verdict.fails', 'is-danger'], 'not yet observable': ['verdict.notYet', ''],
  'tient': ['verdict.holds', 'is-success'], 'ne tient pas': ['verdict.fails', 'is-danger'], 'pas encore observable': ['verdict.notYet', ''],
};
const FIX_STATUS = {
  deferred: ['fix.deferred', ''],
  fait: ['fix.done', 'is-success'], partiel: ['fix.partial', 'warm'], echec: ['fix.failed', 'is-danger'], reporte: ['fix.postponed', ''],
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
    + '<div class="report-block"><h3>' + esc(fmt('audit.findings', { n: num(findings.length) })) + '</h3>' + (findings.length ? findings.map((c) => reportRow(c, '<span class="badge">' + esc(axisLabel(c.axis || c.axe)) + '</span><span class="badge' + ((c.severity === 'high' || c.gravite === 'haute') ? ' is-danger' : '') + '">' + esc(c.severity || c.gravite || '') + (c.points == null ? '' : ' · ' + num(c.points)) + '</span>')).join('') : '<p class="kpi-note">' + esc(t('audit.noFindings')) + '</p>') + '</div>'
    + '<div class="report-block"><h3>' + esc(fmt('audit.fixes', { f: num(fixesDone(a)), t: num(fixes.length) })) + '</h3>' + (fixes.length ? fixes.map((c) => { const st = FIX_STATUS[c.status || c.statut] || [null, '']; return reportRow(c, '<span class="badge">' + esc(axisLabel(c.axis || c.axe)) + '</span><span class="badge ' + st[1] + '">' + esc(st[0] ? t(st[0]) : c.status || c.statut || '?') + '</span>'); }).join('') : '<p class="kpi-note">' + esc(t('audit.noFixes')) + '</p>') + '</div>'
    + '<div class="report-block"><h3>' + esc(t('audit.wiki')) + '</h3><p class="meta">' + esc(fmt('audit.wikiLine', { n: num(wikiPages[0]), c: num(list(wikiPages[1]).length), m: num(list(wikiPages[2]).length) })) + '</p>' + fileLinks([...list(wikiPages[1]), ...list(wikiPages[2])]) + '</div>'
    + ((a.economics || a.economie) ? '<div class="report-block"><h3>' + esc(t('audit.savings')) + '</h3><p class="meta">' + esc(a.economics || a.economie) + '</p></div>' : '')
    + (list(a.next || a.suite).length ? '<div class="report-block"><h3>' + esc(t('audit.next')) + '</h3><ul>' + list(a.next || a.suite).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '')
    + '<div class="report-block">' + fileLinks([a.file]) + '</div></details>';
}

function loops() {
  return list(S?.loops).filter((l) => !l.identity || l.identity === currentIdentity || l.identity === 'common');
}
function loopsAwaitingFeedback() {
  return loops().reduce((n, l) => n + list(l.cases).filter((c) => !c.answered).length, 0);
}
const LOOP_CASE_STATUS = { ready: '', done: 'is-success', partial: 'warm', late: 'warm', skipped: 'warm' };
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

  const title = (loop.parent_title ? esc(loop.parent_title) + ' › ' : '') + esc(loop.title || loop.objective);
  return '<section class="panel loop"><div class="panel-head"><h2>' + title + '</h2><div>' + badges + '</div></div>'
    + '<div class="report-block"><p><b>' + esc(t('loop.prepares')) + '</b> ' + esc(list(loop.deliverables).join(' · ')) + '</p>'
    + '<p class="meta">' + esc(fmt('loop.rhythm', { d: num(loop.cadence_days), b: num(loop.batch) })) + (loop.spec_written ? '' : ' · ' + esc(t('loop.seedOnly'))) + '</p>'
    + (rules.length ? '<h3>' + esc(t('loop.rules')) + '</h3><ul>' + rules.map((r) => '<li>' + esc(r.rule) + '</li>').join('') + '</ul>' : '')
    + (list(loop.screens).some((s) => s.type === 'curve' || s.type === 'indicators') ? '' : loopChart(loop))
    + '</div>'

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

// 2026-11-29 : la description d'un SKILL.md est écrite pour Claude, en anglais ;
// la page montre un résumé dans la langue de l'utilisateur quand il existe.
function skillText(s) {
  return (I18N[lang()] || {})['skill.desc.' + s.name] || s.description || t('tools.noDescription');
}

function briefScreen(objective, next) {
  const logs = list(S?.logs?.latest).filter(log => !log.identity || log.identity === currentIdentity);
  const suspended = openTasks().find((task) => task && (task.title || task.action));
  const title = objective?.title || t('page.spaceToMove');

  const journalNote = (log) => {
    const lines = String(log?.content || '').split(/\r?\n/);
    const notes = [];
    for (let i = 0; i < lines.length; i += 1) {
      const match = /^\s*[-*]\s+(\S.*)$/.exec(lines[i]);
      if (!match) continue;
      let body = match[1];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^\s*(?:[-*]\s|[#>])/.test(lines[i + 1])) body += ' ' + lines[++i].trim();
      // 2026-11-29 : le marqueur technique de session (Stop hook) n'est pas une note.
      body = body.replace(/<!--[\s\S]*?-->/g, '').trim();
      if (body && !/^\[\d{2}:\d{2}\]\s*active session$/i.test(body)) notes.push(body);
    }

    return notes.reverse().find(line => !/^(?:file:|see docs\/|only takes effect|a journal is|this journal is)/i.test(line)) || '';
  };
  const observation = (log) => {
    const body = journalNote(log);
    if (!body) return '';
    const path = /^\d{4}-\d{2}-\d{2}$/.test(String(log.name)) ? 'memory/logs/' + log.name + '.md' : '';
    const preview = body.length > 120 ? body.slice(0, 117).trimEnd() + '…' : body;
    const source = path && S?.root
      ? '<button type="button" class="text-button" data-path="' + esc(S.root + '/' + path) + '">' + esc(t('brief.openSource')) + '</button>'
      : viewLink('journal', t('brief.openSource'));
    return '<li class="entry entry--observation" data-objet="observation"><span class="node node--observation" aria-hidden="true"></span>'
      + '<p class="entry-date">' + esc(dateLabel(log.name)) + '</p>'
      + '<p class="entry-state">' + esc(t('brief.latestTrace')) + '</p>'
      + '<p class="entry-body">' + esc(preview) + '</p>'
      + '<details class="trace-details"><summary>' + esc(t('brief.traceDetails')) + '</summary><p class="entry-body">' + esc(body) + '</p>'
      + '<p class="entry-proof">' + esc(path) + '</p>' + source + '</details>'
      + viewLink('journal', t('brief.traceHistory')) + '</li>';
  };
  // E1 : « reprendre » prépare le message dans le chat (data-chat-prefill, comme D1) au lieu de l'envoyer.
  const suspendedTitle = suspended ? String(suspended.title || suspended.action || '') : '';
  const suspension = suspendedTitle
    ? '<li class="entry entry--suspension" data-objet="suspension"><span class="node node--suspension" aria-hidden="true"></span>'
      + '<p class="entry-state">' + esc(t('page.yourTasks')) + '</p>'
      + '<p class="entry-body">' + esc(suspendedTitle) + '</p>'
      + '<div class="chips"><button type="button" class="chip" data-chat-prefill="' + esc(t('brief.reshume') + ' : ' + suspendedTitle) + '">' + esc(t('brief.reshume')) + '</button></div></li>'
    : '';
  const actionable = Boolean(next?.actionable && next.label);
  const focalBody = actionable ? esc(next.label) : esc(t('brief.noNextAction'));
  const definePrompt = fmt('brief.defineNextPrompt', { objective: title });
  // D1 : « Ton prochain geste » prépare le message dans le chat (data-chat-prefill) au lieu de l'envoyer ; « Autre chose » ouvre une saisie libre.
  const focal = '<li class="entry entry--focal" data-objet="proposition"><span class="node node--proposition" aria-hidden="true"></span>'
    + '<div class="focal-panel"><p class="rubrique-tag">' + esc(t('brief.focalTag')) + '</p>'
    + '<p class="entry-body">' + focalBody + '</p>'
    + '<div class="chips" role="group" aria-label="' + esc(t('brief.r4')) + '">'
    + (actionable ? '<button type="button" class="chip chip--primary" ' + (next.attrs || '') + '>' + esc(t('brief.openAction')) + '</button>'
      : '<button type="button" class="chip chip--primary" data-chat-prefill="' + esc(definePrompt) + '">' + esc(t('brief.defineNext')) + '</button>')
    + '<button type="button" class="chip" data-chat-prefill="' + esc(t('brief.reread') + ' : ' + title) + '">' + esc(t('brief.reread')) + '</button>'
    + (actionable ? '<button type="button" class="chip chip--other" data-chat-other>' + esc(t('brief.other')) + '</button>' : viewLink('objectives', t('actions.seeObjectives')))
    + '</div></div></li>';

  const snaps = list(S?.snapshots);
  const undoTarget = snaps.find((s) => s.source !== 'undo');
  const undone = !!(snaps[0] && snaps[0].source === 'undo');
  const postActe = !!undoTarget;
  const when = postActe
    ? (() => { const s = undone ? snaps[0] : undoTarget; return dateLabel(String(s.created).slice(0, 10)) + ' ' + String(s.created).slice(11, 16); })()
    : '';
  const sceau = (variant) => '<svg class="sceau sceau--' + variant + '" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">'
    + '<path class="pebble" d="M4.5 7.2C5.2 3.8 9.1 2 13.2 2.8c3.8.7 6.6 3.9 6.3 7.6-.3 3.2-2.2 5.4-4.1 7.2-1.5 1.4-3.6 3.2-5.9 3.6-3.1.5-5.7-1.3-6.4-4.2-.5-2.1.1-4.5 1.4-9.8z"/>'
    + '<path class="facet" d="M15.2 3.4c2.8 1.1 4.6 3.6 4.5 6.4 0 1.4-.4 2.7-1.1 3.8L14 5.2l1.2-1.8z"/></svg>';
  const banner = postActe
    ? '<div class="result-banner' + (undone ? ' result-banner--annule' : ' result-banner--ok') + '">'
      + sceau(undone ? 'annule' : 'execute')
      + '<div><p class="title' + (undone ? ' strike' : '') + '">' + esc(undone ? t('brief.acteAnnule') : t('brief.acteOk')) + '</p>'
      + '<p class="meta">' + esc((undone ? t('brief.stateAnnule') : t('brief.stateExe')) + ' · ' + when
        + ' · ' + (undone ? t('brief.restored') : t('brief.undoable'))) + '</p></div></div>'
    : '';
  const annuleEntry = postActe && undone
    ? '<li class="entry entry--annule" data-objet="annulation"><span class="node node--annule" title="' + esc(t('brief.stateAnnule')) + '" aria-hidden="true"></span>'
      + '<p class="entry-date">' + esc(dateLabel(String(snaps[0].created).slice(0, 10)) + ' ' + String(snaps[0].created).slice(11, 16)) + '</p>'
      + '<p class="entry-state">' + esc(t('brief.stateAnnule')) + '</p>'
      + '<p class="entry-body">' + esc(t('brief.undoneBody')) + '</p>'
      + '<p class="entry-proof">' + esc(fmt('brief.undoneProof', { id: undoTarget.id })) + '</p></li>'
    : '';
  const undoCard = postActe
    ? '<li class="entry" data-objet="annulation" data-rubrique="5"><span class="node node--execute" aria-hidden="true"></span>'
      + '<div class="auth-card"><p class="rubrique-tag"><span class="n">5</span> ' + esc(t('brief.r5Undo')) + '</p>'
      + '<div class="auth-grid">'
      + '<div class="auth-field"><span class="lab">' + esc(t('brief.labScope')) + '</span><span class="val">' + esc(fmt('brief.valScope', { id: undoTarget.id })) + '</span></div>'
      + '<div class="auth-field"><span class="lab">' + esc(t('brief.labWindow')) + '</span><span class="val">' + esc(t('brief.valWindow')) + '</span></div>'
      + '<div class="auth-field auth-field--prose"><span class="lab">' + esc(t('brief.labConseq')) + '</span><span class="val-prose">' + esc(t('undo.explain')) + '</span></div>'
      + '</div>'
      + '<div class="auth-actions"><button type="button" class="btn-neutral" data-undo="' + esc(undoTarget.id) + '">' + esc(t('undo.button')) + '</button></div>'
      + '<p class="auth-note">' + esc(t('brief.authNote')) + '</p></div></li>'
    : '';
  const returnPath = postActe
    ? '<div class="return-path" role="group" aria-label="' + esc(t('brief.returnTitle')) + '">'
      + '<h3>' + esc(t('brief.returnTitle')) + '</h3>'
      + '<p>' + esc(t('brief.returnBody')) + '</p>'
      + '<div class="return-row">'
      + '<span class="version-chip"><span>' + esc(t('brief.chipBefore')) + '</span> ' + esc(undoTarget.id) + ' · ' + esc(t('brief.chipOk')) + '</span>'
      + '<span class="return-arrow" aria-hidden="true">→</span>'
      + '<span class="version-chip"><span class="now">' + esc(t('brief.chipNow')) + '</span> ' + esc(t('brief.nowLocal')) + '</span>'
      + '<button type="button" class="btn-ghost" data-undo="' + esc(undoTarget.id) + '">' + esc(fmt('brief.returnBtn', { id: undoTarget.id })) + '</button>'
      + '</div></div>'
    : '';
  const legend = postActe
    ? '<div class="perc-legend">'
      + '<span><i class="lg-exe" aria-hidden="true"></i> ' + esc(t('brief.legendOk')) + '</span>'
      + '<span><i class="lg-ann" aria-hidden="true"></i> ' + esc(t('brief.legendAnnule')) + '</span>' + '</div>'
    : '';
  return '<section class="brief-screen" aria-label="' + esc(t('page.cockpitTitle')) + '">'
    + '<p class="ctx-eyebrow">' + esc(name()) + '</p>'
    + '<header class="ctx" data-rubrique="1"><p class="ctx-label"><span class="n">1</span> ' + esc(t('brief.r1')) + '</p>'
    + '<h1 class="ctx-reflect">' + esc(title) + '</h1>'
    + (objective?.created ? '<p class="ctx-meta">' + esc(t('brief.openSince')) + ' ' + esc(dateLabel(String(objective.created).slice(0, 10))) + '</p>' : '') + '</header>'
    + banner
    + '<ol class="spine" aria-label="' + esc(t('brief.r2')) + '">'
    + focal
    + logs.filter(log => journalNote(log)).slice(0, 1).map(observation).join('')
    + (suspension ? '<li class="trans" aria-hidden="true">→</li>' + suspension : '')
    + annuleEntry
    + '<li class="trans" aria-hidden="true">' + esc(t('brief.transExec')) + '</li>'
    + undoCard
    + '</ol>'
    + returnPath
    + legend
    + (postActe ? '' : '<div class="auth-minimal" data-rubrique="5"><span class="rubrique-tag"><span class="n">5</span> ' + esc(t('brief.r5')) + '</span> : '
      + '<strong>' + esc(t('brief.authNone')) + '</strong>'
      + '</div>')
    + '</section>';
}

const VUES = {
  // [BRAIN] vue Brain : emplacement vide, la section 3D y est placée par ../brain/shell-glue.js
  brain() { return '<div id="brain-slot" aria-label="Brain"><p class="empty-state" role="status">' + esc(t('brain.notConnected')) + '</p></div>'; },
  cockpit() {

    const c = counts(), objective = objectives()[0], next = nextAction();
    const kpis = (objective ? resolveKpis(objective) : []).slice(0, 3);
    const value = (x) => x === null || x === undefined ? '-' : num(x);

    const statHtml = stat(value(actions().length), t('stat.openActions'), t('stat.inSpace'), 'objectives', 'attention')
        + stat(value(objectives().length), t('stat.activeObjectives'), t('stat.spaceDirection'), 'objectives')
        + stat(value(S?.tasks?.error ? null : c.open), t('stat.openTasks'), t('stat.freeTasks'), 'objectives');
    return briefScreen(objective, next)
      + '<section class="panel progress-panel progress-panel--secondary" aria-label="' + esc(t('page.progress')) + '"><h2 class="progress-title"><span aria-hidden="true">▥</span> ' + esc(t('page.progress')) + '</h2>' + (kpis.length ? kpis.map(kpiBlock).join('') : empty(t('page.noMeasure'), t('page.measureComing'))) + '</section>'
      + screenBlock()
      + '<div class="dashboard-bottom"><div class="stack">' + (hidden('actions') ? '' : panel(t('page.nextActions'), '<div class="action-list">' + actionRows(5) + '</div>', viewLink('objectives'), '02')) + '</div><div class="stack">' + (hidden('activity') ? '' : panel(t('page.activityTraces'), activityBlock(), viewLink('journal'), '03')) + (hidden('library') ? '' : panel(t('page.yourLibrary'), vaultSummary(), viewLink('vault', t('page.explore')), '04')) + '</div></div>'
      + (hidden('stats') ? '' : '<div class="stats-grid stats-grid--secondary">' + statHtml + '</div>');
  },
  objectives() {
    return header(t('page.keepCourse'), t('page.objectivesSubtitle'))
      + '<div class="cards-grid">' + (objectives().map(objectiveCard).join('') || empty(t('page.noObjectives'), t('page.objectivesComing2'), '◇', 'empty.objective')) + '</div>'
      + loopsBlock()
      + section(t('page.derived'), fmt('page.actionsCount', { n: num(actions().length) }))
      + '<section class="panel action-list">' + actionRows() + '</section>'
      + '<p class="kpi-note">' + esc(t('page.derivedNote')) + '</p>'
      + section(t('page.freeTasksSection'), S?.tasks?.error ? t('page.readingUnavailable') : fmt('page.openCount', { n: num(openTasks().length) })) + '<section class="panel action-list">' + taskRows() + '</section>';
  },
  vault() {

    const v = vault();
    const groups = noteGroups(), total = notesTotal();
    const hand = groups.length
      ? groups.map((g) => panel(g.title, '<div class="report-block"><ul>'
          + g.notes.map((n) => '<li><strong>' + esc(n.title) + '</strong>' + (n.detail ? ' ' + esc(n.detail) : '') + '</li>').join('')
          + '</ul></div>')).join('')
      : empty(t('page.noNotes'), t('page.writeNote'), '✎');
    return header(t('page.vaultTitle'), fmt('page.vaultSubtitle', { n: num(v.notes), space: name() }))
      + '<div class="vault-map">' + (v.zones.map((z, i) => '<button class="zone-card" style="--zone-color:' + ZONE_COLORS[i % ZONE_COLORS.length] + '" data-path="' + esc(z.path) + '"><div class="zone-card-head"><h3>' + esc(z.name) + '</h3><span aria-hidden="true">↗</span></div><div class="zone-count">' + num(z.notes) + ' <small>' + esc(t('preview.notes')) + '</small></div><div class="meta">' + esc(fmt('page.subFolders', { n: num(list(z.subFolders).length), k: num(Math.round((z.bytes || 0) / 1024)) })) + '</div><div class="pixel-grid" aria-hidden="true">' + '<i></i>'.repeat(Math.max(0, Math.min(100, Number(z.notes) || 0))) + '</div></button>').join('') || empty(t('vault.empty'), t('vault.emptyDetail'), '◇', 'empty.note')) + '</div>'
      + section(t('page.resumeWhere'), t('page.recentMax')) + toolbar(t('page.searchNotes')) + '<div id="filtered-content"></div>'
      + '<p class="info-line">' + t('page.readOnly') + '</p>'
      + section(t('page.yourNotes'), fmt('page.notesCount', { n: num(total), s: total > 1 ? 'S' : '', g: num(groups.length), gs: groups.length > 1 ? 'S' : '' }))
      + hand;
  },
  journal() {
    const logs = list(S?.logs?.latest);
    return header(t('page.journalTitle'), t('page.journalSubtitle'))
      + undoPanel()
      + panel(t('page.lastTwoWeeks'), activityBlock())
      + section(t('page.latestEntries'), fmt('page.daysArchived', { n: num(S?.logs?.days) }))
      + (logs.length ? logs.map((log, i) => '<details class="panel journal-entry"' + (i === 0 ? ' open' : '') + '><summary>' + esc(dateLabel(log.name, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '<small>' + esc(t('page.journalEntryTag')) + '</small></summary><pre class="journal-content">' + esc(log.content) + '</pre></details>').join('') : empty(t('page.journalEmpty'), t('page.journalComing'), '◇', 'empty.journal'));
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
        : empty(t('page.noNotes'), t('page.writeNote'), '✎', 'empty.note'));
  },
  audits() {
    const all = audits(), latest = latestAudit();
    const summary = latest
      ? '<div class="panel pipeline-summary">' + [[num(latest.score), t('audit.currentScore')], [latest.previous_score == null ? '-' : num(latest.previous_score), t('audit.previousScore')], [latest.previous_score == null ? '-' : delta(latest.previous_score, latest.score), t('audit.gap')], [num(fixesDone(latest)), t('audit.fixesApplied')], [num(all.length), t('audit.archived')]].map(([value, label]) => '<div><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>').join('') + '</div>'
      : '<p class="kpi-note">' + esc(t('audit.newScaleNote')) + '</p>';
    return header(t('audit.title'), t('audit.subtitle'), t('audit.eyebrow'))
      + routineLine('os/continuous_audit')
      + summary
      + section(t('audit.section'), fmt('audit.count', { n: num(all.length) }))
      + (all.length ? all.map((a, i) => auditEntry(a, i === 0)).join('') : empty(t('audit.none'), t('audit.noneDetail'), '▲'));
  },
  tools() {
    return header(t('page.toolsTitle'), t('page.toolsSubtitle'))
      + toolbar(t('page.searchTools')) + '<div id="filtered-content"></div>';
  },
};
