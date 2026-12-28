const $ = id => document.getElementById(id);
const ZONES = ['Dhangadhi', 'Biratnagar', 'Bharatpur', 'Pokhara', 'Protected areas', 'PA 5km ring'];
const COLORS = ['#d9480f', '#c2255c', '#7048e8', '#1971c2', '#2b8a3e', '#a67c00'];
let rows = [], chart, request = 0;

ZONES.forEach(z => $('zones').insertAdjacentHTML('beforeend',
  `<label><input type="checkbox" value="${z}" checked> ${z}</label>`));

async function load() {
  const file = `data/timeseries_${$('variable').value}.csv`;
  const id = ++request;
  rows = [];
  $('message').textContent = 'Loading...';
  try {
    const res = await fetch(file);
    if (!res.ok) throw new Error(`File not found (${res.status})`);
    const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
    const cols = head.split(',');
    const [z, y, v] = ['zone', 'year', 'value'].map(n => cols.indexOf(n));
    if (Math.min(z, y, v) < 0) throw new Error('Columns must be zone, year, value');
    const data = lines.map(l => l.split(','))
      .filter(c => c[v] !== '' && isFinite(c[v]))
      .map(c => ({zone: c[z], year: Number(c[y]), value: Number(c[v])}));
    if (!data.length) throw new Error('No usable rows');
    if (id !== request) return;
    rows = data;
    const years = [...new Set(rows.map(r => r.year))].sort((a, b) => a - b);
    for (const key of ['from', 'to']) $(key).replaceChildren(...years.map(n => new Option(n, n)));
    $('to').value = years.at(-1);
    $('message').textContent = '';
    draw();
  } catch (err) {
    if (id !== request) return;
    $('message').textContent = `Could not load ${file}\n${err.message}`;
    chart?.destroy();
    chart = null;
    $('summary').innerHTML = '';
  }
}

// Sen's slope: the middle value of all year-to-year slopes
function slope(p) {
  const s = [];
  p.forEach((a, i) => p.slice(i + 1).forEach(b => s.push((b.value - a.value) / (b.year - a.year))));
  if (!s.length) return NaN;
  s.sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function draw() {
  if (!rows.length) return;
  const from = Number($('from').value), to = Number($('to').value);
  if (from > to) { $('message').textContent = '"From" must not be after "To".'; return; }
  $('message').textContent = typeof Chart === 'undefined' ? 'Chart library did not load. Check your internet.' : '';
  const picked = [...document.querySelectorAll('#zones input:checked')].map(i => i.value);
  const series = picked.map(zone => ({zone, points: rows
    .filter(r => r.zone === zone && r.year >= from && r.year <= to)
    .sort((a, b) => a.year - b.year)}));

  $('summary').innerHTML = '<tr><th>Zone</th><th>Mean</th><th>Sen slope per year</th></tr>' +
    series.filter(s => s.points.length).map(s => {
      const mean = s.points.reduce((t, p) => t + p.value, 0) / s.points.length;
      const k = slope(s.points);
      return `<tr><td>${s.zone}</td><td>${mean.toFixed(3)}</td><td>${isNaN(k) ? '-' : k.toFixed(4)}</td></tr>`;
    }).join('');

  if (typeof Chart === 'undefined') return;
  chart?.destroy();
  chart = new Chart($('chart'), {
    type: 'line',
    data: {datasets: series.map(s => ({label: s.zone,
      borderColor: COLORS[ZONES.indexOf(s.zone)], backgroundColor: COLORS[ZONES.indexOf(s.zone)],
      data: s.points.map(p => ({x: p.year, y: p.value}))}))},
    options: {maintainAspectRatio: false, interaction: {mode: 'nearest', intersect: false},
      scales: {x: {type: 'linear', ticks: {stepSize: 1, callback: v => String(v)}}}}
  });
}

$('variable').addEventListener('change', load);
['from', 'to', 'zones'].forEach(k => $(k).addEventListener('change', draw));
load();
