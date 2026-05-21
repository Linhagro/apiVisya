// src/routes/contatos.js
const express = require('express');
const router = express.Router();
const { getPoolWithRetry } = require('../db');
const {
  getUsuarioFromReq,
  logAuditGenerico
} = require('../helpers/auditoria');

/* ================== CONTATOS ================== */

// GET /api/v1/contatos
router.get('/contatos', async (req, res) => {
  try {
    const empresa = req.query.empresa;
    if (!empresa) {
      return res
        .status(400)
        .json({ error: 'Parâmetro "empresa" é obrigatório.' });
    }

    const pool = await getPoolWithRetry();
    const result = await pool
      .request()
      .input('empresa', empresa)
      .query(`
        SELECT
          id,
          empresa,
          nome,
          telefone,
          criado_por,
          criado_em,
          atualizado_por,
          atualizado_em
        FROM dbo.dimContatos
        WHERE empresa = @empresa
        ORDER BY nome;
      `);

    res.json({ contatos: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/contatos:', e);
    res
      .status(500)
      .json({ error: 'Erro ao buscar contatos', detail: e.message });
  }
});

// POST /api/v1/contatos
router.post('/contatos', async (req, res) => {
  try {
    const { empresa, nome, telefone, usuarioEmail } = req.body || {};

    if (!empresa || !nome || !telefone) {
      return res.status(400).json({
        error: 'Campos obrigatórios: empresa, nome, telefone'
      });
    }

    const pool = await getPoolWithRetry();
    const result = await pool
      .request()
      .input('empresa', empresa)
      .input('nome', nome)
      .input('telefone', telefone)
      .input('criado_por', usuarioEmail || getUsuarioFromReq(req))
      .query(`
        INSERT INTO dbo.dimContatos (empresa, nome, telefone, criado_por, criado_em)
        OUTPUT INSERTED.*
        VALUES (@empresa, @nome, @telefone, @criado_por, SYSDATETIME());
      `);

    const contato = result.recordset[0];

    await logAuditGenerico(pool, {
      entidade: 'contato',
      entidadeId: contato.id,
      acao: 'CREATE',
      usuarioEmail: usuarioEmail || getUsuarioFromReq(req),
      empresa: contato.empresa,
      detalhes: { novo: contato }
    });

    res.status(201).json({ contato });
  } catch (e) {
    console.error('Erro POST /api/v1/contatos:', e);
    res
      .status(500)
      .json({ error: 'Erro ao criar contato', detail: e.message });
  }
});

// PUT /api/v1/contatos/:id
router.put('/contatos/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || id <= 0) {
      return res.status(400).json({ error: 'Id inválido.' });
    }

    const { nome, telefone, usuarioEmail } = req.body || {};
    if (!nome || !telefone) {
      return res.status(400).json({
        error: 'Campos obrigatórios: nome, telefone'
      });
    }

    const pool = await getPoolWithRetry();

    const rsAntes = await pool
      .request()
      .input('id', id)
      .query(`
        SELECT *
        FROM dbo.dimContatos
        WHERE id = @id;
      `);

    const anterior = rsAntes.recordset[0];
    if (!anterior) {
      return res.status(404).json({ error: 'Contato não encontrado.' });
    }

    const result = await pool
      .request()
      .input('id', id)
      .input('nome', nome)
      .input('telefone', telefone)
      .input('atualizado_por', usuarioEmail || getUsuarioFromReq(req))
      .query(`
        UPDATE dbo.dimContatos
        SET
          nome = @nome,
          telefone = @telefone,
          atualizado_por = @atualizado_por,
          atualizado_em = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE id = @id;
      `);

    const contato = result.recordset[0];

    await logAuditGenerico(pool, {
      entidade: 'contato',
      entidadeId: id,
      acao: 'UPDATE',
      usuarioEmail: usuarioEmail || getUsuarioFromReq(req),
      empresa: contato.empresa,
      detalhes: { antes: anterior, depois: contato }
    });

    res.json({ contato });
  } catch (e) {
    console.error('Erro PUT /api/v1/contatos/:id:', e);
    res
      .status(500)
      .json({ error: 'Erro ao atualizar contato', detail: e.message });
  }
});

// DELETE /api/v1/contatos/:id
router.delete('/contatos/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || id <= 0) {
      return res.status(400).json({ error: 'Id inválido.' });
    }

    const usuarioEmailBody =
      (req.body && req.body.usuarioEmail) || null;
    const usuario = usuarioEmailBody || getUsuarioFromReq(req);

    const pool = await getPoolWithRetry();

    const rsAntes = await pool
      .request()
      .input('id', id)
      .query(`
        SELECT *
        FROM dbo.dimContatos
        WHERE id = @id;
      `);

    const anterior = rsAntes.recordset[0];
    if (!anterior) {
      return res.status(404).json({ error: 'Contato não encontrado.' });
    }

    const result = await pool
      .request()
      .input('id', id)
      .query(`
        DELETE FROM dbo.dimContatos
        WHERE id = @id;
      `);

    const rows =
      result.rowsAffected && result.rowsAffected[0]
        ? result.rowsAffected[0]
        : 0;
    if (rows === 0) {
      return res.status(404).json({ error: 'Contato não encontrado.' });
    }

    await logAuditGenerico(pool, {
      entidade: 'contato',
      entidadeId: id,
      acao: 'DELETE',
      usuarioEmail: usuario,
      empresa: anterior.empresa,
      detalhes: { antes: anterior }
    });

    res.status(204).send();
  } catch (e) {
    console.error('Erro DELETE /api/v1/contatos/:id:', e);
    res
      .status(500)
      .json({ error: 'Erro ao excluir despesa', detail: e.message });
  }
});

module.exports = router;
