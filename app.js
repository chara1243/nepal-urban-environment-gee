const $ = id => document.getElementById(id);
const VARS = {lst_c: 'Surface temperature (°C)', airtemp_c: 'Air temperature (°C)',
  ndvi: 'NDVI (greenness)', rain_mm: 'Rainfall (mm per year)', no2: 'NO2 (µmol/m²)'};
const ZONES = {Dhangadhi: '#e8590c', Biratnagar: '#d6336c', Bharatpur: '#7048e8',
  Pokhara: '#1971c2', 'Protected areas': '#2b8a3e', 'PA 5km ring': '#b08900'};
const data = {}, charts = {};

async function load(key) {
  const res = await fetch(`data/timeseries_${key}.csv`);
  if (!res.ok) throw new Error(`file not found (${res.status})`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',');
  const [z, y, v] = ['zone', 'year', 'value'].map(n => cols.indexOf(n));
  if (Math.min(z, y, v) < 0) throw new Error('columns must be zone, year, value');
  return lines.map(l => l.split(',')).filter(c => c[v] !== '' && isFinite(c[v]))
    .map(c => ({zone: c[z], year: +c[y], value: +c[v]}));
}

function median(a) {
  a.sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
// Sen's slope: the middle value of all year-to-year slopes
function slope(p) {
  const s = p.flatMap((a, i) => p.slice(i + 1).map(b => (b.value - a.value) / (b.year - a.year)));
  return s.length ? median(s) : null;
}

function plot(id, type, chartData, title, extra = {}) {
  charts[id]?.destroy();
  charts[id] = new Chart($(id), {type, data: chartData, options: {
    maintainAspectRatio: false, ...extra,
    plugins: {title: {display: true, text: title, font: {size: 21}},
      legend: {display: type !== 'bar'}}}});
}

function draw() {
  const from = +$('from').value, to = +$('to').value;
  if (from > to) { $('message').textContent = '"From" must not be after "To".'; return; }
  $('message').textContent = '';
  const zones = [...document.querySelectorAll('#zones input:checked')].map(i => i.value);
  const inRange = key => (data[key] || [])
    .filter(r => r.year >= from && r.year <= to && zones.includes(r.zone));

  for (const [key, name] of Object.entries(VARS)) {
    if (!data[key]) continue;
    const rows = inRange(key);
    const series = zones.map(z => rows.filter(r => r.zone === z).sort((a, b) => a.year - b.year));
    const colors = zones.map(z => ZONES[z]);

    plot(`${key}-line`, 'line', {datasets: zones.map((z, i) => ({label: z,
      borderColor: colors[i], backgroundColor: colors[i], borderWidth: 3, pointRadius: 4, tension: .2,
      data: series[i].map(r => ({x: r.year, y: r.value}))}))},
      name + ' by year', {interaction: {mode: 'nearest', intersect: false},
        scales: {x: {type: 'linear', ticks: {precision: 0, callback: v => String(v)}}}});

    const bar = (id, values, title) => plot(id, 'bar',
      {labels: zones, datasets: [{data: values, backgroundColor: colors, borderRadius: 8}]},
      title, {indexAxis: 'y'});
    bar(`${key}-mean`, series.map(p => p.length ? p.reduce((t, r) => t + r.value, 0) / p.length : null),
      'Period average');
    bar(`${key}-slope`, series.map(slope), 'Sen slope (change per year)');
  }

  const scatter = (id, a, b) => {
    const lookup = new Map(inRange(b).map(r => [r.zone + r.year, r.value]));
    plot(id, 'scatter', {datasets: zones.map(z => ({label: z, backgroundColor: ZONES[z], pointRadius: 6,
      data: inRange(a).filter(r => r.zone === z && lookup.has(z + r.year))
        .map(r => ({x: r.value, y: lookup.get(z + r.year)}))}))},
      `${VARS[b]} vs ${VARS[a]}`,
      {scales: {x: {title: {display: true, text: VARS[a]}}, y: {title: {display: true, text: VARS[b]}}}});
  };
  scatter('s1', 'airtemp_c', 'lst_c');
  scatter('s2', 'rain_mm', 'ndvi');

  const table = {};
  for (const key in VARS) for (const r of inRange(key)) {
    (table[r.zone + r.year] ||= {zone: r.zone, year: r.year})[key] = r.value.toFixed(key === 'ndvi' ? 3 : 1);
  }
  $('table').innerHTML = '<tr><th>Zone</th><th>Year</th>' +
    Object.values(VARS).map(n => `<th>${n}</th>`).join('') + '</tr>' +
    Object.values(table).map(r => `<tr><td>${r.zone}</td><td>${r.year}</td>` +
      Object.keys(VARS).map(k => `<td>${r[k] ?? '-'}</td>`).join('') + '</tr>').join('');
}

async function start() {
  if (typeof Chart === 'undefined') {
    $('message').textContent = 'Chart library did not load. Check your internet and reload.';
    return;
  }
  Chart.defaults.font.size = 17;
  Chart.defaults.color = '#10261f';
  $('zones').innerHTML = Object.keys(ZONES)
    .map(z => `<label><input type="checkbox" value="${z}" checked> ${z}</label>`).join('');
  $('cards').innerHTML = Object.entries(VARS).map(([k, n]) => `<article><h2>${n}</h2>
    <p class="msg" id="${k}-msg"></p><div class="chart"><canvas id="${k}-line"></canvas></div>
    <div class="pair"><div class="chart"><canvas id="${k}-mean"></canvas></div>
    <div class="chart"><canvas id="${k}-slope"></canvas></div></div></article>`).join('');

  await Promise.all(Object.keys(VARS).map(async k => {
    try { data[k] = await load(k); }
    catch (e) { $(`${k}-msg`).textContent = `Could not load timeseries_${k}.csv: ${e.message}`; }
  }));

  const years = [...new Set(Object.values(data).flat().map(r => r.year))].sort((a, b) => a - b);
  if (!years.length) { $('message').textContent = 'No data loaded. Check the data folder.'; return; }
  for (const id of ['from', 'to']) $(id).replaceChildren(...years.map(y => new Option(y, y)));
  $('to').value = years.at(-1);
  document.querySelector('nav').addEventListener('change', draw);
  draw();
}
start();
