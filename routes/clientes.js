// src/routes/clientes.js
const express = require('express');
const router = express.Router();
const sql = require('mssql');
const { runQuery } = require('../db');

console.log('Carregando rotas de CLIENTES (dimParceiroNegocio)');

function onlyDigits(v) {
  return String(v || '').replace(/\D/g, '').trim();
}

function normalizePage(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function trimOrNull(v) {
  const s = v == null ? '' : String(v).trim();
  return s === '' ? null : s;
}

function mapClienteCanonico(r) {
  const codigoIntegracao = trimOrNull(r.codigoIntegracao);
  const cpf = onlyDigits(r.cpf);
  const cnpj = onlyDigits(r.cnpj);
  const cpfCnpj = cnpj || cpf || null;

  let chavePrincipal = null;
  let temChaveForte = false;

  if (codigoIntegracao) {
    chavePrincipal = { tipo: 'codigoIntegracao', valor: codigoIntegracao };
    temChaveForte = true;
  } else if (cpfCnpj) {
    chavePrincipal = { tipo: 'cpfCnpj', valor: cpfCnpj };
    temChaveForte = true;
  } else if (trimOrNull(r.emailPrincipal)) {
    chavePrincipal = { tipo: 'email', valor: trimOrNull(r.emailPrincipal) };
  } else if (trimOrNull(r.celularPrincipal) || trimOrNull(r.telefonePrincipal)) {
    chavePrincipal = {
      tipo: 'telefone',
      valor: trimOrNull(r.celularPrincipal) || trimOrNull(r.telefonePrincipal)
    };
  } else if (trimOrNull(r.nomeFantasia || r.nomeRazaoSocial)) {
    chavePrincipal = {
      tipo: 'nome',
      valor: trimOrNull(r.nomeFantasia || r.nomeRazaoSocial)
    };
  }

  return {
    id: r.id,
    codigoIntegracao,
    nomeRazaoSocial: r.nomeRazaoSocial,
    nomeFantasia: r.nomeFantasia,
    nomeExibicao: r.nomeFantasia || r.nomeRazaoSocial || '<SEM NOME>',
    tipoPessoaCadastro: r.tipoPessoaCadastro,
    cnpj: r.cnpj,
    cpf: r.cpf,
    cpfCnpj,
    inscEstadual: r.inscEstadual,
    rg: r.rg,
    dataNascimento: r.dataNascimento,
    tipoParceiroNegocio: r.tipoParceiroNegocio,
    flagCooperado: r.flagCooperado,
    condPagtoErp: r.condPagtoErp,
    pnAgrupador: r.pnAgrupador,
    statusMovimento: r.statusMovimento,
    cadastroConcluido: r.cadastroConcluido,
    statusLead: r.statusLead,
    nomeContatoPrincipal: r.nomeContatoPrincipal,
    telefonePrincipal: r.telefonePrincipal,
    celularPrincipal: r.celularPrincipal,
    emailPrincipal: r.emailPrincipal,
    faxPrincipal: r.faxPrincipal,
    dtCriacao: r.dtCriacao,
    dtAtualizacaoBD: r.dtAtualizacaoBD,

    temChaveForte,
    chavePrincipal,

    entrega: {
      pais: r.paisEntrega,
      cidade: r.cidadeEntrega,
      uf: r.ufEntrega,
      municipio: r.municipioEntrega,
      tipoLogradouro: r.tipoLogradouroEntrega,
      logradouro: r.enderecoLogradEntrega,
      bairro: r.bairroEntrega,
      numero: r.numeroEndEntrega,
      complemento: r.complementoEntrega,
      cep: r.cepEntrega
    },
    cobranca: {
      pais: r.paisCobranca,
      cidade: r.cidadeCobranca,
      uf: r.ufCobranca,
      municipio: r.municipioCobranca,
      tipoLogradouro: r.tipoLogradouroCobranca,
      logradouro: r.enderecoLogradCobranca,
      bairro: r.bairroCobranca,
      numero: r.numeroEndCobranca,
      complemento: r.complementoCobranca,
      cep: r.cepCobranca
    }
  };
}

/* ============ LISTA PAGINADA ============ */
// GET /api/v1/clientes?page=1&pageSize=50&nome=...&codigoIntegracao=...&cpfCnpj=...&tipoParceiroNegocio=...&statusMovimento=...
router.get('/clientes', async (req, res) => {
  console.log('>>> HIT GET /api/v1/clientes, url=', req.url);

  try {
    const page = normalizePage(req.query.page, 1);
    const pageSize = Math.min(normalizePage(req.query.pageSize, 50), 200);
    const offset = (page - 1) * pageSize;

    const nome = (req.query.nome || '').trim();
    const codigoIntegracao = (req.query.codigoIntegracao || '').trim();
    const cpfCnpj = onlyDigits(req.query.cpfCnpj || '');
    const tipoParceiroNegocio = (req.query.tipoParceiroNegocio || '').trim();
    const statusMovimento = (req.query.statusMovimento || '').trim();
    const cadastroConcluido = (req.query.cadastroConcluido || '').trim();
    const statusLead = (req.query.statusLead || '').trim();

    const filtros = [];
    const bind = (request) => {
      request.input('offset', sql.Int, offset);
      request.input('pageSize', sql.Int, pageSize);

      if (nome) request.input('nome', sql.VarChar, `%${nome}%`);
      if (codigoIntegracao) request.input('codigoIntegracao', sql.VarChar, codigoIntegracao);
      if (cpfCnpj) request.input('cpfCnpj', sql.VarChar, cpfCnpj);
      if (tipoParceiroNegocio) request.input('tipoParceiroNegocio', sql.VarChar, tipoParceiroNegocio);
      if (statusMovimento) request.input('statusMovimento', sql.Int, parseInt(statusMovimento, 10));
      if (cadastroConcluido !== '') request.input('cadastroConcluido', sql.Bit, cadastroConcluido === 'true');
      if (statusLead !== '') request.input('statusLead', sql.Bit, statusLead === 'true');
    };

    if (nome) {
      filtros.push(`(pn.nomeRazaoSocial LIKE @nome OR pn.nomeFantasia LIKE @nome)`);
    }
    if (codigoIntegracao) {
      filtros.push(`pn.codigoIntegracao = @codigoIntegracao`);
    }
    if (cpfCnpj) {
      filtros.push(`
        REPLACE(REPLACE(REPLACE(REPLACE(ISNULL(pn.cnpj, pn.cpf), '.', ''), '-', ''), '/', ''), ' ', '') = @cpfCnpj
      `);
    }
    if (tipoParceiroNegocio) {
      filtros.push(`pn.tipoParceiroNegocio = @tipoParceiroNegocio`);
    }
    if (statusMovimento) {
      filtros.push(`pn.statusMovimento = @statusMovimento`);
    }
    if (cadastroConcluido !== '') {
      filtros.push(`pn.cadastroConcluido = @cadastroConcluido`);
    }
    if (statusLead !== '') {
      filtros.push(`pn.statusLead = @statusLead`);
    }

    const whereClause = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';

    const sqlQuery = `
      ;WITH base AS (
        SELECT
          pn.id,
          pn.codigoIntegracao,
          pn.nomeRazaoSocial,
          pn.nomeFantasia,
          pn.tipoPessoaCadastro,
          pn.cnpj,
          pn.cpf,
          pn.inscEstadual,
          pn.rg,
          pn.dataNascimento,
          pn.paisEntrega,
          pn.cidadeEntrega,
          pn.ufEntrega,
          pn.municipioEntrega,
          pn.tipoLogradouroEntrega,
          pn.enderecoLogradEntrega,
          pn.bairroEntrega,
          pn.numeroEndEntrega,
          pn.complementoEntrega,
          pn.cepEntrega,
          pn.paisCobranca,
          pn.cidadeCobranca,
          pn.ufCobranca,
          pn.municipioCobranca,
          pn.tipoLogradouroCobranca,
          pn.enderecoLogradCobranca,
          pn.bairroCobranca,
          pn.numeroEndCobranca,
          pn.complementoCobranca,
          pn.cepCobranca,
          pn.nomeContatoPrincipal,
          pn.telefonePrincipal,
          pn.celularPrincipal,
          pn.emailPrincipal,
          pn.faxPrincipal,
          pn.tipoParceiroNegocio,
          pn.flagCooperado,
          pn.condPagtoErp,
          pn.pnAgrupador,
          pn.statusMovimento,
          pn.cadastroConcluido,
          pn.statusLead,
          pn.dtCriacao,
          pn.dtAtualizacaoBD
        FROM dbo.dimParceiroNegocio pn
        ${whereClause}
      )
      SELECT *
      FROM base
      ORDER BY nomeRazaoSocial
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;

      SELECT COUNT(1) AS total
      FROM dbo.dimParceiroNegocio pn
      ${whereClause};
    `;

    const result = await runQuery(sqlQuery, bind);
    const rows = result.recordsets?.[0] || [];
    const total = result.recordsets?.[1]?.[0]?.total || 0;

    res.json({
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      clientes: rows.map(mapClienteCanonico)
    });
  } catch (e) {
    console.error('Erro GET /api/v1/clientes:', e);
    res.status(500).json({
      error: 'Erro ao buscar clientes',
      detail: e.message
    });
  }
});

/* ============ DETALHE POR ID ============ */
// GET /api/v1/clientes/:id
router.get('/clientes/:id', async (req, res) => {
  console.log('>>> HIT GET /api/v1/clientes/:id, url=', req.url);

  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'id inválido' });
    }

    const sqlQuery = `
      SELECT TOP 1
        pn.id,
        pn.codigoIntegracao,
        pn.nomeRazaoSocial,
        pn.nomeFantasia,
        pn.tipoPessoaCadastro,
        pn.cnpj,
        pn.cpf,
        pn.inscEstadual,
        pn.rg,
        pn.dataNascimento,
        pn.paisEntrega,
        pn.cidadeEntrega,
        pn.ufEntrega,
        pn.municipioEntrega,
        pn.tipoLogradouroEntrega,
        pn.enderecoLogradEntrega,
        pn.bairroEntrega,
        pn.numeroEndEntrega,
        pn.complementoEntrega,
        pn.cepEntrega,
        pn.paisCobranca,
        pn.cidadeCobranca,
        pn.ufCobranca,
        pn.municipioCobranca,
        pn.tipoLogradouroCobranca,
        pn.enderecoLogradCobranca,
        pn.bairroCobranca,
        pn.numeroEndCobranca,
        pn.complementoCobranca,
        pn.cepCobranca,
        pn.nomeContatoPrincipal,
        pn.telefonePrincipal,
        pn.celularPrincipal,
        pn.emailPrincipal,
        pn.faxPrincipal,
        pn.tipoParceiroNegocio,
        pn.flagCooperado,
        pn.condPagtoErp,
        pn.pnAgrupador,
        pn.statusMovimento,
        pn.cadastroConcluido,
        pn.statusLead,
        pn.dtCriacao,
        pn.dtAtualizacaoBD
      FROM dbo.dimParceiroNegocio pn
      WHERE pn.id = @id;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('id', sql.Int, id);
    });

    const row = result.recordset?.[0];
    if (!row) {
      return res.status(404).json({ error: 'Cliente não encontrado' });
    }

    res.json(mapClienteCanonico(row));
  } catch (e) {
    console.error('Erro GET /api/v1/clientes/:id:', e);
    res.status(500).json({
      error: 'Erro ao buscar cliente',
      detail: e.message
    });
  }
});

/* ============ LOOKUP MULTI-CHAVE ============ */
// GET /api/v1/clientes/lookup?codigoIntegracao=...&cpfCnpj=...&nome=...
router.get('/clientes/lookup', async (req, res) => {
  console.log('>>> HIT GET /api/v1/clientes/lookup, url=', req.url);

  try {
    const codigoIntegracao = (req.query.codigoIntegracao || '').trim();
    const cpfCnpj = onlyDigits(req.query.cpfCnpj || '');
    const nome = (req.query.nome || '').trim();

    if (!codigoIntegracao && !cpfCnpj && !nome) {
      return res.status(400).json({
        error: 'Informe ao menos um critério: codigoIntegracao, cpfCnpj ou nome'
      });
    }

    const filtros = [];
    const bind = (request) => {
      if (codigoIntegracao) request.input('codigoIntegracao', sql.VarChar, codigoIntegracao);
      if (cpfCnpj) request.input('cpfCnpj', sql.VarChar, cpfCnpj);
      if (nome) request.input('nome', sql.VarChar, `%${nome}%`);
    };

    if (codigoIntegracao) filtros.push(`pn.codigoIntegracao = @codigoIntegracao`);
    if (cpfCnpj) {
      filtros.push(`
        REPLACE(REPLACE(REPLACE(REPLACE(ISNULL(pn.cnpj, pn.cpf), '.', ''), '-', ''), '/', ''), ' ', '') = @cpfCnpj
      `);
    }
    if (nome) {
      filtros.push(`(pn.nomeRazaoSocial LIKE @nome OR pn.nomeFantasia LIKE @nome)`);
    }

    const sqlQuery = `
      SELECT TOP 50
        pn.id,
        pn.codigoIntegracao,
        pn.nomeRazaoSocial,
        pn.nomeFantasia,
        pn.tipoPessoaCadastro,
        pn.cnpj,
        pn.cpf,
        pn.inscEstadual,
        pn.rg,
        pn.dataNascimento,
        pn.paisEntrega,
        pn.cidadeEntrega,
        pn.ufEntrega,
        pn.municipioEntrega,
        pn.tipoLogradouroEntrega,
        pn.enderecoLogradEntrega,
        pn.bairroEntrega,
        pn.numeroEndEntrega,
        pn.complementoEntrega,
        pn.cepEntrega,
        pn.paisCobranca,
        pn.cidadeCobranca,
        pn.ufCobranca,
        pn.municipioCobranca,
        pn.tipoLogradouroCobranca,
        pn.enderecoLogradCobranca,
        pn.bairroCobranca,
        pn.numeroEndCobranca,
        pn.complementoCobranca,
        pn.cepCobranca,
        pn.nomeContatoPrincipal,
        pn.telefonePrincipal,
        pn.celularPrincipal,
        pn.emailPrincipal,
        pn.faxPrincipal,
        pn.tipoParceiroNegocio,
        pn.flagCooperado,
        pn.condPagtoErp,
        pn.pnAgrupador,
        pn.statusMovimento,
        pn.cadastroConcluido,
        pn.statusLead,
        pn.dtCriacao,
        pn.dtAtualizacaoBD
      FROM dbo.dimParceiroNegocio pn
      WHERE ${filtros.join(' OR ')}
      ORDER BY pn.nomeRazaoSocial;
    `;

    const result = await runQuery(sqlQuery, bind);

    res.json({
      total: result.recordset.length,
      clientes: result.recordset.map(mapClienteCanonico)
    });
  } catch (e) {
    console.error('Erro GET /api/v1/clientes/lookup:', e);
    res.status(500).json({
      error: 'Erro ao buscar clientes',
      detail: e.message
    });
  }
});

module.exports = router;