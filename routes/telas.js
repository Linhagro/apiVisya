// src/routes/telas.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { authMiddleware } = require('../middleware/auth');

// GET /api/v1/telas
router.get('/telas', authMiddleware, async (req, res) => {
  try {
    const sql = `
      SELECT
        Id,
        Modulo,
        CodigoTela,
        NomeTela,
        Rota,
        Ativo
      FROM dbo.dimTelasApp
      WHERE Ativo = 1
      ORDER BY Modulo, NomeTela;
    `;

    const result = await runQuery(sql, () => {});
    res.json({ telas: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/telas:', e);
    res.status(500).json({
      error: 'Erro ao listar telas',
      detail: e.message
    });
  }
});

module.exports = router;