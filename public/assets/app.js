const $ = id => document.getElementById(id);
const locale = 'id-ID';
const number = new Intl.NumberFormat(locale);
const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const regions = new Intl.DisplayNames([locale], { type: 'region' });
const key = 'pintas.history.v1';
const codePattern = /^[A-Za-z0-9]{1,10}$/;
let history = readHistory();
let revision = 0;
let period = 7;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
}
function safeUrl(value) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); }
  catch { return false; }
}
function readHistory() {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return rows.filter(row => row && codePattern.test(row.short_code) && safeUrl(row.short_url) && safeUrl(row.original_url)).slice(0, 20);
  } catch { return []; }
}
function external(text, url) {
  const a = el('a', text);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function reportLink(code, compact) {
  const a = el('a', null, compact ? 'icon-button' : 'mini');
  a.href = '#analitik/' + code;
  a.setAttribute('aria-label', 'Lihat analitik ' + code);
  a.title = 'Lihat analitik';
  a.append(icon('chart'));
  if (!compact) a.append('Lihat analitik');
  return a;
}
function copyButton(url) {
  const button = el('button', null, 'mini');
  button.type = 'button';
  const label = el('span', 'Salin');
  label.setAttribute('aria-live', 'polite');
  button.append(icon('copy'), label);
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      label.textContent = 'Tersalin';
    } catch {
      label.textContent = 'Pilih tautan untuk menyalin';
    }
  });
  return button;
}
function renderHistory() {
  $('history-count').textContent = String(history.length);
  if (!history.length) {
    const empty = el('div', null, 'empty');
    const illustration = el('span', null, 'empty-icon');
    illustration.append(icon('link'));
    empty.append(illustration, el('h3', 'Belum ada tautan'), el('p', 'Tautan yang kamu buat di browser ini akan muncul di sini.'));
    $('history').replaceChildren(empty);
    return;
  }
  const list = el('ul', null, 'history-list');
  for (const row of history) {
    const li = el('li');
    const detail = el('div', null, 'row-link');
    detail.append(external('/' + row.short_code, row.short_url), el('p', row.original_url, 'row-url'));
    li.append(detail, copyButton(row.short_url), reportLink(row.short_code, true));
    list.append(li);
  }
  $('history').replaceChildren(list);
}
async function request(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) {
    let message = payload.error || 'Permintaan gagal.';
    if (response.status === 429) message += ' Coba lagi dalam ' + response.headers.get('Retry-After') + ' detik.';
    throw new Error(message);
  }
  return payload;
}
$('shorten').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true;
  button.querySelector('span').textContent = 'Memendekkan…';
  $('create-message').textContent = '';
  $('created').hidden = true;
  try {
    const body = { url: $('destination').value.trim() };
    if ($('expiry').value) body.expires_at = new Date(Date.now() + Number($('expiry').value) * 86400000).toISOString();
    const row = await request('/api/shorten', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const recent = [row, ...readHistory(), ...history];
    history = [...new Map(recent.map(item => [item.short_code, item])).values()].slice(0, 20);
    try { localStorage.setItem(key, JSON.stringify(history)); } catch { /* Keep the session history in memory. */ }
    renderHistory();
    const actions = el('div', null, 'actions');
    actions.append(copyButton(row.short_url), reportLink(row.short_code, false));
    $('created').replaceChildren(el('h3', 'Tautan siap dibagikan'), external(row.short_url, row.short_url), actions);
    $('created').hidden = false;
    $('create-message').textContent = '';
    $('created').querySelector('a').focus();
  } catch (error) {
    $('create-message').textContent = error.message;
  } finally {
    button.disabled = false;
    button.querySelector('span').textContent = 'Pendekkan URL';
  }
});

