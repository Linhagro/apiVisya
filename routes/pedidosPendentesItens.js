// src/routes/pedidosPendentesItens.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

/**
 * GET /api/v1/pedidos-pendentes-itens
 *
 * Filtros opcionais:
 *  - nunota  (int)
 *  - codemp  (int)
 *  - codparc (int)
 *  - codvend (int)
 */
router.get('/pedidos-pendentes-itens', async (req, res) => {
  try {
    const nunota  = req.query.nunota  ? parseInt(req.query.nunota, 10)  : null;
    const codEmp  = req.query.codemp  ? parseInt(req.query.codemp, 10)  : null;
    const codParc = req.query.codparc ? parseInt(req.query.codparc, 10) : null;
    const codVend = req.query.codvend ? parseInt(req.query.codvend, 10) : null;

    let sqlBase = `
      SELECT
        -- Cabeçalho
        cab.NUNOTA,
        cab.NUMNOTA,
        cab.CODPARC,
        cab.NOME_CLIENTE,
        cab.CODVEND,
        cab.NOME_VENDEDOR,
        cab.CODEMP,
        cab.DTNEG,
        cab.TIPMOV,
        cab.CODTIPOPER,
        cab.CODTIPVENDA,
        cab.PENDENTE,
        -- Itens
        it.SEQUENCIA,
        it.CODPROD,
        it.DESCRPROD,
        it.COMPLDESC,
        it.PESOBRUTO,
        it.PESOLIQ,
        it.ALTURA,
        it.LARGURA,
        it.ESPESSURA,
        it.M3_CALC,
        it.M3_ERP,
        it.CODGRUPOPROD,
        it.NOMEGRUPOPRODUTO,
        it.QTDNEG,
        it.VLRUNIT,
        it.VLRTOT,
        it.VLRDESC,
        it.ITEM_PENDENTE
      FROM dbo.fatVendasPendentes       cab
      JOIN dbo.fatVendasPendentesItens  it
        ON it.NUNOTA = cab.NUNOTA
      WHERE 1 = 1
    `;

    const params = [];

    if (nunota && !Number.isNaN(nunota)) {
      sqlBase += ' AND cab.NUNOTA = @nunota';
      params.push({ name: 'nunota', value: nunota });
    }

    if (codEmp && !Number.isNaN(codEmp)) {
      sqlBase += ' AND cab.CODEMP = @codemp';
      params.push({ name: 'codemp', value: codEmp });
    }

    if (codParc && !Number.isNaN(codParc)) {
      sqlBase += ' AND cab.CODPARC = @codparc';
      params.push({ name: 'codparc', value: codParc });
    }

    if (codVend && !Number.isNaN(codVend)) {
      sqlBase += ' AND cab.CODVEND = @codvend';
      params.push({ name: 'codvend', value: codVend });
    }

    sqlBase += `
      ORDER BY
        cab.NUNOTA,
        it.SEQUENCIA;
    `;

    console.log('[API] /api/v1/pedidos-pendentes-itens SQL:\n', sqlBase);

    const result = await runQuery(sqlBase, request => {
      params.forEach(p => request.input(p.name, p.value));
    });

    const rows = result.recordset || [];

    // Agrupar por NUNOTA (pedido) com array de itens
    const pedidosMap = new Map();

    for (const row of rows) {
      const id = row.NUNOTA;

      if (!pedidosMap.has(id)) {
        pedidosMap.set(id, {
          nunota: row.NUNOTA,
          numnota: row.NUMNOTA,
          codparc: row.CODPARC,
          nomeCliente: row.NOME_CLIENTE,
          codvend: row.CODVEND,
          nomeVendedor: row.NOME_VENDEDOR,
          codemp: row.CODEMP,
          dtneg: row.DTNEG,
          tipmov: row.TIPMOV,
          codtipoper: row.CODTIPOPER,
          codtipvenda: row.CODTIPVENDA,
          pendente: row.PENDENTE,
          itens: []
        });
      }

      pedidosMap.get(id).itens.push({
        sequencia: row.SEQUENCIA,
        codprod: row.CODPROD,
        descrprod: row.DESCRPROD,
        compldesc: row.COMPLDESC,
        pesobruto: row.PESOBRUTO,
        pesoliq: row.PESOLIQ,
        altura: row.ALTURA,
        largura: row.LARGURA,
        espessura: row.ESPESSURA,
        m3_calc: row.M3_CALC,
        m3_erp: row.M3_ERP,
        codgrupoprod: row.CODGRUPOPROD,
        nomeGrupoProduto: row.NOMEGRUPOPRODUTO,
        qtdneg: row.QTDNEG,
        vlrunit: row.VLRUNIT,
        vlrtot: row.VLRTOT,
        vlrdesc: row.VLRDESC,
        itemPendente: row.ITEM_PENDENTE
      });
    }

    const pedidos = Array.from(pedidosMap.values());

    res.json({ pedidos });
  } catch (e) {
    console.error('Erro GET /api/v1/pedidos-pendentes-itens:', e);
    res.status(500).json({
      error: 'Erro ao buscar pedidos pendentes com itens',
      detail: e.message
    });
  }
});

module.exports = router;