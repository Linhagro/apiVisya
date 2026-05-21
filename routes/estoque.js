// src/routes/estoque.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== ESTOQUE (EMPRESA / PRODUTO / GRUPO) + PREÇO ================== */

// GET /api/v1/estoque
router.get('/estoque', async (req, res) => {
  try {
    const codEmp =
      req.query.codemp ? parseInt(req.query.codemp, 10) : null;
    const codProd =
      req.query.codprod ? parseInt(req.query.codprod, 10) : null;
    const grupo = req.query.grupo
      ? req.query.grupo.toString().trim()
      : '';

    let sqlBase = `
      WITH PrecoPorProduto AS (
        SELECT
          dp.CODIGO_PRODUTO           AS CODPROD,
          MAX(dp.DATA_VIGENCIA)       AS DATA_VIGENCIA_MAX
        FROM dbo.dimPrecoProdutoSkw dp
        GROUP BY dp.CODIGO_PRODUTO
      )
      SELECT
        e.CODEMP,
        emp.NOMEFANTASIA             AS NomeEmpresa,
        e.CODPROD,
        p.DESCRPROD                  AS NomeProduto,
        p.CODGRUPOPROD,
        p.nomeGrupoProduto           AS NomeGrupoProduto,
        SUM(e.ESTOQUE)               AS ESTOQUE,
        SUM(e.RESERVADO)             AS RESERVADO,
        SUM(e.ESTOQUE) - SUM(e.RESERVADO) AS EstoqueDisponivel,
        -- preço (pega o registro da última vigência por produto)
        pp.CODIGO_TABELA             AS CodigoTabelaPreco,
        pp.DATA_VIGENCIA             AS DataVigenciaPreco,
        pp.PRECO_VENDA               AS PrecoVenda
      FROM dbo.dimEstoqueSkw   e
      JOIN dbo.dimProdutosSKW  p   ON p.CODPROD  = e.CODPROD
      JOIN dbo.dimEmpresasBI   emp ON emp.CODEMP = e.CODEMP
      -- join de preço
      LEFT JOIN PrecoPorProduto ref
        ON ref.CODPROD = e.CODPROD
      LEFT JOIN dbo.dimPrecoProdutoSkw pp
        ON pp.CODIGO_PRODUTO = e.CODPROD
       AND pp.DATA_VIGENCIA  = ref.DATA_VIGENCIA_MAX
      WHERE 1 = 1
        AND e.CODLOCAL = 1000000
        AND e.CODEMP <> 80
    `;

    const params = [];

    if (codEmp && !Number.isNaN(codEmp)) {
      sqlBase += ' AND e.CODEMP = @codemp';
      params.push({ name: 'codemp', value: codEmp });
    }

    if (codProd && !Number.isNaN(codProd)) {
      sqlBase += ' AND e.CODPROD = @codprod';
      params.push({ name: 'codprod', value: codProd });
    }

    if (grupo) {
      sqlBase += `
        AND (
              p.CODGRUPOPROD = @grupoCodigo
           OR p.nomeGrupoProduto LIKE @grupoNome
        )
      `;
      params.push({ name: 'grupoCodigo', value: grupo });
      params.push({ name: 'grupoNome', value: '%' + grupo + '%' });
    }

    sqlBase += `
      GROUP BY
        e.CODEMP,
        emp.NOMEFANTASIA,
        e.CODPROD,
        p.DESCRPROD,
        p.CODGRUPOPROD,
        p.nomeGrupoProduto,
        pp.CODIGO_TABELA,
        pp.DATA_VIGENCIA,
        pp.PRECO_VENDA
      ORDER BY
        emp.NOMEFANTASIA,
        p.nomeGrupoProduto,
        p.DESCRPROD;
    `;

    console.log('[API] /api/v1/estoque SQL:\n', sqlBase);

    const result = await runQuery(sqlBase, request => {
      params.forEach(p => request.input(p.name, p.value));
    });

    res.json({ estoque: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/estoque:', e);
    res.status(500).json({
      error: 'Erro ao buscar estoque',
      detail: e.message
    });
  }
});

module.exports = router;
