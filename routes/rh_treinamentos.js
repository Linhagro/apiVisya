// routes/rh_treinamentos.js

const express = require("express");
const router = express.Router();

// Ajuste esse caminho para o helper de conexão que você JÁ usa nas outras rotas
const { sql, getPool } = require("../db"); // ex.: "../db" ou "../db/sqlServer"

async function runQuery(queryText, bindFn) {
  const pool = await getPool();
  const request = pool.request();
  if (bindFn) bindFn(request);
  const result = await request.query(queryText);
  return result;
}

/*
Status: 1=Pendente, 2=Em andamento, 3=Concluído, 4=Cancelado
*/

/* ================== LISTAR CABEÇALHOS ==================
   GET /api/v1/rh/treinamentos?nome=&setor=&status=
*/
router.get("/rh/treinamentos", async (req, res) => {
  try {
    const { nome, setor, status } = req.query;

    let sqlText = `
      SELECT
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        Status,
        DataRegistro
      FROM RHTreinamentoCabecalho
      WHERE 1 = 1
    `;

    const params = [];

    if (nome) {
      sqlText += " AND NomeProfissional LIKE @NomeProfissional";
      params.push({
        name: "NomeProfissional",
        type: sql.VarChar(200),
        value: `%${nome}%`,
      });
    }

    if (setor) {
      sqlText += " AND Setor LIKE @Setor";
      params.push({
        name: "Setor",
        type: sql.VarChar(100),
        value: `%${setor}%`,
      });
    }

    if (status) {
      sqlText += " AND Status = @Status";
      params.push({
        name: "Status",
        type: sql.TinyInt,
        value: parseInt(status, 10),
      });
    }

    sqlText += `
      ORDER BY
        NomeProfissional,
        Setor,
        ISNULL(DataInicioPeriodo,'19000101'),
        ISNULL(DataFimPeriodo,'19000101'),
        Id
    `;

    const result = await runQuery(sqlText, (request) => {
      params.forEach((p) => request.input(p.name, p.type, p.value));
    });

    res.json({
      total: result.recordset.length,
      cabecalhos: result.recordset,
    });
  } catch (e) {
    console.error("[API RH][GET /rh/treinamentos]", e);
    res.status(500).json({
      error: "Erro ao listar treinamentos",
      detail: e.message,
    });
  }
});

