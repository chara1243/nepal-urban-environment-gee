/*******************************************************************
 * NEPAL URBAN & ENVIRONMENTAL CHANGE DASHBOARD (Earth Engine)
 * 4 cities | protected areas | 5 km ring around them | districts
 *******************************************************************/

// ===== 1. ASSETS =====
var districts = ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/npl_district');
var pa = ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/PA_without_bufferzone');
var cityFC = {
  Dhangadhi: ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/Dhangadi_submetro'),
  Biratnagar: ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/Biratnagar_submetro'),
  Bharatpur: ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/Bharatpur_metro'),
  Pokhara: ee.FeatureCollection('projects/virtual-bonito-501704-t2/assets/Pokhara_Metro')
};

var nepal = districts.geometry();
var dem = ee.Image('USGS/SRTMGL1_003');

// District name column: change if the printed guess is wrong
var props = districts.first().propertyNames().getInfo();
var NAME = ['DISTRICT', 'District', 'DIST_EN', 'DIST_NAME', 'ADM2_EN', 'NAME', 'Name']
    .filter(function (n) { return props.indexOf(n) > -1; })[0] || props[0];
print('District columns:', props, 'Using:', NAME);

// ===== 2. ZONES =====
var cityNames = Object.keys(cityFC);
var cities = ee.FeatureCollection(cityNames.map(function (n) {
  return ee.Feature(cityFC[n].geometry(), {zone: n});
}));
var paGeom = pa.geometry().dissolve(100);
var paRing = paGeom.buffer(5000, 100).difference(paGeom, 100).intersection(nepal, 100);
var zones = cities.merge(ee.FeatureCollection([
  ee.Feature(paGeom, {zone: 'Protected areas'}),
  ee.Feature(paRing, {zone: 'PA 5km ring'})
]));
var zoneNames = cityNames.concat(['Protected areas', 'PA 5km ring']);
function zoneGeom(z) {
  return zones.filter(ee.Filter.eq('zone', z)).geometry();
}

// ===== 3. ANNUAL VARIABLES =====
function yr(id, y) {
  return ee.ImageCollection(id).filterDate(y + '-01-01', (y + 1) + '-01-01');
}
// Year-aware version that works with server-side numbers
function annual(id, y) {
  var start = ee.Date.fromYMD(y, 1, 1);
  return ee.ImageCollection(id).filterDate(start, start.advance(1, 'year'));
}
var VARS = {
  'LST day (°C)': {start: 2001, scale: 1000, vis: [5, 40, ['313695', '74add1', 'ffffbf', 'f46d43', 'a50026']],
    img: function (y) { return annual('MODIS/061/MOD11A2', y).select('LST_Day_1km')
      .mean().multiply(0.02).subtract(273.15); }},
  'NDVI': {start: 2001, scale: 500, vis: [0, 0.8, ['8c510a', 'f6e8c3', '66bd63', '00441b']],
    img: function (y) { return annual('MODIS/061/MOD13Q1', y).select('NDVI')
      .mean().multiply(0.0001); }},
  'Rainfall (mm/yr)': {start: 2001, scale: 5000, vis: [300, 4000, ['ffffcc', '41b6c4', '253494']],
    img: function (y) { return annual('UCSB-CHG/CHIRPS/DAILY', y).select('precipitation').sum(); }},
  'Air temp (°C)': {start: 2001, scale: 10000, vis: [-5, 28, ['2c7bb6', 'ffffbf', 'd7191c']],
    img: function (y) { return annual('ECMWF/ERA5_LAND/MONTHLY_AGGR', y).select('temperature_2m')
      .mean().subtract(273.15); }},
  'Night lights': {start: 2014, scale: 500, vis: [0, 20, ['000000', '3b0f70', 'fe9f6d', 'fcfdbf']],
    img: function (y) { return annual('NOAA/VIIRS/DNB/MONTHLY_V1/VCMSLCFG', y)
      .select('avg_rad').mean().max(0); }},
  'NO2 (umol/m2)': {start: 2019, scale: 3500, vis: [5, 50, ['ffffff', 'fdae61', '7f0000']],
    img: function (y) { return annual('COPERNICUS/S5P/OFFL/L3_NO2', y)
      .select('tropospheric_NO2_column_number_density').mean().multiply(1e6); }}
};
var END = 2025;

