'use strict';
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://ohnik:ohnik@localhost:5432/ohnik',
  max: 10,
});

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  // Počkaj na databázu (pri štarte v Dockeri môže chvíľu trvať).
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query(sql);
      return;
    } catch (err) {
      if (attempt >= 30) throw err;
      console.log(`Čakám na databázu (${attempt})… ${err.code || err.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function getConfig(key) {
  const { rows } = await pool.query('SELECT value FROM app_config WHERE key = $1', [key]);
  return rows[0] ? rows[0].value : null;
}

async function setConfig(key, value) {
  await pool.query(
    'INSERT INTO app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, value]
  );
}

module.exports = { pool, migrate, getConfig, setConfig };
