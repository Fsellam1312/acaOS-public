'use strict';
// The templates of the four verbs, drawn (lib/acaos/templates.py computes
// them; this file computes nothing). Each screen arrives as a plain object
// {type, ...}: pipeline, funnel, comparison, followups (hunt); today, week,
// curve, streak, menu (train); kanban, blocked, progress (build);
// indicators, experiments, schedule (grow). Every text goes through esc().

function screenLabel(prefix, key) {
  const value = t(prefix + '.' + key);
  return value === prefix + '.' + key ? key : value;
}
function screenEmpty() { return '<p class="kpi-note">' + esc(t('screen.empty')) + '</p>'; }
function screenCard(title, detail) {
  return '<div class="screen-card"><strong>' + esc(title) + '</strong>' + (detail ? '<small>' + esc(detail) + '</small>' : '') + '</div>';
}
function screenColumns(columns, labelOf, cardOf) {
  if (!columns.some((c) => list(c.cases).length)) return screenEmpty();
  return '<div class="screen-columns">' + columns.map((c) => '<div class="loop-column"><h3>' + esc(labelOf(c)) + ' <small>' + num(list(c.cases).length) + '</small></h3>'
    + list(c.cases).map(cardOf).join('') + '</div>').join('') + '</div>';
}
function screenTiles(tiles) {
  return '<div class="panel pipeline-summary">' + tiles.map(([value, label]) => '<div><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>').join('') + '</div>';
}
function screenItems(items) {
  return '<ul class="screen-list">' + items.join('') + '</ul>';
}

const SCREENS = {
  pipeline: (s) => screenColumns(list(s.columns), (c) => screenLabel('stage', c.stage), (c) => screenCard(c.name || c.title)),
  funnel: (s) => (list(s.steps)[0]?.count ? screenTiles(list(s.steps).map((step) => [num(step.count) + (step.rate == null ? '' : ' · ' + Math.round(step.rate * 100) + '%'), screenLabel('stage', step.stage)])) : screenEmpty()),
  comparison: (s) => {
    const rows = list(s.rows), criteria = list(s.criteria);
    if (!rows.length) return screenEmpty();
    return '<div class="screen-table"><table><thead><tr><th>' + esc(t('screen.lead')) + '</th>' + criteria.map((c) => '<th>' + esc(c) + '</th>').join('') + '<th>' + esc(t('screen.average')) + '</th></tr></thead><tbody>'
      + rows.map((r) => '<tr><td>' + esc(r.name) + ' <small>' + esc(screenLabel('stage', r.stage)) + '</small></td>' + criteria.map((c) => '<td>' + (r.scores && r.scores[c] != null ? num(r.scores[c]) : '-') + '</td>').join('') + '<td><strong>' + (r.average == null ? '-' : num(r.average)) + '</strong></td></tr>').join('')
      + '</tbody></table></div>';
  },
  followups: (s) => (list(s.due).length ? screenItems(list(s.due).map((d) => '<li><strong>' + esc(d.name) + '</strong> · ' + esc(screenLabel('stage', d.stage)) + ' · ' + esc(fmt('screen.days', { n: num(d.days) })) + '</li>')) : '<p class="kpi-note">' + esc(fmt('screen.noFollowup', { n: num(s.after_days) })) + '</p>'),
  today: (s) => (s.case ? '<h4>' + esc(s.case.title) + (s.case.minutes ? ' <small>' + esc(fmt('screen.minutes', { n: num(s.case.minutes) })) + '</small>' : '') + '</h4>' + screenItems(list(s.case.items).map((i) => '<li><span aria-hidden="true">☐</span> ' + esc(i.text) + (i.detail ? ' <small>' + esc(i.detail) + '</small>' : '') + '</li>')) : screenEmpty()),
  week: (s) => '<div class="screen-week">' + list(s.days).map((d) => '<div class="screen-day"><h3>' + esc(dateLabel(d.date, { weekday: 'short', day: 'numeric' })) + '</h3>'
    + list(d.cases).map((c) => screenCard(c.title, c.done ? screenLabel('done', String(c.done).split(/\s/)[0]) : '')).join('') + '</div>').join('') + '</div>',
  curve: (s, loop) => loopChart(loop),
  streak: (s) => (s.answered ? screenTiles([[num(s.current), t('screen.current')], [num(s.best), t('screen.best')], [num(s.answered), t('screen.answered')]]) : screenEmpty()),
  menu: (s) => {
    if (!s.case) return screenEmpty();
    const meals = list(s.case.meals).map((m) => '<li><strong>' + esc(m.name) + '</strong>' + (m.when ? ' <small>' + esc(m.when) + '</small>' : '') + (list(m.items).length ? '<br><small>' + esc(list(m.items).join(', ')) + '</small>' : '') + '</li>');
    const shopping = list(s.case.shopping).map((i) => '<li><span aria-hidden="true">☐</span> ' + esc(i.item) + (i.qty ? ' <small>' + esc(i.qty) + '</small>' : '') + '</li>');
    return '<div class="screen-split"><div><h4>' + esc(s.case.title) + '</h4>' + screenItems(meals) + '</div>'
      + '<div><h4>' + esc(t('screen.shopping')) + '</h4>' + (shopping.length ? screenItems(shopping) : screenEmpty()) + '</div></div>';
  },
  kanban: (s) => screenColumns(list(s.columns), (c) => screenLabel('status', c.status), (c) => screenCard(c.title, [c.due ? fmt('screen.due', { date: dateLabel(c.due) }) : '', list(c.waiting_on).length ? fmt('screen.waitingOn', { list: list(c.waiting_on).join(', ') }) : ''].filter(Boolean).join(' · '))),
  blocked: (s) => (list(s.items).length ? screenItems(list(s.items).map((i) => '<li><strong>' + esc(i.title) + '</strong>' + (i.reason ? ' · ' + esc(i.reason) : '') + (list(i.waiting_on).length ? ' · ' + esc(fmt('screen.waitingOn', { list: list(i.waiting_on).join(', ') })) : '') + '</li>')) : '<p class="kpi-note">' + esc(t('screen.nothingBlocks')) + '</p>'),
  progress: (s) => {
    if (!s.total) return screenEmpty();
    const pct = Math.round(s.done / s.total * 100);
    return '<div class="screen-progress"><div role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + esc(t('screen.progress')) + '"><span style="width:' + pct + '%"></span></div><p class="meta">' + esc(fmt('screen.progressOf', { done: num(s.done), total: num(s.total), p: pct })) + '</p></div>';
  },
  indicators: (s, loop) => (s.last == null ? screenEmpty() : screenTiles([[num(s.first), t('screen.first')], [num(s.last), t('screen.last')], [s.change == null ? '-' : (s.change > 0 ? '+' : '') + num(s.change), t('screen.change')], [s.target == null ? '-' : num(s.target), t('screen.target')]]) + loopChart(loop)),
  experiments: (s) => (list(s.items).length ? screenItems(list(s.items).map((i) => '<li><strong>' + esc(i.idea) + '</strong>' + (i.test ? '<br><small>' + esc(t('screen.test')) + ' : ' + esc(i.test) + '</small>' : '') + (i.result ? '<br><small>' + esc(t('screen.result')) + ' : ' + esc(i.result) + '</small>' : '') + '</li>')) : screenEmpty()),
  schedule: (s) => (list(s.items).length ? screenItems(list(s.items).map((i) => '<li>' + esc(dateLabel(i.due)) + ' · <strong>' + esc(i.idea) + '</strong>' + (i.done ? ' <span class="badge active">' + esc(t('screen.doneBadge')) + '</span>' : i.overdue ? ' <span class="badge warm">' + esc(t('screen.overdue')) + '</span>' : '') + '</li>')) : screenEmpty()),
};