// ===== 4. HIGH-RESOLUTION LAYERS =====
function s2(y) {
  var cs = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED');
  return yr('COPERNICUS/S2_SR_HARMONIZED', y).filterBounds(nepal)
    .linkCollection(cs, ['cs_cdf'])
    .map(function (i) { return i.updateMask(i.select('cs_cdf').gte(0.6))
      .select('B.*').divide(10000); })
    .median().clip(nepal);
}
function dw(y) {
  return yr('GOOGLE/DYNAMICWORLD/V1', y).filterBounds(nepal)
    .select('label').mode().clip(nepal);
}
function landsatLST(y) {  // pre-monsoon, 30 m
  return yr('LANDSAT/LC08/C02/T1_L2', y).merge(yr('LANDSAT/LC09/C02/T1_L2', y))
    .filter(ee.Filter.calendarRange(3, 5, 'month')).filterBounds(cities)
    .map(function (i) {
      var clear = i.select('QA_PIXEL').bitwiseAnd(30).eq(0);  // bits 1-4
      return i.select('ST_B10').multiply(0.00341802).add(149 - 273.15)
        .rename('LST').updateMask(clear);
    }).median();
}
var hansen = ee.Image('UMD/hansen/global_forest_change_2025_v1_13');
var DW_NAMES = ['Water', 'Trees', 'Grass', 'Flooded veg', 'Crops', 'Shrub', 'Built', 'Bare', 'Snow/ice'];
var DW_PAL = ['419bdf', '397d49', '88b053', '7a87c6', 'e49635', 'dfc35a', 'c4281b', 'a59b8f', 'b39fe1'];

// ===== 5. USER INTERFACE =====
var panel = ui.Panel({style: {width: '420px', padding: '8px'}});
ui.root.insert(0, panel);
var out = ui.Panel();
function label(t, size) {
  return ui.Label(t, {fontWeight: 'bold', fontSize: size || '13px'});
}
var yearSel = ui.Slider({min: 2019, max: END, value: END, step: 1, style: {stretch: 'horizontal'}});
var varSel = ui.Select({items: Object.keys(VARS), value: 'LST day (°C)'});
var zoneSel = ui.Select({items: zoneNames, value: 'Pokhara'});
var layerSel = ui.Select({value: 'Land cover', items: ['Land cover', 'True colour', 'NDVI (10 m)',
  'Built-up NDBI', 'Selected variable', 'Variable trend', 'Forest loss', 'Built surface 2020',
  'Population 2020', 'Elevation', 'Surface water', 'Burned area']});

function outline() {
  Map.addLayer(districts.style({color: '777777', fillColor: '00000000', width: 1}), {}, 'Districts');
  Map.addLayer(pa.style({color: '006400', fillColor: '00000000', width: 2}), {}, 'Protected areas');
  Map.addLayer(cities.style({color: 'ff0000', fillColor: '00000000', width: 2}), {}, 'Cities');
}

function legend(names, colors) {
  names.forEach(function (n, i) {
    out.add(ui.Panel([
      ui.Label('', {backgroundColor: '#' + colors[i], padding: '7px', margin: '2px'}),
      ui.Label(n, {margin: '2px 6px'})], ui.Panel.Layout.flow('horizontal')));
  });
}

function show(img, vis, name) {
  Map.addLayer(img.clip(nepal), vis, name);
  if (vis.palette && name !== 'Land cover') {
    out.add(ui.Label(name + ': ' + vis.min + ' to ' + vis.max + ' (left to right)'));
    out.add(ui.Thumbnail({image: ee.Image.pixelLonLat().select(0),
      params: {bbox: [0, 0, 1, 0.1], dimensions: '300x15', min: 0, max: 1, palette: vis.palette}}));
  }
}

