const db = require('./db');

async function cleanup() {
  try {
    console.log('Deleting all products...');
    await db.run('DELETE FROM products');
    
    console.log('Deleting all vendors...');
    await db.run('DELETE FROM vendors');
    
    const vendors = await db.get('SELECT COUNT(*) as c FROM vendors');
    const products = await db.get('SELECT COUNT(*) as c FROM products');
    
    console.log(`✓ Vendors remaining: ${vendors.c}`);
    console.log(`✓ Products remaining: ${products.c}`);
    console.log('Database cleaned!');
    
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

cleanup();
