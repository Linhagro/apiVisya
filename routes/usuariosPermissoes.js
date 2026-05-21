// src/routes/usuariosPermissoes.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');

/* ================== PERMISSÕES DE TELAS POR USUÁRIO ================== */

// GET /api/v1/usuarios/:id/telas-permissoes
router.get(
  '/usuarios/:id/telas-permissoes',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const idUsuario = parseInt(req.params.id, 10);
      if (!idUsuario) {
        return res.status(400).json({ error: 'Id de usuário inválido' });
      }

      const sql = `
        SELECT
          ftp.IdTela                 AS idTela,
          t.Modulo                   AS modulo,
          t.CodigoTela               AS codigoTela,
          t.NomeTela                 AS nomeTela,
          t.Rota                     AS rota,
          ftp.NivelAcesso            AS nivelAcesso,           -- 'N', 'R', 'W'
          ftp.DescricaoNivelAcesso   AS descricaoNivelAcesso,
          ftp.PodeVer                AS podeVer                -- compatibilidade
        FROM dbo.fatUsuariosTelasPermissoes ftp
        JOIN dbo.dimTelasApp t
          ON t.Id = ftp.IdTela
        WHERE ftp.IdUsuario = @idUsuario;
      `;

      const result = await runQuery(sql, (request) => {
        request.input('idUsuario', idUsuario);
      });

      res.json({ permissoes: result.recordset });
    } catch (e) {
      console.error('Erro GET /api/v1/usuarios/:id/telas-permissoes:', e);
      res.status(500).json({
        error: 'Erro ao buscar permissões de telas do usuário',
        detail: e.message
      });
    }
  }
);

// PUT /api/v1/usuarios/:id/telas-permissoes
// Body: { permissoes: [ { telaId, nivelAcesso } ] }
router.put(
  '/usuarios/:id/telas-permissoes',
  authMiddleware,
  authorize({ perfis: ['ADMIN'] }),
  async (req, res) => {
    try {
      const idUsuario = parseInt(req.params.id, 10);
      const { permissoes } = req.body || {};

      if (!idUsuario) {
        return res.status(400).json({ error: 'Id de usuário inválido' });
      }

      if (!Array.isArray(permissoes)) {
        return res.status(400).json({ error: 'permissoes deve ser array' });
      }

      // Normaliza lista: só aceita N/R/W
      const permissoesFiltradas = permissoes
        .filter((p) => p && p.telaId != null)
        .map((p) => {
          const nivel = (p.nivelAcesso || '').toUpperCase();
          const nivelValido = ['N', 'R', 'W'].includes(nivel) ? nivel : 'N';
          return {
            telaId: p.telaId,
            nivelAcesso: nivelValido
          };
        });

      // Remove permissões antigas desse usuário
      await runQuery(
        'DELETE FROM dbo.fatUsuariosTelasPermissoes WHERE IdUsuario = @idUsuario;',
        (request) => {
          request.input('idUsuario', idUsuario);
        }
      );

      // Insere novas permissões
      if (permissoesFiltradas.length) {
        const values = permissoesFiltradas
          .map((_, i) => `(@idUsuario, @tela${i}, @nivel${i}, @podeVer${i})`)
          .join(', ');

        const sqlInsert = `
          INSERT INTO dbo.fatUsuariosTelasPermissoes
            (IdUsuario, IdTela, NivelAcesso, PodeVer)
          VALUES
            ${values};
        `;

        await runQuery(sqlInsert, (request) => {
          request.input('idUsuario', idUsuario);
          permissoesFiltradas.forEach((p, i) => {
            request.input(`tela${i}`, p.telaId);
            request.input(`nivel${i}`, p.nivelAcesso);
            // compat: PodeVer = 1 quando nivel != 'N'
            request.input(`podeVer${i}`, p.nivelAcesso === 'N' ? 0 : 1);
          });
        });
      }

      // Busca snapshot final para retornar como "log" da alteração
      const sqlSelectFinal = `
        SELECT
          ftp.IdTela                 AS idTela,
          t.Modulo                   AS modulo,
          t.CodigoTela               AS codigoTela,
          t.NomeTela                 AS nomeTela,
          t.Rota                     AS rota,
          ftp.NivelAcesso            AS nivelAcesso,
          ftp.DescricaoNivelAcesso   AS descricaoNivelAcesso,
          ftp.PodeVer                AS podeVer
        FROM dbo.fatUsuariosTelasPermissoes ftp
        JOIN dbo.dimTelasApp t
          ON t.Id = ftp.IdTela
        WHERE ftp.IdUsuario = @idUsuario;
      `;

      const resultFinal = await runQuery(sqlSelectFinal, (request) => {
        request.input('idUsuario', idUsuario);
      });

      const permissoesFinais = resultFinal.recordset || [];

      // Retorna ok + snapshot das permissões
      res.json({
        ok: true,
        usuarioId: idUsuario,
        permissoes: permissoesFinais
      });
    } catch (e) {
      console.error('Erro PUT /api/v1/usuarios/:id/telas-permissoes:', e);
      res.status(500).json({
        error: 'Erro ao salvar permissões de telas do usuário',
        detail: e.message
      });
    }
  }
);

module.exports = router;