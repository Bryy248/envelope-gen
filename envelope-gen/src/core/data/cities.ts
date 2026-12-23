// v3 §6.2 (prompt 1.3): 70 more cities after the 28 built-in ones (South-East Asia, Africa and Latin America first).
// Annual GHI = NASA POWER climatology, parameter ALLSKY_SFC_SW_DWN (all-sky surface shortwave downward irradiance),
// annual mean kWh/m²/day × 365, rounded to 10 kWh/m²·yr. Retrieved Dec 23, 2026 from
// https://power.larc.nasa.gov/api/temporal/climatology/point (community RE). Check: Jakarta gives 1,764 against the
// built-in 1,750.
//
// The built-in 28 stay first and unchanged: rankCities and the kNN training set still use only CITIES (golden parity);
// the nearest-station lookup, the onboarding form and the city search use ALL_CITIES.
import { CITIES, type City } from './tables';

export const EXTRA_CITIES: readonly City[] = [
  ['Semarang', -6.97, 110.42, 1890],
  ['Yogyakarta', -7.8, 110.36, 1880],
  ['Makassar', -5.15, 119.43, 1960],
  ['Palembang', -2.98, 104.76, 1700],
  ['Balikpapan', -1.24, 116.85, 1730],
  ['Pekanbaru', 0.51, 101.45, 1710],
  ['Pontianak', -0.03, 109.33, 1840],
  ['Manado', 1.47, 124.84, 1960],
  ['Batam', 1.13, 104.05, 1760],
  ['Padang', -0.95, 100.35, 1710],
  ['Banjarmasin', -3.32, 114.59, 1810],
  ['Kupang', -10.18, 123.61, 2160],
  ['Jayapura', -2.53, 140.72, 1760],
  ['Nusantara (IKN)', -0.97, 116.7, 1710],
  ['Penang', 5.41, 100.33, 1850],
  ['Johor Bahru', 1.49, 103.74, 1680],
  ['Kota Kinabalu', 5.98, 116.07, 1820],
  ['Kuching', 1.55, 110.34, 1720],
  ['Chiang Mai', 18.79, 98.98, 1750],
  ['Phuket', 7.88, 98.39, 1940],
  ['Cebu', 10.32, 123.89, 1820],
  ['Davao', 7.19, 125.46, 1810],
  ['Da Nang', 16.05, 108.22, 1750],
  ['Phnom Penh', 11.56, 104.92, 1900],
  ['Vientiane', 17.97, 102.63, 1820],
  ['Yangon', 16.87, 96.2, 1780],
  ['Bandar Seri Begawan', 4.9, 114.94, 1850],
  ['Dili', -8.56, 125.57, 2070],
  ['Colombo', 6.93, 79.86, 2050],
  ['Dhaka', 23.81, 90.41, 1640],
  ['Chennai', 13.08, 80.27, 1910],
  ['Bengaluru', 12.97, 77.59, 2000],
  ['Karachi', 24.86, 67.01, 2050],
  ['Doha', 25.29, 51.53, 1920],
  ['Muscat', 23.59, 58.41, 2160],
  ['Jeddah', 21.49, 39.19, 2270],
  ['Hong Kong', 22.32, 114.17, 1510],
  ['Darwin', -12.46, 130.84, 2080],
  ['Brisbane', -27.47, 153.03, 1880],
  ['Port Moresby', -9.44, 147.18, 1870],
  ['Accra', 5.6, -0.19, 1790],
  ['Abidjan', 5.36, -4.01, 1700],
  ['Dakar', 14.72, -17.47, 2120],
  ['Kinshasa', -4.44, 15.27, 1640],
  ['Addis Ababa', 8.98, 38.76, 2170],
  ['Dar es Salaam', -6.79, 39.21, 2070],
  ['Kampala', 0.35, 32.58, 1950],
  ['Luanda', -8.84, 13.23, 1760],
  ['Lusaka', -15.39, 28.32, 2090],
  ['Maputo', -25.97, 32.57, 1830],
  ['Casablanca', 33.57, -7.59, 1920],
  ['Khartoum', 15.5, 32.56, 2410],
  ['Cape Town', -33.92, 18.42, 2030],
  ['Durban', -29.86, 31.02, 1700],
  ['Bogota', 4.71, -74.07, 1690],
  ['Medellin', 6.24, -75.58, 1800],
  ['Lima', -12.05, -77.04, 1790],
  ['Quito', -0.18, -78.47, 1460],
  ['Santiago', -33.45, -70.67, 1980],
  ['Buenos Aires', -34.6, -58.38, 1750],
  ['Rio de Janeiro', -22.91, -43.17, 1720],
  ['Salvador', -12.97, -38.5, 1920],
  ['Fortaleza', -3.73, -38.53, 2100],
  ['Manaus', -3.12, -60.02, 1700],
  ['Panama City', 8.98, -79.52, 1810],
  ['San Jose (Costa Rica)', 9.93, -84.08, 1880],
  ['Guatemala City', 14.63, -90.51, 1970],
  ['Havana', 23.11, -82.37, 1920],
  ['Santo Domingo', 18.49, -69.93, 2000],
  ['Caracas', 10.48, -66.9, 2000],
];

export const ALL_CITIES: readonly City[] = [...CITIES, ...EXTRA_CITIES];

export const CITY_SOURCE = (i: number): string =>
  i < CITIES.length
    ? 'Built-in value carried over from the original tool'
    : 'NASA POWER climatology (ALLSKY_SFC_SW_DWN), retrieved Dec 23, 2026';

/** Index into ALL_CITIES by name (case-insensitive), or -1. */
export const cityIndex = (name: string): number => {
  const q = name.trim().toLowerCase();
  return ALL_CITIES.findIndex((c) => c[0].toLowerCase() === q);
};
