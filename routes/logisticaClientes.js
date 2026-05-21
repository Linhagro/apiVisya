// src/routes/clientes.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== CLIENTES (teste de conexão real) ================== */

// GET /api/v1/clientes
router.get('/clientes', async (req, res) => {
  try {
    const nomeFiltro = (req.query.nome || '').trim();

    const sqlBase = `
      SELECT DISTINCT
        p.ParceiroCodigo         AS codigo,
        p.ParceiroNome           AS nome,
        p.ParceiroCidade         AS cidade,
        p.ParceiroUFSigla        AS uf
      FROM dbo.dimParceiroSkw p
      INNER JOIN dbo.fatVendas f
        ON f.ParceiroCodigo = p.ParceiroCodigo
       AND f.DataVenda >= DATEADD(YEAR, -3, CAST(GETDATE() AS date))
      WHERE p.ParceiroCodigo <> 0
    `;

    const sqlQuery = nomeFiltro
      ? sqlBase +
        ' AND p.ParceiroNome LIKE @nome ORDER BY p.ParceiroNome;'
      : sqlBase + ' ORDER BY p.ParceiroNome;';

    const result = await runQuery(sqlQuery, request => {
      if (nomeFiltro) {
        request.input('nome', `%${nomeFiltro}%`);
      }
    });

    res.json({
      total: result.recordset.length,
      clientes: result.recordset
    });
  } catch (e) {
    console.error('Erro GET /api/v1/clientes:', e);
    res.status(500).json({
      error: 'Erro ao buscar clientes',
      detail: e.message
    });
  }
});

/* ================== CLIENTES LOGÍSTICA ================== */

// GET /api/v1/logistica/clientes
router.get('/logistica/clientes', async (req, res) => {
  try {
    const nomeFiltro = (req.query.nome || '').trim();

    const sqlBase = `
      SELECT DISTINCT
        p.ParceiroCodigo         AS codigo,
        p.ParceiroNome           AS nome,
        p.ParceiroLogradouro     AS logradouro,
        ISNULL(p.ParceiroEnderecoNumero, 0) AS numero,
        p.ParceiroBairro         AS bairro,
        p.ParceiroCidade         AS cidade,
        p.ParceiroUFSigla        AS uf,
        p.ParceiroCEP            AS cep,
        p.ParceiroLatitude       AS lat,
        p.ParceiroLongitude      AS lng
      FROM dbo.dimParceiroSkw p
      INNER JOIN dbo.fatVendas f
        ON f.ParceiroCodigo = p.ParceiroCodigo
       AND f.DataVenda >= DATEADD(YEAR, -3, CAST(GETDATE() AS date))
      WHERE p.ParceiroCodigo <> 0
    `;

    const sqlQuery = nomeFiltro
      ? sqlBase +
        ' AND p.ParceiroNome LIKE @nome ORDER BY p.ParceiroNome;'
      : sqlBase + ' ORDER BY p.ParceiroNome;';

    console.log('[SQL CLIENTES] sqlQuery=', sqlQuery);

    const result = await runQuery(sqlQuery, request => {
      if (nomeFiltro) {
        request.input('nome', `%${nomeFiltro}%`);
      }
    });

    const clientes = result.recordset.map(r => {
      const nomeLimpo = (r.nome || '')
        .replace(/\s+/g, ' ')
        .replace(/^\d+\s*-\s*[\d\.\,]+\s*/i, '')
        .trim();

      const enderecoPartes = [
        r.logradouro && String(r.logradouro).trim(),
        r.numero && String(r.numero).trim(),
        r.bairro && `Bairro ${String(r.bairro).trim()}`,
        r.cidade && String(r.cidade).trim(),
        r.uf && String(r.uf).trim(),
        r.cep && String(r.cep).trim()
      ].filter(Boolean);

      const latNum =
        r.lat !== null && !isNaN(parseFloat(r.lat))
          ? parseFloat(r.lat)
          : null;
      const lngNum =
        r.lng !== null && !isNaN(parseFloat(r.lng))
          ? parseFloat(r.lng)
          : null;

      return {
        id: r.codigo,
        codigo: r.codigo,
        nome: nomeLimpo || '<SEM NOME>',
        endereco:
          enderecoPartes.length > 0
            ? enderecoPartes.join(', ')
            : '<SEM ENDERECO>',
        lat: latNum,
        lng: lngNum
      };
    });

    res.json({ clientes });
  } catch (e) {
    console.error('Erro GET /api/v1/logistica/clientes:', e);
    res.status(500).json({
      error: 'Erro ao buscar clientes',
      detail: e.message
    });
  }
});

module.exports = router;