function loopScreens(loop) {
  return list(loop.screens).map((s) => {
    const draw = SCREENS[s.type];
    if (!draw) return '';
    return '<div class="report-block screen screen-' + esc(s.type) + '"><h3>' + esc(screenLabel('screen', s.type)) + '</h3>' + draw(s, loop) + '</div>';
  }).join('');
}

// The data of one case, drawn by its kind; the markdown body stays below.
function caseData(c) {
  const d = c.data;
  if (!d) return '';
  if (c.kind === 'session') return screenItems(list(d.items).map((i) => '<li><span aria-hidden="true">☐</span> ' + esc(i.text) + (i.detail ? ' <small>' + esc(i.detail) + '</small>' : '') + '</li>'));
  if (c.kind === 'menu') return SCREENS.menu({ case: Object.assign({ title: c.title }, d) });
  if (c.kind === 'lead') return '<p><span class="badge">' + esc(screenLabel('stage', d.stage)) + '</span> <strong>' + esc(d.name) + '</strong>' + (d.contact ? ' · ' + esc(d.contact) : '') + '</p>' + (d.message ? '<blockquote>' + esc(d.message) + '</blockquote>' : '');
  if (c.kind === 'milestone') return '<p><span class="badge">' + esc(screenLabel('status', d.status)) + '</span>' + (d.due ? ' ' + esc(fmt('screen.due', { date: dateLabel(d.due) })) : '') + (list(d.depends_on).length ? ' · ' + esc(fmt('screen.waitingOn', { list: list(d.depends_on).join(', ') })) : '') + '</p>';
  if (c.kind === 'action') return '<p><strong>' + esc(d.idea) + '</strong>' + (d.due ? ' · ' + esc(fmt('screen.due', { date: dateLabel(d.due) })) : '') + '</p>' + (d.test ? '<p class="meta">' + esc(t('screen.test')) + ' : ' + esc(d.test) + '</p>' : '');
  return '';
}
