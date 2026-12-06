import type { LngLat } from './geo';

/**
 * A calm starting view for a map when we know nothing about where you are:
 * the main city of your time zone. Only for framing a quiet, dimmed map; it is
 * never shown as your location. Unknown zones give null (the screen then shows
 * a plain gradient instead of a map).
 */
const CITIES: Record<string, LngLat> = {
  // South and Central Asia
  'Asia/Kolkata': [77.5946, 12.9716], // Bengaluru
  'Asia/Calcutta': [77.5946, 12.9716],
  'Asia/Karachi': [67.0011, 24.8607],
  'Asia/Dhaka': [90.4125, 23.8103],
  'Asia/Kathmandu': [85.324, 27.7172],
  'Asia/Colombo': [79.8612, 6.9271],
  'Asia/Tashkent': [69.2401, 41.2995],
  'Asia/Almaty': [76.8512, 43.222],
  // Middle East
  'Asia/Dubai': [55.2708, 25.2048],
  'Asia/Riyadh': [46.6753, 24.7136],
  'Asia/Qatar': [51.531, 25.2854],
  'Asia/Kuwait': [47.9774, 29.3759],
  'Asia/Tehran': [51.389, 35.6892],
  'Asia/Jerusalem': [34.7818, 32.0853],
  'Asia/Tel_Aviv': [34.7818, 32.0853],
  'Europe/Istanbul': [28.9784, 41.0082],
  // East and Southeast Asia
  'Asia/Singapore': [103.8198, 1.3521],
  'Asia/Kuala_Lumpur': [101.6869, 3.139],
  'Asia/Jakarta': [106.8456, -6.2088],
  'Asia/Bangkok': [100.5018, 13.7563],
  'Asia/Ho_Chi_Minh': [106.6297, 10.8231],
  'Asia/Saigon': [106.6297, 10.8231],
  'Asia/Manila': [120.9842, 14.5995],
  'Asia/Hong_Kong': [114.1694, 22.3193],
  'Asia/Shanghai': [121.4737, 31.2304],
  'Asia/Taipei': [121.5654, 25.033],
  'Asia/Seoul': [126.978, 37.5665],
  'Asia/Tokyo': [139.6917, 35.6895],
  // Europe
  'Europe/London': [-0.1276, 51.5072],
  'Europe/Dublin': [-6.2603, 53.3498],
  'Europe/Lisbon': [-9.1393, 38.7223],
  'Europe/Madrid': [-3.7038, 40.4168],
  'Europe/Paris': [2.3522, 48.8566],
  'Europe/Brussels': [4.3517, 50.8503],
  'Europe/Amsterdam': [4.9041, 52.3676],
  'Europe/Berlin': [13.405, 52.52],
  'Europe/Zurich': [8.5417, 47.3769],
  'Europe/Vienna': [16.3738, 48.2082],
  'Europe/Rome': [12.4964, 41.9028],
  'Europe/Prague': [14.4378, 50.0755],
  'Europe/Warsaw': [21.0122, 52.2297],
  'Europe/Copenhagen': [12.5683, 55.6761],
  'Europe/Oslo': [10.7522, 59.9139],
  'Europe/Stockholm': [18.0686, 59.3293],
  'Europe/Helsinki': [24.9384, 60.1699],
  'Europe/Athens': [23.7275, 37.9838],
  'Europe/Bucharest': [26.1025, 44.4268],
  'Europe/Kyiv': [30.5234, 50.4501],
  'Europe/Kiev': [30.5234, 50.4501],
  'Europe/Moscow': [37.6173, 55.7558],
  // Africa
  'Africa/Lagos': [3.3792, 6.5244],
  'Africa/Accra': [-0.187, 5.6037],
  'Africa/Nairobi': [36.8219, -1.2921],
  'Africa/Cairo': [31.2357, 30.0444],
  'Africa/Casablanca': [-7.5898, 33.5731],
  'Africa/Johannesburg': [28.0473, -26.2041],
  'Africa/Addis_Ababa': [38.7578, 8.9806],
  // Americas
  'America/New_York': [-74.006, 40.7128],
  'America/Toronto': [-79.3832, 43.6532],
  'America/Chicago': [-87.6298, 41.8781],
  'America/Denver': [-104.9903, 39.7392],
  'America/Phoenix': [-112.074, 33.4484],
  'America/Los_Angeles': [-118.2437, 34.0522],
  'America/Vancouver': [-123.1207, 49.2827],
  'America/Anchorage': [-149.9003, 61.2181],
  'Pacific/Honolulu': [-157.8583, 21.3069],
  'America/Mexico_City': [-99.1332, 19.4326],
  'America/Bogota': [-74.0721, 4.711],
  'America/Lima': [-77.0428, -12.0464],
  'America/Santiago': [-70.6693, -33.4489],
  'America/Sao_Paulo': [-46.6333, -23.5505],
  'America/Argentina/Buenos_Aires': [-58.3816, -34.6037],
  'America/Buenos_Aires': [-58.3816, -34.6037],
  // Oceania
  'Australia/Sydney': [151.2093, -33.8688],
  'Australia/Melbourne': [144.9631, -37.8136],
  'Australia/Brisbane': [153.0251, -27.4698],
  'Australia/Perth': [115.8605, -31.9505],
  'Australia/Adelaide': [138.6007, -34.9285],
  'Pacific/Auckland': [174.7633, -36.8485],
};

/** The time zone's main city, or null when we don't know it. */
export function cityForTimeZone(timeZone: string | null | undefined): LngLat | null {
  return (timeZone && CITIES[timeZone]) || null;
}
