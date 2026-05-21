// src/routes/inadimplenciaDashboard.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { CTE_PARCEIRO_REGIAO } = require('../helpers/ctes');

/* ========= INADIMPLÊNCIA: DASHBOARD (API 1) ========= */
/**
 * GET /api/v1/inadimplencia/dashboard
 * Filtros: dataIni, dataFim (DTVENC), vendedor, cliente, regiao, vendedorNome, clienteNome
 */
router.get('/inadimplencia/dashboard', async (req, res) => {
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

    const sqlDashboard = `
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
      ConsultaPorCliente AS (
        SELECT
          f.CODPARC                         AS codparc,
          pr.ParceiroNome                   AS nome_cliente,
          pr.RegiaoDetalhada_Num            AS regiao,
          pr.lat,
          pr.lng,
          cart.CODVEND                      AS cod_vendedor,
          cart.NOME_VENDEDOR                AS nome_vendedor,
          SUM(f.VLRDESDOB)                  AS valor_inadimplencia
        FROM dbo.fatFinanceiroSkwReceita AS f
        LEFT JOIN ParceiroRegiao AS pr
          ON f.CODPARC = pr.ParceiroCodigo
        LEFT JOIN CarteiraPorCliente AS cart
          ON cart.CODPARC = f.CODPARC
         AND cart.rn = 1
        WHERE f.DHBAIXA IS NULL                   -- só em aberto
          AND f.DTVENC < CAST(GETDATE() AS date)  -- vencidos até hoje
          AND f.RECDESP = 1
          AND f.PROVISAO = 'N'
          AND f.CODEMP BETWEEN 30 AND 39          -- corrigido (antes: CodeEmp)
          AND f.CODNAT IN (1010101, 3022500)
          AND (@DataIni      IS NULL OR f.DTVENC >= @DataIni)
          AND (@DataFim      IS NULL OR f.DTVENC <= @DataFim)
          AND (@CodVendedor  IS NULL OR cart.CODVEND          = @CodVendedor)
          AND (@CodParc      IS NULL OR f.CODPARC             = @CodParc)
          AND (@Regiao       IS NULL OR pr.RegiaoDetalhada_Num = @Regiao)
          AND (@VendedorNome IS NULL OR cart.NOME_VENDEDOR LIKE '%' + @VendedorNome + '%')
          AND (@ClienteNome  IS NULL OR pr.ParceiroNome  LIKE '%' + @ClienteNome  + '%')
        GROUP BY
          f.CODPARC,
          pr.ParceiroNome,
          pr.RegiaoDetalhada_Num,
          pr.lat,
          pr.lng,
          cart.CODVEND,
          cart.NOME_VENDEDOR
        HAVING SUM(f.VLRDESDOB) > 0
      )
      SELECT
        c.codparc,
        c.nome_cliente,
        c.regiao,
        c.lat,
        c.lng,
        c.cod_vendedor,
        c.nome_vendedor,
        c.valor_inadimplencia,
        tot.valor_inadimplencia_total,
        tot.qtde_clientes_inad,
        tot.ticket_medio_geral
      FROM ConsultaPorCliente AS c
      CROSS JOIN (
        SELECT
          SUM(valor_inadimplencia)              AS valor_inadimplencia_total,
          COUNT(*)                              AS qtde_clientes_inad,
          SUM(valor_inadimplencia) * 1.0 / COUNT(*) AS ticket_medio_geral
        FROM ConsultaPorCliente
      ) AS tot
      ORDER BY c.valor_inadimplencia DESC;
    `;

    const result = await runQuery(sqlDashboard, request => {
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

    if (rows.length > 0) {
      total = Number(rows[0].valor_inadimplencia_total || 0);
      qtde = Number(rows[0].qtde_clientes_inad || 0);
      ticket = Number(rows[0].ticket_medio_geral || 0);
    }

    const clientes = rows.map(r => ({
      codparc: r.codparc,
      nome_cliente: r.nome_cliente,
      regiao: r.regiao,
      lat: r.lat !== null ? Number(r.lat) : null,
      lng: r.lng !== null ? Number(r.lng) : null,
      cod_vendedor: r.cod_vendedor,
      nome_vendedor: r.nome_vendedor,
      valor_inadimplencia: Number(r.valor_inadimplencia || 0)
    }));

    res.json({
      total_inadimplencia: total,
      qtde_clientes_inadimplentes: qtde,
      ticket_medio_geral: ticket,
      clientes
    });
  } catch (e) {
    console.error('Erro GET /api/v1/inadimplencia/dashboard:', e);
    res.status(500).json({
      error: 'Erro ao calcular dashboard inadimplência',
      detail: e.message
    });
  }
});

module.exports = router;
