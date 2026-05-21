const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');

/* ================== GAMIFICAÇÃO ================== */

// GET /api/v1/gamificacao
router.get('/gamificacao', async (req, res) => {
  try {
    const { inicio, fim, vendedorId } = req.query;

    if (!inicio || !fim) {
      return res.status(400).json({
        error: 'Parâmetros "inicio" e "fim" são obrigatórios (YYYY-MM-DD).'
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      return res.status(400).json({
        error: 'Parâmetros "inicio" e "fim" devem estar no formato YYYY-MM-DD.'
      });
    }

    const idVendedorInt = vendedorId ? parseInt(vendedorId, 10) : null;
    if (vendedorId && (Number.isNaN(idVendedorInt) || idVendedorInt <= 0)) {
      return res.status(400).json({
        error: 'Parâmetro "vendedorId", se informado, deve ser numérico e > 0.'
      });
    }

    const sqlGamificacao = `
      DECLARE @dtInicioParam DATE = @dtInicio;
      DECLARE @dtFimParam    DATE = @dtFim;
      DECLARE @idVendedorParam INT = @idVendedor;

      WITH Feriados AS (
          SELECT CAST('2026-01-01' AS date) AS dtFeriado
          UNION ALL SELECT CAST('2026-02-17' AS date)
          UNION ALL SELECT CAST('2026-04-03' AS date)
          UNION ALL SELECT CAST('2026-04-21' AS date)
          UNION ALL SELECT CAST('2026-05-01' AS date)
          UNION ALL SELECT CAST('2026-06-04' AS date)
          UNION ALL SELECT CAST('2026-09-07' AS date)
          UNION ALL SELECT CAST('2026-10-12' AS date)
          UNION ALL SELECT CAST('2026-11-02' AS date)
          UNION ALL SELECT CAST('2026-11-15' AS date)
          UNION ALL SELECT CAST('2026-12-25' AS date)
      ),
      Dias AS (
          SELECT @dtInicioParam AS dtDia
          UNION ALL
          SELECT DATEADD(DAY, 1, dtDia)
          FROM Dias
          WHERE DATEADD(DAY, 1, dtDia) <= @dtFimParam
      ),
      DiasUteis AS (
          SELECT d.dtDia
          FROM Dias d
          LEFT JOIN Feriados f ON f.dtFeriado = d.dtDia
          WHERE DATENAME(WEEKDAY, d.dtDia) NOT IN ('Saturday', 'Sunday')
            AND f.dtFeriado IS NULL
      ),
      Vendedores AS (
          SELECT DISTINCT idVendedor, nmVendedor
          FROM dbo.fatAtividadesResumida
          WHERE dtInicial >= @dtInicioParam
            AND dtInicial < DATEADD(DAY, 1, @dtFimParam)
            AND (@idVendedorParam IS NULL OR idVendedor = @idVendedorParam)
      ),
      DiasSemRota AS (
          SELECT
              v.idVendedor,
              v.nmVendedor,
              COUNT(DISTINCT du.dtDia) AS diasSemRota
          FROM Vendedores v
          CROSS JOIN DiasUteis du
          LEFT JOIN dbo.fatAtividadesResumida a
              ON a.idVendedor = v.idVendedor
             AND CAST(a.dtInicial AS date) = du.dtDia
          WHERE a.idAtividade IS NULL
          GROUP BY v.idVendedor, v.nmVendedor
      ),
      AtividadesRuins AS (
          SELECT
              s.idVendedor,
              s.nmVendedor,
              s.idAtividade,
              s.dtInicial,
              s.nmAssunto,
              CASE
                  WHEN LTRIM(RTRIM(ISNULL(d.nmDiagnostico, ''))) = '' THEN 'Sem Diagnóstico'
                  ELSE NULL
              END AS problemaD,
              CASE
                  WHEN LTRIM(RTRIM(ISNULL(d.nmImagem, ''))) = '' THEN 'Sem Imagem'
                  ELSE NULL
              END AS problemaI
          FROM dbo.fatAtividadesApiA2WFreeSimples s
          LEFT JOIN dbo.fatAtividadesApiA2WFreeDiagnostico d
              ON d.idAtividade = s.idAtividade
          WHERE s.idTipoAtividade = 730
            AND s.dtInicial >= @dtInicioParam
            AND s.dtInicial < DATEADD(DAY, 1, @dtFimParam)
            AND (@idVendedorParam IS NULL OR s.idVendedor = @idVendedorParam)
            AND (
                LTRIM(RTRIM(ISNULL(d.nmDiagnostico, ''))) = ''
                OR LTRIM(RTRIM(ISNULL(d.nmImagem, ''))) = ''
            )
      ),
      ContagemAtivRuins AS (
          SELECT
              idVendedor,
              nmVendedor,
              COUNT(*) AS qtdeAtividadesRuins,
              COUNT(DISTINCT CAST(dtInicial AS date)) AS diasComAtivRuim
          FROM AtividadesRuins
          GROUP BY idVendedor, nmVendedor
      ),
      AtividadesPendentes AS (
          SELECT
              a.idVendedor,
              a.nmVendedor,
              a.idAtividade,
              a.dtInicial,
              a.nmCliente,
              a.tipoAtividade
          FROM dbo.fatAtividadesResumida a
          WHERE a.idStatus = 1
            AND a.dtInicial >= @dtInicioParam
            AND a.dtInicial < DATEADD(DAY, 1, @dtFimParam)
            AND (@idVendedorParam IS NULL OR a.idVendedor = @idVendedorParam)
      ),
      ContagemPendentes AS (
          SELECT
              idVendedor,
              nmVendedor,
              COUNT(*) AS qtdeAtividadesPendentes,
              COUNT(DISTINCT CAST(dtInicial AS date)) AS diasComPendencia
          FROM AtividadesPendentes
          GROUP BY idVendedor, nmVendedor
      ),
      DiasUteisTotal AS (
          SELECT COUNT(*) AS totalDiasUteis FROM DiasUteis
      ),
      Pontuacao AS (
          SELECT
              v.idVendedor,
              v.nmVendedor,
              ISNULL(sr.diasSemRota, 0)             AS diasSemRota,
              ISNULL(ar.qtdeAtividadesRuins, 0)     AS qtdeAtividadesRuins,
              ISNULL(ar.diasComAtivRuim, 0)         AS diasComAtivRuim,
              ISNULL(ap.qtdeAtividadesPendentes, 0) AS qtdeAtividadesPendentes,
              ISNULL(ap.diasComPendencia, 0)        AS diasComPendencia,
              (ISNULL(sr.diasSemRota, 0) * 5)       AS pontosPerdidos_SemRota,
              ISNULL(ar.diasComAtivRuim, 0)         AS pontosPerdidos_AtivRuins,
              ISNULL(ap.diasComPendencia, 0)        AS pontosPerdidos_Pendentes
          FROM Vendedores v
          LEFT JOIN DiasSemRota sr       ON sr.idVendedor = v.idVendedor
          LEFT JOIN ContagemAtivRuins ar ON ar.idVendedor = v.idVendedor
          LEFT JOIN ContagemPendentes ap ON ap.idVendedor = v.idVendedor
      )
      SELECT
          @dtInicioParam AS periodoInicio,
          @dtFimParam    AS periodoFim,
          (SELECT totalDiasUteis FROM DiasUteisTotal) AS diasUteisNoPeriodo,
          p.idVendedor,
          p.nmVendedor,
          p.diasSemRota,
          p.pontosPerdidos_SemRota,
          p.qtdeAtividadesRuins,
          p.diasComAtivRuim,
          p.pontosPerdidos_AtivRuins,
          p.qtdeAtividadesPendentes,
          p.diasComPendencia,
          p.pontosPerdidos_Pendentes,
          (p.pontosPerdidos_SemRota +
           p.pontosPerdidos_AtivRuins +
           p.pontosPerdidos_Pendentes) AS totalPontosPerdidos,
          CASE
              WHEN (100 - (p.pontosPerdidos_SemRota +
                           p.pontosPerdidos_AtivRuins +
                           p.pontosPerdidos_Pendentes)) < 0
              THEN 0
              ELSE 100 - (p.pontosPerdidos_SemRota +
                          p.pontosPerdidos_AtivRuins +
                          p.pontosPerdidos_Pendentes)
          END AS pontuacaoFinal,
          CASE
              WHEN CASE
                      WHEN (100 - (p.pontosPerdidos_SemRota +
                                   p.pontosPerdidos_AtivRuins +
                                   p.pontosPerdidos_Pendentes)) < 0
                      THEN 0
                      ELSE 100 - (p.pontosPerdidos_SemRota +
                                  p.pontosPerdidos_AtivRuins +
                                  p.pontosPerdidos_Pendentes)
                   END >= 90 THEN 'Excelente'
              WHEN CASE
                      WHEN (100 - (p.pontosPerdidos_SemRota +
                                   p.pontosPerdidos_AtivRuins +
                                   p.pontosPerdidos_Pendentes)) < 0
                      THEN 0
                      ELSE 100 - (p.pontosPerdidos_SemRota +
                                  p.pontosPerdidos_AtivRuins +
                                  p.pontosPerdidos_Pendentes)
                   END >= 75 THEN 'Bom'
              WHEN CASE
                      WHEN (100 - (p.pontosPerdidos_SemRota +
                                   p.pontosPerdidos_AtivRuins +
                                   p.pontosPerdidos_Pendentes)) < 0
                      THEN 0
                      ELSE 100 - (p.pontosPerdidos_SemRota +
                                  p.pontosPerdidos_AtivRuins +
                                  p.pontosPerdidos_Pendentes)
                   END >= 50 THEN 'Regular'
              ELSE 'Crítico'
          END AS classificacao
      FROM Pontuacao p
      ORDER BY pontuacaoFinal DESC, p.nmVendedor
      OPTION (MAXRECURSION 0);
    `;

    const result = await runQuery(sqlGamificacao, request => {
      request
        .input('dtInicio', sql.Date, inicio)
        .input('dtFim', sql.Date, fim)
        .input('idVendedor', sql.Int, idVendedorInt);
    });

    res.json({
      inicio,
      fim,
      vendedorId: idVendedorInt || null,
      gamificacao: result.recordset
    });
  } catch (e) {
    console.error('Erro GET /api/v1/gamificacao:', e);
    res.status(500).json({
      error: 'Erro ao calcular gamificação',
      detail: e.message
    });
  }
});

// GET /api/v1/gamificacao/detalhes
router.get('/gamificacao/detalhes', async (req, res) => {
  try {
    const { inicio, fim, vendedorId } = req.query;

    if (!inicio || !fim || !vendedorId) {
      return res.status(400).json({
        error: 'Parâmetros "inicio", "fim" e "vendedorId" são obrigatórios (YYYY-MM-DD e vendedorId numérico).'
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      return res.status(400).json({
        error: 'Parâmetros "inicio" e "fim" devem estar no formato YYYY-MM-DD.'
      });
    }

    const idVendedorInt = parseInt(vendedorId, 10);
    if (Number.isNaN(idVendedorInt) || idVendedorInt <= 0) {
      return res.status(400).json({
        error: 'Parâmetro "vendedorId" deve ser numérico e > 0.'
      });
    }

    const sqlDetalhes = `
      DECLARE @dtInicioParam DATE = @dtInicio;
      DECLARE @dtFimParam    DATE = @dtFim;
      DECLARE @idVendedorParam INT = @idVendedor;

      WITH Feriados AS (
          SELECT CAST('2026-01-01' AS date) AS dtFeriado
          UNION ALL SELECT CAST('2026-02-17' AS date)
          UNION ALL SELECT CAST('2026-04-03' AS date)
          UNION ALL SELECT CAST('2026-04-21' AS date)
          UNION ALL SELECT CAST('2026-05-01' AS date)
          UNION ALL SELECT CAST('2026-06-04' AS date)
          UNION ALL SELECT CAST('2026-09-07' AS date)
          UNION ALL SELECT CAST('2026-10-12' AS date)
          UNION ALL SELECT CAST('2026-11-02' AS date)
          UNION ALL SELECT CAST('2026-11-15' AS date)
          UNION ALL SELECT CAST('2026-12-25' AS date)
      ),
      Dias AS (
          SELECT @dtInicioParam AS dtDia
          UNION ALL
          SELECT DATEADD(DAY, 1, dtDia)
          FROM Dias
          WHERE DATEADD(DAY, 1, dtDia) <= @dtFimParam
      ),
      DiasUteis AS (
          SELECT d.dtDia
          FROM Dias d
          LEFT JOIN Feriados f ON f.dtFeriado = d.dtDia
          WHERE DATENAME(WEEKDAY, d.dtDia) NOT IN ('Saturday', 'Sunday')
            AND f.dtFeriado IS NULL
      ),
      DiasSemRotaDetalhe AS (
          SELECT
              du.dtDia,
              @idVendedorParam AS idVendedor,
              'Sem rota no dia útil' AS motivo,
              CAST(5 AS INT) AS pontosPerdidos
          FROM DiasUteis du
          LEFT JOIN dbo.fatAtividadesResumida a
              ON a.idVendedor = @idVendedorParam
             AND CAST(a.dtInicial AS date) = du.dtDia
          WHERE a.idAtividade IS NULL
      ),
      AtividadesRuinsDetalhe AS (
          SELECT
              CAST(s.dtInicial AS date) AS dtDia,
              s.idVendedor,
              s.idAtividade,
              s.nmAssunto,
              d.idDiagnostico,
              d.nmDiagnostico,
              d.nmImagem,
              CASE
                  WHEN LTRIM(RTRIM(ISNULL(d.nmDiagnostico, ''))) = ''
                   AND LTRIM(RTRIM(ISNULL(d.nmImagem, ''))) = ''
                  THEN 'Sem diagnóstico e sem imagem'
                  WHEN LTRIM(RTRIM(ISNULL(d.nmDiagnostico, ''))) = ''
                  THEN 'Sem diagnóstico'
                  WHEN LTRIM(RTRIM(ISNULL(d.nmImagem, ''))) = ''
                  THEN 'Sem imagem'
                  ELSE NULL
              END AS motivo,
              CAST(1 AS INT) AS pontosPerdidos
          FROM dbo.fatAtividadesApiA2WFreeSimples s
          LEFT JOIN dbo.fatAtividadesApiA2WFreeDiagnostico d
              ON d.idAtividade = s.idAtividade
          WHERE s.idTipoAtividade = 730
            AND s.idVendedor = @idVendedorParam
            AND s.dtInicial >= @dtInicioParam
            AND s.dtInicial < DATEADD(DAY, 1, @dtFimParam)
            AND (
                LTRIM(RTRIM(ISNULL(d.nmDiagnostico, ''))) = ''
                OR LTRIM(RTRIM(ISNULL(d.nmImagem, ''))) = ''
            )
      ),
      PendenciasDetalhe AS (
          SELECT
              CAST(a.dtInicial AS date) AS dtDia,
              a.idVendedor,
              a.idAtividade,
              a.nmCliente,
              a.tipoAtividade,
              'Atividade pendente' AS motivo,
              CAST(1 AS INT) AS pontosPerdidos
          FROM dbo.fatAtividadesResumida a
          WHERE a.idStatus = 1
            AND a.idVendedor = @idVendedorParam
            AND a.dtInicial >= @dtInicioParam
            AND a.dtInicial < DATEADD(DAY, 1, @dtFimParam)
      )
      SELECT
          'diasSemRota' AS tipoPerda,
          d.dtDia,
          d.idVendedor,
          NULL AS idAtividade,
          NULL AS nmAssunto,
          NULL AS idDiagnostico,
          NULL AS nmDiagnostico,
          NULL AS nmImagem,
          NULL AS nmCliente,
          NULL AS tipoAtividade,
          d.motivo,
          d.pontosPerdidos
      FROM DiasSemRotaDetalhe d

      UNION ALL

      SELECT
          'atividadesRuins' AS tipoPerda,
          ar.dtDia,
          ar.idVendedor,
          ar.idAtividade,
          ar.nmAssunto,
          ar.idDiagnostico,
          ar.nmDiagnostico,
          ar.nmImagem,
          NULL AS nmCliente,
          NULL AS tipoAtividade,
          ar.motivo,
          ar.pontosPerdidos
      FROM AtividadesRuinsDetalhe ar

      UNION ALL

      SELECT
          'pendencias' AS tipoPerda,
          p.dtDia,
          p.idVendedor,
          p.idAtividade,
          NULL AS nmAssunto,
          NULL AS idDiagnostico,
          NULL AS nmDiagnostico,
          NULL AS nmImagem,
          p.nmCliente,
          p.tipoAtividade,
          p.motivo,
          p.pontosPerdidos
      FROM PendenciasDetalhe p

      ORDER BY dtDia, tipoPerda, idAtividade
      OPTION (MAXRECURSION 0);
    `;

    const result = await runQuery(sqlDetalhes, request => {
      request
        .input('dtInicio', sql.Date, inicio)
        .input('dtFim', sql.Date, fim)
        .input('idVendedor', sql.Int, idVendedorInt);
    });

    const detalhes = result.recordset;

    res.json({
      inicio,
      fim,
      vendedorId: idVendedorInt,
      totalOcorrencias: detalhes.length,
      detalhes
    });
  } catch (e) {
    console.error('Erro GET /api/v1/gamificacao/detalhes:', e);
    res.status(500).json({
      error: 'Erro ao buscar detalhes da gamificação',
      detail: e.message
    });
  }
});

module.exports = router;