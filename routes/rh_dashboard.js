// routes/rh_dashboard.js
// Rota de métricas agregadas do RH (Treinamentos)
// Acopla ao mesmo padrão de rh_treinamentos.js (usa helper de db)

const express = require("express");
const router = express.Router();

// Ajuste o caminho conforme onde está o seu helper de conexão (igual rh_treinamentos.js)
const { sql, getPool } = require("../db");

async function runQuery(queryText, bindFn) {
  const pool = await getPool();
  const request = pool.request();
  if (bindFn) bindFn(request);
  const result = await request.query(queryText);
  return result;
}

/*
  GET /api/v1/rh/dashboard
  Query params (todos opcionais):
    dataInicio (YYYY-MM-DD)  -> aplica em DataInicioPeriodo do cabeçalho
    dataFim    (YYYY-MM-DD)  -> aplica em DataFimPeriodo do cabeçalho
    setor      (string)      -> filtro LIKE
*/
router.get("/rh/dashboard", async (req, res) => {
  try {
    const { dataInicio, dataFim, setor } = req.query;

    // ============ WHERE dinâmico reutilizável ============
    const whereParts = ["1 = 1"];
    const inputs = [];

    if (dataInicio) {
      whereParts.push("(cab.DataInicioPeriodo IS NULL OR cab.DataInicioPeriodo >= @DataInicio)");
      inputs.push({ name: "DataInicio", type: sql.Date, value: dataInicio });
    }
    if (dataFim) {
      whereParts.push("(cab.DataFimPeriodo IS NULL OR cab.DataFimPeriodo <= @DataFim)");
      inputs.push({ name: "DataFim", type: sql.Date, value: dataFim });
    }
    if (setor) {
      whereParts.push("cab.Setor LIKE @Setor");
      inputs.push({ name: "Setor", type: sql.VarChar(100), value: `%${setor}%` });
    }

    const whereCab = whereParts.join(" AND ");
    const bind = (request) => {
      inputs.forEach((p) => request.input(p.name, p.type, p.value));
    };

    // ============ 1) KPIs gerais ============
    const sqlKpis = `
      WITH CabFiltrado AS (
        SELECT cab.Id, cab.NomeProfissional, cab.Setor, cab.Status
        FROM RHTreinamentoCabecalho cab
        WHERE ${whereCab}
      ),
      DetFiltrado AS (
        SELECT det.Id, det.IdCabecalho, det.RecebiTreinamento, det.TenhoDominio
        FROM RHTreinamentoDetalhe det
        INNER JOIN CabFiltrado c ON c.Id = det.IdCabecalho
      )
      SELECT
        (SELECT COUNT(*) FROM CabFiltrado) AS totalTreinamentos,
        (SELECT COUNT(DISTINCT NomeProfissional) FROM CabFiltrado) AS totalProfissionais,
        (SELECT COUNT(DISTINCT Setor) FROM CabFiltrado) AS totalSetores,
        (SELECT COUNT(*) FROM DetFiltrado) AS totalAtividades,
        (SELECT COUNT(*) FROM DetFiltrado WHERE TenhoDominio = 'S') AS atividadesComDominio,
        (SELECT COUNT(*) FROM DetFiltrado WHERE TenhoDominio = 'N') AS atividadesSemDominio,
        (SELECT COUNT(*) FROM DetFiltrado WHERE RecebiTreinamento = 'S') AS atividadesComTreinamento,
        (SELECT COUNT(*) FROM DetFiltrado WHERE RecebiTreinamento = 'N') AS atividadesSemTreinamento,
        (SELECT COUNT(*) FROM CabFiltrado WHERE Status = 1) AS statusPendente,
        (SELECT COUNT(*) FROM CabFiltrado WHERE Status = 2) AS statusEmAndamento,
        (SELECT COUNT(*) FROM CabFiltrado WHERE Status = 3) AS statusConcluido,
        (SELECT COUNT(*) FROM CabFiltrado WHERE Status = 4) AS statusCancelado
    `;
    const kpisResult = await runQuery(sqlKpis, bind);
    const kpis = kpisResult.recordset[0] || {};

    // ============ 2) Treinamentos por mês (últimos 12 meses úteis) ============
    const sqlPorMes = `
      SELECT
        CONVERT(VARCHAR(7), COALESCE(cab.DataInicioPeriodo, cab.DataRegistro), 120) AS mes,
        COUNT(*) AS qtde
      FROM RHTreinamentoCabecalho cab
      WHERE ${whereCab}
        AND COALESCE(cab.DataInicioPeriodo, cab.DataRegistro) IS NOT NULL
      GROUP BY CONVERT(VARCHAR(7), COALESCE(cab.DataInicioPeriodo, cab.DataRegistro), 120)
      ORDER BY mes ASC
    `;
    const porMesResult = await runQuery(sqlPorMes, bind);
    const treinamentosPorMes = porMesResult.recordset || [];

    // ============ 3) Top 10 setores ============
    const sqlTopSetores = `
      SELECT TOP 10
        cab.Setor AS setor,
        COUNT(*) AS qtde
      FROM RHTreinamentoCabecalho cab
      WHERE ${whereCab}
      GROUP BY cab.Setor
      ORDER BY qtde DESC
    `;
    const topSetoresResult = await runQuery(sqlTopSetores, bind);
    const topSetores = topSetoresResult.recordset || [];

    // ============ 4) Top 10 profissionais (por quantidade de atividades) ============
    const sqlTopProfissionais = `
      SELECT TOP 10
        cab.NomeProfissional AS profissional,
        cab.Setor AS setor,
        COUNT(det.Id) AS qtdeAtividades,
        SUM(CASE WHEN det.TenhoDominio = 'S' THEN 1 ELSE 0 END) AS comDominio,
        SUM(CASE WHEN det.TenhoDominio = 'N' THEN 1 ELSE 0 END) AS semDominio
      FROM RHTreinamentoCabecalho cab
      INNER JOIN RHTreinamentoDetalhe det ON det.IdCabecalho = cab.Id
      WHERE ${whereCab}
      GROUP BY cab.NomeProfissional, cab.Setor
      ORDER BY qtdeAtividades DESC
    `;
    const topProfResult = await runQuery(sqlTopProfissionais, bind);
    const topProfissionais = topProfResult.recordset || [];

    // ============ 5) Atividades sem domínio (lista para revisão, max 50) ============
    const sqlSemDominio = `
      SELECT TOP 50
        cab.Id AS idCabecalho,
        cab.NomeProfissional AS profissional,
        cab.Setor AS setor,
        det.Id AS idAtividade,
        det.DataAtividade AS dataAtividade,
        det.Atividade AS atividade,
        det.RecebiTreinamento AS recebiTreinamento,
        det.Observacoes AS observacoes
      FROM RHTreinamentoCabecalho cab
      INNER JOIN RHTreinamentoDetalhe det ON det.IdCabecalho = cab.Id
      WHERE ${whereCab}
        AND det.TenhoDominio = 'N'
      ORDER BY det.DataAtividade DESC, det.Id DESC
    `;
    const semDominioResult = await runQuery(sqlSemDominio, bind);
    const atividadesSemDominio = semDominioResult.recordset || [];

    // ============ 6) Cobertura por setor (treinamento sim/não + domínio sim/não) ============
    const sqlCoberturaSetor = `
      SELECT
        cab.Setor AS setor,
        COUNT(det.Id) AS totalAtividades,
        SUM(CASE WHEN det.RecebiTreinamento = 'S' THEN 1 ELSE 0 END) AS comTreinamento,
        SUM(CASE WHEN det.TenhoDominio = 'S' THEN 1 ELSE 0 END) AS comDominio
      FROM RHTreinamentoCabecalho cab
      INNER JOIN RHTreinamentoDetalhe det ON det.IdCabecalho = cab.Id
      WHERE ${whereCab}
      GROUP BY cab.Setor
      ORDER BY totalAtividades DESC
    `;
    const coberturaResult = await runQuery(sqlCoberturaSetor, bind);
    const coberturaPorSetor = coberturaResult.recordset || [];

    // ============ RESPOSTA ============
    res.json({
      filtros: {
        dataInicio: dataInicio || null,
        dataFim: dataFim || null,
        setor: setor || null,
      },
      kpis,
      treinamentosPorMes,
      topSetores,
      topProfissionais,
      atividadesSemDominio,
      coberturaPorSetor,
    });
  } catch (e) {
    console.error("[API RH][GET /rh/dashboard]", e);
    res.status(500).json({
      error: "Erro ao gerar dashboard de RH",
      detail: e.message,
    });
  }
});

module.exports = router;