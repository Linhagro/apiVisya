// src/routes/usuarios.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { authorize } = require('../middleware/auth');

// Lista usuários com empresas/perfis agregados
router.get(
  '/usuarios',
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const sql = `
        SELECT
          u.Id,
          u.Nome,
          u.Email,
          u.Ativo,
          -- Empresas agregadas
          STUFF(
            (
              SELECT DISTINCT ',' + e2.CodigoEmpresa
              FROM dbo.UsuariosEmpresasApp ue2
              JOIN dbo.EmpresasApp e2 ON e2.Id = ue2.IdEmpresa
              WHERE ue2.IdUsuario = u.Id
              FOR XML PATH(''), TYPE
            ).value('.', 'nvarchar(max)'),
            1, 1, ''
          ) AS Empresas,
          -- Perfis agregados
          STUFF(
            (
              SELECT DISTINCT ',' + p2.CodigoPerfil
              FROM dbo.UsuariosPerfisApp up2
              JOIN dbo.PerfisApp p2 ON p2.Id = up2.IdPerfil
              WHERE up2.IdUsuario = u.Id
              FOR XML PATH(''), TYPE
            ).value('.', 'nvarchar(max)'),
            1, 1, ''
          ) AS Perfis
        FROM dbo.UsuariosApp u
        ORDER BY u.Nome;
      `;

      const result = await runQuery(sql, () => {});
      res.json({ usuarios: result.recordset });
    } catch (e) {
      console.error('Erro GET /api/v1/usuarios:', e);
      res
        .status(500)
        .json({ error: 'Erro ao listar usuários', detail: e.message });
    }
  }
);

// Cria usuário (já insere permissão da tela INICIO)
router.post(
  '/usuarios',
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const { nome, email, senha, empresasCodigos, perfisCodigos, ativo } =
        req.body;

      if (!nome || !email || !senha) {
        return res
          .status(400)
          .json({ error: 'Nome, email e senha são obrigatórios' });
      }

      // 1) Cria o usuário
      const insertUserSql = `
        INSERT INTO dbo.UsuariosApp (Nome, Email, SenhaHash, Ativo)
        OUTPUT INSERTED.Id
        VALUES (@nome, @email, @senha, @ativo);
      `;

      const userResult = await runQuery(insertUserSql, (request) => {
        request.input('nome', nome);
        request.input('email', email);
        request.input('senha', senha); // depois troca para hash
        request.input('ativo', ativo === false ? 0 : 1);
      });

      const userId = userResult.recordset[0].Id;

      // 2) Permissão padrão: tela INÍCIO
      //    Ajuste o IdTela se na dimTelasApp for outro ID
      const insertTelaInicioSql = `
        INSERT INTO dbo.fatUsuariosTelasPermissoes
          (IdUsuario, IdTela, PodeVer, NivelAcesso, CriadoEm)
        VALUES
          (@idUsuario, @idTelaInicio, 1, 'W', SYSUTCDATETIME());
      `;

      await runQuery(insertTelaInicioSql, (request) => {
        request.input('idUsuario', userId);
        request.input('idTelaInicio', 1); // <-- ID da tela INICIO na dimTelasApp
      });

      // 3) Empresas
      if (Array.isArray(empresasCodigos) && empresasCodigos.length) {
        const empresasSql = `
          INSERT INTO dbo.UsuariosEmpresasApp (IdUsuario, IdEmpresa)
          SELECT @idUsuario, e.Id
          FROM dbo.EmpresasApp e
          WHERE e.CodigoEmpresa IN (${empresasCodigos
            .map((_, i) => `@emp${i}`)
            .join(',')});
        `;
        await runQuery(empresasSql, (request) => {
          request.input('idUsuario', userId);
          empresasCodigos.forEach((cod, i) => {
            request.input(`emp${i}`, cod);
          });
        });
      }

      // 4) Perfis
      if (Array.isArray(perfisCodigos) && perfisCodigos.length) {
        const perfisSql = `
          INSERT INTO dbo.UsuariosPerfisApp (IdUsuario, IdPerfil)
          SELECT @idUsuario, p.Id
          FROM dbo.PerfisApp p
          WHERE p.CodigoPerfil IN (${perfisCodigos
            .map((_, i) => `@perf${i}`)
            .join(',')});
        `;
        await runQuery(perfisSql, (request) => {
          request.input('idUsuario', userId);
          perfisCodigos.forEach((cod, i) => {
            request.input(`perf${i}`, cod);
          });
        });
      }

      res.status(201).json({ id: userId });
    } catch (e) {
      console.error('Erro POST /api/v1/usuarios:', e);
      res
        .status(500)
        .json({ error: 'Erro ao criar usuário', detail: e.message });
    }
  }
);

