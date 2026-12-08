// Erzeugt die Länderumrisse (public/outlines/*.svg) aus Natural Earth (gemeinfrei) über world-atlas.
// Einmalig ausführen:  npm i --no-save world-atlas@2 topojson-client@3 d3-geo@3 && node tools/gen-outlines.mjs
// Die Länderliste steht in questions/umrisse.json.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const world = require(process.env.WORLD || 'world-atlas/countries-50m.json');
const { feature } = require('topojson-client');
const d3 = require('d3-geo');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'questions/umrisse.json'), 'utf8'));
const out = path.join(root, 'public/outlines');
fs.mkdirSync(out, { recursive: true });
const all = feature(world, world.objects.countries).features;
const S = 300, PAD = 14;

for (const [id, name, , , , radius = 1500] of cfg.umrisse) {
  const f = all.find((x) => x.id === id);
  if (!f) { console.error('fehlt', id, name); continue; }
  // Nur Teile in der Nähe des Hauptgebiets (sonst schrumpft z. B. Frankreich wegen der Überseegebiete)
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const area = (p) => d3.geoArea({ type: 'Polygon', coordinates: p });
  const main = polys.reduce((a, b) => (area(b) > area(a) ? b : a));
  const mc = d3.geoCentroid({ type: 'Polygon', coordinates: main });
  const keep = polys.filter((p) => d3.geoDistance(d3.geoCentroid({ type: 'Polygon', coordinates: p }), mc) * 6371 <= radius);
  const geo = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: keep } };
  const c = d3.geoCentroid(geo);
  const proj = d3.geoAzimuthalEqualArea().rotate([-c[0], -c[1]]).fitExtent([[PAD, PAD], [S - PAD, S - PAD]], geo);
  const d = d3.geoPath(proj).digits(1)(geo);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="#eef3f8"/><path d="${d}" fill="#2f4058" stroke="#2f4058" stroke-width="1" stroke-linejoin="round"/></svg>\n`;
  fs.writeFileSync(path.join(out, `${id}.svg`), svg);
}
console.log('Umrisse erzeugt:', cfg.umrisse.length);
