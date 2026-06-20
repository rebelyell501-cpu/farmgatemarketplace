const db = require('./db');

const samples = [];

async function run() {
  // Clear all existing vendors and products
  await db.run('DELETE FROM products');
  await db.run('DELETE FROM vendors');
  console.log('Cleared all existing farms and products');
  
  let inserted = 0;
  for (const s of samples) {
    let v = await db.get('SELECT id FROM vendors WHERE name = ?', [s.name]);
    let vendorId;
    if (!v) {
      const r = await db.run(
        'INSERT INTO vendors (name,type,description,address,lat,lng,phone,email,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [s.name, s.type, s.description, s.address, s.lat, s.lng, s.phone, s.email, Date.now()]
      );
      vendorId = r.lastID;
      inserted += 1;
    } else {
      vendorId = v.id;
    }

    for (const p of s.products) {
      const exists = await db.get('SELECT id FROM products WHERE vendor_id = ? AND name = ?', [vendorId, p[0]]);
      if (!exists) {
        await db.run('INSERT INTO products (vendor_id,name,category,price,description) VALUES (?,?,?,?,?)', [vendorId, p[0], p[1], p[2], p[3]]);
      }
    }
  }

  const total = await db.get('SELECT COUNT(*) AS c FROM vendors WHERE name LIKE ?', ['Sample %']);
  console.log(`Inserted sample vendors: ${inserted}`);
  console.log(`Total Brockville sample vendors present: ${total.c}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
