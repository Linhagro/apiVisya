const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');


// GET /api/v1/conversao
router.get('/conversao', async (req, res) => {
  try {
    const idVendedor = req.query.idVendedor ? parseInt(req.query.idVendedor, 10) : null;
    const idCliente = req.query.idCliente ? parseInt(req.query.idCliente, 10) : null;
    const dtInicio = req.query.dtInicio || null;
    const dtFim = req.query.dtFim || null;
    const janelaDiasRaw = req.query.janelaDias ? parseInt(req.query.janelaDias, 10) : 20;

    const pageRaw = req.query.page ? parseInt(req.query.page, 10) : 1;
    const pageSizeRaw = req.query.pageSize ? parseInt(req.query.pageSize, 10) : 1000;

    const safePage = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const safePageSize = Number.isNaN(pageSizeRaw) || pageSizeRaw < 1 ? 1000 : pageSizeRaw;

    const MAX_PAGE_SIZE = 5000;
    const finalPageSize = Math.min(safePageSize, MAX_PAGE_SIZE);
    const offset = (safePage - 1) * finalPageSize;

    const janelaDias = Number.isNaN(janelaDiasRaw) || janelaDiasRaw < 1 ? 20 : janelaDiasRaw;

    if (
      (idVendedor !== null && Number.isNaN(idVendedor)) ||
      (idCliente !== null && Number.isNaN(idCliente))
    ) {
      return res.status(400).json({
        error: 'Parâmetros "idVendedor" e "idCliente", se enviados, devem ser numéricos.'
      });
    }

    const sqlPrincipal = `
;WITH AtividadesBase AS (
  SELECT
    a.id,
    a.idAtividade,
    a.idCliente,
    a.nmCliente,
    a.idVendedor,
    a.nmVendedor,
    a.nmTipoAtividade,
    a.nmAssunto,
    a.nmObservacao,
    a.dtLancamento,
    a.dtInicial,
    a.dtFinal,
    a.dtVisita,
    a.dtProxVisita,
    a.idStatus,
    a.statusAtivo,
    a.statusSincronizacao,
    COALESCE(a.dtVisita, a.dtInicial, a.dtLancamento) AS DataReferenciaAtividade
  FROM dbo.fatAtividadesApiA2WFreeSimples a
  WHERE 1 = 1
    AND (@idVendedor IS NULL OR a.idVendedor = @idVendedor)
    AND (@idCliente IS NULL OR a.idCliente = @idCliente)
    AND (@dtInicio IS NULL OR COALESCE(a.dtVisita, a.dtInicial, a.dtLancamento) >= @dtInicio)
    AND (@dtFim IS NULL OR COALESCE(a.dtVisita, a.dtInicial, a.dtLancamento) < DATEADD(DAY, 1, @dtFim))
),
ConversaoPorAtividade AS (
  SELECT
    ab.id,
    ab.idAtividade,
    ab.idCliente,
    ab.nmCliente,
    ab.idVendedor,
    ab.nmVendedor,
    ab.nmTipoAtividade,
    ab.nmAssunto,
    ab.nmObservacao,
    ab.dtLancamento,
    ab.dtInicial,
    ab.dtFinal,
    ab.dtVisita,
    ab.dtProxVisita,
    ab.idStatus,
    ab.statusAtivo,
    ab.statusSincronizacao,
    ab.DataReferenciaAtividade,
    conv.EmpresaCodigo AS EmpresaCodigoVenda,
    conv.NroUnico AS NroUnicoVenda,
    conv.DataVenda AS DataVendaConversao,
    conv.ValorVenda AS ValorVendaConversao,
    conv.Quantidade AS QuantidadeVendaConversao,
    CASE
      WHEN conv.NroUnico IS NOT NULL THEN 1
      ELSE 0
    END AS HouveConversao,
    CASE
      WHEN conv.DataVenda IS NOT NULL THEN DATEDIFF(DAY, CAST(ab.DataReferenciaAtividade AS date), CAST(conv.DataVenda AS date))
      ELSE NULL
    END AS DiasAteVenda
  FROM AtividadesBase ab
  OUTER APPLY (
    SELECT TOP 1
      v.EmpresaCodigo,
      v.NroUnico,
      v.DataVenda,
      v.ValorVenda,
      v.Quantidade
    FROM dbo.fatVendas v
    WHERE v.ParceiroCodigo = ab.idCliente
      AND v.VendedorCodigo = ab.idVendedor
      AND v.DataVenda >= ab.DataReferenciaAtividade
      AND v.DataVenda < DATEADD(DAY, @janelaDias + 1, ab.DataReferenciaAtividade)
      AND ISNULL(v.ValorVenda, 0) > 0
    ORDER BY
      v.DataVenda ASC,
      v.NroUnico ASC
  ) conv
),
ResumoAtividades AS (
  SELECT
    COUNT(*) OVER() AS total_count,
    ROW_NUMBER() OVER (
      ORDER BY
        DataReferenciaAtividade DESC,
        id DESC
    ) AS rn,
    *
  FROM ConversaoPorAtividade
  WHERE HouveConversao = 1
)
SELECT
  total_count,
  rn,
  id,
  idAtividade,
  idCliente,
  nmCliente,
  idVendedor,
  nmVendedor,
  nmTipoAtividade,
  nmAssunto,
  nmObservacao,
  dtLancamento,
  dtInicial,
  dtFinal,
  dtVisita,
  dtProxVisita,
  idStatus,
  statusAtivo,
  statusSincronizacao,
  DataReferenciaAtividade,
  EmpresaCodigoVenda,
  NroUnicoVenda,
  DataVendaConversao,
  ValorVendaConversao,
  QuantidadeVendaConversao,
  HouveConversao,
  DiasAteVenda
FROM ResumoAtividades
ORDER BY
  DataReferenciaAtividade DESC,
  id DESC
OFFSET @offset ROWS
FETCH NEXT @pageSize ROWS ONLY;
    `;

    const resultPrincipal = await runQuery(
      sqlPrincipal,
      request => {
        request.input('idVendedor', sql.Int, idVendedor);
        request.input('idCliente', sql.Int, idCliente);
        request.input('dtInicio', sql.DateTime2, dtInicio);
        request.input('dtFim', sql.DateTime2, dtFim);
        request.input('janelaDias', sql.Int, janelaDias);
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

    const conversao = rows.map(row => {
      const { total_count, rn, ...rest } = row;
      return rest;
    });

    res.json({
      conversao,
      resumo: null,
      rankingVendedores: [],
      clientesSemConversao: [],
      regraNegocio: {
        tipoConversao: 'atividade',
        vendaPrecisaOcorrerDepoisDaVisita: true,
        janelaDias,
        vinculoCliente: 'idCliente = ParceiroCodigo',
        vinculoVendedor: 'idVendedor = VendedorCodigo',
        universo: 'somente atividades com venda dentro da janela'
      },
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
    console.error('Erro GET /api/v1/conversao:', e);
    const status = e.code === 'ETIMEOUT' ? 504 : 500;
    res.status(status).json({
      error: 'Erro ao buscar conversão',
      code: e.code || null,
      detail: e.message
    });
  }
});

module.exports = router;