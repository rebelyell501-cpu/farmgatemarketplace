const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./data/db.sqlite');

function hasColumn(table, column) {
  return new Promise((resolve, reject) => {
    db.all("PRAGMA table_info(" + table + ")", (err, rows) => {
      if (err) return reject(err);
      resolve(rows.some(r => r.name === column));
    });
  });
}

async function mig() {
  try {
    const hasPass = await hasColumn('vendors', 'password_hash');
    if (!hasPass) {
      console.log('Adding password_hash column to vendors');
      await new Promise((res, rej) => db.run('ALTER TABLE vendors ADD COLUMN password_hash TEXT', err => err ? rej(err) : res()));
    }
    const hasImage = await hasColumn('vendors', 'image');
    if (!hasImage) {
      console.log('Adding image column to vendors');
      await new Promise((res, rej) => db.run('ALTER TABLE vendors ADD COLUMN image TEXT', err => err ? rej(err) : res()));
    }
    const hasUsername = await hasColumn('vendors', 'username');
    if (!hasUsername) {
      console.log('Adding username column to vendors');
      await new Promise((res, rej) => db.run('ALTER TABLE vendors ADD COLUMN username TEXT', err => err ? rej(err) : res()));
    }
    console.log('Migration complete');
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
}

mig();
