// src/routes/vendasDashboard.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { CTE_PARCEIRO_REGIAO } = require('../helpers/ctes');

/* ========= VENDAS: DASHBOARD (API 2) ========= */
/**
 * GET /api/v1/vendas/dashboard
 * Filtros: dataIni, dataFim (DataVenda), vendedor, cliente, regiao, vendedorNome, clienteNome
 */
router.get('/vendas/dashboard', async (req, res) => {
  try {
    const {
      dataIni,
      dataFim,
      vendedor: vendedorStr,
      cliente: clienteStr,
      regiao: regiaoStr,
      vendedorNome,
      clienteNome
    } = req.query;

    const sqlVendas = `
      ${CTE_PARCEIRO_REGIAO},
      CarteiraPorCliente AS (
        SELECT
          c.CODPARC,
          c.CODVEND,
          c.NOME_VENDEDOR,
          ROW_NUMBER() OVER (
            PARTITION BY c.CODPARC
            ORDER BY c.DTLIM DESC, c.CODEMP DESC
          ) AS rn
        FROM dbo.dimCarteiraSKW c
      ),
      VendasPorCliente AS (
        SELECT
          fv.ParceiroCodigo      AS codparc,
          fv.VendedorCodigo      AS cod_vendedor_venda,
          SUM(fv.ValorVenda)     AS valor_venda,
          MIN(fv.DataVenda)      AS data_primeira_venda,
          MAX(fv.DataVenda)      AS data_ultima_venda
        FROM dbo.fatVendas AS fv
        WHERE (@DataIni IS NULL OR fv.DataVenda >= @DataIni)
          AND (@DataFim IS NULL OR fv.DataVenda <= @DataFim)
          AND fv.EmpresaCodigo BETWEEN 30 AND 39
        GROUP BY fv.ParceiroCodigo, fv.VendedorCodigo
      ),
      ConsultaPorCliente AS (
        SELECT
          vpc.codparc                    AS codparc,
          pr.ParceiroNome                AS nome_cliente,
          pr.RegiaoDetalhada_Num         AS regiao,
          pr.lat,
          pr.lng,
          vpc.cod_vendedor_venda         AS cod_vendedor,
          cart.NOME_VENDEDOR             AS nome_vendedor,
          vpc.valor_venda                AS valor_venda,
          vpc.data_primeira_venda        AS data_primeira_venda,
          vpc.data_ultima_venda          AS data_ultima_venda
        FROM VendasPorCliente AS vpc
        LEFT JOIN ParceiroRegiao AS pr
          ON vpc.codparc = pr.ParceiroCodigo
        LEFT JOIN CarteiraPorCliente AS cart
          ON cart.CODPARC = vpc.codparc
         AND cart.rn = 1
        WHERE (@CodVendedor IS NULL OR vpc.cod_vendedor_venda = @CodVendedor)
          AND (@CodParc     IS NULL OR vpc.codparc = @CodParc)
          AND (@Regiao      IS NULL OR pr.RegiaoDetalhada_Num = @Regiao)
          AND (@VendedorNome IS NULL OR cart.NOME_VENDEDOR LIKE '%' + @VendedorNome + '%')
          AND (@ClienteNome  IS NULL OR pr.ParceiroNome  LIKE '%' + @ClienteNome  + '%')
      )
      SELECT
        c.codparc,
        c.nome_cliente,
        c.regiao,
        c.lat,
        c.lng,
        c.cod_vendedor,
        c.nome_vendedor,
        c.valor_venda,
        c.data_primeira_venda,
        c.data_ultima_venda,
        tot.valor_venda_total,
        tot.qtde_clientes_venda,
        tot.ticket_medio_venda_geral,
        tot.total_linhas_consulta,
        tot.total_clientes_distintos
      FROM ConsultaPorCliente AS c
      CROSS JOIN (
        SELECT
          SUM(valor_venda) AS valor_venda_total,
          COUNT(*) AS qtde_clientes_venda,
          SUM(valor_venda) * 1.0 / NULLIF(COUNT(*), 0) AS ticket_medio_venda_geral,
          COUNT(*) AS total_linhas_consulta,
          COUNT(DISTINCT codparc) AS total_clientes_distintos
        FROM ConsultaPorCliente
      ) AS tot
      ORDER BY c.valor_venda DESC;
    `;

    const result = await runQuery(sqlVendas, request => {
      request.input('DataIni', dataIni ? new Date(dataIni) : null);
      request.input('DataFim', dataFim ? new Date(dataFim) : null);
      request.input(
        'CodVendedor',
        vendedorStr ? parseInt(vendedorStr, 10) : null
      );
      request.input(
        'CodParc',
        clienteStr ? parseInt(clienteStr, 10) : null
      );
      request.input(
        'Regiao',
        regiaoStr ? parseInt(regiaoStr, 10) : null
      );
      request.input('VendedorNome', vendedorNome || null);
      request.input('ClienteNome', clienteNome || null);
    });

    const rows = result.recordset || [];

    let total = 0;
    let qtde = 0;
    let ticket = 0;
    let totalLinhasConsulta = 0;
    let totalClientesDistintos = 0;

    if (rows.length > 0) {
      total = Number(rows[0].valor_venda_total || 0);
      qtde = Number(rows[0].qtde_clientes_venda || 0);
      ticket = Number(rows[0].ticket_medio_venda_geral || 0);
      totalLinhasConsulta = Number(rows[0].total_linhas_consulta || 0);
      totalClientesDistintos = Number(rows[0].total_clientes_distintos || 0);
    }

    const clientes = rows.map(r => ({
      codparc: r.codparc,
      nome_cliente: r.nome_cliente,
      regiao: r.regiao,
      lat: r.lat !== null ? Number(r.lat) : null,
      lng: r.lng !== null ? Number(r.lng) : null,
      cod_vendedor: r.cod_vendedor,
      nome_vendedor: r.nome_vendedor,
      valor_venda: Number(r.valor_venda || 0),
      data_primeira_venda: r.data_primeira_venda || null,
      data_ultima_venda: r.data_ultima_venda || null
    }));

    res.json({
      valor_venda_total: total,
      qtde_clientes_venda: qtde,
      ticket_medio_venda_geral: ticket,

      total_linhas_consulta: totalLinhasConsulta,
      total_clientes_distintos: totalClientesDistintos,
      total_clientes_array: clientes.length,

      clientes
    });
  } catch (e) {
    console.error('Erro GET /api/v1/vendas/dashboard:', e);
    res.status(500).json({
      error: 'Erro ao calcular dashboard vendas',
      detail: e.message
    });
  }
});

module.exports = router;