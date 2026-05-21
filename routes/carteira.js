// src/routes/carteira.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== CARTEIRA POR VENDEDOR ================== */

router.get('/carteira', async (req, res) => {
  try {
    const codvend = parseInt(req.query.codvend, 10);

    if (!codvend || Number.isNaN(codvend)) {
      return res.status(400).json({
        error: 'Parâmetro "codvend" é obrigatório e deve ser numérico.'
      });
    }

    const sqlQuery = `
      WITH CTE AS (
        SELECT
          c.CODVEND       AS codvend,
          c.NOME_VENDEDOR AS nome_vendedor,
          c.CODPARC       AS codparc,
          c.NOME_CLIENTE  AS nome_cliente,
          c.CODEMP        AS codemp,
          c.DTLIM         AS dtlim,
          c.LIMCRED       AS limcred,
          p.ParceiroLogradouro                 AS logradouro,
          ISNULL(p.ParceiroEnderecoNumero, 0)  AS numero,
          p.ParceiroBairro                     AS bairro,
          p.ParceiroCidade                     AS cidade,
          p.ParceiroUFSigla                    AS uf,
          p.ParceiroCEP                        AS cep,
          p.ParceiroLatitude                   AS lat,
          p.ParceiroLongitude                  AS lng,
          ROW_NUMBER() OVER (
            PARTITION BY c.CODVEND, c.CODPARC
            ORDER BY c.DTLIM DESC, c.CODEMP DESC
          ) AS rn
        FROM dbo.dimCarteiraSKW c
        LEFT JOIN dbo.dimParceiroSkw p
               ON p.ParceiroCodigo = c.CODPARC
        WHERE
          (
            (@codvend = 148 AND c.CODVEND IN (148, 128)) OR
            (@codvend = 128 AND c.CODVEND IN (148, 128)) OR
            (@codvend = 163 AND c.CODVEND IN (163, 171)) OR
            (@codvend = 171 AND c.CODVEND IN (163, 171)) OR
            (@codvend = 15  AND c.CODVEND IN (15, 51)) OR
            (@codvend = 51  AND c.CODVEND IN (15, 51)) OR
            (@codvend = 2   AND c.CODVEND = 2) OR
            (@codvend = 22  AND c.CODVEND IN (22, 61)) OR
            (@codvend = 61  AND c.CODVEND IN (22, 61)) OR
            (
              c.CODVEND NOT IN (148,128,163,171,15,51,2,22,61)
              AND c.CODVEND = @codvend
            )
          )
      )
      SELECT
        codvend,
        nome_vendedor,
        codparc,
        nome_cliente,
        codemp,
        dtlim,
        limcred,
        logradouro,
        numero,
        bairro,
        cidade,
        uf,
        cep,
        lat,
        lng
      FROM CTE
      WHERE rn = 1
      ORDER BY nome_cliente;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('codvend', codvend);
    });

    res.json({ carteira: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/carteira:', e);
    res
      .status(500)
      .json({ error: 'Erro ao buscar carteira', detail: e.message });
  }
});

module.exports = router;
