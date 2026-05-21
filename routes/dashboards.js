// src/routes/dashboards.js
const express = require('express');
const router = express.Router();
const { getPoolWithRetry } = require('../db');
const { authorize } = require('../middleware/auth');
const { logAuditGenerico } = require('../helpers/auditoria');


// GET /api/v1/dashboards
// Exemplo: /api/v1/dashboards?empresa=LITHOPLANT
router.get('/dashboards', authorize(), async (req, res) => {
  try {
    const empresa = req.query.empresa;

    if (!empresa) {
      return res
        .status(400)
        .json({ error: 'Parâmetro "empresa" é obrigatório.' });
    }

    // usuário vindo do JWT (preenchido pelo middleware authorize)
    const usuarioToken = req.user || {};
    const emailUsuario = (usuarioToken.email || '').toLowerCase();
    const perfisUsuario = Array.isArray(usuarioToken.perfis)
      ? usuarioToken.perfis
      : [];
    const isAdmin = perfisUsuario.includes('ADMIN');

    const pool = await getPoolWithRetry();

    // 1) Busca dashboards ativos por empresa
    const rsDash = await pool
      .request()
      .input('empresa', empresa)
      .query(`
        SELECT
          d.Id,
          d.Empresa,
          d.Titulo,
          d.DescricaoCurta,
          d.DescricaoLonga,
          d.IconEmoji,
          d.Url,
          d.Frequencia,
          d.Ativo
        FROM dbo.Dashboards d
        WHERE d.Ativo = 1
          AND d.Empresa = @empresa
        ORDER BY d.Titulo;
      `);

    const dashboards = rsDash.recordset;

    if (!dashboards || dashboards.length === 0) {
      console.log('API /dashboards: nenhum dashboard para empresa', empresa);
      return res.json({ dashboards: [] });
    }

    const ids = dashboards.map(d => d.Id);

    // 2) Busca perfis permitidos
    const rsPerfis = await pool
      .request()
      .input('ids', ids.join(',')) // tratamos com STRING_SPLIT
      .query(`
        SELECT DashboardId, PerfilCodigo
        FROM dbo.DashboardPerfis
        WHERE DashboardId IN (
          SELECT value
          FROM STRING_SPLIT(@ids, ',')
        );
      `);

    // 3) Busca usuários (e-mails) permitidos (VIP)
    const rsUsuarios = await pool
      .request()
      .input('ids', ids.join(','))
      .query(`
        SELECT DashboardId, UsuarioEmail
        FROM dbo.DashboardUsuarios
        WHERE DashboardId IN (
          SELECT value
          FROM STRING_SPLIT(@ids, ',')
        );
      `);

    // 4) Monta lookup em memória
    const perfisPorDashboard = {};
    rsPerfis.recordset.forEach(row => {
      if (!perfisPorDashboard[row.DashboardId]) {
        perfisPorDashboard[row.DashboardId] = [];
      }
      perfisPorDashboard[row.DashboardId].push(row.PerfilCodigo);
    });

    const usuariosPorDashboard = {};
    rsUsuarios.recordset.forEach(row => {
      const dashId = row.DashboardId;
      if (!usuariosPorDashboard[dashId]) {
        usuariosPorDashboard[dashId] = [];
      }
      if (row.UsuarioEmail) {
        usuariosPorDashboard[dashId].push(row.UsuarioEmail.toLowerCase());
      }
    });

    // 5) Enriquecer cada dashboard
    let dashboardsOut = dashboards.map(d => ({
      id: d.Id,
      empresa: d.Empresa,
      titulo: d.Titulo,
      descricaoCurta: d.DescricaoCurta,
      descricaoLonga: d.DescricaoLonga,
      iconEmoji: d.IconEmoji,
      url: d.Url,
      frequencia: d.Frequencia,
      ativo: d.Ativo === true || d.Ativo === 1,
      perfisPermitidos: perfisPorDashboard[d.Id] || [],
      usuariosPermitidos: usuariosPorDashboard[d.Id] || []
    }));

    // DEBUG: ver como está o VIP do João Paulo (quando existir)
    const debugJoao = dashboardsOut.find(d => d.id === 'litho-joao-paulo');
    console.log('DEBUG litho-joao-paulo:', debugJoao);

    // 6) Filtrar pelo usuário logado
    if (!isAdmin) {
      dashboardsOut = dashboardsOut.filter(d => {
        const usuarios = d.usuariosPermitidos || [];
        const perfisDash = d.perfisPermitidos || [];

        // 1) Se tem lista de usuários permitidos (VIP), só eles veem
        if (usuarios.length > 0) {
          return usuarios.includes(emailUsuario);
        }

        // 2) Se não tem usuários restritos, usa perfil
        if (perfisDash.length > 0) {
          // se algum perfil do usuário está na lista de perfisPermitidos
          return perfisDash.some(p => perfisUsuario.includes(p));
        }

        // 3) Sem restrição configurada: ninguém vê (mais seguro)
        return false;
      });
    }

    // Log da resposta final para debug
    console.log('API /dashboards resposta:', {
      usuario: usuarioToken,
      empresa,
      quantidade: dashboardsOut.length,
      ids: dashboardsOut.map(d => d.id)
    });

    // (Opcional) audit de consulta de metadata
    try {
      await logAuditGenerico(pool, {
        entidade: 'dashboard-metadata',
        entidadeId: null,
        acao: 'READ_LIST',
        usuarioEmail: usuarioToken.email || null,
        empresa,
        detalhes: { quantidade: dashboardsOut.length }
      });
    } catch (auditErr) {
      console.warn('Falha ao registrar audit de dashboards:', auditErr);
    }

    return res.json({ dashboards: dashboardsOut });
  } catch (e) {
    console.error('Erro GET /api/v1/dashboards:', e);
    return res
      .status(500)
      .json({ error: 'Erro ao buscar dashboards', detail: e.message });
  }
});

module.exports = router;
