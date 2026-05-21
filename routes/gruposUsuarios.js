// src/routes/gruposUsuarios.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');

/* ================== GRUPOS DE USUÁRIOS ================== */

// Lista grupos (pode filtrar por empresa)
router.get(
  '/grupos-usuarios',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const empresa = (req.query.empresa || '').toString().trim();

      let sql = `
        SELECT
          Id,
          Nome,
          Descricao,
          Empresa,
          Ativo,
          CriadoEm,
          AtualizadoEm
        FROM dbo.dimGruposUsuarios
        WHERE 1 = 1
      `;
      const params = [];

      if (empresa) {
        sql += ' AND Empresa = @empresa';
        params.push({ name: 'empresa', value: empresa });
      }

      sql += ' ORDER BY Nome;';

      const result = await runQuery(sql, request => {
        params.forEach(p => request.input(p.name, p.value));
      });

      res.json({ grupos: result.recordset });
    } catch (e) {
      console.error('Erro GET /api/v1/grupos-usuarios:', e);
      res.status(500).json({
        error: 'Erro ao listar grupos de usuários',
        detail: e.message
      });
    }
  }
);

// Cria grupo
router.post(
  '/grupos-usuarios',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const { nome, descricao, empresa, ativo } = req.body || {};

      if (!nome) {
        return res.status(400).json({ error: 'Nome é obrigatório' });
      }

      const sql = `
        INSERT INTO dbo.dimGruposUsuarios
          (Nome, Descricao, Empresa, Ativo, CriadoEm)
        OUTPUT INSERTED.Id
        VALUES
          (@nome, @descricao, @empresa, @ativo, SYSUTCDATETIME());
      `;

      const result = await runQuery(sql, request => {
        request.input('nome', nome);
        request.input('descricao', descricao || null);
        request.input('empresa', empresa || null);
        request.input('ativo', ativo === false ? 0 : 1);
      });

      const id = result.recordset[0].Id;
      res.status(201).json({ id });
    } catch (e) {
      console.error('Erro POST /api/v1/grupos-usuarios:', e);
      res.status(500).json({
        error: 'Erro ao criar grupo de usuários',
        detail: e.message
      });
    }
  }
);

// Atualiza grupo
router.put(
  '/grupos-usuarios/:id',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!id) {
        return res.status(400).json({ error: 'Id inválido' });
      }

      const { nome, descricao, empresa, ativo } = req.body || {};

      const campos = [];
      if (nome !== undefined) campos.push('Nome = @nome');
      if (descricao !== undefined) campos.push('Descricao = @descricao');
      if (empresa !== undefined) campos.push('Empresa = @empresa');
      if (ativo !== undefined) campos.push('Ativo = @ativo');

      if (!campos.length) {
        return res.json({ ok: true }); // nada para atualizar
      }

      const sql = `
        UPDATE dbo.dimGruposUsuarios
        SET ${campos.join(', ')},
            AtualizadoEm = SYSUTCDATETIME()
        WHERE Id = @id;
      `;

      await runQuery(sql, request => {
        request.input('id', id);
        if (nome !== undefined) request.input('nome', nome);
        if (descricao !== undefined) request.input('descricao', descricao || null);
        if (empresa !== undefined) request.input('empresa', empresa || null);
        if (ativo !== undefined) request.input('ativo', ativo ? 1 : 0);
      });

      res.json({ ok: true });
    } catch (e) {
      console.error('Erro PUT /api/v1/grupos-usuarios/:id:', e);
      res.status(500).json({
        error: 'Erro ao atualizar grupo de usuários',
        detail: e.message
      });
    }
  }
);

// Atualiza membros de um grupo (reescreve lista)
router.put(
  '/grupos-usuarios/:id/membros',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const idGrupo = parseInt(req.params.id, 10);
      const { usuariosIds } = req.body || {};

      if (!idGrupo) {
        return res.status(400).json({ error: 'Id de grupo inválido' });
      }

      if (!Array.isArray(usuariosIds)) {
        return res.status(400).json({ error: 'usuariosIds deve ser array' });
      }

      // Apaga membros antigos
      await runQuery(
        'DELETE FROM dbo.fatGruposUsuariosMembros WHERE IdGrupo = @idGrupo;',
        request => {
          request.input('idGrupo', idGrupo);
        }
      );

      if (usuariosIds.length) {
        // Monta VALUES dinamicamente
        const values = usuariosIds.map((_, i) => `(@idGrupo, @user${i})`).join(', ');

        const sqlInsert = `
          INSERT INTO dbo.fatGruposUsuariosMembros
            (IdGrupo, IdUsuario)
          VALUES
            ${values};
        `;

        await runQuery(sqlInsert, request => {
          request.input('idGrupo', idGrupo);
          usuariosIds.forEach((uid, i) => {
            request.input(`user${i}`, uid);
          });
        });
      }

      res.json({ ok: true });
    } catch (e) {
      console.error('Erro PUT /api/v1/grupos-usuarios/:id/membros:', e);
      res.status(500).json({
        error: 'Erro ao atualizar membros do grupo',
        detail: e.message
      });
    }
  }
);

module.exports = router;