const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/* ================== DESPESAS FINANCEIRO ================== */

// GET /api/v1/despesas-financeiro
router.get('/despesas-financeiro', async (req, res) => {
  try {
    const empresa = (req.query.empresa || '').toString();
    let sqlBusca = `
      SELECT 
        Id, NUFIN, NUMNOTA, CODPARC, CODEMP, CODTIPOPER, RECDESP, DESDOBRAMENTO, 
        NURENEG, CODNAT, NOME_NATUREZA, NUFTC, CODCENCUS, CODCTABCOINT, CODTIPTIT, 
        ORIGEM, NUNOTA, PROVISAO, VLRDESDOB, DTENTSAI, DHBAIXA, DTVENC, CODVEND, 
        HISTORICO 
      FROM dbo.fatFinanceiroSkwDespesa 
      WHERE RECDESP = -1 
        AND PROVISAO = 'N'
        AND DTVENC >= '2026-01-01'
    `;

    if (empresa === 'linhagro') {
      sqlBusca += ' AND CODEMP BETWEEN 30 AND 39';
    } else if (empresa === 'lithoplant') {
      sqlBusca += ' AND CODEMP IN (80, 81)';
    } else {
      sqlBusca += ' AND (CODEMP BETWEEN 30 AND 39 OR CODEMP IN (80,81))';
    }

    sqlBusca += ' ORDER BY DTVENC, NUFIN, DESDOBRAMENTO;';

    const result = await runQuery(sqlBusca);
    res.json({ despesas: result.recordset });
  } catch (e) {
    console.error('Erro GET /api/v1/despesas-financeiro:', e);
    res.status(500).json({ error: 'Erro ao buscar despesas financeiro', detail: e.message });
  }
});

module.exports = router;