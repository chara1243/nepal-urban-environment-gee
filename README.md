![GreenHeat Nepal](assets/banner.svg)
# GreenHeat Nepal

**Urban Growth, Surface Heat and Forest Change**

Author: **Charan Bhattarai**

## [Open the dashboard](https://chara1243.github.io/nepal-urban-environment-gee/)

## Study area
Dhangadhi, Biratnagar, Bharatpur, Pokhara, Nepal's protected areas and a 5 km ring around them.

## Data
| File | Variable | Source | Years |
|---|---|---|---|
| timeseries_lst_c.csv | Daytime surface temperature (°C) | MODIS | 2001–2025 |
| timeseries_airtemp_c.csv | Air temperature (°C) | ERA5-Land | 2001–2025 |
| timeseries_ndvi.csv | Vegetation greenness | MODIS | 2001–2025 |
| timeseries_rain_mm.csv | Annual rainfall (mm) | CHIRPS | 2001–2025 |
| timeseries_no2.csv | Tropospheric NO2 (µmol/m²) | Sentinel-5P | 2019–2025 |

## Features
- Line, bar and scatter charts with hover values
- Year and zone filters
- Full data table and land cover map

## Project files
- `index.html`: page content
- `style.css`: design
- `app.js`: data loading and charts
- `data/`: CSV files
- `images/`: land cover map

## Method
Data were processed in Google Earth Engine. Trends are shown as Sen's slope.

## Limitations
Results are descriptive. Surface temperature is affected by cloud and satellite orbit drift.
Differences between zones do not show cause.
## Earth Engine code
[View the script](gee/nepal_urban_environment_dashboard.js)

1. Open the [Code Editor](https://code.earthengine.google.com/).
2. Paste the script and click **Run**.
3. Choose a year, then use the buttons under **Downloads**.
4. Run the export tasks in the **Tasks** tab.

The script uses private Earth Engine assets unless their owner has shared them.
