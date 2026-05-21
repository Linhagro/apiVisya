// src/routes/vendedores.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');


/* ================== VENDEDORES ================== */


// GET /api/v1/vendedores
router.get('/vendedores', async (req, res) => {
  try {
    const nomeFiltro = (req.query.nome || '').trim();

    const sqlWrapped = `
      SELECT
        MIN(v.codvend) AS codvend,
        v.nome_unificado AS nome_vendedor,
        COUNT(DISTINCT v.codparc) AS QtdeClientes,
        MIN(v.id_a2w) AS id_a2w
      FROM (
        SELECT
          c.CODVEND AS codvend,
          c.CODPARC AS codparc,
          dv.id AS id_a2w,
          CASE
            WHEN c.CODVEND IN (148, 128) THEN 'JANDIERRE SANTOS BRAGA'
            WHEN c.CODVEND IN (163, 171) THEN 'BERSONN NESTAN'
            WHEN c.CODVEND IN (15, 51) THEN 'JOSE VICENTE'
            WHEN c.CODVEND = 2 THEN 'ALTEMIR POLEZE'
            WHEN c.CODVEND IN (22, 61) THEN 'LITHO'
            ELSE c.NOME_VENDEDOR
          END AS nome_unificado
        FROM dbo.dimCarteiraSKW c
        LEFT JOIN dbo.dimVendedor dv
          ON TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(dv.codigoIntegracao)), '')) = c.CODVEND
        WHERE c.CODVEND IS NOT NULL
          AND c.CODVEND <> 0
      ) v
      ${nomeFiltro ? 'WHERE v.nome_unificado LIKE @nome' : ''}
      GROUP BY v.nome_unificado
      ORDER BY v.nome_unificado;
    `;

    const result = await runQuery(sqlWrapped, request => {
      if (nomeFiltro) {
        request.input('nome', `%${nomeFiltro}%`);
      }
    });

    const vendedores = result.recordset.map(r => ({
      codvend: r.codvend,
      nome_vendedor: r.nome_vendedor,
      qtde_clientes: r.QtdeClientes,
      cargo: null,
      codparc: null,
      id_a2w: r.id_a2w
    }));

    res.json({ vendedores });
  } catch (e) {
    console.error('Erro GET /api/v1/vendedores:', e);
    res.status(500).json({
      error: 'Erro ao buscar vendedores',
      detail: e.message
    });
  }
});

module.exports = router;