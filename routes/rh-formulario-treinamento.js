// api/routes/rh_formulario_treinamento.js

const express = require("express");
const router = express.Router();
const sql = require("mssql");

// ajuste para o seu helper, se tiver (ex.: runQuery, pool, etc.)
async function runQuery(queryText, bindFn) {
  const pool = await sql.connect(); // usa config global
  const request = pool.request();
  if (bindFn) bindFn(request);
  const result = await request.query(queryText);
  return result;
}

// ================== LISTAR COM FILTRO ==================
// GET /api/v1/rh/formulario-treinamento?nome=&setor=
router.get("/rh/formulario-treinamento", async (req, res) => {
  try {
    const { nome, setor } = req.query;

    let sqlText = `
      SELECT
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      FROM RHFormularioTreinamento
      WHERE 1 = 1
    `;

    const filters = [];
    if (nome) {
      sqlText += " AND NomeProfissional LIKE @NomeProfissional";
      filters.push({ name: "NomeProfissional", type: sql.VarChar(200), value: `%${nome}%` });
    }
    if (setor) {
      sqlText += " AND Setor LIKE @Setor";
      filters.push({ name: "Setor", type: sql.VarChar(100), value: `%${setor}%` });
    }

    sqlText += `
      ORDER BY
        NomeProfissional,
        Setor,
        DataInicioPeriodo,
        DataFimPeriodo,
        DataAtividade,
        Id
    `;

    const result = await runQuery(sqlText, (request) => {
      filters.forEach((f) => request.input(f.name, f.type, f.value));
    });

    res.json({
      total: result.recordset.length,
      treinamentos: result.recordset,
    });
  } catch (e) {
    console.error("[API RH][GET LIST]", e);
    res.status(500).json({
      error: "Erro ao listar treinamentos",
      detail: e.message,
    });
  }
});

// ================== GET POR ID (1 LINHA) ==================

