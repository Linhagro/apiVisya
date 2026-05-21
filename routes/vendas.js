const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');

// GET /api/v1/vendas
router.get('/vendas', async (req, res) => {
  try {
    const vendedorCodigo = req.query.vendedorCodigo ? parseInt(req.query.vendedorCodigo, 10) : null;
    const parceiroCodigo = req.query.parceiroCodigo ? parseInt(req.query.parceiroCodigo, 10) : null;
    const empresaCodigo = req.query.empresaCodigo ? parseInt(req.query.empresaCodigo, 10) : null;
    const dtInicio = req.query.dtInicio || null;
    const dtFim = req.query.dtFim || null;

    const pageRaw = req.query.page ? parseInt(req.query.page, 10) : 1;
    const pageSizeRaw = req.query.pageSize ? parseInt(req.query.pageSize, 10) : 1000;

    const safePage = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const safePageSize = Number.isNaN(pageSizeRaw) || pageSizeRaw < 1 ? 1000 : pageSizeRaw;

    const MAX_PAGE_SIZE = 5000;
    const finalPageSize = Math.min(safePageSize, MAX_PAGE_SIZE);
    const offset = (safePage - 1) * finalPageSize;

    if (
      (vendedorCodigo !== null && Number.isNaN(vendedorCodigo)) ||
      (parceiroCodigo !== null && Number.isNaN(parceiroCodigo)) ||
      (empresaCodigo !== null && Number.isNaN(empresaCodigo))
    ) {
      return res.status(400).json({
        error: 'Parâmetros "vendedorCodigo", "parceiroCodigo" e "empresaCodigo", se enviados, devem ser numéricos.'
      });
    }

    const sqlPrincipal = `
;WITH VendasPedidos AS (
  SELECT
    v.EmpresaCodigo,
    v.VendedorCodigo,      -- coluna real
    v.ParceiroCodigo,
    v.NroUnico,
    MAX(v.NumeroNota) AS NumeroNota,
    MIN(CAST(v.DataVenda AS datetime2)) AS DataVenda,
    CAST(MIN(CAST(v.DataVenda AS datetime2)) AS date) AS DataVendaDia,
    COUNT(*) AS QtdeItensPedido,
    SUM(ISNULL(v.Quantidade, 0)) AS QuantidadeTotalPedido,
    SUM(ISNULL(v.ValorVenda, 0)) AS ValorVendaPedido
  FROM dbo.fatVendas v
  WHERE 1 = 1
    AND (@vendedorCodigo IS NULL OR v.VendedorCodigo = @vendedorCodigo)
    AND (@parceiroCodigo IS NULL OR v.ParceiroCodigo = @parceiroCodigo)
    AND (@empresaCodigo IS NULL OR v.EmpresaCodigo = @empresaCodigo)
    AND (@dtInicio IS NULL OR v.DataVenda >= @dtInicio)
    AND (@dtFim IS NULL OR v.DataVenda < DATEADD(DAY, 1, @dtFim))
  GROUP BY
    v.EmpresaCodigo,
    v.VendedorCodigo,
    v.ParceiroCodigo,
    v.NroUnico
)
SELECT
  COUNT(*) OVER() AS total_count,
  ROW_NUMBER() OVER (
    ORDER BY
      DataVenda DESC,
      VendedorCodigo,
      ParceiroCodigo,
      NroUnico
  ) AS rn,
  EmpresaCodigo,
  VendedorCodigo,
  ParceiroCodigo,
  NroUnico,
  NumeroNota,
  DataVenda,
  DataVendaDia,
  QtdeItensPedido,
  QuantidadeTotalPedido,
  ValorVendaPedido
FROM VendasPedidos
ORDER BY
  DataVenda DESC,
  VendedorCodigo,
  ParceiroCodigo,
  NroUnico
OFFSET @offset ROWS
FETCH NEXT @pageSize ROWS ONLY;
    `;

    const resultPrincipal = await runQuery(
      sqlPrincipal,
      request => {
        request.input('vendedorCodigo', sql.Int, vendedorCodigo);
        request.input('parceiroCodigo', sql.Int, parceiroCodigo);
        request.input('empresaCodigo', sql.Int, empresaCodigo);
        request.input('dtInicio', sql.DateTime2, dtInicio);
        request.input('dtFim', sql.DateTime2, dtFim);
        request.input('offset', sql.Int, offset);
        request.input('pageSize', sql.Int, finalPageSize);
      },
      {
        requestTimeout: 120000
      }
    );

    const rows = resultPrincipal.recordset || [];
    const totalCount = rows.length > 0 ? rows[0].total_count : 0;
    const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / finalPageSize);

    const vendas = rows.map(row => {
      const { total_count, rn, ...rest } = row;

      return {
        ...rest,
        chave_conversao: [
          rest.ParceiroCodigo ?? '',
          rest.VendedorCodigo ?? '',
          rest.NroUnico ?? '',
          rest.DataVenda ?? ''
        ].join('|')
      };
    });

    res.json({
      vendas,
      pagination: {
        page: safePage,
        pageSize: finalPageSize,
        totalCount,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1
      }
    });
  } catch (e) {
    console.error('Erro GET /api/v1/vendas:', e);
    const status = e.code === 'ETIMEOUT' ? 504 : 500;
    res.status(status).json({
      error: 'Erro ao buscar vendas',
      code: e.code || null,
      detail: e.message
    });
  }
});

module.exports = router;