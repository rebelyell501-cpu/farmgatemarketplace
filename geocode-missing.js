const db = require('./db');
const fetch = global.fetch || require('node-fetch');

async function geocode(address) {
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(address);
  const res = await fetch(url, { headers: { 'User-Agent': 'farm-directory/backfill (no-reply@example.com)' } });
  const j = await res.json();
  if (Array.isArray(j) && j.length) return { lat: Number(j[0].lat), lng: Number(j[0].lon) };
  return null;
}

async function run() {
  const vendors = await db.all('SELECT id,address,lat,lng FROM vendors');
  for (const v of vendors) {
    if ((v.lat && v.lng) || !v.address) continue;
    console.log('Geocoding', v.id, v.address);
    try {
      const g = await geocode(v.address);
      if (g) {
        await db.run('UPDATE vendors SET lat = ?, lng = ? WHERE id = ?', [g.lat, g.lng, v.id]);
        console.log('Updated', v.id, g);
      } else {
        console.log('No result for', v.id);
      }
    } catch (e) {
      console.error('Error geocoding', v.id, e.message);
    }
    // be polite
    await new Promise(r => setTimeout(r, 1500));
  }
  console.log('Done');
  process.exit(0);
}

run().catch(e=>{console.error(e);process.exit(1)});
