// src/routes/testDb.js
const express = require('express');
const router = express.Router();
const { getPoolWithRetry } = require('../db');

/* ================== TESTE CONEXÃO DB ================== */

router.get('/test-db', async (req, res) => {
  try {
    const pool = await getPoolWithRetry();
    const result = await pool.request().query(`
      SELECT 
        DB_NAME() AS CurrentDB,
        SCHEMA_NAME() AS CurrentSchema
    `);
    res.json(result.recordset[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'DB error', detail: e.message });
  }
});

module.exports = router;
