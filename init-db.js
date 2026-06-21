const db = require('./db');

async function init() {
  await db.run(`CREATE TABLE IF NOT EXISTS vendors (
    id BIGSERIAL PRIMARY KEY,
    name TEXT,
    username TEXT,
    type TEXT,
    description TEXT,
    address TEXT,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    phone TEXT,
    email TEXT,
    created_at BIGINT,
    password_hash TEXT,
    image TEXT
  )`);

  await db.run(`CREATE TABLE IF NOT EXISTS products (
    id BIGSERIAL PRIMARY KEY,
    vendor_id BIGINT,
    name TEXT,
    category TEXT,
    price NUMERIC(10,2),
    description TEXT,
    FOREIGN KEY(vendor_id) REFERENCES vendors(id) ON DELETE CASCADE
  )`);

  await db.run('CREATE UNIQUE INDEX IF NOT EXISTS vendors_username_lower_uniq ON vendors (lower(username))');
  await db.run("CREATE UNIQUE INDEX IF NOT EXISTS vendors_email_lower_uniq ON vendors (lower(email)) WHERE email IS NOT NULL AND btrim(email) <> ''");

  const samples = [
    {
      name: 'Sample Brockville Riverbend Farm',
      username: 'sample-riverbend',
      type: 'farm',
      description: 'Sample listing: mixed vegetables, eggs, and honey near Brockville.',
      address: 'North Augusta, ON (near Brockville)',
      lat: 44.6501,
      lng: -75.702,
      phone: '613-555-0101',
      email: 'sample-riverbend@example.com',
      products: [
        ['Tomatoes', 'Vegetables', 4.5, 'Sample vine-ripened tomatoes'],
        ['Free-Range Eggs', 'Eggs', 6.0, 'Sample dozen eggs'],
        ['Wildflower Honey', 'Honey', 9.5, 'Sample local honey']
      ]
    },
    {
      name: 'Sample Elizabethtown Market Garden',
      username: 'sample-elizabethtown',
      type: 'farm',
      description: 'Sample listing: seasonal produce and herbs.',
      address: 'Elizabethtown-Kitley, ON (near Brockville)',
      lat: 44.606,
      lng: -75.604,
      phone: '613-555-0102',
      email: 'sample-marketgarden@example.com',
      products: [
        ['Salad Mix', 'Vegetables', 5.0, 'Sample fresh salad mix'],
        ['Basil', 'Herbs', 3.0, 'Sample herb bunch']
      ]
    },
    {
      name: 'Sample Brockville Saturday Farmers Market',
      username: 'sample-brockville-market',
      type: 'market',
      description: 'Sample listing: weekend farmers market with local vendors.',
      address: 'Downtown Brockville, ON',
      lat: 44.5895,
      lng: -75.6843,
      phone: '613-555-0103',
      email: 'sample-saturdaymarket@example.com',
      products: [
        ['Local Produce', 'Produce', 0, 'Sample multi-vendor produce'],
        ['Artisan Bread', 'Bakery', 0, 'Sample market bakery items']
      ]
    },
    {
      name: 'Sample Prescott Harvest Market',
      username: 'sample-prescott-market',
      type: 'market',
      description: 'Sample listing: community market serving the Brockville-Prescott area.',
      address: 'Prescott, ON',
      lat: 44.7139,
      lng: -75.5162,
      phone: '613-555-0104',
      email: 'sample-prescottmarket@example.com',
      products: [
        ['Root Vegetables', 'Vegetables', 0, 'Sample seasonal root crops'],
        ['Jams and Preserves', 'Preserves', 0, 'Sample preserves']
      ]
    },
    {
      name: 'Sample Athens Farmgate Collective',
      username: 'sample-athens-farmgate',
      type: 'farmgate',
      description: 'Sample listing: farmgate pickup spot for local growers.',
      address: 'Athens, ON',
      lat: 44.6252,
      lng: -75.9519,
      phone: '613-555-0105',
      email: 'sample-athensfarmgate@example.com',
      products: [
        ['Cucumbers', 'Vegetables', 3.5, 'Sample field cucumbers'],
        ['Goat Cheese', 'Dairy', 8.0, 'Sample artisan dairy']
      ]
    }
  ];

  for (const s of samples) {
    const r = await db.run(
      'INSERT INTO vendors (name,username,type,description,address,lat,lng,phone,email,created_at,password_hash,image) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [s.name, s.username, s.type, s.description, s.address, s.lat, s.lng, s.phone, s.email, Date.now(), '', '']
    );
    const vendorId = r.lastID;
    for (const p of s.products) {
      await db.run('INSERT INTO products (vendor_id,name,category,price,description) VALUES (?,?,?,?,?)', [
        vendorId,
        p[0],
        p[1],
        p[2],
        p[3]
      ]);
    }
  }

  console.log('Initialized database.');
}

init().catch(err => {
  console.error(err);
  process.exit(1);
});