router.get("/rh/formulario-treinamento/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const sqlText = `
      SELECT
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      FROM RHFormularioTreinamento
      WHERE Id = @Id;
    `;

    const result = await runQuery(sqlText, (request) => {
      request.input("Id", sql.Int, id);
    });

    if (!result.recordset.length) {
      return res.status(404).json({ error: "Registro não encontrado." });
    }

    res.json({ treinamento: result.recordset[0] });
  } catch (e) {
    console.error("[API RH][GET BY ID]", e);
    res.status(500).json({
      error: "Erro ao buscar treinamento",
      detail: e.message,
    });
  }
});

// ================== GET GRUPO POR ID ==================
// Cabeçalho + todas as linhas do mesmo formulário

router.get("/rh/formulario-treinamento/grupo/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    // 1) Busca o registro de referência
    const sqlRef = `
      SELECT TOP 1
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo
      FROM RHFormularioTreinamento
      WHERE Id = @Id;
    `;

    const refResult = await runQuery(sqlRef, (request) => {
      request.input("Id", sql.Int, id);
    });

    if (!refResult.recordset.length) {
      return res.status(404).json({ error: "Registro não encontrado." });
    }

    const ref = refResult.recordset[0];

    // 2) Busca todas as linhas com o mesmo "cabeçalho"
    const sqlGrupo = `
      SELECT
        Id,
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      FROM RHFormularioTreinamento
      WHERE
        NomeProfissional = @NomeProfissional
        AND Setor = @Setor
        AND ISNULL(DataInicioPeriodo, '19000101') = ISNULL(@DataInicioPeriodo, '19000101')
        AND ISNULL(DataFimPeriodo, '19000101')    = ISNULL(@DataFimPeriodo, '19000101')
      ORDER BY DataAtividade, Id;
    `;

    const grupoResult = await runQuery(sqlGrupo, (request) => {
      request.input("NomeProfissional", sql.VarChar(200), ref.NomeProfissional);
      request.input("Setor", sql.VarChar(100), ref.Setor);
      request.input("DataInicioPeriodo", sql.Date, ref.DataInicioPeriodo);
      request.input("DataFimPeriodo", sql.Date, ref.DataFimPeriodo);
    });

    res.json({
      cabecalho: {
        nomeProfissional: ref.NomeProfissional,
        setor: ref.Setor,
        responsavelSetor: ref.ResponsavelSetor,
        dataInicioPeriodo: ref.DataInicioPeriodo,
        dataFimPeriodo: ref.DataFimPeriodo,
      },
      atividades: grupoResult.recordset.map((r) => ({
        id: r.Id,
        dataAtividade: r.DataAtividade,
        atividade: r.Atividade,
        recebiTreinamento: r.RecebiTreinamento,
        tenhoDominio: r.TenhoDominio,
        observacoes: r.Observacoes,
      })),
    });
  } catch (e) {
    console.error("[API RH][GET GRUPO]", e);
    res.status(500).json({
      error: "Erro ao buscar grupo de treinamento",
      detail: e.message,
    });
  }
});

// ================== POST (INSERIR 1..N LINHAS) ==================

router.post("/rh/formulario-treinamento", async (req, res) => {
  try {
    const {
      nomeProfissional,
      setor,
      responsavelSetor,
      dataInicioPeriodo,
      dataFimPeriodo,
      atividades,
    } = req.body;

    if (!nomeProfissional || !setor || !Array.isArray(atividades) || !atividades.length) {
      return res.status(400).json({
        error:
          "Campos obrigatórios: nomeProfissional, setor e ao menos uma atividade.",
      });
    }

    const sqlInsert = `
      INSERT INTO RHFormularioTreinamento (
        NomeProfissional,
        Setor,
        ResponsavelSetor,
        DataInicioPeriodo,
        DataFimPeriodo,
        DataAtividade,
        Atividade,
        RecebiTreinamento,
        TenhoDominio,
        Observacoes,
        DataRegistro
      )
      VALUES (
        @NomeProfissional,
        @Setor,
        @ResponsavelSetor,
        @DataInicioPeriodo,
        @DataFimPeriodo,
        @DataAtividade,
        @Atividade,
        @RecebiTreinamento,
        @TenhoDominio,
        @Observacoes,
        GETDATE()
      );
      SELECT SCOPE_IDENTITY() AS NovoId;
    `;

    const novosIds = [];
    for (const a of atividades) {
      const result = await runQuery(sqlInsert, (request) => {
        request.input("NomeProfissional", sql.VarChar(200), nomeProfissional);
        request.input("Setor", sql.VarChar(100), setor);
        request.input("ResponsavelSetor", sql.VarChar(200), responsavelSetor || null);
        request.input("DataInicioPeriodo", sql.Date, dataInicioPeriodo || null);
        request.input("DataFimPeriodo", sql.Date, dataFimPeriodo || null);
        request.input("DataAtividade", sql.Date, a.dataAtividade);
        request.input("Atividade", sql.VarChar(sql.MAX), a.atividade);
        request.input(
          "RecebiTreinamento",
          sql.Char(1),
          a.recebiTreinamento === "S" ? "S" : "N"
        );
        request.input(
          "TenhoDominio",
          sql.Char(1),
          a.tenhoDominio === "S" ? "S" : "N"
        );
        request.input("Observacoes", sql.VarChar(sql.MAX), a.observacoes || null);
      });
      novosIds.push(result.recordset[0].NovoId);
    }

    res.status(201).json({
      message: "Treinamentos inseridos com sucesso.",
      ids: novosIds,
    });
  } catch (e) {
    console.error("[API RH][POST]", e);
    res.status(500).json({
      error: "Erro ao inserir treinamentos",
      detail: e.message,
    });
  }
});

// ================== PUT (ATUALIZAR 1 LINHA) ==================

router.put("/rh/formulario-treinamento/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const {
      nomeProfissional,
      setor,
      responsavelSetor,
      dataInicioPeriodo,
      dataFimPeriodo,
      dataAtividade,
      atividade,
      recebiTreinamento,
      tenhoDominio,
      observacoes,
    } = req.body;

    const sqlUpdate = `
      UPDATE RHFormularioTreinamento
      SET
        NomeProfissional   = @NomeProfissional,
        Setor              = @Setor,
        ResponsavelSetor   = @ResponsavelSetor,
        DataInicioPeriodo  = @DataInicioPeriodo,
        DataFimPeriodo     = @DataFimPeriodo,
        DataAtividade      = @DataAtividade,
        Atividade          = @Atividade,
        RecebiTreinamento  = @RecebiTreinamento,
        TenhoDominio       = @TenhoDominio,
        Observacoes        = @Observacoes
      WHERE Id = @Id;
    `;

    const result = await runQuery(sqlUpdate, (request) => {
      request.input("Id", sql.Int, id);
      request.input("NomeProfissional", sql.VarChar(200), nomeProfissional);
      request.input("Setor", sql.VarChar(100), setor);
      request.input("ResponsavelSetor", sql.VarChar(200), responsavelSetor || null);
      request.input("DataInicioPeriodo", sql.Date, dataInicioPeriodo || null);
      request.input("DataFimPeriodo", sql.Date, dataFimPeriodo || null);
      request.input("DataAtividade", sql.Date, dataAtividade);
      request.input("Atividade", sql.VarChar(sql.MAX), atividade);
      request.input(
        "RecebiTreinamento",
        sql.Char(1),
        recebiTreinamento === "S" ? "S" : "N"
      );
      request.input(
        "TenhoDominio",
        sql.Char(1),
        tenhoDominio === "S" ? "S" : "N"
      );
      request.input("Observacoes", sql.VarChar(sql.MAX), observacoes || null);
    });

    res.json({ message: "Treinamento atualizado com sucesso." });
  } catch (e) {
    console.error("[API RH][PUT]", e);
    res.status(500).json({
      error: "Erro ao atualizar treinamento",
      detail: e.message,
    });
  }
});

// ================== DELETE ==================

router.delete("/rh/formulario-treinamento/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: "Id inválido." });
    }

    const sqlDelete = `
      DELETE FROM RHFormularioTreinamento
      WHERE Id = @Id;
    `;

    await runQuery(sqlDelete, (request) => {
      request.input("Id", sql.Int, id);
    });

    res.json({ message: "Treinamento excluído com sucesso." });
  } catch (e) {
    console.error("[API RH][DELETE]", e);
    res.status(500).json({
      error: "Erro ao excluir treinamento",
      detail: e.message,
    });
  }
});

module.exports = router;