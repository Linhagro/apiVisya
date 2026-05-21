const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');

function getUserEmail(req) {
  return String(
    req.user?.email ||
    req.usuario?.email ||
    req.headers['x-usuario-email'] ||
    ''
  ).trim().toLowerCase();
}

function onlyOwner(req, res, next) {
  const ownerEmail = String(process.env.PLATFORM_OWNER_EMAIL || '')
    .trim()
    .toLowerCase();

  const userEmail = getUserEmail(req);

  if (!ownerEmail) {
    return res.status(500).json({
      error: 'PLATFORM_OWNER_EMAIL não configurado no ambiente.'
    });
  }

  if (!userEmail || userEmail !== ownerEmail) {
    return res.status(403).json({
      error: 'Acesso negado. Somente o proprietário da plataforma pode gerenciar telas.'
    });
  }

  next();
}

function normalizeText(value) {
  return String(value || '').trim();
}

function parseAtivo(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? NaN : n;
}

/* =========================
   GET /api/v1/telas-admin
   ========================= */
router.get('/telas-admin', onlyOwner, async (req, res) => {
  try {
    const id = req.query.id ? parseInt(req.query.id, 10) : null;
    const modulo = req.query.modulo ? normalizeText(req.query.modulo) : null;
    const codigoTela = req.query.codigoTela ? normalizeText(req.query.codigoTela) : null;
    const nomeTela = req.query.nomeTela ? normalizeText(req.query.nomeTela) : null;
    const rota = req.query.rota ? normalizeText(req.query.rota) : null;
    const ativo = parseAtivo(req.query.ativo);

    if ((id !== null && Number.isNaN(id)) || Number.isNaN(ativo)) {
      return res.status(400).json({
        error: 'Parâmetros "id" e "ativo", se enviados, devem ser numéricos.'
      });
    }

    const sqlBusca = `
      SELECT
        Id,
        Modulo,
        CodigoTela,
        NomeTela,
        Rota,
        Ativo
      FROM dbo.dimTelasApp
      WHERE 1 = 1
        AND (@id IS NULL OR Id = @id)
        AND (@modulo IS NULL OR Modulo LIKE '%' + @modulo + '%')
        AND (@codigoTela IS NULL OR CodigoTela LIKE '%' + @codigoTela + '%')
        AND (@nomeTela IS NULL OR NomeTela LIKE '%' + @nomeTela + '%')
        AND (@rota IS NULL OR Rota LIKE '%' + @rota + '%')
        AND (@ativo IS NULL OR Ativo = @ativo)
      ORDER BY
        Modulo,
        NomeTela,
        Id;
    `;

    const result = await runQuery(sqlBusca, request => {
      request.input('id', sql.Int, id);
      request.input('modulo', sql.NVarChar(100), modulo);
      request.input('codigoTela', sql.NVarChar(120), codigoTela);
      request.input('nomeTela', sql.NVarChar(200), nomeTela);
      request.input('rota', sql.NVarChar(255), rota);
      request.input('ativo', sql.Int, ativo);
    });

    res.json({
      telas: result.recordset || []
    });
  } catch (e) {
    console.error('Erro GET /api/v1/telas-admin:', e);
    res.status(500).json({
      error: 'Erro ao buscar telas',
      detail: e.message
    });
  }
});

/* =========================
   POST /api/v1/telas-admin
   ========================= */
