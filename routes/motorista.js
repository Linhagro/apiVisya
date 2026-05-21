const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

// GET /motoristas  (lista, com filtro opcional ?ativo=true/false)
router.get('/motoristas', async (req, res) => {
  try {
    const ativo = typeof req.query.ativo === 'string'
      ? req.query.ativo.toLowerCase() === 'true'
      : null;

    const sqlQuery = `
      SELECT
        idMotorista,
        nome,
        telefone,
        observacoes,
        ativo,
        criadoEm,
        atualizadoEm
      FROM dimMotorista
      WHERE (@ativo IS NULL OR ativo = @ativo)
      ORDER BY nome;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('ativo', ativo);
    });

    res.json(result.recordset || []);
  } catch (e) {
    console.error('Erro GET /motoristas:', e);
    res.status(500).json({
      error: 'Erro ao listar motoristas',
      detail: e.message
    });
  }
});

// POST /motoristas  (criar)
router.post('/motoristas', async (req, res) => {
  try {
    const { nome, telefone, observacoes, ativo } = req.body;

    if (!nome || typeof nome !== 'string') {
      return res.status(400).json({ error: 'Campo "nome" é obrigatório.' });
    }

    const sqlQuery = `
      INSERT INTO dimMotorista (nome, telefone, observacoes, ativo)
      OUTPUT INSERTED.*
      VALUES (@nome, @telefone, @observacoes,
              CASE WHEN @ativo IS NULL THEN 1 ELSE @ativo END);
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('nome', nome);
      request.input('telefone', telefone || null);
      request.input('observacoes', observacoes || null);
      request.input('ativo', typeof ativo === 'boolean' ? ativo : null);
    });

    const inserted = (result.recordset || [])[0] || null;
    res.status(201).json(inserted);
  } catch (e) {
    console.error('Erro POST /motoristas:', e);
    res.status(500).json({
      error: 'Erro ao criar motorista',
      detail: e.message
    });
  }
});

// PUT /motoristas/:id  (editar)
router.put('/motoristas/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const { nome, telefone, observacoes, ativo } = req.body;

    if (!nome || typeof nome !== 'string') {
      return res.status(400).json({ error: 'Campo "nome" é obrigatório.' });
    }

    const sqlQuery = `
      UPDATE dimMotorista
      SET
        nome         = @nome,
        telefone     = @telefone,
        observacoes  = @observacoes,
        ativo        = CASE WHEN @ativo IS NULL THEN ativo ELSE @ativo END,
        atualizadoEm = SYSUTCDATETIME()
      WHERE idMotorista = @id;

      SELECT *
      FROM dimMotorista
      WHERE idMotorista = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
      request.input('nome', nome);
      request.input('telefone', telefone || null);
      request.input('observacoes', observacoes || null);
      request.input('ativo', typeof ativo === 'boolean' ? ativo : null);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Motorista não encontrado.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PUT /motoristas/:id:', e);
    res.status(500).json({
      error: 'Erro ao atualizar motorista',
      detail: e.message
    });
  }
});

// PATCH /motoristas/:id/status  (ativar/inativar)
router.patch('/motoristas/:id/status', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const { ativo } = req.body;
    if (typeof ativo !== 'boolean') {
      return res.status(400).json({ error: 'Campo "ativo" deve ser booleano.' });
    }

    const sqlQuery = `
      UPDATE dimMotorista
      SET
        ativo        = @ativo,
        atualizadoEm = SYSUTCDATETIME()
      WHERE idMotorista = @id;

      SELECT *
      FROM dimMotorista
      WHERE idMotorista = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
      request.input('ativo', ativo);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Motorista não encontrado.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PATCH /motoristas/:id/status:', e);
    res.status(500).json({
      error: 'Erro ao atualizar status do motorista',
      detail: e.message
    });
  }
});

module.exports = router;
