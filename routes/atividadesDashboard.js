// src/routes/atividadesDashboard.js
const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');

console.log('[BOOT] Carregando rota /api/v1/atividades-dashboard');


function parseEmpresa(empresaQuery) {
  const e = String(empresaQuery || 'linhagro').trim().toLowerCase();
  if (e === 'lithoplant') return 'lithoplant';
  if (e === 'todas') return 'todas';
  return 'linhagro';
}

function getFiltroEmpresaSql(empresa, alias = 'fv') {
  if (empresa === 'lithoplant') return `${alias}.EmpresaCodigo IN (80, 81)`;
  if (empresa === 'todas') return `(${alias}.EmpresaCodigo BETWEEN 30 AND 39 OR ${alias}.EmpresaCodigo IN (80, 81))`;
  return `${alias}.EmpresaCodigo BETWEEN 30 AND 39`;
}

function ms(t0) {
  return ((Date.now() - t0)).toFixed(0) + 'ms';
}


// GET /api/v1/atividades-dashboard
router.get('/atividades-dashboard', async (req, res) => {
  const tStart = Date.now();
  console.log('================================================');
  console.log('[DASH] >>> requisição recebida em', new Date().toISOString());
  console.log('[DASH] query:', JSON.stringify(req.query));

  try {
    const dtInicio = req.query.dtInicio || null;
    const dtFim = req.query.dtFim || null;
    const vendedor = req.query.vendedor ? String(req.query.vendedor).trim() : null;
    const tipoAtividade = req.query.tipoAtividade ? String(req.query.tipoAtividade).trim() : null;
    const idStatusRaw = req.query.idStatus ? parseInt(req.query.idStatus, 10) : null;
    const idStatus = (idStatusRaw !== null && !Number.isNaN(idStatusRaw)) ? idStatusRaw : null;

    const diasConversaoRaw = req.query.diasConversao ? parseInt(req.query.diasConversao, 10) : 20;
    const diasConversao = (Number.isFinite(diasConversaoRaw) && diasConversaoRaw > 0 && diasConversaoRaw <= 90)
      ? diasConversaoRaw
      : 20;

    const empresa = parseEmpresa(req.query.empresa);

    const pageRaw = req.query.page ? parseInt(req.query.page, 10) : 1;
    const pageSizeRaw = req.query.pageSize ? parseInt(req.query.pageSize, 10) : 100;
    const safePage = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const safePageSize = Math.min(Number.isNaN(pageSizeRaw) || pageSizeRaw < 1 ? 100 : pageSizeRaw, 500);
    const offset = (safePage - 1) * safePageSize;

    const filtroEmpresaVendas = getFiltroEmpresaSql(empresa, 'fv');

    console.log('[DASH] params:', { dtInicio, dtFim, vendedor, tipoAtividade, idStatus, diasConversao, empresa, page: safePage, pageSize: safePageSize });

    function bindFiltrosBase(request) {
      request.input('dtInicio', sql.DateTime2, dtInicio);
      request.input('dtFim', sql.DateTime2, dtFim);
      request.input('vendedor', sql.NVarChar(200), vendedor);
      request.input('tipoAtividade', sql.NVarChar(200), tipoAtividade);
      request.input('idStatus', sql.Int, idStatus);
    }

    /* =========================================================== */
    /* CTE base reutilizada                                         */
    /* =========================================================== */

    const cteAtividades = `
      WITH AtivBase AS (
        SELECT
          a.id,
          a.idAtividade,
          a.idTipoAtividade,
          a.nmTipoAtividade,
          a.idCliente,
          a.nmCliente,
          a.idVendedor,
          a.nmVendedor,
          a.nmAssunto,
          a.nmObservacao,
          a.dtLancamento,
          a.dtInicial,
          a.dtFinal,
          a.idStatus,
          a.statusAtivo,
          a.latitude,
          a.longitude,
          TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(pn.codigoIntegracao)), '')) AS CODPARC,
          TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(dv.codigoIntegracao)), '')) AS CODVEND,
          CASE
            WHEN UPPER(a.nmTipoAtividade) LIKE '%VISITA%'
              OR UPPER(a.nmTipoAtividade) LIKE '%PROSPEC%'
            THEN 1 ELSE 0
          END AS isVisita
        FROM dbo.fatAtividadesApiA2WFreeSimples a
        LEFT JOIN dbo.dimParceiroNegocio pn ON pn.id = a.idCliente
        LEFT JOIN dbo.dimVendedor dv ON dv.id = a.idVendedor
        WHERE 1 = 1
          AND (@dtInicio IS NULL OR a.dtInicial >= @dtInicio)
          AND (@dtFim IS NULL OR a.dtInicial < DATEADD(DAY, 1, @dtFim))
          AND (@vendedor IS NULL OR a.nmVendedor LIKE '%' + @vendedor + '%')
          AND (@tipoAtividade IS NULL OR a.nmTipoAtividade LIKE '%' + @tipoAtividade + '%')
          AND (@idStatus IS NULL OR a.idStatus = @idStatus)
      )
    `;

    /* =========================================================== */
    /* QUERY 1 — Cards principais                                   */
    /* =========================================================== */

    const sqlCards = `
      ${cteAtividades},
      TotalCarteira AS (
        SELECT COUNT(DISTINCT c.CODPARC) AS total
        FROM dbo.dimCarteiraSKW c
        WHERE (@vendedor IS NULL OR c.NOME_VENDEDOR LIKE '%' + @vendedor + '%')
      ),
      TotalVendas AS (
        SELECT
          COUNT(DISTINCT fv.NroUnico) AS qtde_pedidos,
          COUNT(DISTINCT fv.ParceiroCodigo) AS qtde_clientes_venda,
          ISNULL(SUM(fv.ValorVenda), 0) AS valor_total
        FROM dbo.fatVendas fv
        WHERE ${filtroEmpresaVendas}
          AND (@dtInicio IS NULL OR fv.DataVenda >= @dtInicio)
          AND (@dtFim IS NULL OR fv.DataVenda < DATEADD(DAY, 1, @dtFim))
      )
      SELECT
        (SELECT COUNT(*) FROM AtivBase) AS total_atividades,
        (SELECT total FROM TotalCarteira) AS total_carteira,
        (SELECT COUNT(DISTINCT idCliente) FROM AtivBase WHERE idCliente IS NOT NULL) AS clientes_atendidos,
        (SELECT COUNT(DISTINCT idCliente) FROM AtivBase WHERE isVisita = 1) AS clientes_visita,
        (SELECT COUNT(DISTINCT CODPARC) FROM AtivBase WHERE isVisita = 1 AND CODPARC IS NOT NULL AND CODVEND IS NOT NULL) AS visitados_codparc,
        (SELECT qtde_pedidos FROM TotalVendas) AS pedidos_emitidos,
        (SELECT qtde_clientes_venda FROM TotalVendas) AS clientes_venda,
        (SELECT valor_total FROM TotalVendas) AS valor_vendas;
    `;

    /* =========================================================== */
    /* QUERY 2 — Conversão por vendedor                             */
    /* Agora retorna métricas anti-fraude:                          */
    /*  - clientes_carteira (tamanho da carteira)                   */
    /*  - cobertura_carteira (visitados / carteira)                 */
    /*  - pedidos_por_convertido (sinal de recompra)                */
    /*  - ticket_por_visita (eficiência por contato)                */
    /* =========================================================== */

    const sqlConversaoRanking = `
      ${cteAtividades},
      VendasJanela AS (
        SELECT
          fv.ParceiroCodigo AS CODPARC,
          fv.VendedorCodigo AS CODVEND,
          fv.NroUnico,
          MIN(fv.DataVenda) AS DataVenda,
          ISNULL(SUM(fv.ValorVenda), 0) AS ValorVenda
        FROM dbo.fatVendas fv
        WHERE ${filtroEmpresaVendas}
          AND (@dtInicio IS NULL OR fv.DataVenda >= @dtInicio)
          AND (@dtFim IS NULL OR fv.DataVenda < DATEADD(DAY, @diasConversao + 1, @dtFim))
        GROUP BY fv.ParceiroCodigo, fv.VendedorCodigo, fv.NroUnico
      ),
      VisitasComVenda AS (
        SELECT
          ap.id AS idAtiv,
          ap.nmVendedor,
          ap.CODPARC,
          ap.CODVEND,
          v.NroUnico,
          v.ValorVenda,
          DATEDIFF(DAY, ap.dtInicial, v.DataVenda) AS dias_ate_venda,
          ROW_NUMBER() OVER (
            PARTITION BY v.CODPARC, v.CODVEND, v.NroUnico
            ORDER BY DATEDIFF(DAY, ap.dtInicial, v.DataVenda) ASC, ap.dtInicial DESC
          ) AS rn
        FROM AtivBase ap
        INNER JOIN VendasJanela v
          ON v.CODPARC = ap.CODPARC
         AND v.CODVEND = ap.CODVEND
         AND v.DataVenda >= ap.dtInicial
         AND v.DataVenda <= DATEADD(DAY, @diasConversao, ap.dtInicial)
        WHERE ap.isVisita = 1
          AND ap.CODPARC IS NOT NULL
          AND ap.CODVEND IS NOT NULL
      ),
      VisitasComVendaUnica AS (
        SELECT * FROM VisitasComVenda WHERE rn = 1
      ),
      CarteiraVendedor AS (
        SELECT
          c.NOME_VENDEDOR AS vendedor,
          COUNT(DISTINCT c.CODPARC) AS clientes_carteira
        FROM dbo.dimCarteiraSKW c
        WHERE c.NOME_VENDEDOR IS NOT NULL
        GROUP BY c.NOME_VENDEDOR
      ),
      RankingPorVendedor AS (
        SELECT
          ap.nmVendedor AS vendedor,
          COUNT(DISTINCT ap.CODPARC) AS visitados,
          COUNT(DISTINCT vcv.CODPARC) AS convertidos,
          COUNT(DISTINCT vcv.NroUnico) AS pedidos,
          ISNULL(SUM(vcv.ValorVenda), 0) AS valor_convertido,
          AVG(CAST(vcv.dias_ate_venda AS FLOAT)) AS dias_medio,
          COUNT(*) AS total_visitas_brutas
        FROM AtivBase ap
        LEFT JOIN VisitasComVendaUnica vcv ON vcv.idAtiv = ap.id
        WHERE ap.isVisita = 1
          AND ap.CODPARC IS NOT NULL
          AND ap.CODVEND IS NOT NULL
        GROUP BY ap.nmVendedor
      )
      SELECT
        r.vendedor,
        r.visitados,
        r.convertidos,
        CASE WHEN r.visitados > 0 THEN CAST(r.convertidos AS FLOAT) / r.visitados ELSE 0 END AS taxa,
        r.pedidos,
        r.valor_convertido,
        CASE WHEN r.pedidos > 0 THEN r.valor_convertido / r.pedidos ELSE 0 END AS ticket_medio,
        r.dias_medio,
        r.total_visitas_brutas,
        ISNULL(c.clientes_carteira, 0) AS clientes_carteira,
        CASE WHEN ISNULL(c.clientes_carteira, 0) > 0
             THEN CAST(r.visitados AS FLOAT) / c.clientes_carteira
             ELSE 0 END AS cobertura_carteira,
        CASE WHEN r.convertidos > 0
             THEN CAST(r.pedidos AS FLOAT) / r.convertidos
             ELSE 0 END AS pedidos_por_convertido,
        CASE WHEN r.visitados > 0
             THEN r.valor_convertido / r.visitados
             ELSE 0 END AS ticket_por_visita
      FROM RankingPorVendedor r
      LEFT JOIN CarteiraVendedor c ON UPPER(c.vendedor) = UPPER(r.vendedor)
      ORDER BY taxa DESC;
    `;

    /* =========================================================== */
    /* QUERY 3 — Evolução mensal                                    */
    /* =========================================================== */

    const sqlEvolucao = `
      SELECT
        FORMAT(a.dtInicial, 'yyyy-MM') AS mes,
        COUNT(*) AS qtde
      FROM dbo.fatAtividadesApiA2WFreeSimples a
      WHERE a.dtInicial >= DATEADD(MONTH, -11, ISNULL(@dtFim, GETDATE()))
        AND a.dtInicial < DATEADD(DAY, 1, ISNULL(@dtFim, GETDATE()))
        AND (@vendedor IS NULL OR a.nmVendedor LIKE '%' + @vendedor + '%')
        AND (@tipoAtividade IS NULL OR a.nmTipoAtividade LIKE '%' + @tipoAtividade + '%')
        AND (@idStatus IS NULL OR a.idStatus = @idStatus)
      GROUP BY FORMAT(a.dtInicial, 'yyyy-MM')
      ORDER BY mes;
    `;

    /* =========================================================== */
    /* QUERY 4 — Ranking atividades                                 */
    /* =========================================================== */

    const sqlRankingAtividades = `
      ${cteAtividades}
      SELECT TOP 100
        nmVendedor AS vendedor,
        COUNT(*) AS total
      FROM AtivBase
      GROUP BY nmVendedor
      ORDER BY COUNT(*) DESC;
    `;

    /* =========================================================== */
    /* QUERY 5 — Atividades paginadas                               */
    /* =========================================================== */

    const sqlAtividadesPaginadas = `
      ${cteAtividades}
      SELECT
        id, idAtividade, dtLancamento, dtInicial, dtFinal, idStatus,
        nmTipoAtividade AS tipo, nmCliente AS cliente,
        nmVendedor AS vendedor, nmAssunto AS assunto,
        nmObservacao AS observacao, latitude, longitude,
        CODPARC, CODVEND
      FROM AtivBase
      ORDER BY dtLancamento DESC, id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
    `;

    /* =========================================================== */
    /* EXECUÇÃO                                                     */
    /* =========================================================== */

    async function exec(label, sqlText, extraBinds) {
      const t0 = Date.now();
      console.log(`[DASH][${label}] iniciando...`);
      try {
        const result = await runQuery(
          sqlText,
          request => {
            bindFiltrosBase(request);
            if (extraBinds) extraBinds(request);
          },
          { requestTimeout: 60000 }
        );
        const linhas = result?.recordsets
          ? result.recordsets.map(rs => rs.length).join(',')
          : (result?.recordset?.length ?? 'n/a');
        console.log(`[DASH][${label}] OK em ${ms(t0)} | linhas=[${linhas}]`);
        return result;
      } catch (e) {
        console.error(`[DASH][${label}] FALHOU em ${ms(t0)} | erro=${e.message}`);
        throw e;
      }
    }

    const [resCards, resConvRanking, resEvolucao, resRanking, resAtividades] = await Promise.all([
      exec('cards', sqlCards),
      exec('conversao_ranking', sqlConversaoRanking, r => r.input('diasConversao', sql.Int, diasConversao)),
      exec('evolucao', sqlEvolucao),
      exec('ranking_ativ', sqlRankingAtividades),
      exec('atividades_pag', sqlAtividadesPaginadas, r => {
        r.input('offset', sql.Int, offset);
        r.input('pageSize', sql.Int, safePageSize);
      })
    ]);

    /* =========================================================== */
    /* MONTAGEM DA RESPOSTA                                         */
    /* =========================================================== */

    const cardsRow = resCards?.recordset?.[0] || {};
    const conversaoRanking = resConvRanking?.recordset || [];
    const evolucao = resEvolucao?.recordset || [];
    const rankingAtividades = resRanking?.recordset || [];
    const atividades = resAtividades?.recordset || [];

    let convertidos = 0;
    let pedidosConvertidos = 0;
    let valorConvertido = 0;
    let somaDiasPonderado = 0;
    let pesoDias = 0;

    for (const r of conversaoRanking) {
      const conv = Number(r.convertidos || 0);
      const ped = Number(r.pedidos || 0);
      const valor = Number(r.valor_convertido || 0);
      const dias = (r.dias_medio !== null && r.dias_medio !== undefined)
        ? Number(r.dias_medio)
        : null;

      convertidos += conv;
      pedidosConvertidos += ped;
      valorConvertido += valor;

      if (dias !== null && ped > 0) {
        somaDiasPonderado += dias * ped;
        pesoDias += ped;
      }
    }

    const diasMedioConversao = pesoDias > 0 ? somaDiasPonderado / pesoDias : null;

    const totalAtividades = Number(cardsRow.total_atividades || 0);
    const totalCarteira = Number(cardsRow.total_carteira || 0);
    const clientesAtendidos = Number(cardsRow.clientes_atendidos || 0);
    const clientesVisita = Number(cardsRow.clientes_visita || 0);
    const visitadosCodparc = Number(cardsRow.visitados_codparc || 0);
    const pedidosEmitidos = Number(cardsRow.pedidos_emitidos || 0);
    const clientesVendaPeriodo = Number(cardsRow.clientes_venda || 0);
    const valorVendasPeriodo = Number(cardsRow.valor_vendas || 0);

    const taxaConversao = visitadosCodparc > 0 ? convertidos / visitadosCodparc : 0;
    const ticketMedioConvertido = pedidosConvertidos > 0 ? valorConvertido / pedidosConvertidos : 0;
    const percAtendidos = totalCarteira > 0 ? clientesAtendidos / totalCarteira : 0;
    const percVisita = totalCarteira > 0 ? clientesVisita / totalCarteira : 0;

    const totalPaginas = Math.max(1, Math.ceil(totalAtividades / safePageSize));

    const payload = {
      filtros_aplicados: {
        dtInicio, dtFim, vendedor, tipoAtividade, idStatus, diasConversao, empresa
      },

      cards: {
        total_atividades: totalAtividades,
        total_carteira: totalCarteira,
        clientes_atendidos: { qtde: clientesAtendidos, percentual: percAtendidos },
        clientes_visita: { qtde: clientesVisita, percentual: percVisita },
        taxa_conversao: taxaConversao,
        pedidos_emitidos: pedidosEmitidos,
        clientes_venda_periodo: clientesVendaPeriodo,
        valor_vendas_periodo: valorVendasPeriodo
      },

      conversao: {
        visitados: visitadosCodparc,
        convertidos,
        pedidos_convertidos: pedidosConvertidos,
        valor_convertido: valorConvertido,
        ticket_medio: ticketMedioConvertido,
        dias_medio_ate_venda: diasMedioConversao,
        taxa_geral: taxaConversao,
        ranking: conversaoRanking.map(r => ({
          vendedor: r.vendedor,
          visitados: Number(r.visitados || 0),
          convertidos: Number(r.convertidos || 0),
          taxa: Number(r.taxa || 0),
          pedidos: Number(r.pedidos || 0),
          valor_convertido: Number(r.valor_convertido || 0),
          ticket_medio: Number(r.ticket_medio || 0),
          dias_medio: (r.dias_medio !== null && r.dias_medio !== undefined) ? Number(r.dias_medio) : null,
          total_visitas_brutas: Number(r.total_visitas_brutas || 0),
          clientes_carteira: Number(r.clientes_carteira || 0),
          cobertura_carteira: Number(r.cobertura_carteira || 0),
          pedidos_por_convertido: Number(r.pedidos_por_convertido || 0),
          ticket_por_visita: Number(r.ticket_por_visita || 0)
        }))
      },

      evolucao_mensal: evolucao.map(e => ({
        mes: e.mes,
        qtde: Number(e.qtde || 0)
      })),

      ranking_atividades: rankingAtividades.map(r => ({
        vendedor: r.vendedor,
        total: Number(r.total || 0)
      })),

      atividades: atividades.map(a => ({
        id: a.id,
        idAtividade: a.idAtividade,
        dtLancamento: a.dtLancamento,
        dtInicial: a.dtInicial,
        dtFinal: a.dtFinal,
        idStatus: a.idStatus,
        tipo: a.tipo,
        cliente: a.cliente,
        vendedor: a.vendedor,
        assunto: a.assunto,
        observacao: a.observacao,
        latitude: a.latitude,
        longitude: a.longitude,
        codparc: a.CODPARC,
        codvend: a.CODVEND,
        tem_gps: a.latitude !== null && a.longitude !== null
      })),

      pagination: {
        page: safePage,
        pageSize: safePageSize,
        totalCount: totalAtividades,
        totalPages: totalPaginas,
        hasNextPage: safePage < totalPaginas,
        hasPrevPage: safePage > 1
      },

      meta: {
        tempo_total_ms: Date.now() - tStart
      }
    };

    console.log(`[DASH] <<< OK em ${ms(tStart)} | atividades=${totalAtividades} | conversao=${convertidos}/${visitadosCodparc}`);
    console.log('================================================');

    res.json(payload);
  } catch (e) {
    console.error('================================================');
    console.error(`[DASH] !!! ERRO em ${ms(tStart)}`);
    console.error('[DASH] mensagem:', e.message);
    console.error('[DASH] code:', e.code || 'n/a');
    console.error('[DASH] number:', e.number || 'n/a');
    console.error('[DASH] lineNumber:', e.lineNumber || 'n/a');
    console.error('================================================');

    const status = e.code === 'ETIMEOUT' || /timeout/i.test(e.message) ? 504 : 500;
    res.status(status).json({
      error: 'Erro ao calcular dashboard de atividades',
      code: e.code || null,
      number: e.number || null,
      lineNumber: e.lineNumber || null,
      detail: e.message,
      tempo_ms: Date.now() - tStart
    });
  }
});


module.exports = router;