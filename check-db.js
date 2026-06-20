const db = require('./db');

(async () => {
  try {
    const vendors = await db.all('SELECT COUNT(*) as count FROM vendors');
    const products = await db.all('SELECT COUNT(*) as count FROM products');
    console.log('Vendors count:', vendors[0].count);
    console.log('Products count:', products[0].count);
    
    const allVendors = await db.all('SELECT * FROM vendors LIMIT 5');
    console.log('First 5 vendors:', allVendors);
    
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
})();