function drawMap() {
  Map.layers().reset(); out.clear();
  var y = yearSel.getValue(), v = VARS[varSel.getValue()], k = layerSel.getValue();
  var vis = {min: v.vis[0], max: v.vis[1], palette: v.vis[2]};
  if (k === 'Land cover') {
    show(dw(y), {min: 0, max: 8, palette: DW_PAL}, k); legend(DW_NAMES, DW_PAL);
  } else if (k === 'True colour') {
    show(s2(y), {bands: ['B4', 'B3', 'B2'], min: 0, max: 0.3}, k);
  } else if (k === 'NDVI (10 m)') {
    show(s2(y).normalizedDifference(['B8', 'B4']), {min: 0, max: 0.8, palette: ['8c510a', 'f6e8c3', '00441b']}, k);
  } else if (k === 'Built-up NDBI') {
    show(s2(y).normalizedDifference(['B11', 'B8']), {min: -0.4, max: 0.2, palette: ['1a9850', 'ffffbf', 'd73027']}, k);
  } else if (k === 'Selected variable') {
    show(v.img(y), vis, varSel.getValue());
  } else if (k === 'Variable trend') {
    var col = ee.ImageCollection(ee.List.sequence(v.start, END).map(function (t) {
      return ee.Image.constant(t).toFloat().rename('year')
        .addBands(v.img(t).toFloat().rename('v'));
    }));
    var slope = col.reduce(ee.Reducer.sensSlope()).select('slope');
    var mk = col.reduce(ee.Reducer.kendallsCorrelation(2));
    var lim = (v.vis[1] - v.vis[0]) / 200;
    var tvis = {min: -lim, max: lim, palette: ['2166ac', 'f7f7f7', 'b2182b']};
    show(slope, tvis, 'Sen slope per year');
    Map.addLayer(slope.updateMask(mk.select('p-value').lt(0.05)).clip(nepal), tvis, 'Significant only (p<0.05)');
    if (END - v.start < 9) out.add(ui.Label('Short record: treat this trend with caution.'));
  } else if (k === 'Forest loss') {
    show(hansen.select('lossyear').selfMask(), {min: 1, max: 25, palette: ['ffff00', 'ff8c00', 'ff0000']}, 'Loss year (2001-2025)');
  } else if (k === 'Built surface 2020') {
    show(ee.Image('JRC/GHSL/P2023A/GHS_BUILT_S/2020').select('built_surface').selfMask(),
      {min: 0, max: 5000, palette: ['ffffb2', 'fd8d3c', 'bd0026']}, k);
  } else if (k === 'Population 2020') {
    show(ee.Image('JRC/GHSL/P2023A/GHS_POP/2020').selfMask(),
      {min: 0, max: 100, palette: ['ffffcc', 'fd8d3c', '800026']}, k);
  } else if (k === 'Elevation') {
    show(dem, {min: 60, max: 6000, palette: ['006837', 'fee08b', '8c510a', 'ffffff']}, k);
  } else if (k === 'Surface water') {
    show(ee.Image('JRC/GSW1_4/GlobalSurfaceWater').select('occurrence'),
      {min: 0, max: 100, palette: ['c6dbef', '08306b']}, k);
  } else {
    show(yr('MODIS/061/MCD64A1', y).select('BurnDate').max(),
      {min: 1, max: 366, palette: ['ffeda0', 'f03b20']}, 'Burn day of year');
  }
  outline();
}

// ----- Time series for all zones -----
function timeSeries() {
  out.clear();
  var name = varSel.getValue(), v = VARS[name];
  var fc = ee.FeatureCollection(ee.List.sequence(v.start, END).map(function (y) {
    return v.img(y).rename('value').reduceRegions({
      collection: zones, reducer: ee.Reducer.mean().setOutputs(['value']),
      scale: v.scale, tileScale: 4
    }).map(function (f) { return ee.Feature(null, {zone: f.get('zone'), year: y, value: f.get('value')}); });
  })).flatten();
  out.add(ui.Chart.feature.groups(fc, 'year', 'value', 'zone').setOptions({
    title: name + ' by zone', hAxis: {title: 'Year', format: '####'},
    vAxis: {title: name}, lineWidth: 2, pointSize: 3}));
  Export.table.toDrive({collection: fc, description: 'timeseries_' + v.start + '_' + END, fileFormat: 'CSV'});
}

// ----- Land cover area (ha) -----
function landCover() {
  out.clear();
  var z = zoneSel.getValue(), y = yearSel.getValue();
  [2017, y].forEach(function (t) {
    var groups = ee.List(ee.Image.pixelArea().divide(1e4).addBands(dw(t)).reduceRegion({
      reducer: ee.Reducer.sum().group(1, 'class'), geometry: zoneGeom(z),
      scale: z.indexOf('PA') > -1 || z === 'Protected areas' ? 100 : 10,
      maxPixels: 1e10, tileScale: 4}).get('groups'));
    var fc = ee.FeatureCollection(groups.map(function (g) {
      g = ee.Dictionary(g);
      return ee.Feature(null, {cover: ee.List(DW_NAMES).get(g.get('class')), ha: g.get('sum')});
    }));
    out.add(ui.Chart.feature.byFeature(fc, 'cover', ['ha']).setChartType('ColumnChart')
      .setOptions({title: z + ' land cover ' + t + ' (ha)', legend: {position: 'none'}}));
  });
}

