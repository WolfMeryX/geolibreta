// UTM WGS84 (series de Krüger, precisión submilimétrica dentro del huso).
const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
const e = Math.sqrt(f * (2 - f));
const n = f / (2 - f);
const n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
const alpha = [0,
  n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
  13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
  61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
  49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
  34729 * n5 / 80640 - 3418889 * n6 / 1995840,
  212378941 * n6 / 319334400];
const beta = [0,
  n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
  n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
  17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
  4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
  4583 * n5 / 161280 - 108847 * n6 / 3991680,
  20648693 * n6 / 638668800];
const RAD = Math.PI / 180, DEG = 180 / Math.PI;

export function utmZoneOf(lon) { return Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1)); }

export function toUTM(lat, lon, forceZone) {
  const zone = forceZone || utmZoneOf(lon);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * RAD;
  const phi = lat * RAD, lam = lon * RAD - lon0;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(e * Math.atanh(e * tau / Math.sqrt(1 + tau * tau)));
  const taup = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
  const cl = Math.cos(lam);
  const xip = Math.atan2(taup, cl);
  const etap = Math.asinh(Math.sin(lam) / Math.sqrt(taup * taup + cl * cl));
  let xi = xip, eta = etap;
  for (let j = 1; j <= 6; j++) {
    xi += alpha[j] * Math.sin(2 * j * xip) * Math.cosh(2 * j * etap);
    eta += alpha[j] * Math.cos(2 * j * xip) * Math.sinh(2 * j * etap);
  }
  const south = lat < 0;
  return { zone, south, E: k0 * A * eta + 500000, N: k0 * A * xi + (south ? 10000000 : 0) };
}

export function fromUTM(zone, south, E, N) {
  const x = E - 500000, y = south ? N - 10000000 : N;
  const eta = x / (k0 * A), xi = y / (k0 * A);
  let xip = xi, etap = eta;
  for (let j = 1; j <= 6; j++) {
    xip -= beta[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etap -= beta[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sh = Math.sinh(etap), sx = Math.sin(xip), cx = Math.cos(xip);
  const taup = sx / Math.sqrt(sh * sh + cx * cx);
  let taui = taup, d, it = 0;
  do {
    const sigmai = Math.sinh(e * Math.atanh(e * taui / Math.sqrt(1 + taui * taui)));
    const tauip = taui * Math.sqrt(1 + sigmai * sigmai) - sigmai * Math.sqrt(1 + taui * taui);
    d = (taup - tauip) / Math.sqrt(1 + tauip * tauip) * (1 + (1 - e * e) * taui * taui) / ((1 - e * e) * Math.sqrt(1 + taui * taui));
    taui += d;
  } while (Math.abs(d) > 1e-12 && ++it < 20);
  const lon0 = (zone - 1) * 6 - 180 + 3;
  return { lat: Math.atan(taui) * DEG, lon: Math.atan2(sh, cx) * DEG + lon0 };
}

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8, dl = (lat2 - lat1) * RAD, dn = (lon2 - lon1) * RAD;
  const s = Math.sin(dl / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
