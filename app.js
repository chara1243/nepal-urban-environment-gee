const $ = id => document.getElementById(id);
const VARS = {lst_c: 'Surface temperature (°C)', airtemp_c: 'Air temperature (°C)',
  ndvi: 'NDVI (greenness)', rain_mm: 'Rainfall (mm per year)', no2: 'NO2 (µmol/m²)'};
const ZONES = {Dhangadhi: '#e8590c', Biratnagar: '#d6336c', Bharatpur: '#7048e8',
  Pokhara: '#1971c2', 'Protected areas': '#2b8a3e', 'PA 5km ring': '#b08900'};
const data = {}, charts = {};
const fmt = (k, v) => v === undefined ? '-' : v.toFixed(k === 'ndvi' ? 3 : 1);
const picked = () => [...document.querySelectorAll('#zones input:checked')].map(i => i.value);
const rowsOf = k => (data[k] || []).filter(r => r.year >= +$('from').value &&
  r.year <= +$('to').value && picked().includes(r.zone));
const value = (k, zone, year) => rowsOf(k).find(r => r.zone === zone && r.year === year)?.value;
const yearsNow = () => [...new Set(Object.keys(VARS).flatMap(k => rowsOf(k).map(r => r.year)))].sort();

async function load(k) {
  const name = `timeseries_${k}.csv`;
  let res = await fetch(`data/${name}`);
  if (!res.ok) res = await fetch(name); // also works if uploaded beside index.html
  if (!res.ok) throw new Error('file not found');
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',');
  const [z, y, v] = ['zone', 'year', 'value'].map(n => cols.indexOf(n));
  if (Math.min(z, y, v) < 0) throw new Error('columns must be zone, year, value');
  data[k] = lines.map(l => l.split(',')).filter(c => c[v] !== '' && isFinite(c[v]))
    .map(c => ({zone: c[z], year: +c[y], value: +c[v]}));
}

function plot(id, type, chartData, title, extra = {}) {
  if (typeof Chart === 'undefined') return;
  charts[id]?.destroy();
  charts[id] = new Chart($(id), {type, data: chartData, options: {maintainAspectRatio: false, ...extra,
    plugins: {title: {display: true, text: title, font: {size: 22}}, legend: {display: type !== 'bar'}}}});
}

function drawHeat() {
  const k = $('heatvar').value, rows = rowsOf(k), all = rows.map(r => r.value);
  const min = Math.min(...all), max = Math.max(...all), zones = picked();
  $('heat').innerHTML = '<tr><th>Year</th>' + zones.map(z => `<th>${z}</th>`).join('') + '</tr>' +
    [...new Set(rows.map(r => r.year))].map(y => `<tr><th>${y}</th>` + zones.map(z => {
      const v = value(k, z, y);
      const hue = v === undefined ? 0 : 220 - 210 * (v - min) / (max - min || 1);
      return `<td style="background:${v === undefined ? '#ddd' : `hsl(${hue} 80% 75%)`}">${fmt(k, v)}</td>`;
    }).join('') + '</tr>').join('');
}

function drawScatter() {
  const a = $('xvar').value, b = $('yvar').value;
  const axis = k => ({title: {display: true, text: VARS[k]}});
  plot('scatter', 'scatter', {datasets: picked().map(z => ({label: z, backgroundColor: ZONES[z], pointRadius: 7,
    data: rowsOf(a).filter(r => r.zone === z && value(b, z, r.year) !== undefined)
      .map(r => ({x: r.value, y: value(b, z, r.year)}))}))},
    'Each dot is one zone in one year', {scales: {x: axis(a), y: axis(b)}});
}

function draw() {
  if (+$('from').value > +$('to').value) { $('message').textContent = '"From" must not be after "To".'; return; }
  if (typeof Chart !== 'undefined') $('message').textContent = '';
  const zones = picked();
  $('stats').innerHTML = '';
  for (const [k, name] of Object.entries(VARS)) {
    const rows = rowsOf(k);
    const last = Math.max(...rows.map(r => r.year));
    const top = rows.filter(r => r.year === last).sort((a, b) => b.value - a.value)[0];
    if (top) $('stats').insertAdjacentHTML('beforeend', `<div class="card" style="border-color:${ZONES[top.zone]}">
      Highest ${name}, ${last}<strong>${fmt(k, top.value)}</strong>${top.zone}</div>`);
    plot(`${k}-line`, 'line', {datasets: zones.map(z => ({label: z, borderColor: ZONES[z],
      backgroundColor: ZONES[z], borderWidth: 3, pointRadius: 4,
      data: rows.filter(r => r.zone === z).map(r => ({x: r.year, y: r.value}))}))}, name,
      {interaction: {mode: 'nearest', intersect: false},
       scales: {x: {type: 'linear', ticks: {precision: 0, callback: v => String(v)}}}});
    plot(`${k}-bar`, 'bar', {labels: zones, datasets: [{backgroundColor: zones.map(z => ZONES[z]),
      data: zones.map(z => { const v = rows.filter(r => r.zone === z);
        return v.length ? v.reduce((s, r) => s + r.value, 0) / v.length : null; })}]},
      `Average ${name}`, {indexAxis: 'y'});
  }
  drawHeat();
  drawScatter();
  $('table').innerHTML = tableRows().map((r, i) =>
    '<tr>' + r.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('') + '</tr>').join('');
}

function tableRows() {
  return [['Zone', 'Year', ...Object.values(VARS)], ...picked().flatMap(z => yearsNow()
    .map(y => [z, y, ...Object.keys(VARS).map(k => fmt(k, value(k, z, y)))]))];
}

async function start() {
  $('zones').innerHTML = Object.keys(ZONES).map(z =>
    `<label><input type="checkbox" value="${z}" checked> ${z}</label>`).join('');
  for (const id of ['lines', 'bars']) {
    const suffix = id === 'lines' ? 'line' : 'bar';
    $(id).innerHTML = Object.keys(VARS).map(k =>
      `<div class="card chart"><canvas id="${k}-${suffix}"></canvas></div>`).join('');
  }
  for (const id of ['heatvar', 'xvar', 'yvar'])
    $(id).replaceChildren(...Object.entries(VARS).map(([k, n]) => new Option(n, k)));
  $('xvar').value = 'airtemp_c';
  const failed = [];
  await Promise.all(Object.keys(VARS).map(k => load(k).catch(e => failed.push(`${k}: ${e.message}`))));
  const years = [...new Set(Object.values(data).flat().map(r => r.year))].sort();
  if (!years.length) { $('message').textContent = 'No data loaded. ' + failed.join('; '); return; }
  for (const id of ['from', 'to']) $(id).replaceChildren(...years.map(y => new Option(y, y)));
  $('to').value = years.at(-1);
  if (typeof Chart !== 'undefined') Chart.defaults.font.size = 17;
  document.querySelector('nav').addEventListener('change', draw);
  $('heatvar').addEventListener('change', drawHeat);
  $('xvar').addEventListener('change', drawScatter);
  $('yvar').addEventListener('change', drawScatter);
  $('download').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tableRows().map(r => r.join(',')).join('\n')], {type: 'text/csv'}));
    a.download = 'greenheat_selected.csv';
    a.click();
  });
  draw();
  if (typeof Chart === 'undefined') $('message').textContent = 'Chart library did not load; tables still work.';
  if (failed.length) $('message').textContent = 'Some files did not load. ' + failed.join('; ');
}
start();