// ----- Forest loss: protected areas vs ring -----
function forestLoss() {
  out.clear();
  var forest = hansen.select('treecover2000').gte(30);
  var fc = ee.FeatureCollection(['Protected areas', 'PA 5km ring'].map(function (z) {
    function total(image, reducer) {
      return image.reduceRegion({reducer: reducer, geometry: zoneGeom(z),
        scale: 90, maxPixels: 1e10, tileScale: 8});
    }
    var base = ee.Number(total(ee.Image.pixelArea().updateMask(forest), ee.Reducer.sum()).get('area'));
    var groups = ee.List(total(ee.Image.pixelArea().addBands(hansen.select('lossyear'))
      .updateMask(forest.and(hansen.select('lossyear').gt(0))),
      ee.Reducer.sum().group(1, 'y')).get('groups'));
    return ee.FeatureCollection(groups.map(function (g) {
      g = ee.Dictionary(g);
      return ee.Feature(null, {zone: z, year: ee.Number(g.get('y')).add(2000),
        pct: ee.Number(g.get('sum')).divide(base).multiply(100)});
    }));
  })).flatten();
  out.add(ui.Chart.feature.groups(fc, 'year', 'pct', 'zone').setChartType('ColumnChart')
    .setOptions({title: 'Annual loss (% of year-2000 forest)', hAxis: {format: '####'}}));
  Export.table.toDrive({collection: fc, description: 'forest_loss_PA_vs_ring', fileFormat: 'CSV'});
}

// ----- City heat: SUHI + regression -----
function cityHeat() {
  out.clear();
  var z = zoneSel.getValue(), y = yearSel.getValue();
  if (cityNames.indexOf(z) < 0) { out.add(ui.Label('Choose a city as the zone.')); return; }
  var city = zoneGeom(z), img = s2(y);
  var stack = landsatLST(y)
    .addBands(img.normalizedDifference(['B8', 'B4']).rename('NDVI'))
    .addBands(img.normalizedDifference(['B11', 'B8']).rename('NDBI'))
    .addBands(dem.rename('elev'));

  // Surface urban heat island: built pixels in city minus rural pixels at similar height
  var wc = ee.ImageCollection('ESA/WorldCover/v200').first();
  var h = dem.reduceRegion({reducer: ee.Reducer.mean(), geometry: city, scale: 90}).getNumber('elevation');
  var ring = city.buffer(10000).difference(city.buffer(2000), 100).intersection(nepal, 100);
  function meanLST(mask, geom) {
    return stack.select('LST').updateMask(mask).reduceRegion({reducer: ee.Reducer.mean(),
      geometry: geom, scale: 100, maxPixels: 1e9, tileScale: 4}).getNumber('LST');
  }
  var urban = meanLST(wc.eq(50), city);
  var rural = meanLST(wc.neq(50).and(wc.neq(80)).and(dem.subtract(h).abs().lt(150)), ring);
  var suhiLabel = ui.Label('Calculating heat island...');
  out.add(suhiLabel);
  urban.subtract(rural).evaluate(function (d, err) {
    suhiLabel.setValue(err ? err : z + ' ' + y + ' pre-monsoon SUHI: ' + (d === null ? 'no data' : d.toFixed(2) + ' °C'));
  });

  var pts = stack.sample({region: city, scale: 100, numPixels: 800, seed: 42, tileScale: 4});
  ['NDVI', 'NDBI'].forEach(function (b) {
    out.add(ui.Chart.feature.byFeature(pts, b, ['LST']).setChartType('ScatterChart')
      .setOptions({title: 'LST vs ' + b, hAxis: {title: b}, vAxis: {title: 'LST °C'},
        pointSize: 2, trendlines: {0: {showR2: true, visibleInLegend: true}}}));
    print('Pearson r, LST vs ' + b, pts.reduceColumns(ee.Reducer.pearsonsCorrelation(), [b, 'LST']));
  });
  var reg = pts.map(function (f) { return f.set('constant', 1); }).reduceColumns(
    ee.Reducer.linearRegression(3, 1), ['constant', 'NDVI', 'elev', 'LST']);
  print('Regression LST ~ intercept + NDVI + elevation', reg);
  out.add(ui.Label('Regression and Pearson results are in the Console.'));
}

