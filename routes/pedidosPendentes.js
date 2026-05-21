// src/routes/pedidosPendentes.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== PEDIDOS PENDENTES ================== */

// GET /api/v1/pedidos-pendentes
router.get('/pedidos-pendentes', async (req, res) => {
  try {
    const codvendRaw = req.query.codvend;
    const codvend = codvendRaw ? parseInt(codvendRaw, 10) : null;

    if (codvendRaw && (Number.isNaN(codvend) || codvend <= 0)) {
      return res.status(400).json({
        error:
          'Parâmetro "codvend", se informado, deve ser numérico e > 0.'
      });
    }

    const sqlBase = `
      SELECT
        pped.NUNOTA,
        pped.NUMNOTA,
        pped.CODPARC,
        pped.NOME_CLIENTE,
        pped.CODVEND,
        pped.NOME_VENDEDOR,
        pped.CODEMP,
        pped.DTNEG,
        pped.TIPMOV,
        pped.CODTIPOPER,
        pped.CODTIPVENDA,
        pped.PENDENTE,
        par.ParceiroLogradouro                 AS logradouro,
        ISNULL(par.ParceiroEnderecoNumero, 0)  AS numero,
        par.ParceiroBairro                     AS bairro,
        par.ParceiroCidade                     AS cidade,
        par.ParceiroUFSigla                    AS uf,
        par.ParceiroCEP                        AS cep,
        par.ParceiroLatitude                   AS lat,
        par.ParceiroLongitude                  AS lng
      FROM dbo.fatVendasPendentes pped
      LEFT JOIN dbo.dimParceiroSkw par
             ON par.ParceiroCodigo = pped.CODPARC
      WHERE 1 = 1
    `;

    const sqlQuery = codvend
      ? sqlBase +
        ' AND pped.CODVEND = @codvend ORDER BY pped.DTNEG DESC, pped.NUNOTA DESC;'
      : sqlBase +
        ' ORDER BY pped.DTNEG DESC, pped.NUNOTA DESC;';

    const result = await runQuery(sqlQuery, request => {
      if (codvend) {
        request.input('codvend', codvend);
      }
    });

    res.json({ pedidos: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/pedidos-pendentes:', e);
    res.status(500).json({
      error: 'Erro ao buscar pedidos pendentes',
      detail: e.message
    });
  }
});

module.exports = router;
