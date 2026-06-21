const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

if (!databaseUrl) {
  throw new Error('Missing DATABASE_URL (or SUPABASE_DB_URL). This app is configured for Supabase/Postgres only.');
}

function toPgSql(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

const { Pool } = require('pg');
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false }
});

module.exports = {
  dialect: 'postgres',
  async run(sql, params = []) {
    let text = sql;
    const isInsert = /^\s*insert\s+/i.test(text);
    const hasReturning = /\breturning\b/i.test(text);
    if (isInsert && !hasReturning) {
      text += ' RETURNING id';
    }
    const result = await pool.query(toPgSql(text), params);
    return {
      lastID: result.rows && result.rows[0] ? result.rows[0].id || null : null,
      changes: result.rowCount || 0
    };
  },
  async get(sql, params = []) {
    const result = await pool.query(toPgSql(sql), params);
    return result.rows[0];
  },
  async all(sql, params = []) {
    const result = await pool.query(toPgSql(sql), params);
    return result.rows;
  }
};