// ----- District statistics -----
function districtStats() {
  out.clear();
  var y = yearSel.getValue(), name = varSel.getValue(), v = VARS[name];
  var res = v.img(y).rename('value').reduceRegions({collection: districts,
    reducer: ee.Reducer.mean().setOutputs(['value']), scale: v.scale, tileScale: 4})
    .filter(ee.Filter.notNull(['value']));
  Map.layers().reset();
  Map.addLayer(ee.Image().float().paint(res, 'value'),
    {min: v.vis[0], max: v.vis[1], palette: v.vis[2]}, name + ' by district');
  outline();
  var sorted = res.sort('value', false);
  out.add(ui.Chart.feature.byFeature(sorted.limit(15), NAME, ['value']).setChartType('BarChart')
    .setOptions({title: 'Top 15 districts: ' + name + ' ' + y, legend: {position: 'none'}, height: 400}));
  out.add(ui.Chart.feature.histogram(res, 'value', 15).setOptions({title: 'Distribution across districts'}));
  print('District summary statistics', res.aggregate_stats('value'));
  Export.table.toDrive({collection: res, description: 'district_stats_' + y, fileFormat: 'CSV'});
}

panel.add(label('Nepal Urban & Environment Dashboard', '18px'));
panel.add(label('Year (maps, land cover, heat, districts)')); panel.add(yearSel);
panel.add(label('Variable (trend, time series, districts)')); panel.add(varSel);
panel.add(label('Zone (land cover, city heat)')); panel.add(zoneSel);
panel.add(label('Map layer')); panel.add(layerSel);
[['Show map', drawMap], ['Time series: all zones', timeSeries], ['Land cover areas', landCover],
 ['Forest loss: PA vs ring', forestLoss], ['City heat analysis', cityHeat],
 ['District statistics', districtStats]].forEach(function (b) {
  panel.add(ui.Button({label: b[0], onClick: b[1], style: {stretch: 'horizontal'}}));
});
panel.add(out);

Map.setOptions('TERRAIN');
Map.centerObject(districts, 7);
drawMap();

// ===== 6. EXPORTS: CSV, GeoTIFF, PNG, CHARTS =====
var FOLDER = 'Nepal_GEE_research';
var KEYS = {'LST day (°C)': 'lst_c', 'NDVI': 'ndvi', 'Rainfall (mm/yr)': 'rain_mm',
  'Air temp (°C)': 'airtemp_c', 'Night lights': 'ntl', 'NO2 (umol/m2)': 'no2'};

function csv(fc, name, cols) {
  Export.table.toDrive({collection: fc, description: name, folder: FOLDER,
    fileNamePrefix: name, fileFormat: 'CSV', selectors: cols});
}
function tif(img, name, region, scale) {
  Export.image.toDrive({image: img.clip(region), description: name, folder: FOLDER,
    fileNamePrefix: name, region: region.bounds(), scale: scale, crs: 'EPSG:4326',
    maxPixels: 1e13, fileFormat: 'GeoTIFF'});
}
// All six annual variables for one year, as bands
function allVars(y) {
  return ee.Image.cat(Object.keys(VARS).map(function (k) {
    return VARS[k].img(y).toFloat().rename(KEYS[k]);
  }));
}