function showBreakdown(title, items, total, kind) {
  const panel = el('article', null, 'card');
  panel.append(el('h3', title));
  if (!items.length) panel.append(el('p', 'Belum ada data klik.', 'muted'));
  for (const item of items) {
    let name = item.name;
    if (name === 'Unknown') name = 'Tidak diketahui';
    else if (kind === 'countries' && /^[A-Z]{2}$/.test(name)) name = regions.of(name);
    else if (kind === 'devices' && name === 'Mobile') name = 'Ponsel';
    const percent = item.percentage ?? (100 * item.clicks / total);
    const stat = el('div', null, 'stat');
    const line = el('div', null, 'stat-line');
    line.append(el('span', name), el('span', number.format(item.clicks) + ' · ' + number.format(+percent.toFixed(1)) + '%'));
    const meter = el('div', null, 'meter');
    const fill = el('i');
    fill.style.width = percent + '%';
    meter.append(fill);
    stat.append(line, meter);
    panel.append(stat);
  }
  return panel;
}
function renderReport(data) {
  const head = el('div', null, 'report-head');
  const identity = el('div');
  identity.append(el('h2', '/' + data.short_code), el('p', data.original_url, 'muted truncate'));
  const choose = el('div', null, 'select-wrap');
  const label = el('label', 'Periode grafik');
  label.htmlFor = 'period';
  const select = el('select');
  select.id = 'period';
  select.style.paddingLeft = '.8rem';
  for (const days of [7, 30]) select.add(new Option(days + ' hari', days, false, days === period));
  select.addEventListener('change', () => { period = Number(select.value); loadReport(data.short_code); });
  const selector = el('div', null, 'select-wrap');
  const chev = icon('chevron');
  chev.classList.add('chev');
  selector.append(select, chev);
  choose.append(label, selector);
  head.append(identity, choose);
  const chart = el('article', null, 'card chart-card');
  const title = el('div', null, 'chart-heading');
  const text = el('div');
  text.append(el('h2', 'Klik harian'), el('p', 'Waktu UTC', 'caption'));
  const total = el('div');
  total.append(el('strong', number.format(data.total_clicks), 'big-number'), el('span', 'Total klik sepanjang waktu', 'caption'));
  title.append(text, total);
  const plot = el('div', null, 'plot');
  plot.setAttribute('aria-hidden', 'true');
  const max = Math.max(1, ...data.daily.map(day => day.clicks));
  for (const day of data.daily) {
    const bar = el('span', null, 'bar');
    bar.style.height = (100 * day.clicks / max) + '%';
    bar.title = day.date + ' · ' + number.format(day.clicks) + ' klik';
    plot.append(bar);
  }
  const axis = el('div', null, 'axis');
  axis.append(el('span', date.format(new Date(data.daily[0].date))), el('span', date.format(new Date(data.daily.at(-1).date))));
  const details = el('details');
  const table = el('table');
  const header = table.createTHead().insertRow();
  header.append(el('th', 'Tanggal (UTC)'), el('th', 'Klik'));
  const tbody = table.createTBody();
  for (const day of data.daily) {
    const tr = tbody.insertRow();
    tr.append(el('td', day.date), el('td', number.format(day.clicks)));
  }
  details.append(el('summary', 'Lihat angka harian'), table);
  chart.append(title, plot, axis, details);
  const groups = el('div', null, 'breakdowns');
  groups.append(showBreakdown('Perangkat', data.devices, data.total_clicks, 'devices'), showBreakdown('Negara teratas', data.countries, data.total_clicks, 'countries'), showBreakdown('Browser', data.browsers, data.total_clicks, 'browsers'));
  $('report').replaceChildren(head, chart, groups);
}
async function loadReport(code) {
  const current = ++revision;
  $('lookup-code').value = code;
  $('lookup-message').textContent = 'Memuat analitik…';
  try {
    const data = await request('/api/analytics/' + code + '?days=' + period);
    if (current !== revision) return;
    renderReport(data);
    $('lookup-message').textContent = '';
  } catch (error) {
    if (current !== revision) return;
    $('report').replaceChildren();
    $('lookup-message').textContent = error.message;
  }
}
$('lookup').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('lookup-code').value.trim();
  let code = input;
  if (safeUrl(input)) code = new URL(input).pathname.replace(/^\//, '');
  if (!codePattern.test(code)) {
    revision++;
    $('report').replaceChildren();
    $('lookup-message').textContent = 'Masukkan kode atau URL pendek yang valid.';
    return;
  }
  const hash = '#analitik/' + code;
  if (location.hash === hash) loadReport(code);
  else location.hash = hash;
});
function route() {
  revision++;
  const [view, code] = location.hash.slice(1).split('/');
  const show = view === 'analitik';
  $('analytics-view').hidden = !show;
  $('create-view').hidden = show;
  for (const [id, active] of [['nav-create', !show], ['nav-analytics', show]]) {
    $(id).classList.toggle('active', active);
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  document.title = 'Pintas - ' + (show ? 'Analitik tautan' : 'Pemendek URL');
  $('report').replaceChildren();
  $('lookup-message').textContent = '';
  if (show && code && codePattern.test(code)) loadReport(code);
  else if (show && code) $('lookup-message').textContent = 'Kode tautan tidak valid.';
}
$('open-docs').addEventListener('click', () => $('api-dialog').showModal());
$('close-docs').addEventListener('click', () => $('api-dialog').close());
window.addEventListener('hashchange', route);
window.addEventListener('storage', e => { if (e.key === key) { history = readHistory(); renderHistory(); } });
renderHistory();
route();
