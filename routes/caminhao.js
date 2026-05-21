const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

router.get('/caminhoes', async (req, res) => {
  try {
    const ativo = typeof req.query.ativo === 'string'
      ? req.query.ativo.toLowerCase() === 'true'
      : null;

    const sqlQuery = `
      SELECT
        idCaminhao,
        placa,
        descricao,
        tipo,
        capacidadeKg,
        ativo,
        criadoEm,
        atualizadoEm,
        larguraM,
        alturaM,
        comprimentoM,
        motorista
      FROM dimCaminhao
      WHERE (@ativo IS NULL OR ativo = @ativo)
      ORDER BY placa;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('ativo', ativo);
    });

    res.json(result.recordset || []);
  } catch (e) {
    console.error('Erro GET /caminhoes:', e);
    res.status(500).json({
      error: 'Erro ao listar caminhões',
      detail: e.message
    });
  }
});

router.get('/caminhoes/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      SELECT
        idCaminhao,
        placa,
        descricao,
        tipo,
        capacidadeKg,
        ativo,
        criadoEm,
        atualizadoEm,
        larguraM,
        alturaM,
        comprimentoM,
        motorista
      FROM dimCaminhao
      WHERE idCaminhao = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
    });

    const caminhao = (result.recordset || [])[0] || null;
    if (!caminhao) {
      return res.status(404).json({ error: 'Caminhão não encontrado.' });
    }

    res.json(caminhao);
  } catch (e) {
    console.error('Erro GET /caminhoes/:id:', e);
    res.status(500).json({
      error: 'Erro ao buscar caminhão',
      detail: e.message
    });
  }
});

router.post('/caminhoes', async (req, res) => {
  try {
    const { placa, descricao, tipo, capacidadeKg, ativo, larguraM, alturaM, comprimentoM, motorista } = req.body;

    if (!placa) {
      return res.status(400).json({ error: 'Campo "placa" é obrigatório pois o banco não aceita NULL nessa coluna.' });
    }

    const sqlQuery = `
      INSERT INTO dimCaminhao (placa, descricao, tipo, capacidadeKg, ativo, larguraM, alturaM, comprimentoM, motorista)
      OUTPUT INSERTED.*
      VALUES (@placa, @descricao, @tipo, @capacidadeKg,
              CASE WHEN @ativo IS NULL THEN 1 ELSE @ativo END,
              @larguraM, @alturaM, @comprimentoM, @motorista);
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('placa', placa);
      request.input('descricao', descricao || null);
      request.input('tipo', tipo || null);
      request.input('capacidadeKg', capacidadeKg || null);
      request.input('ativo', typeof ativo === 'boolean' ? ativo : null);
      request.input('larguraM', larguraM || null);
      request.input('alturaM', alturaM || null);
      request.input('comprimentoM', comprimentoM || null);
      request.input('motorista', motorista || null);
    });

    const inserted = (result.recordset || [])[0] || null;
    res.status(201).json(inserted);
  } catch (e) {
    console.error('Erro POST /caminhoes:', e);
    res.status(500).json({
      error: 'Erro ao criar caminhão',
      detail: e.message
    });
  }
});

router.put('/caminhoes/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const { placa, descricao, tipo, capacidadeKg, ativo, larguraM, alturaM, comprimentoM, motorista } = req.body;

    if (!placa) {
      return res.status(400).json({ error: 'Campo "placa" é obrigatório pois o banco não aceita NULL nessa coluna.' });
    }

    const sqlQuery = `
      UPDATE dimCaminhao
      SET
        placa        = @placa,
        descricao    = @descricao,
        tipo         = @tipo,
        capacidadeKg = @capacidadeKg,
        ativo        = CASE WHEN @ativo IS NULL THEN ativo ELSE @ativo END,
        larguraM     = @larguraM,
        alturaM      = @alturaM,
        comprimentoM = @comprimentoM,
        motorista    = @motorista,
        atualizadoEm = SYSUTCDATETIME()
      WHERE idCaminhao = @id;

      SELECT *
      FROM dimCaminhao
      WHERE idCaminhao = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
      request.input('placa', placa);
      request.input('descricao', descricao || null);
      request.input('tipo', tipo || null);
      request.input('capacidadeKg', capacidadeKg || null);
      request.input('ativo', typeof ativo === 'boolean' ? ativo : null);
      request.input('larguraM', larguraM || null);
      request.input('alturaM', alturaM || null);
      request.input('comprimentoM', comprimentoM || null);
      request.input('motorista', motorista || null);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Caminhão não encontrado.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PUT /caminhoes/:id:', e);
    res.status(500).json({
      error: 'Erro ao atualizar caminhão',
      detail: e.message
    });
  }
});

router.patch('/caminhoes/:id/status', async (req, res) => {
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
      UPDATE dimCaminhao
      SET
        ativo        = @ativo,
        atualizadoEm = SYSUTCDATETIME()
      WHERE idCaminhao = @id;

      SELECT *
      FROM dimCaminhao
      WHERE idCaminhao = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
      request.input('ativo', ativo);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Caminhão não encontrado.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PATCH /caminhoes/:id/status:', e);
    res.status(500).json({
      error: 'Erro ao atualizar status do caminhão',
      detail: e.message
    });
  }
});

router.delete('/caminhoes/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      DELETE FROM dimCaminhao
      WHERE idCaminhao = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', id);
    });

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: 'Caminhão não encontrado.' });
    }

    res.status(200).json({ message: 'Caminhão excluído com sucesso.', id });
  } catch (e) {
    console.error('Erro DELETE /caminhoes/:id:', e);
    res.status(500).json({
      error: 'Erro ao excluir caminhão',
      detail: e.message
    });
  }
});

module.exports = router;