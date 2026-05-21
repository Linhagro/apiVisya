// src/routes/itens-pedido.js
const express = require('express');
const router = express.Router();
const { runQuery } = require('../db');

// GET /api/v1/logistica/itens-pedido?nunota=X[,Y,Z]
// Retorna itens dos pedidos com dados de peso/volume/dimensões
router.get('/logistica/itens-pedido', async (req, res) => {
  try {
    const nunotaRaw = req.query.nunota;

    if (!nunotaRaw) {
      return res.status(400).json({
        error: 'Parâmetro "nunota" é obrigatório. Informe um ou mais IDs separados por vírgula.'
      });
    }

    // Aceita múltiplos NUNOTAs separados por vírgula
    const nunotas = String(nunotaRaw)
      .split(',')
      .map(n => parseInt(n.trim(), 10))
      .filter(n => !Number.isNaN(n) && n > 0);

    if (nunotas.length === 0) {
      return res.status(400).json({
        error: 'Nenhum NUNOTA válido informado.'
      });
    }

    // Monta placeholders dinâmicos: @n0, @n1, @n2 ...
    const placeholders = nunotas.map((_, i) => `@n${i}`).join(', ');

    const sqlQuery = `
      SELECT
        it.NUNOTA,
        it.SEQUENCIA,
        it.CODPROD,
        pr.DESCRPROD,
        pr.CODGRUPOPROD,
        pr.nomeGrupoProduto,
        pr.COMPLDESC,
        it.QTDNEG                              AS quantidade,
        it.VLRTOT                              AS valorTotal,
        ISNULL(pr.PESOBRUTO, 0)                AS pesoBruto,
        ISNULL(pr.PESOLIQ,   0)                AS pesoLiq,
        pr.ALTURA,
        pr.LARGURA,
        pr.ESPESSURA,
        pr.M3,
        -- Se M3 for NULL e dimensões existirem, calcula estimativa
        CASE
          WHEN pr.M3 IS NOT NULL AND pr.M3 > 0
            THEN pr.M3
          WHEN pr.ALTURA IS NOT NULL
           AND pr.LARGURA IS NOT NULL
           AND pr.ESPESSURA IS NOT NULL
           AND pr.ALTURA > 0
           AND pr.LARGURA > 0
           AND pr.ESPESSURA > 0
            THEN (pr.ALTURA / 100.0) * (pr.LARGURA / 100.0) * (pr.ESPESSURA / 100.0)
          ELSE NULL
        END                                    AS m3Calculado,
        CASE
          WHEN pr.M3 IS NOT NULL AND pr.M3 > 0 THEN 'real'
          WHEN pr.ALTURA IS NOT NULL
           AND pr.LARGURA IS NOT NULL
           AND pr.ESPESSURA IS NOT NULL
           AND pr.ALTURA > 0
           AND pr.LARGURA > 0
           AND pr.ESPESSURA > 0 THEN 'estimado'
          ELSE 'sem_dados'
        END                                    AS origemM3
      FROM dbo.sankhya_ItensNota it   -- ajuste para o nome real da sua tabela de itens
      LEFT JOIN dbo.sankhya_Produto pr
             ON pr.CODPROD = it.CODPROD
      WHERE it.NUNOTA IN (${placeholders})
      ORDER BY it.NUNOTA, it.SEQUENCIA;
    `;

    const result = await runQuery(sqlQuery, request => {
      nunotas.forEach((n, i) => {
        request.input(`n${i}`, n);
      });
    });

    const itens = result.recordset || [];

    // Agrupa por NUNOTA para facilitar consumo no frontend
    const agrupado = {};
    itens.forEach(row => {
      const key = row.NUNOTA;
      if (!agrupado[key]) agrupado[key] = [];

      // Calcula m3 total do item (m3Calculado * quantidade)
      const m3Unit = row.m3Calculado != null ? parseFloat(row.m3Calculado) : null;
      const qtd = parseFloat(row.quantidade) || 1;
      const m3Total = m3Unit != null ? parseFloat((m3Unit * qtd).toFixed(6)) : null;
      const pesoTotal = parseFloat(((row.pesoBruto || 0) * qtd).toFixed(3));

      agrupado[key].push({
        nunota:       row.NUNOTA,
        sequencia:    row.SEQUENCIA,
        codprod:      row.CODPROD,
        descricao:    row.DESCRPROD,
        codgrupo:     row.CODGRUPOPROD,
        nomeGrupo:    row.nomeGrupoProduto,
        complemento:  row.COMPLDESC,
        quantidade:   qtd,
        valorTotal:   parseFloat(row.valorTotal) || 0,
        pesoBrutoUnit: parseFloat(row.pesoBruto) || 0,
        pesoLiqUnit:   parseFloat(row.pesoLiq) || 0,
        pesoTotalKg:  pesoTotal,
        altura:       row.ALTURA,
        largura:      row.LARGURA,
        espessura:    row.ESPESSURA,
        m3Unit:       m3Unit,
        m3Total:      m3Total,
        origemM3:     row.origemM3
      });
    });

    // Totais por pedido
    const resumoPorPedido = {};
    Object.entries(agrupado).forEach(([nunota, itensPedido]) => {
      const totalPesoKg = itensPedido.reduce((acc, i) => acc + i.pesoTotalKg, 0);
      const totalM3 = itensPedido.reduce((acc, i) => acc + (i.m3Total || 0), 0);
      const itensSemDados = itensPedido.filter(i => i.origemM3 === 'sem_dados').length;

      resumoPorPedido[nunota] = {
        nunota: parseInt(nunota, 10),
        totalItens: itensPedido.length,
        totalPesoKg: parseFloat(totalPesoKg.toFixed(3)),
        totalM3: parseFloat(totalM3.toFixed(6)),
        itensSemDadosVolume: itensSemDados,
        itens: itensPedido
      };
    });

    res.json({
      pedidos: Object.values(resumoPorPedido),
      meta: {
        nunotasConsultados: nunotas,
        nunotasRetornados: Object.keys(resumoPorPedido).map(Number),
        totalItens: itens.length
      }
    });
  } catch (e) {
    console.error('Erro GET /logistica/itens-pedido:', e);
    res.status(500).json({
      error: 'Erro ao buscar itens do pedido',
      detail: e.message
    });
  }
});

module.exports = router;
