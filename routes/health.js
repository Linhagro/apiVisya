// src/routes/health.js
const express = require('express');
const router = express.Router();
const { getPoolWithRetry, runQuery } = require('../db');
const { CTE_PARCEIRO_REGIAO } = require('../helpers/ctes');

const GOOGLE_KEY = process.env.GEOCODING;
const TOMTOM_KEY = process.env.TOMTOM_TRAFFIC_KEY;

/* ================== HEALTH ================== */

// GET /api/v1/health
router.get('/health', async (req, res) => {
  const status = {};

  status.ping = 'ok';

  try {
    const pool = await getPoolWithRetry();
    const r = await pool.request().query(`
      SELECT TOP 1 DB_NAME() AS db, SCHEMA_NAME() AS schemaName FROM sys.objects
    `);
    status.db = r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.db = 'erro: ' + e.message;
  }

  status.geocode = GOOGLE_KEY
    ? 'ok'
    : 'chave GEOCODING ausente';
  status.tomtom = TOMTOM_KEY
    ? 'ok'
    : 'chave TOMTOM_TRAFFIC_KEY ausente';

  try {
    const r = await runQuery(
      `
      SELECT TOP 1
        p.ParceiroCodigo,
        p.ParceiroNome
      FROM dbo.dimParceiroSkw p
      INNER JOIN dbo.fatVendas f
        ON f.ParceiroCodigo = p.ParceiroCodigo
       AND f.DataVenda >= DATEADD(YEAR, -3, CAST(GETDATE() AS date))
      WHERE p.ParceiroCodigo <> 0;
      `,
      () => {}
    );
    status.logistica_clientes =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.logistica_clientes = 'erro: ' + e.message;
  }

  try {
    const r = await runQuery(
      `
      SELECT TOP 1 CODVEND, NOME_VENDEDOR
      FROM dbo.dimCarteiraSKW
      WHERE CODVEND IS NOT NULL AND CODVEND <> 0;
      `,
      () => {}
    );
    status.vendedores =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.vendedores = 'erro: ' + e.message;
  }

  try {
    const r = await runQuery(
      `
      ${CTE_PARCEIRO_REGIAO}
      SELECT TOP 1 f.NUFIN
      FROM dbo.fatFinanceiroSkwReceita f
      LEFT JOIN ParceiroRegiao pr
        ON f.CODPARC = pr.ParceiroCodigo;
      `,
      () => {}
    );
    status.inadimplencia =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.inadimplencia = 'erro: ' + e.message;
  }

  try {
    const r = await runQuery(
      `
      SELECT TOP 1
        c.CODVEND,
        c.CODPARC,
        p.ParceiroNome
      FROM dbo.dimCarteiraSKW c
      LEFT JOIN dbo.dimParceiroSkw p
        ON p.ParceiroCodigo = c.CODPARC;
      `,
      () => {}
    );
    status.carteira =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.carteira = 'erro: ' + e.message;
  }

  try {
    const r = await runQuery(
      `
      SELECT TOP 1 IdDespesa
      FROM dbo.dimDespesasVisya;
      `,
      () => {}
    );
    status.despesas =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.despesas = 'erro: ' + e.message;
  }

  try {
    const r = await runQuery(
      `
      SELECT TOP 1 ValorVenda
      FROM dbo.fatVendas;
      `,
      () => {}
    );
    status.vendas =
      r.recordset.length > 0 ? 'ok' : 'sem dados';
  } catch (e) {
    status.vendas = 'erro: ' + e.message;
  }

  const tudoOk = Object.values(status).every(
    v => typeof v === 'string' && v.startsWith('ok')
  );

  res.status(tudoOk ? 200 : 207).json({
    status: tudoOk ? 'ok' : 'parcial',
    checks: status
  });
});

module.exports = router;