router.post('/telas-admin', onlyOwner, async (req, res) => {
  try {
    const Modulo = normalizeText(req.body.Modulo);
    const CodigoTela = normalizeText(req.body.CodigoTela);
    const NomeTela = normalizeText(req.body.NomeTela);
    const Rota = normalizeText(req.body.Rota);
    const AtivoRaw = req.body.Ativo;
    const Ativo = AtivoRaw === undefined ? 1 : parseInt(AtivoRaw, 10);

    if (!Modulo || !CodigoTela || !NomeTela || !Rota) {
      return res.status(400).json({
        error: 'Os campos Modulo, CodigoTela, NomeTela e Rota são obrigatórios.'
      });
    }

    if (!Rota.startsWith('/')) {
      return res.status(400).json({
        error: 'O campo Rota deve começar com "/".'
      });
    }

    if (Number.isNaN(Ativo) || ![0, 1].includes(Ativo)) {
      return res.status(400).json({
        error: 'O campo Ativo deve ser 0 ou 1.'
      });
    }

    const sqlExiste = `
      SELECT TOP 1 Id, CodigoTela, Rota
      FROM dbo.dimTelasApp
      WHERE CodigoTela = @CodigoTela
         OR Rota = @Rota;
    `;

    const existe = await runQuery(sqlExiste, request => {
      request.input('CodigoTela', sql.NVarChar(120), CodigoTela);
      request.input('Rota', sql.NVarChar(255), Rota);
    });

    if ((existe.recordset || []).length > 0) {
      return res.status(409).json({
        error: 'Já existe uma tela com o mesmo CodigoTela ou Rota.'
      });
    }

    const sqlInsert = `
      INSERT INTO dbo.dimTelasApp (
        Modulo,
        CodigoTela,
        NomeTela,
        Rota,
        Ativo
      )
      OUTPUT
        INSERTED.Id,
        INSERTED.Modulo,
        INSERTED.CodigoTela,
        INSERTED.NomeTela,
        INSERTED.Rota,
        INSERTED.Ativo
      VALUES (
        @Modulo,
        @CodigoTela,
        @NomeTela,
        @Rota,
        @Ativo
      );
    `;

    const result = await runQuery(sqlInsert, request => {
      request.input('Modulo', sql.NVarChar(100), Modulo);
      request.input('CodigoTela', sql.NVarChar(120), CodigoTela);
      request.input('NomeTela', sql.NVarChar(200), NomeTela);
      request.input('Rota', sql.NVarChar(255), Rota);
      request.input('Ativo', sql.Int, Ativo);
    });

    res.status(201).json({
      message: 'Tela criada com sucesso.',
      tela: result.recordset[0]
    });
  } catch (e) {
    console.error('Erro POST /api/v1/telas-admin:', e);
    res.status(500).json({
      error: 'Erro ao criar tela',
      detail: e.message
    });
  }
});

/* =========================
   PUT /api/v1/telas-admin/:id
   ========================= */
router.put('/telas-admin/:id', onlyOwner, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);

    if (Number.isNaN(id)) {
      return res.status(400).json({
        error: 'Parâmetro "id" inválido.'
      });
    }

    const Modulo = normalizeText(req.body.Modulo);
    const CodigoTela = normalizeText(req.body.CodigoTela);
    const NomeTela = normalizeText(req.body.NomeTela);
    const Rota = normalizeText(req.body.Rota);
    const Ativo = parseInt(req.body.Ativo, 10);

    if (!Modulo || !CodigoTela || !NomeTela || !Rota) {
      return res.status(400).json({
        error: 'Os campos Modulo, CodigoTela, NomeTela e Rota são obrigatórios.'
      });
    }

    if (!Rota.startsWith('/')) {
      return res.status(400).json({
        error: 'O campo Rota deve começar com "/".'
      });
    }

    if (Number.isNaN(Ativo) || ![0, 1].includes(Ativo)) {
      return res.status(400).json({
        error: 'O campo Ativo deve ser 0 ou 1.'
      });
    }

    const sqlExiste = `
      SELECT TOP 1 Id
      FROM dbo.dimTelasApp
      WHERE Id <> @id
        AND (
          CodigoTela = @CodigoTela
          OR Rota = @Rota
        );
    `;

    const existe = await runQuery(sqlExiste, request => {
      request.input('id', sql.Int, id);
      request.input('CodigoTela', sql.NVarChar(120), CodigoTela);
      request.input('Rota', sql.NVarChar(255), Rota);
    });

    if ((existe.recordset || []).length > 0) {
      return res.status(409).json({
        error: 'Já existe outra tela com o mesmo CodigoTela ou Rota.'
      });
    }

    const sqlUpdate = `
      UPDATE dbo.dimTelasApp
      SET
        Modulo = @Modulo,
        CodigoTela = @CodigoTela,
        NomeTela = @NomeTela,
        Rota = @Rota,
        Ativo = @Ativo
      OUTPUT
        INSERTED.Id,
        INSERTED.Modulo,
        INSERTED.CodigoTela,
        INSERTED.NomeTela,
        INSERTED.Rota,
        INSERTED.Ativo
      WHERE Id = @id;
    `;

    const result = await runQuery(sqlUpdate, request => {
      request.input('id', sql.Int, id);
      request.input('Modulo', sql.NVarChar(100), Modulo);
      request.input('CodigoTela', sql.NVarChar(120), CodigoTela);
      request.input('NomeTela', sql.NVarChar(200), NomeTela);
      request.input('Rota', sql.NVarChar(255), Rota);
      request.input('Ativo', sql.Int, Ativo);
    });

    if ((result.recordset || []).length === 0) {
      return res.status(404).json({
        error: 'Tela não encontrada.'
      });
    }

    res.json({
      message: 'Tela atualizada com sucesso.',
      tela: result.recordset[0]
    });
  } catch (e) {
    console.error('Erro PUT /api/v1/telas-admin/:id:', e);
    res.status(500).json({
      error: 'Erro ao atualizar tela',
      detail: e.message
    });
  }
});

