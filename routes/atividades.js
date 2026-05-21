const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');


// GET /api/v1/atividades
router.get('/atividades', async (req, res) => {
  try {
    const id = req.query.id ? parseInt(req.query.id, 10) : null;
    const idAtividade = req.query.idAtividade ? parseInt(req.query.idAtividade, 10) : null;
    const idTipoAtividade = req.query.idTipoAtividade ? parseInt(req.query.idTipoAtividade, 10) : null;
    const tipoAtividade = req.query.tipoAtividade || null;
    const idCliente = req.query.idCliente ? parseInt(req.query.idCliente, 10) : null;
    const cliente = req.query.cliente || null;
    const idPropriedade = req.query.idPropriedade ? parseInt(req.query.idPropriedade, 10) : null;
    const propriedade = req.query.propriedade || null;
    const area = req.query.area || null;
    const idTalhao = req.query.idTalhao ? parseInt(req.query.idTalhao, 10) : null;
    const talhao = req.query.talhao || null;
    const idCultura = req.query.idCultura ? parseInt(req.query.idCultura, 10) : null;
    const tipoCultura = req.query.tipoCultura || null;
    const responsavelTecnico = req.query.responsavelTecnico || null;
    const email = req.query.email || null;
    const idVendedor = req.query.idVendedor ? parseInt(req.query.idVendedor, 10) : null;
    const vendedor = req.query.vendedor || null;
    const assunto = req.query.assunto || null;
    const observacao = req.query.observacao || null;
    const motivoDeCancelamento = req.query.motivoDeCancelamento || null;
    const idStatus = req.query.idStatus ? parseInt(req.query.idStatus, 10) : null;
    const statusAtivo = req.query.statusAtivo !== undefined && req.query.statusAtivo !== ''
      ? Number(req.query.statusAtivo) === 1 || String(req.query.statusAtivo).toLowerCase() === 'true'
      : null;
    const statusSincronizacao = req.query.statusSincronizacao ? parseInt(req.query.statusSincronizacao, 10) : null;
    const userId = req.query.userId || null;
    const accountId = req.query.accountId || null;
    const googleEventId = req.query.googleEventId || null;

    const dtLancamentoInicio = req.query.dtLancamentoInicio || null;
    const dtLancamentoFim = req.query.dtLancamentoFim || null;
    const dtInicialInicio = req.query.dtInicialInicio || null;
    const dtInicialFim = req.query.dtInicialFim || null;
    const dtFinalInicio = req.query.dtFinalInicio || null;
    const dtFinalFim = req.query.dtFinalFim || null;
    const dtVisitaInicio = req.query.dtVisitaInicio || null;
    const dtVisitaFim = req.query.dtVisitaFim || null;
    const dtProxVisitaInicio = req.query.dtProxVisitaInicio || null;
    const dtProxVisitaFim = req.query.dtProxVisitaFim || null;
    const dtCriacaoInicio = req.query.dtCriacaoInicio || null;
    const dtCriacaoFim = req.query.dtCriacaoFim || null;
    const dtAtualizacaoBDInicio = req.query.dtAtualizacaoBDInicio || null;
    const dtAtualizacaoBDFim = req.query.dtAtualizacaoBDFim || null;

    const pageRaw = req.query.page ? parseInt(req.query.page, 10) : 1;
    const pageSizeRaw = req.query.pageSize ? parseInt(req.query.pageSize, 10) : 1000;

    const safePage = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const safePageSize = Number.isNaN(pageSizeRaw) || pageSizeRaw < 1 ? 1000 : pageSizeRaw;

    const MAX_PAGE_SIZE = 5000;
    const finalPageSize = Math.min(safePageSize, MAX_PAGE_SIZE);
    const offset = (safePage - 1) * finalPageSize;

    if (
      (id !== null && Number.isNaN(id)) ||
      (idAtividade !== null && Number.isNaN(idAtividade)) ||
      (idTipoAtividade !== null && Number.isNaN(idTipoAtividade)) ||
      (idCliente !== null && Number.isNaN(idCliente)) ||
      (idPropriedade !== null && Number.isNaN(idPropriedade)) ||
      (idTalhao !== null && Number.isNaN(idTalhao)) ||
      (idCultura !== null && Number.isNaN(idCultura)) ||
      (idVendedor !== null && Number.isNaN(idVendedor)) ||
      (idStatus !== null && Number.isNaN(idStatus)) ||
      (statusSincronizacao !== null && Number.isNaN(statusSincronizacao))
    ) {
      return res.status(400).json({
        error: 'Parâmetros numéricos inválidos.'
      });
    }

    const sqlPrincipal = `
SELECT
  COUNT(*) OVER() AS total_count,
  ROW_NUMBER() OVER (
    ORDER BY
      ISNULL(a.dtLancamento, a.dtCriacao) DESC,
      a.id DESC
  ) AS rn,
  a.id,
  a.idAtividade,
  a.idTipoAtividade,
  a.nmTipoAtividade,
  a.idCliente,
  a.nmCliente,
  a.idPropriedade,
  a.nmPropriedade,
  a.nmArea,
  a.idTalhao,
  a.nmTalhao,
  a.idCultura,
  a.nmTipoCultura,
  a.nmResponsavelTecnico,
  a.nmEmail,
  a.idVendedor,
  a.nmVendedor,
  a.nmAssunto,
  a.nmObservacao,
  a.motivoDeCancelamento,
  a.dtLancamento,
  a.dtInicial,
  a.horaDtInicial,
  a.dtFinal,
  a.horaDtFinal,
  a.dtVisita,
  a.dtProxVisita,
  a.idStatus,
  a.statusAtivo,
  a.latitude,
  a.longitude,
  a.userId,
  a.accountId,
  a.statusSincronizacao,
  a.dtCriacao,
  a.dtAtualizacaoBD,
  a.googleEventId
FROM dbo.fatAtividadesApiA2WFreeSimples a
WHERE 1 = 1
  AND (@id IS NULL OR a.id = @id)
  AND (@idAtividade IS NULL OR a.idAtividade = @idAtividade)
  AND (@idTipoAtividade IS NULL OR a.idTipoAtividade = @idTipoAtividade)
  AND (@tipoAtividade IS NULL OR a.nmTipoAtividade LIKE '%' + @tipoAtividade + '%')
  AND (@idCliente IS NULL OR a.idCliente = @idCliente)
  AND (@cliente IS NULL OR a.nmCliente LIKE '%' + @cliente + '%')
  AND (@idPropriedade IS NULL OR a.idPropriedade = @idPropriedade)
  AND (@propriedade IS NULL OR a.nmPropriedade LIKE '%' + @propriedade + '%')
  AND (@area IS NULL OR a.nmArea LIKE '%' + @area + '%')
  AND (@idTalhao IS NULL OR a.idTalhao = @idTalhao)
  AND (@talhao IS NULL OR a.nmTalhao LIKE '%' + @talhao + '%')
  AND (@idCultura IS NULL OR a.idCultura = @idCultura)
  AND (@tipoCultura IS NULL OR a.nmTipoCultura LIKE '%' + @tipoCultura + '%')
  AND (@responsavelTecnico IS NULL OR a.nmResponsavelTecnico LIKE '%' + @responsavelTecnico + '%')
  AND (@email IS NULL OR a.nmEmail LIKE '%' + @email + '%')
  AND (@idVendedor IS NULL OR a.idVendedor = @idVendedor)
  AND (@vendedor IS NULL OR a.nmVendedor LIKE '%' + @vendedor + '%')
  AND (@assunto IS NULL OR a.nmAssunto LIKE '%' + @assunto + '%')
  AND (@observacao IS NULL OR a.nmObservacao LIKE '%' + @observacao + '%')
  AND (@motivoDeCancelamento IS NULL OR a.motivoDeCancelamento LIKE '%' + @motivoDeCancelamento + '%')
  AND (@idStatus IS NULL OR a.idStatus = @idStatus)
  AND (@statusAtivo IS NULL OR a.statusAtivo = @statusAtivo)
  AND (@statusSincronizacao IS NULL OR a.statusSincronizacao = @statusSincronizacao)
  AND (@userId IS NULL OR a.userId = @userId)
  AND (@accountId IS NULL OR a.accountId = @accountId)
  AND (@googleEventId IS NULL OR a.googleEventId = @googleEventId)
  AND (@dtLancamentoInicio IS NULL OR a.dtLancamento >= @dtLancamentoInicio)
  AND (@dtLancamentoFim IS NULL OR a.dtLancamento < DATEADD(DAY, 1, @dtLancamentoFim))
  AND (@dtInicialInicio IS NULL OR a.dtInicial >= @dtInicialInicio)
  AND (@dtInicialFim IS NULL OR a.dtInicial < DATEADD(DAY, 1, @dtInicialFim))
  AND (@dtFinalInicio IS NULL OR a.dtFinal >= @dtFinalInicio)
  AND (@dtFinalFim IS NULL OR a.dtFinal < DATEADD(DAY, 1, @dtFinalFim))
  AND (@dtVisitaInicio IS NULL OR a.dtVisita >= @dtVisitaInicio)
  AND (@dtVisitaFim IS NULL OR a.dtVisita < DATEADD(DAY, 1, @dtVisitaFim))
  AND (@dtProxVisitaInicio IS NULL OR a.dtProxVisita >= @dtProxVisitaInicio)
  AND (@dtProxVisitaFim IS NULL OR a.dtProxVisita < DATEADD(DAY, 1, @dtProxVisitaFim))
  AND (@dtCriacaoInicio IS NULL OR a.dtCriacao >= @dtCriacaoInicio)
  AND (@dtCriacaoFim IS NULL OR a.dtCriacao < DATEADD(DAY, 1, @dtCriacaoFim))
  AND (@dtAtualizacaoBDInicio IS NULL OR a.dtAtualizacaoBD >= @dtAtualizacaoBDInicio)
  AND (@dtAtualizacaoBDFim IS NULL OR a.dtAtualizacaoBD < DATEADD(DAY, 1, @dtAtualizacaoBDFim))
ORDER BY
  ISNULL(a.dtLancamento, a.dtCriacao) DESC,
  a.id DESC
OFFSET @offset ROWS
FETCH NEXT @pageSize ROWS ONLY;
    `;

    const resultPrincipal = await runQuery(
      sqlPrincipal,
      request => {
        request.input('id', sql.Int, id);
        request.input('idAtividade', sql.Int, idAtividade);
        request.input('idTipoAtividade', sql.Int, idTipoAtividade);
        request.input('tipoAtividade', sql.NVarChar(sql.MAX), tipoAtividade);
        request.input('idCliente', sql.Int, idCliente);
        request.input('cliente', sql.NVarChar(sql.MAX), cliente);
        request.input('idPropriedade', sql.Int, idPropriedade);
        request.input('propriedade', sql.NVarChar(sql.MAX), propriedade);
        request.input('area', sql.NVarChar(100), area);
        request.input('idTalhao', sql.Int, idTalhao);
        request.input('talhao', sql.NVarChar(255), talhao);
        request.input('idCultura', sql.Int, idCultura);
        request.input('tipoCultura', sql.NVarChar(255), tipoCultura);
        request.input('responsavelTecnico', sql.NVarChar(sql.MAX), responsavelTecnico);
        request.input('email', sql.NVarChar(255), email);
        request.input('idVendedor', sql.Int, idVendedor);
        request.input('vendedor', sql.NVarChar(sql.MAX), vendedor);
        request.input('assunto', sql.NVarChar(sql.MAX), assunto);
        request.input('observacao', sql.NVarChar(sql.MAX), observacao);
        request.input('motivoDeCancelamento', sql.NVarChar(sql.MAX), motivoDeCancelamento);
        request.input('idStatus', sql.Int, idStatus);
        request.input('statusAtivo', sql.Bit, statusAtivo);
        request.input('statusSincronizacao', sql.Int, statusSincronizacao);
        request.input('userId', sql.NVarChar(100), userId);
        request.input('accountId', sql.NVarChar(100), accountId);
        request.input('googleEventId', sql.NVarChar(255), googleEventId);
        request.input('dtLancamentoInicio', sql.DateTime2, dtLancamentoInicio);
        request.input('dtLancamentoFim', sql.DateTime2, dtLancamentoFim);
        request.input('dtInicialInicio', sql.DateTime2, dtInicialInicio);
        request.input('dtInicialFim', sql.DateTime2, dtInicialFim);
        request.input('dtFinalInicio', sql.DateTime2, dtFinalInicio);
        request.input('dtFinalFim', sql.DateTime2, dtFinalFim);
        request.input('dtVisitaInicio', sql.DateTime2, dtVisitaInicio);
        request.input('dtVisitaFim', sql.DateTime2, dtVisitaFim);
        request.input('dtProxVisitaInicio', sql.DateTime2, dtProxVisitaInicio);
        request.input('dtProxVisitaFim', sql.DateTime2, dtProxVisitaFim);
        request.input('dtCriacaoInicio', sql.DateTime2, dtCriacaoInicio);
        request.input('dtCriacaoFim', sql.DateTime2, dtCriacaoFim);
        request.input('dtAtualizacaoBDInicio', sql.DateTime2, dtAtualizacaoBDInicio);
        request.input('dtAtualizacaoBDFim', sql.DateTime2, dtAtualizacaoBDFim);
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

    console.log('[DEBUG /atividades]', {
      filtros: { dtInicialInicio, dtInicialFim, page: safePage, pageSize: finalPageSize },
      offset,
      rows_length: rows.length,
      total_count_da_query: totalCount,
      primeira_linha_total_count: rows[0]?.total_count,
      ultima_linha_total_count: rows[rows.length - 1]?.total_count
    });

    const atividades = rows.map(row => {
      const { total_count, rn, ...rest } = row;
      return rest;
    });

    res.json({
      atividades,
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
    console.error('Erro GET /api/v1/atividades:', e);
    const status = e.code === 'ETIMEOUT' ? 504 : 500;
    res.status(status).json({
      error: 'Erro ao buscar atividades',
      code: e.code || null,
      detail: e.message
    });
  }
});


module.exports = router;