// Atualiza dados + empresas/perfis
router.put(
  '/usuarios/:id',
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!id) return res.status(400).json({ error: 'Id inválido' });

      const { nome, email, ativo, empresasCodigos, perfisCodigos } = req.body;

      const campos = [];
      if (nome !== undefined) campos.push('Nome = @nome');
      if (email !== undefined) campos.push('Email = @email');
      if (ativo !== undefined) campos.push('Ativo = @ativo');

      if (campos.length) {
        const updateSql = `
          UPDATE dbo.UsuariosApp
          SET ${campos.join(', ')},
              AtualizadoEm = SYSUTCDATETIME()
          WHERE Id = @id;
        `;
        await runQuery(updateSql, (request) => {
          request.input('id', id);
          if (nome !== undefined) request.input('nome', nome);
          if (email !== undefined) request.input('email', email);
          if (ativo !== undefined) request.input('ativo', ativo ? 1 : 0);
        });
      }

      // Reescreve empresas
      if (Array.isArray(empresasCodigos)) {
        await runQuery(
          'DELETE FROM dbo.UsuariosEmpresasApp WHERE IdUsuario = @id;',
          (request) => request.input('id', id)
        );

        if (empresasCodigos.length) {
          const empresasSql = `
            INSERT INTO dbo.UsuariosEmpresasApp (IdUsuario, IdEmpresa)
            SELECT @idUsuario, e.Id
            FROM dbo.EmpresasApp e
            WHERE e.CodigoEmpresa IN (${empresasCodigos
              .map((_, i) => `@emp${i}`)
              .join(',')});
          `;
          await runQuery(empresasSql, (request) => {
            request.input('idUsuario', id);
            empresasCodigos.forEach((cod, i) => {
              request.input(`emp${i}`, cod);
            });
          });
        }
      }

      // Reescreve perfis
      if (Array.isArray(perfisCodigos)) {
        await runQuery(
          'DELETE FROM dbo.UsuariosPerfisApp WHERE IdUsuario = @id;',
          (request) => request.input('id', id)
        );

        if (perfisCodigos.length) {
          const perfisSql = `
            INSERT INTO dbo.UsuariosPerfisApp (IdUsuario, IdPerfil)
            SELECT @idUsuario, p.Id
            FROM dbo.PerfisApp p
            WHERE p.CodigoPerfil IN (${perfisCodigos
              .map((_, i) => `@perf${i}`)
              .join(',')});
          `;
          await runQuery(perfisSql, (request) => {
            request.input('idUsuario', id);
            perfisCodigos.forEach((cod, i) => {
              request.input(`perf${i}`, cod);
            });
          });
        }
      }

      res.json({ ok: true });
    } catch (e) {
      console.error('Erro PUT /api/v1/usuarios/:id:', e);
      res
        .status(500)
        .json({ error: 'Erro ao atualizar usuário', detail: e.message });
    }
  }
);

// Troca de senha
router.put(
  '/usuarios/:id/senha',
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { novaSenha } = req.body || {};

      if (!id || !novaSenha) {
        return res
          .status(400)
          .json({ error: 'Id e novaSenha são obrigatórios' });
      }

      const sql = `
        UPDATE dbo.UsuariosApp
        SET SenhaHash = @senha, AtualizadoEm = SYSUTCDATETIME()
        WHERE Id = @id;
      `;
      await runQuery(sql, (request) => {
        request.input('id', id);
        request.input('senha', novaSenha); // depois vira hash
      });

      res.json({ ok: true });
    } catch (e) {
      console.error('Erro PUT /api/v1/usuarios/:id/senha:', e);
      res
        .status(500)
        .json({ error: 'Erro ao alterar senha', detail: e.message });
    }
  }
);

module.exports = router;