/* ================== GET CABEÇALHO + DETALHES ==================
   GET /api/v1/rh/treinamentos/:id
*/
router.get("/rh/treinamentos/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const sqlCab = `
      SELECT
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        Status,
        DataRegistro
      FROM RHTreinamentoCabecalho
      WHERE Id = @Id;
    `;

    const cabResult = await runQuery(sqlCab, (request) => {
      request.input("Id", sql.Int, id);
    });

    if (!cabResult.recordset.length) {
      return res.status(404).json({ error: "Treinamento não encontrado." });
    }

    const cab = cabResult.recordset[0];

    const sqlDet = `
      SELECT
        Id,
        IdCabecalho,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      FROM RHTreinamentoDetalhe
      WHERE IdCabecalho = @IdCabecalho
      ORDER BY DataAtividade, Id;
    `;

    const detResult = await runQuery(sqlDet, (request) => {
      request.input("IdCabecalho", sql.Int, id);
    });

    res.json({
      cabecalho: cab,
      atividades: detResult.recordset,
    });
  } catch (e) {
    console.error("[API RH][GET /rh/treinamentos/:id]", e);
    res.status(500).json({
      error: "Erro ao buscar treinamento",
      detail: e.message,
    });
  }
});

/* ================== CRIAR (CAB+DETALHES) ==================
   POST /api/v1/rh/treinamentos
*/
router.post("/rh/treinamentos", async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  try {
    const {
      nomeProfissional,
      setor,
      responsavelSetor,
      dataInicioPeriodo,
      dataFimPeriodo,
      status,
      atividades,
    } = req.body;

    if (!nomeProfissional || !setor) {
      return res
        .status(400)
        .json({ error: "nomeProfissional e setor são obrigatórios." });
    }

    if (!Array.isArray(atividades) || !atividades.length) {
      return res
        .status(400)
        .json({ error: "Informe ao menos uma atividade." });
    }

    await transaction.begin();
    const requestCab = new sql.Request(transaction);

    const sqlInsertCab = `
      INSERT INTO RHTreinamentoCabecalho (
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        Status,
        DataRegistro
      )
      VALUES (
        @NomeProfissional,
        @Setor,
        @ResponsavelSetor,
        @DataInicioPeriodo,
        @DataFimPeriodo,
        @Status,
        GETDATE()
      );
      SELECT SCOPE_IDENTITY() AS IdCabecalho;
    `;

    requestCab.input("NomeProfissional", sql.VarChar(200), nomeProfissional);
    requestCab.input("Setor", sql.VarChar(100), setor);
    requestCab.input(
      "ResponsavelSetor",
      sql.VarChar(200),
      responsavelSetor || null
    );
    requestCab.input("DataInicioPeriodo", sql.Date, dataInicioPeriodo || null);
    requestCab.input("DataFimPeriodo", sql.Date, dataFimPeriodo || null);
    requestCab.input(
      "Status",
      sql.TinyInt,
      status ? parseInt(status, 10) : 1
    );

    const cabRes = await requestCab.query(sqlInsertCab);
    const idCabecalho = cabRes.recordset[0].IdCabecalho;

    const sqlInsertDet = `
      INSERT INTO RHTreinamentoDetalhe (
        IdCabecalho,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      )
      VALUES (
        @IdCabecalho,
        @DataAtividade,
        @Atividade,
        @RecebiTreinamento,
        @TenhoDominio,
        @Observacoes,
        GETDATE()
      );
    `;

    for (const a of atividades) {
      const reqDet = new sql.Request(transaction);
      reqDet.input("IdCabecalho", sql.Int, idCabecalho);
      reqDet.input("DataAtividade", sql.Date, a.dataAtividade);
      reqDet.input("Atividade", sql.VarChar(sql.MAX), a.atividade);
      reqDet.input(
        "RecebiTreinamento",
        sql.Char(1),
        a.recebiTreinamento === "S" ? "S" : "N"
      );
      reqDet.input(
        "TenhoDominio",
        sql.Char(1),
        a.tenhoDominio === "S" ? "S" : "N"
      );
      reqDet.input(
        "Observacoes",
        sql.VarChar(sql.MAX),
        a.observacoes || null
      );
      await reqDet.query(sqlInsertDet);
    }

    await transaction.commit();

    res.status(201).json({
      message: "Treinamento criado com sucesso.",
      idCabecalho,
    });
  } catch (e) {
    console.error("[API RH][POST /rh/treinamentos]", e);
    try {
      await transaction.rollback();
    } catch {}
    res.status(500).json({
      error: "Erro ao criar treinamento",
      detail: e.message,
    });
  }
});

/* ================== ATUALIZAR CABEÇALHO + DETALHES ==================
   PUT /api/v1/rh/treinamentos/:id
*/
router.put("/rh/treinamentos/:id", async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  try {
    const idCab = parseInt(req.params.id, 10);
    if (!idCab || Number.isNaN(idCab)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const {
      nomeProfissional,
      setor,
      responsavelSetor,
      dataInicioPeriodo,
      dataFimPeriodo,
      status,
      atividades,
    } = req.body;

    if (!nomeProfissional || !setor) {
      return res
        .status(400)
        .json({ error: "nomeProfissional e setor são obrigatórios." });
    }

    if (!Array.isArray(atividades) || !atividades.length) {
      return res
        .status(400)
        .json({ error: "Informe ao menos uma atividade." });
    }

    await transaction.begin();

    // Atualiza cabeçalho
    const reqCab = new sql.Request(transaction);
    const sqlUpdateCab = `
      UPDATE RHTreinamentoCabecalho
      SET
        NomeProfissional  = @NomeProfissional,
        Setor             = @Setor,
        ResponsavelSetor  = @ResponsavelSetor,
        DataInicioPeriodo = @DataInicioPeriodo,
        DataFimPeriodo    = @DataFimPeriodo,
        Status            = @Status
      WHERE Id = @IdCabecalho;
    `;

    reqCab.input("IdCabecalho", sql.Int, idCab);
    reqCab.input("NomeProfissional", sql.VarChar(200), nomeProfissional);
    reqCab.input("Setor", sql.VarChar(100), setor);
    reqCab.input(
      "ResponsavelSetor",
      sql.VarChar(200),
      responsavelSetor || null
    );
    reqCab.input("DataInicioPeriodo", sql.Date, dataInicioPeriodo || null);
    reqCab.input("DataFimPeriodo", sql.Date, dataFimPeriodo || null);
    reqCab.input(
      "Status",
      sql.TinyInt,
      status ? parseInt(status, 10) : 1
    );
    await reqCab.query(sqlUpdateCab);

    // Cria, altera e exclui detalhes
    const sqlInsertDet = `
      INSERT INTO RHTreinamentoDetalhe (
        IdCabecalho,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      )
      VALUES (
        @IdCabecalho,
        @DataAtividade,
        @Atividade,
        @RecebiTreinamento,
        @TenhoDominio,
        @Observacoes,
        GETDATE()
      );
    `;

    const sqlUpdateDet = `
      UPDATE RHTreinamentoDetalhe
      SET
        DataAtividade     = @DataAtividade,
        Atividade         = @Atividade,
        RecebiTreinamento = @RecebiTreinamento,
        TenhoDominio      = @TenhoDominio,
        Observacoes       = @Observacoes
      WHERE Id = @IdDetalhe AND IdCabecalho = @IdCabecalho;
    `;

    const sqlDeleteDet = `
      DELETE FROM RHTreinamentoDetalhe
      WHERE Id = @IdDetalhe AND IdCabecalho = @IdCabecalho;
    `;

    for (const a of atividades) {
      const acao = a._acao || "manter";

      if (acao === "excluir" && a.id) {
        const reqDel = new sql.Request(transaction);
        reqDel.input("IdDetalhe", sql.Int, a.id);
        reqDel.input("IdCabecalho", sql.Int, idCab);
        await reqDel.query(sqlDeleteDet);
        continue;
      }

      const dataAtividade = a.dataAtividade;
      const atividade = a.atividade;
      const recebi = a.recebiTreinamento === "S" ? "S" : "N";
      const dominio = a.tenhoDominio === "S" ? "S" : "N";
      const obs = a.observacoes || null;

      if (!dataAtividade || !atividade) continue;

      if (acao === "novo" || (!a.id && acao !== "excluir")) {
        const reqIns = new sql.Request(transaction);
        reqIns.input("IdCabecalho", sql.Int, idCab);
        reqIns.input("DataAtividade", sql.Date, dataAtividade);
        reqIns.input("Atividade", sql.VarChar(sql.MAX), atividade);
        reqIns.input("RecebiTreinamento", sql.Char(1), recebi);
        reqIns.input("TenhoDominio", sql.Char(1), dominio);
        reqIns.input("Observacoes", sql.VarChar(sql.MAX), obs);
        await reqIns.query(sqlInsertDet);
      } else if (a.id) {
        const reqUpd = new sql.Request(transaction);
        reqUpd.input("IdCabecalho", sql.Int, idCab);
        reqUpd.input("IdDetalhe", sql.Int, a.id);
        reqUpd.input("DataAtividade", sql.Date, dataAtividade);
        reqUpd.input("Atividade", sql.VarChar(sql.MAX), atividade);
        reqUpd.input("RecebiTreinamento", sql.Char(1), recebi);
        reqUpd.input("TenhoDominio", sql.Char(1), dominio);
        reqUpd.input("Observacoes", sql.VarChar(sql.MAX), obs);
        await reqUpd.query(sqlUpdateDet);
      }
    }

    await transaction.commit();

    res.json({ message: "Treinamento atualizado com sucesso." });
  } catch (e) {
    console.error("[API RH][PUT /rh/treinamentos/:id]", e);
    try {
      await transaction.rollback();
    } catch {}
    res.status(500).json({
      error: "Erro ao atualizar treinamento",
      detail: e.message,
    });
  }
});

/* ================== ATUALIZAR STATUS ==================
   PUT /api/v1/rh/treinamentos/:id/status
*/
router.put("/rh/treinamentos/:id/status", async (req, res) => {
  try {
    const idCab = parseInt(req.params.id, 10);
    if (!idCab || Number.isNaN(idCab)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const { status } = req.body;
    const st = parseInt(status, 10);
    if (![1, 2, 3, 4].includes(st)) {
      return res.status(400).json({ error: "Status inválido." });
    }

    const sqlUpdate = `
      UPDATE RHTreinamentoCabecalho
      SET Status = @Status
      WHERE Id = @IdCabecalho;
    `;

    await runQuery(sqlUpdate, (request) => {
      request.input("IdCabecalho", sql.Int, idCab);
      request.input("Status", sql.TinyInt, st);
    });

    res.json({ message: "Status atualizado com sucesso." });
  } catch (e) {
    console.error("[API RH][PUT /rh/treinamentos/:id/status]", e);
    res.status(500).json({
      error: "Erro ao atualizar status",
      detail: e.message,
    });
  }
});

/* ================== DELETE CABEÇALHO + DETALHES ==================
   DELETE /api/v1/rh/treinamentos/:id
*/
router.delete("/rh/treinamentos/:id", async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  try {
    const idCab = parseInt(req.params.id, 10);
    if (!idCab || Number.isNaN(idCab)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    await transaction.begin();

    const sqlDelDet = `
      DELETE FROM RHTreinamentoDetalhe
      WHERE IdCabecalho = @IdCabecalho;
    `;
    const sqlDelCab = `
      DELETE FROM RHTreinamentoCabecalho
      WHERE Id = @IdCabecalho;
    `;

    const reqDet = new sql.Request(transaction);
    reqDet.input("IdCabecalho", sql.Int, idCab);
    await reqDet.query(sqlDelDet);

    const reqCab = new sql.Request(transaction);
    reqCab.input("IdCabecalho", sql.Int, idCab);
    await reqCab.query(sqlDelCab);

    await transaction.commit();

    res.json({ message: "Treinamento excluído com sucesso." });
  } catch (e) {
    console.error("[API RH][DELETE /rh/treinamentos/:id]", e);
    try {
      await transaction.rollback();
    } catch {}
    res.status(500).json({
      error: "Erro ao excluir treinamento",
      detail: e.message,
    });
  }
});

module.exports = router;