// ----- CSV tables -----
function exportCSV() {
  out.clear();
  var y = yearSel.getValue();

  // A. One time-series file per variable
  Object.keys(VARS).forEach(function (k) {
    var v = VARS[k];
    var fc = ee.FeatureCollection(ee.List.sequence(v.start, END).map(function (t) {
      return v.img(t).rename('value').reduceRegions({collection: zones,
        reducer: ee.Reducer.mean().setOutputs(['value']), scale: v.scale, tileScale: 4})
        .map(function (f) { return f.set('year', t); });
    })).flatten();
    csv(fc, 'timeseries_' + KEYS[k], ['zone', 'year', 'value']);
    print(ui.Chart.feature.groups(fc, 'year', 'value', 'zone')
      .setOptions({title: k, hAxis: {format: '####'}}));
  });

  // B. Every variable for every district, plus population and built-up area
  var d = allVars(y).reduceRegions({collection: districts, reducer: ee.Reducer.mean(),
    scale: 1000, tileScale: 8});
  var totals = ee.Image('JRC/GHSL/P2023A/GHS_POP/2020').rename('pop2020')
    .addBands(ee.Image('JRC/GHSL/P2023A/GHS_BUILT_S/2020').select('built_surface').rename('built_m2_2020'));
  d = totals.reduceRegions({collection: d, reducer: ee.Reducer.sum(), scale: 100, tileScale: 8});
  csv(d, 'districts_' + y, [NAME, 'lst_c', 'ndvi', 'rain_mm', 'airtemp_c', 'ntl', 'no2',
    'pop2020', 'built_m2_2020']);

  // C. Land cover area by zone and year
  var lc = [];
  [2017, 2019, 2021, 2023, 2025].forEach(function (t) {
    zoneNames.forEach(function (z) {
      var groups = ee.List(ee.Image.pixelArea().divide(1e4).addBands(dw(t)).reduceRegion({
        reducer: ee.Reducer.sum().group(1, 'class'), geometry: zoneGeom(z),
        scale: 100, maxPixels: 1e10, tileScale: 8}).get('groups'));
      lc.push(ee.FeatureCollection(groups.map(function (g) {
        g = ee.Dictionary(g);
        return ee.Feature(null, {zone: z, year: t,
          cover: ee.List(DW_NAMES).get(g.get('class')), ha: g.get('sum')});
      })));
    });
  });
  csv(ee.FeatureCollection(lc).flatten(), 'landcover_area', ['zone', 'year', 'cover', 'ha']);

  // D. Pixel samples for statistics in R / Python / SPSS
  cityNames.forEach(function (n) {
    var img = s2(y);
    var stack = landsatLST(y)
      .addBands(img.normalizedDifference(['B8', 'B4']).rename('NDVI'))
      .addBands(img.normalizedDifference(['B11', 'B8']).rename('NDBI'))
      .addBands(dem.rename('elev'));
    csv(stack.sample({region: zoneGeom(n), scale: 100, numPixels: 2000, seed: 42, tileScale: 8}),
      'samples_' + n + '_' + y, ['LST', 'NDVI', 'NDBI', 'elev']);
  });
  out.add(ui.Label('CSV tasks are in the Tasks tab. Charts are in the Console.'));
}

// ----- GeoTIFF images -----
function exportImages() {
  out.clear();
  var y = yearSel.getValue();
  tif(allVars(y), 'nepal_annual_variables_' + y, nepal, 1000);
  tif(dw(y).toByte(), 'nepal_landcover_' + y, nepal, 100);
  tif(hansen.select('lossyear').toByte(), 'nepal_forest_lossyear', nepal, 30);
  tif(dem.toInt16(), 'nepal_elevation', nepal, 90);
  cityNames.forEach(function (n) {
    var g = zoneGeom(n), img = s2(y);
    tif(img.select(['B4', 'B3', 'B2', 'B8', 'B11']).toFloat(), n + '_sentinel2_' + y, g, 10);
    tif(dw(y).toByte(), n + '_landcover_' + y, g, 10);
    tif(img.normalizedDifference(['B8', 'B4']).rename('NDVI')
      .addBands(img.normalizedDifference(['B11', 'B8']).rename('NDBI')).toFloat(),
      n + '_indices_' + y, g, 10);
    tif(landsatLST(y).toFloat(), n + '_LST_premonsoon_' + y, g, 30);
  });
  out.add(ui.Label('GeoTIFF tasks are in the Tasks tab.'));
}

// ----- Coloured PNG maps (click the links) -----
function pngLinks() {
  out.clear();
  var y = yearSel.getValue(), k = varSel.getValue(), v = VARS[k];
  function link(name, img, region) {
    var lines = ee.Image().byte().paint(districts, 0, 1).visualize({palette: ['333333']});
    img.blend(lines).clip(region).getThumbURL(
      {region: region.bounds(), dimensions: 1600, format: 'png'},
      function (url, err) {
        out.add(err ? ui.Label(name + ' failed: ' + err) : ui.Label('Open ' + name, {}, url));
      });
  }
  link('Nepal ' + k + ' ' + y, v.img(y).visualize({min: v.vis[0], max: v.vis[1], palette: v.vis[2]}), nepal);
  cityNames.forEach(function (n) {
    link(n + ' land cover ' + y, dw(y).visualize({min: 0, max: 8, palette: DW_PAL}), zoneGeom(n));
    link(n + ' true colour ' + y, s2(y).visualize({bands: ['B4', 'B3', 'B2'], min: 0, max: 0.3}), zoneGeom(n));
  });
}

panel.insert(panel.widgets().length() - 1, label('Downloads'));
[['Export all CSV + charts', exportCSV], ['Export GeoTIFF images', exportImages],
 ['Get PNG map links', pngLinks]].forEach(function (b) {
  panel.insert(panel.widgets().length() - 1,
    ui.Button({label: b[0], onClick: b[1], style: {stretch: 'horizontal'}}));
});
