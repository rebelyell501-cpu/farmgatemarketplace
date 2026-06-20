const assert = require('assert');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const dbFile = path.join(__dirname, 'data', 'db.sqlite');

function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbFile);
    db.all(sql, params, (err, rows) => {
      db.close();
      err ? reject(err) : resolve(rows);
    });
  });
}

(async () => {
  const vendors = await query('SELECT * FROM vendors LIMIT 1');
  assert.ok(Array.isArray(vendors), 'vendors should be array');

  const products = await query('SELECT * FROM products LIMIT 1');
  assert.ok(Array.isArray(products), 'products should be array');

  console.log('DB smoke test passed.');
})();
