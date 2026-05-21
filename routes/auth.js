const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');
const jwt = require('jsonwebtoken');
const { logAcesso } = require('../helpers/audit');

/**
 * POST /api/v1/auth/login
 * Body: { email, senha }
 */
router.post('/auth/login', async (req, res) => {
  try {
    const { email, senha } = req.body || {};

    if (!email || !senha) {
      return res.status(400).json({ error: 'Email e senha são obrigatórios' });
    }

    // 1) Busca usuário + empresas + perfis + IDs de vendedor
    const sqlUsuario = `
      SELECT
        u.Id              AS id,
        u.Nome            AS nome,
        u.Email           AS email,
        u.SenhaHash       AS senha_hash,
        u.Ativo           AS ativo,
        u.IdVendedorErp   AS id_vendedor_erp,
        u.IdVendedorCrm   AS id_vendedor_crm,
        dv.nomeVendedor   AS nome_vendedor,
        dv.codigoIntegracao AS codigo_integracao_vendedor,
        e.Id              AS empresa_id,
        e.CodigoEmpresa   AS empresa_codigo,
        e.NomeEmpresa     AS empresa_nome,
        p.Id              AS perfil_id,
        p.CodigoPerfil    AS perfil_codigo,
        p.NomePerfil      AS perfil_nome
      FROM dbo.UsuariosApp u
      LEFT JOIN dbo.dimVendedor         dv ON dv.id = u.IdVendedorCrm
      LEFT JOIN dbo.UsuariosEmpresasApp ue ON ue.IdUsuario = u.Id
      LEFT JOIN dbo.EmpresasApp         e  ON e.Id = ue.IdEmpresa
      LEFT JOIN dbo.UsuariosPerfisApp   up ON up.IdUsuario = u.Id
      LEFT JOIN dbo.PerfisApp           p  ON p.Id = up.IdPerfil
      WHERE u.Email = @email;
    `;

    const resultUsuario = await runQuery(sqlUsuario, request => {
      request.input('email', email);
    });

    const rows = resultUsuario.recordset || [];
    if (!rows.length) {
      await logAcesso({
        email,
        usuarioId: null,
        ip: req.ip,
        metodo: req.method,
        rota: req.originalUrl,
        acao: 'LOGIN_FALHA',
        detalhes: { motivo: 'usuario_nao_encontrado' }
      });
      return res.status(401).json({ error: 'Credenciais inválidas' });
    }

    const first = rows[0];

    if (!first.ativo) {
      await logAcesso({
        email: first.email,
        usuarioId: first.id,
        ip: req.ip,
        metodo: req.method,
        rota: req.originalUrl,
        acao: 'LOGIN_FALHA',
        detalhes: { motivo: 'usuario_inativo' }
      });
      return res.status(403).json({ error: 'Usuário inativo' });
    }

    // TODO: substituir comparação simples por hash (bcrypt) em produção
    if (senha !== first.senha_hash) {
      await logAcesso({
        email: first.email,
        usuarioId: first.id,
        ip: req.ip,
        metodo: req.method,
        rota: req.originalUrl,
        acao: 'LOGIN_FALHA',
        detalhes: { motivo: 'senha_incorreta' }
      });
      return res.status(401).json({ error: 'Credenciais inválidas' });
    }

    // 2) Empresas estruturadas + códigos (compatibilidade)
    const empresasMap = new Map();
    for (const r of rows) {
      if (r.empresa_id && !empresasMap.has(r.empresa_id)) {
        empresasMap.set(r.empresa_id, {
          id: r.empresa_id,
          codigo: r.empresa_codigo,
          nome: r.empresa_nome
        });
      }
    }
    const empresasDetalhadas = Array.from(empresasMap.values());
    const empresasCodigos = empresasDetalhadas
      .map(e => e.codigo)
      .filter(Boolean);

    // 3) Perfis estruturados + códigos
    const perfisMap = new Map();
    for (const r of rows) {
      if (r.perfil_id && !perfisMap.has(r.perfil_id)) {
        perfisMap.set(r.perfil_id, {
          id: r.perfil_id,
          codigo: r.perfil_codigo,
          nome: r.perfil_nome
        });
      }
    }
    const perfisDetalhados = Array.from(perfisMap.values());
    const perfisCodigos = perfisDetalhados
      .map(p => p.codigo)
      .filter(Boolean);

    // 4) Telas por usuário, com nível de acesso
    const sqlTelas = `
      SELECT
        t.Id                    AS tela_id,
        t.Modulo                AS tela_modulo,
        t.CodigoTela            AS tela_codigo,
        t.NomeTela              AS tela_nome,
        t.Rota                  AS tela_rota,
        t.Ativo                 AS tela_ativo,
        utp.PodeVer             AS tela_pode_ver,
        utp.NivelAcesso         AS tela_nivel_acesso,
        utp.DescricaoNivelAcesso AS tela_desc_nivel_acesso
      FROM dbo.fatUsuariosTelasPermissoes utp
      JOIN dbo.dimTelasApp t ON t.Id = utp.IdTela
      WHERE utp.IdUsuario = @usuarioId
        AND utp.NivelAcesso <> 'N';
    `;

    const resultTelas = await runQuery(sqlTelas, request => {
      request.input('usuarioId', first.id);
    });

    const telasRows = resultTelas.recordset || [];
    const telas = telasRows.map(r => ({
      id: r.tela_id,
      codigo: r.tela_codigo,
      modulo: r.tela_modulo,
      nome: r.tela_nome,
      rota: r.tela_rota,
      ativo: !!r.tela_ativo,
      // compatibilidade antiga
      podeVer: r.tela_nivel_acesso !== 'N',
      // novo modelo robusto
      nivelAcesso: r.tela_nivel_acesso,
      descricaoNivelAcesso: r.tela_desc_nivel_acesso
    }));

    // 5) Grupos do usuário (se existirem)
    const sqlGrupos = `
      SELECT
        g.Id         AS grupo_id,
        g.Nome       AS grupo_nome,
        g.Descricao  AS grupo_descricao,
        g.Empresa    AS grupo_empresa,
        g.Ativo      AS grupo_ativo
      FROM dbo.fatGruposUsuariosMembros gm
      JOIN dbo.dimGruposUsuarios g ON g.Id = gm.IdGrupo
      WHERE gm.IdUsuario = @usuarioId;
    `;

    const resultGrupos = await runQuery(sqlGrupos, request => {
      request.input('usuarioId', first.id);
    });

    const gruposRows = resultGrupos.recordset || [];
    const gruposMap = new Map();
    for (const g of gruposRows) {
      if (!gruposMap.has(g.grupo_id)) {
        gruposMap.set(g.grupo_id, {
          id: g.grupo_id,
          nome: g.grupo_nome,
          descricao: g.grupo_descricao,
          empresa: g.grupo_empresa,
          ativo: !!g.grupo_ativo
        });
      }
    }
    const grupos = Array.from(gruposMap.values());

    // 6) Payload rico para o front: usuário + empresas + perfis + telas com nível
    const payloadUsuario = {
      sub: first.id,
      email: first.email,
      nome: first.nome,

      // NOVOS CAMPOS (vendedor)
      idVendedorErp: first.id_vendedor_erp || null,
      idVendedorCrm: first.id_vendedor_crm || null,
      nomeVendedor: first.nome_vendedor || null,
      codigoIntegracaoVendedor: first.codigo_integracao_vendedor || null,

      // compatibilidade com payload antigo
      empresas: empresasCodigos,
      perfis: perfisCodigos,

      // novos campos detalhados
      empresasDetalhadas,
      perfisDetalhados,
      grupos,
      telas
    };

    // 7) Token (mantendo campos principais + vendedor)
    const token = jwt.sign(
      {
        sub: payloadUsuario.sub,
        email: payloadUsuario.email,
        nome: payloadUsuario.nome,
        empresas: payloadUsuario.empresas,
        perfis: payloadUsuario.perfis,
        idVendedorErp: payloadUsuario.idVendedorErp,
        idVendedorCrm: payloadUsuario.idVendedorCrm
      },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    await logAcesso({
      email: first.email,
      usuarioId: first.id,
      ip: req.ip,
      metodo: req.method,
      rota: req.originalUrl,
      acao: 'LOGIN_SUCESSO',
      detalhes: {
        empresas: payloadUsuario.empresas,
        perfis: payloadUsuario.perfis,
        idVendedorErp: payloadUsuario.idVendedorErp,
        idVendedorCrm: payloadUsuario.idVendedorCrm
      }
    });

    res.json({
      token,
      usuario: payloadUsuario
    });
  } catch (e) {
    console.error('Erro POST /api/v1/auth/login:', e);
    res.status(500).json({
      error: 'Erro ao autenticar',
      detail: e.message
    });
  }
});

module.exports = router;