/* =========================
   PATCH /api/v1/telas-admin/:id/inativar
   ========================= */
router.patch('/telas-admin/:id/inativar', onlyOwner, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);

    if (Number.isNaN(id)) {
      return res.status(400).json({
        error: 'Parâmetro "id" inválido.'
      });
    }

    const sqlUpdate = `
      UPDATE dbo.dimTelasApp
      SET Ativo = 0
      OUTPUT
        INSERTED.Id,
        INSERTED.Modulo,
        INSERTED.CodigoTela,
        INSERTED.NomeTela,
        INSERTED.Rota,
        INSERTED.Ativo
      WHERE Id = @id;
    `;

    const result = await runQuery(sqlUpdate, request => {
      request.input('id', sql.Int, id);
    });

    if ((result.recordset || []).length === 0) {
      return res.status(404).json({
        error: 'Tela não encontrada.'
      });
    }

    res.json({
      message: 'Tela inativada com sucesso.',
      tela: result.recordset[0]
    });
  } catch (e) {
    console.error('Erro PATCH /api/v1/telas-admin/:id/inativar:', e);
    res.status(500).json({
      error: 'Erro ao inativar tela',
      detail: e.message
    });
  }
});

/* =========================
   PATCH /api/v1/telas-admin/:id/ativar
   ========================= */
router.patch('/telas-admin/:id/ativar', onlyOwner, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);

    if (Number.isNaN(id)) {
      return res.status(400).json({
        error: 'Parâmetro "id" inválido.'
      });
    }

    const sqlUpdate = `
      UPDATE dbo.dimTelasApp
      SET Ativo = 1
      OUTPUT
        INSERTED.Id,
        INSERTED.Modulo,
        INSERTED.CodigoTela,
        INSERTED.NomeTela,
        INSERTED.Rota,
        INSERTED.Ativo
      WHERE Id = @id;
    `;

    const result = await runQuery(sqlUpdate, request => {
      request.input('id', sql.Int, id);
    });

    if ((result.recordset || []).length === 0) {
      return res.status(404).json({
        error: 'Tela não encontrada.'
      });
    }

    res.json({
      message: 'Tela ativada com sucesso.',
      tela: result.recordset[0]
    });
  } catch (e) {
    console.error('Erro PATCH /api/v1/telas-admin/:id/ativar:', e);
    res.status(500).json({
      error: 'Erro ao ativar tela',
      detail: e.message
    });
  }
});

module.exports = router;