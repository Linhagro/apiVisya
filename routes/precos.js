// src/routes/precos.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== PREÇOS PRODUTO ================== */

// GET /api/v1/precos
router.get('/precos', async (req, res) => {
  try {
    const { produto, tabela, descricao } = req.query;

    let sqlQuery = `
      SELECT
        ID_TABELA_PRECO      AS idTabelaPreco,
        CODIGO_TABELA        AS codigoTabela,
        DATA_VIGENCIA        AS dataVigencia,
        CODIGO_PRODUTO       AS codigoProduto,
        DESCRICAO_PRODUTO    AS descricaoProduto,
        CODIGO_LOCAL         AS codigoLocal,
        CONTROLE             AS controle,
        PRECO_VENDA          AS precoVenda
      FROM dbo.dimPrecoProdutoSkw
      WHERE 1 = 1
    `;

    const bind = request => {
      if (produto) {
        sqlQuery += ' AND CODIGO_PRODUTO = @produto';
        request.input('produto', produto);
      }
      if (tabela) {
        sqlQuery += ' AND CODIGO_TABELA = @tabela';
        request.input('tabela', tabela);
      }
      if (descricao) {
        sqlQuery += ' AND DESCRICAO_PRODUTO LIKE @descricao';
        request.input('descricao', `%${descricao}%`);
      }
    };

    sqlQuery += ' ORDER BY DESCRICAO_PRODUTO;';

    const result = await runQuery(sqlQuery, bind);

    res.json({
      total: result.recordset.length,
      precos: result.recordset
    });
  } catch (e) {
    console.error('Erro GET /api/v1/precos:', e);
    res.status(500).json({
      error: 'Erro ao buscar preços',
      detail: e.message
    });
  }
});

module.exports = router;
