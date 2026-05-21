const express = require('express');
const router = express.Router();
const { runQuery, sql } = require('../db');


// GET /api/v1/carteira-analytics
router.get('/carteira-analytics', async (req, res) => {
  try {
    const codvend = req.query.codvend ? parseInt(req.query.codvend, 10) : null;
    const vendedor = req.query.vendedor || null;
    const codparc = req.query.codparc ? parseInt(req.query.codparc, 10) : null;
    const cliente = req.query.cliente || null;
    const cidade = req.query.cidade || null;
    const cultura = req.query.cultura ? req.query.cultura.toUpperCase() : null;
    const dtInicio = req.query.dtInicio || null;
    const dtFim = req.query.dtFim || null;

    const pageRaw = req.query.page ? parseInt(req.query.page, 10) : 1;
    const pageSizeRaw = req.query.pageSize ? parseInt(req.query.pageSize, 10) : 1000;

    const safePage = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const safePageSize = Number.isNaN(pageSizeRaw) || pageSizeRaw < 1 ? 1000 : pageSizeRaw;

    const MAX_PAGE_SIZE = 1000;
    const finalPageSize = Math.min(safePageSize, MAX_PAGE_SIZE);
    const offset = (safePage - 1) * finalPageSize;

    if (
      (codvend !== null && Number.isNaN(codvend)) ||
      (codparc !== null && Number.isNaN(codparc))
    ) {
      return res.status(400).json({
        error: 'Parâmetros "codvend" e "codparc", se enviados, devem ser numéricos.'
      });
    }

    const sqlPrincipal = `
;WITH UltimaVendaCliente AS (
  SELECT
    v.ParceiroCodigo AS CODPARC,
    MAX(v.DataVenda) AS UltimaDataVenda
  FROM dbo.fatVendas v
  WHERE v.EmpresaCodigo BETWEEN 30 AND 39
    AND v.ValorVenda > 0
  GROUP BY
    v.ParceiroCodigo
),
DocumentoPorCodparcDireto AS (
  SELECT
    TRY_CAST(pn.codigoIntegracao AS int) AS CODPARC,
    pn.cnpj,
    pn.cpf,
    CASE
      WHEN pn.cnpj IS NOT NULL AND LTRIM(RTRIM(pn.cnpj)) <> ''
        THEN REPLACE(REPLACE(REPLACE(REPLACE(pn.cnpj, '.', ''), '-', ''), '/', ''), ' ', '')
      WHEN pn.cpf IS NOT NULL AND LTRIM(RTRIM(pn.cpf)) <> ''
        THEN REPLACE(REPLACE(REPLACE(REPLACE(pn.cpf, '.', ''), '-', ''), '/', ''), ' ', '')
      ELSE NULL
    END AS DocumentoLimpo,
    ROW_NUMBER() OVER (
      PARTITION BY TRY_CAST(pn.codigoIntegracao AS int)
      ORDER BY pn.id DESC
    ) AS rnDoc
  FROM dbo.dimParceiroNegocio pn
  WHERE pn.codigoIntegracao IS NOT NULL
    AND TRY_CAST(pn.codigoIntegracao AS int) IS NOT NULL
),
NomeNormPorCodparc AS (
  SELECT
    c.CODPARC,
    UPPER(LTRIM(RTRIM(ISNULL(c.NOME_CLIENTE, '')))) AS NomeNorm
  FROM dbo.dimCarteiraSKW c
),
DocumentoPorNome AS (
  SELECT
    nn.NomeNorm,
    MAX(d.DocumentoLimpo) AS DocumentoLimpoNome
  FROM NomeNormPorCodparc nn
  INNER JOIN DocumentoPorCodparcDireto d
    ON d.CODPARC = nn.CODPARC AND d.rnDoc = 1
  WHERE d.DocumentoLimpo IS NOT NULL
    AND nn.NomeNorm <> ''
  GROUP BY nn.NomeNorm
),
DocumentoPorCodparc AS (
  SELECT
    nn.CODPARC,
    COALESCE(d.DocumentoLimpo, dn.DocumentoLimpoNome) AS DocumentoLimpo
  FROM NomeNormPorCodparc nn
  LEFT JOIN DocumentoPorCodparcDireto d
    ON d.CODPARC = nn.CODPARC AND d.rnDoc = 1
  LEFT JOIN DocumentoPorNome dn
    ON dn.NomeNorm = nn.NomeNorm
),
VendasCarteira AS (
  SELECT
    c.CODVEND,
    c.NOME_VENDEDOR,
    c.CODPARC,
    c.NOME_CLIENTE,
    c.CODEMP,
    c.DTLIM,
    c.LIMCRED,
    c.CarteiraClassificacao,
    c.MotivoLinhagro,
    uv.UltimaDataVenda,
    v.NroUnico,
    v.NumeroNota,
    v.DataVenda,
    v.VendedorCodigo AS VendedorPedido,
    SUM(v.ValorVenda) AS ValorTotalVenda
  FROM dbo.dimCarteiraSKW c
  LEFT JOIN UltimaVendaCliente uv
    ON uv.CODPARC = c.CODPARC
  LEFT JOIN dbo.fatVendas v
    ON v.ParceiroCodigo = c.CODPARC
   AND v.EmpresaCodigo BETWEEN 30 AND 39
   AND v.ValorVenda > 0
  GROUP BY
    c.CODVEND,
    c.NOME_VENDEDOR,
    c.CODPARC,
    c.NOME_CLIENTE,
    c.CODEMP,
    c.DTLIM,
    c.LIMCRED,
    c.CarteiraClassificacao,
    c.MotivoLinhagro,
    uv.UltimaDataVenda,
    v.NroUnico,
    v.NumeroNota,
    v.DataVenda,
    v.VendedorCodigo
),
UltimaVendaCarteira AS (
  SELECT
    vc.*,
    ROW_NUMBER() OVER (
      PARTITION BY vc.CODVEND, vc.CODPARC
      ORDER BY vc.DataVenda DESC, vc.NroUnico DESC
    ) AS rn
  FROM VendasCarteira vc
),
UltimaAtividade AS (
  SELECT
    a.nmCliente,
    a.idCliente,
    a.idAtividade,
    a.dtLancamento,
    a.dtInicial,
    a.dtFinal,
    a.latitude,
    a.longitude,
    a.nmAssunto,
    a.nmObservacao,
    ROW_NUMBER() OVER (
      PARTITION BY a.nmCliente
      ORDER BY a.dtLancamento DESC, a.idAtividade DESC
    ) AS rn
  FROM dbo.fatAtividadesApiA2WFreeSimples a
  WHERE a.idStatus = 3
    AND (@dtInicio IS NULL OR a.dtLancamento >= @dtInicio)
    AND (@dtFim IS NULL OR a.dtLancamento < DATEADD(DAY, 1, @dtFim))
),
TotalHistoricoCliente AS (
  SELECT
    v.ParceiroCodigo AS CODPARC,
    SUM(v.ValorVenda) AS LTV
  FROM dbo.fatVendas v
  WHERE v.EmpresaCodigo BETWEEN 30 AND 39
    AND v.ValorVenda > 0
  GROUP BY
    v.ParceiroCodigo
),
TotaisPorAnoCliente AS (
  SELECT
    v.ParceiroCodigo AS CODPARC,
    YEAR(v.DataVenda) AS Ano,
    SUM(v.ValorVenda) AS TotalAno
  FROM dbo.fatVendas v
  WHERE v.EmpresaCodigo BETWEEN 30 AND 39
    AND v.ValorVenda > 0
    AND YEAR(v.DataVenda) >= 2024
  GROUP BY
    v.ParceiroCodigo,
    YEAR(v.DataVenda)
),
TotaisAnoPivot AS (
  SELECT
    CODPARC,
    ISNULL([2024], 0) AS Total_2024,
    ISNULL([2025], 0) AS Total_2025,
    ISNULL([2026], 0) AS Total_2026
  FROM TotaisPorAnoCliente
  PIVOT (
    SUM(TotalAno)
    FOR Ano IN ([2024],[2025],[2026])
  ) AS p
),
CulturasResumo AS (
  SELECT
    dcs.CODPARC,
    COUNT(DISTINCT dcs.COD_CULTURA) AS QtdeCulturasDistintas,
    COUNT(*) AS QtdeRegistrosCultura
  FROM dbo.dimCulturaSkw dcs
  GROUP BY
    dcs.CODPARC
),
DadosCarteira AS (
  SELECT
    CASE
      WHEN (u.CODVEND IS NULL OR u.CODVEND = 0) THEN 45
      ELSE u.CODVEND
    END AS CODVEND,
    CASE
      WHEN (u.CODVEND IS NULL OR u.CODVEND = 0) THEN 'LINHAGRO'
      WHEN u.NOME_VENDEDOR IS NULL OR LTRIM(RTRIM(u.NOME_VENDEDOR)) = '' THEN 'LINHAGRO'
      ELSE u.NOME_VENDEDOR
    END AS NOME_VENDEDOR,
    u.CODPARC,
    u.NOME_CLIENTE,
    u.CODEMP,
    u.DTLIM,
    u.LIMCRED,
    CASE
      WHEN (u.CODVEND IS NULL OR u.CODVEND = 0) THEN 'LINHAGRO'
      ELSE ISNULL(NULLIF(LTRIM(RTRIM(u.CarteiraClassificacao)), ''), 'VENDEDOR')
    END AS CarteiraClassificacao,
    CASE
      WHEN u.MotivoLinhagro IS NOT NULL AND LTRIM(RTRIM(u.MotivoLinhagro)) <> '' THEN u.MotivoLinhagro
      WHEN u.CODVEND IS NULL OR u.CODVEND = 0 THEN 'SEM_VENDEDOR'
      ELSE 'VENDEDOR_ATIVO'
    END AS MotivoLinhagro,
    u.UltimaDataVenda,
    p.ParceiroCodigo,
    p.ParceiroNome,
    p.ParceiroEnderecoCodigo,
    p.ParceiroEnderecoNumero,
    p.ParceiroEnderecoCompl,
    p.ParceiroBairroCodigo,
    p.ParceiroCidadeCodigo,
    p.ParceiroRegiaoCodigo,
    p.ParceiroCEP,
    p.ParceiroTelefone,
    p.ParceiroEmail,
    p.ParceiroLatitude,
    p.ParceiroLongitude,
    p.ParceiroLogradouro,
    p.ParceiroBairro,
    p.ParceiroCidade,
    p.ParceiroUFSigla,
    p.ParceiroUF_NUM,
    u.NroUnico,
    u.NumeroNota,
    u.DataVenda,
    u.ValorTotalVenda,
    u.VendedorPedido AS VendedorQueVendeuCodigo,
    vdim.NOMEVENDEDOR AS VendedorQueVendeuNome,
    vdim.CARGO AS CargoVendedorQueVendeu,
    a.idAtividade AS IdAtividadeUltima,
    a.dtLancamento AS DtLancamentoUltimaAtividade,
    a.dtInicial AS DtInicialUltimaAtividade,
    a.nmAssunto AS AssuntoUltimaAtividade,
    a.nmObservacao AS ObservacaoUltimaAtividade,
    cr.QtdeCulturasDistintas,
    cr.QtdeRegistrosCultura,
    th.LTV AS LTV,
    tay.Total_2024,
    tay.Total_2025,
    tay.Total_2026,
    doc.DocumentoLimpo,
    CASE
      WHEN doc.DocumentoLimpo IS NOT NULL THEN 'DOC:' + doc.DocumentoLimpo
      ELSE 'NOME:' + UPPER(LTRIM(RTRIM(ISNULL(u.NOME_CLIENTE, ''))))
    END AS ChaveCliente
  FROM UltimaVendaCarteira u
  LEFT JOIN dbo.dimParceiroSkw p
       ON p.ParceiroCodigo = u.CODPARC
  LEFT JOIN dbo.dimVendedorSKW vdim
       ON vdim.CODIGOVENDEDOR = u.VendedorPedido
  LEFT JOIN UltimaAtividade a
       ON a.nmCliente = u.NOME_CLIENTE
      AND a.rn = 1
  LEFT JOIN TotalHistoricoCliente th
       ON th.CODPARC = u.CODPARC
  LEFT JOIN CulturasResumo cr
       ON cr.CODPARC = u.CODPARC
  LEFT JOIN TotaisAnoPivot tay
       ON tay.CODPARC = u.CODPARC
  LEFT JOIN DocumentoPorCodparc doc
       ON doc.CODPARC = u.CODPARC
  WHERE u.rn = 1
    AND (
      u.CODVEND IS NULL
      OR u.CODVEND = 0
      OR u.NOME_VENDEDOR IS NOT NULL
    )
    AND (@codvend IS NULL OR
         (CASE
            WHEN (u.CODVEND IS NULL OR u.CODVEND = 0) THEN 45
            ELSE u.CODVEND
          END) = @codvend)
    AND (@vendedor IS NULL OR
         (CASE
            WHEN (u.CODVEND IS NULL OR u.CODVEND = 0) THEN 'LINHAGRO'
            WHEN u.NOME_VENDEDOR IS NULL OR LTRIM(RTRIM(u.NOME_VENDEDOR)) = '' THEN 'LINHAGRO'
            ELSE u.NOME_VENDEDOR
          END) LIKE '%' + @vendedor + '%')
    AND (@codparc IS NULL OR u.CODPARC = @codparc)
    AND (@cliente IS NULL OR u.NOME_CLIENTE LIKE '%' + @cliente + '%')
    AND (@cidade IS NULL OR UPPER(p.ParceiroCidade) LIKE '%' + UPPER(@cidade) + '%')
    AND (
      @cultura IS NULL OR EXISTS (
        SELECT 1
        FROM dbo.dimCulturaSkw cx
        WHERE cx.CODPARC = u.CODPARC
          AND UPPER(cx.NOME_CULTURA) LIKE '%' + UPPER(@cultura) + '%'
      )
    )
),
DadosUnificados AS (
  SELECT
    dc.*,
    ROW_NUMBER() OVER (
      PARTITION BY dc.CODVEND, dc.ChaveCliente
      ORDER BY
        CASE WHEN dc.UltimaDataVenda IS NOT NULL THEN 0 ELSE 1 END,
        dc.UltimaDataVenda DESC,
        dc.CODPARC ASC
    ) AS rnCliente,
    COUNT(*) OVER (
      PARTITION BY dc.CODVEND, dc.ChaveCliente
    ) AS QtdePropriedades
  FROM DadosCarteira dc
),
DadosPrincipais AS (
  SELECT *
  FROM DadosUnificados
  WHERE rnCliente = 1
)
SELECT
  COUNT(*) OVER() AS total_count,
  ROW_NUMBER() OVER (
    ORDER BY
      UPPER(NOME_VENDEDOR),
      NOME_CLIENTE
  ) AS rn,
  *
FROM DadosPrincipais
ORDER BY
  UPPER(NOME_VENDEDOR),
  NOME_CLIENTE
OFFSET @offset ROWS
FETCH NEXT @pageSize ROWS ONLY;
    `;

    const resultPrincipal = await runQuery(
      sqlPrincipal,
      request => {
        request.input('codvend', sql.Int, codvend);
        request.input('vendedor', sql.NVarChar(100), vendedor);
        request.input('codparc', sql.Int, codparc);
        request.input('cliente', sql.NVarChar(200), cliente);
        request.input('cidade', sql.NVarChar(200), cidade);
        request.input('cultura', sql.NVarChar(100), cultura);
        request.input('dtInicio', sql.DateTime2, dtInicio);
        request.input('dtFim', sql.DateTime2, dtFim);
        request.input('offset', sql.Int, offset);
        request.input('pageSize', sql.Int, finalPageSize);
      },
      {
        requestTimeout: 120000
      }
    );

    const rows = resultPrincipal.recordset || [];
    const totalCount = rows.length > 0 ? rows[0].total_count : 0;
    const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / finalPageSize);

    if (rows.length === 0) {
      return res.json({
        carteiraAnalytics: [],
        culturas: {},
        pagination: {
          page: safePage,
          pageSize: finalPageSize,
          totalCount,
          totalPages,
          hasNextPage: false,
          hasPrevPage: safePage > 1
        }
      });
    }

    const codparcsPrincipais = [...new Set(
      rows.map(r => r.CODPARC).filter(c => c !== null && c !== undefined)
    )];

    let propriedadesPorChave = {};
    let todosCodparcs = new Set(codparcsPrincipais);

    if (codparcsPrincipais.length > 0) {
      const paramsNamesProp = codparcsPrincipais.map((_, i) => `@pp${i}`).join(',');

      const sqlPropriedades = `
;WITH DocumentoPorCodparcDireto AS (
  SELECT
    TRY_CAST(pn.codigoIntegracao AS int) AS CODPARC,
    CASE
      WHEN pn.cnpj IS NOT NULL AND LTRIM(RTRIM(pn.cnpj)) <> ''
        THEN REPLACE(REPLACE(REPLACE(REPLACE(pn.cnpj, '.', ''), '-', ''), '/', ''), ' ', '')
      WHEN pn.cpf IS NOT NULL AND LTRIM(RTRIM(pn.cpf)) <> ''
        THEN REPLACE(REPLACE(REPLACE(REPLACE(pn.cpf, '.', ''), '-', ''), '/', ''), ' ', '')
      ELSE NULL
    END AS DocumentoLimpo,
    ROW_NUMBER() OVER (
      PARTITION BY TRY_CAST(pn.codigoIntegracao AS int)
      ORDER BY pn.id DESC
    ) AS rnDoc
  FROM dbo.dimParceiroNegocio pn
  WHERE pn.codigoIntegracao IS NOT NULL
    AND TRY_CAST(pn.codigoIntegracao AS int) IS NOT NULL
),
NomeNormPorCodparc AS (
  SELECT
    c.CODPARC,
    UPPER(LTRIM(RTRIM(ISNULL(c.NOME_CLIENTE, '')))) AS NomeNorm
  FROM dbo.dimCarteiraSKW c
),
DocumentoPorNome AS (
  SELECT
    nn.NomeNorm,
    MAX(d.DocumentoLimpo) AS DocumentoLimpoNome
  FROM NomeNormPorCodparc nn
  INNER JOIN DocumentoPorCodparcDireto d
    ON d.CODPARC = nn.CODPARC AND d.rnDoc = 1
  WHERE d.DocumentoLimpo IS NOT NULL
    AND nn.NomeNorm <> ''
  GROUP BY nn.NomeNorm
),
DocumentoPorCodparc AS (
  SELECT
    nn.CODPARC,
    COALESCE(d.DocumentoLimpo, dn.DocumentoLimpoNome) AS DocumentoLimpo
  FROM NomeNormPorCodparc nn
  LEFT JOIN DocumentoPorCodparcDireto d
    ON d.CODPARC = nn.CODPARC AND d.rnDoc = 1
  LEFT JOIN DocumentoPorNome dn
    ON dn.NomeNorm = nn.NomeNorm
),
ChavesPorCodparc AS (
  SELECT DISTINCT
    c.CODPARC,
    CASE
      WHEN (c.CODVEND IS NULL OR c.CODVEND = 0) THEN 45
      ELSE c.CODVEND
    END AS CODVEND,
    c.NOME_CLIENTE,
    CASE
      WHEN d.DocumentoLimpo IS NOT NULL THEN 'DOC:' + d.DocumentoLimpo
      ELSE 'NOME:' + UPPER(LTRIM(RTRIM(ISNULL(c.NOME_CLIENTE, ''))))
    END AS ChaveCliente
  FROM dbo.dimCarteiraSKW c
  LEFT JOIN DocumentoPorCodparc d ON d.CODPARC = c.CODPARC
),
ChavesAlvo AS (
  SELECT DISTINCT
    CODVEND,
    ChaveCliente
  FROM ChavesPorCodparc
  WHERE CODPARC IN (${paramsNamesProp})
)
SELECT DISTINCT
  ca.CODVEND,
  ca.ChaveCliente,
  cp.CODPARC,
  cp.NOME_CLIENTE,
  p.ParceiroLogradouro,
  p.ParceiroEnderecoNumero,
  p.ParceiroEnderecoCompl,
  p.ParceiroBairro,
  p.ParceiroCidade,
  p.ParceiroUFSigla,
  p.ParceiroCEP,
  p.ParceiroTelefone,
  p.ParceiroEmail,
  p.ParceiroLatitude,
  p.ParceiroLongitude
FROM ChavesAlvo ca
INNER JOIN ChavesPorCodparc cp
  ON cp.CODVEND = ca.CODVEND AND cp.ChaveCliente = ca.ChaveCliente
LEFT JOIN dbo.dimParceiroSkw p ON p.ParceiroCodigo = cp.CODPARC
ORDER BY ca.CODVEND, ca.ChaveCliente, cp.CODPARC;
      `;

      const resultPropriedades = await runQuery(
        sqlPropriedades,
        request => {
          codparcsPrincipais.forEach((codparcItem, index) => {
            request.input(`pp${index}`, sql.Int, codparcItem);
          });
        },
        {
          requestTimeout: 60000
        }
      );

      (resultPropriedades.recordset || []).forEach(p => {
        const key = `${p.CODVEND}||${p.ChaveCliente}`;
        if (!propriedadesPorChave[key]) propriedadesPorChave[key] = [];
        propriedadesPorChave[key].push({
          CODPARC: p.CODPARC,
          NOME_CLIENTE: p.NOME_CLIENTE,
          ParceiroLogradouro: p.ParceiroLogradouro,
          ParceiroEnderecoNumero: p.ParceiroEnderecoNumero,
          ParceiroEnderecoCompl: p.ParceiroEnderecoCompl,
          ParceiroBairro: p.ParceiroBairro,
          ParceiroCidade: p.ParceiroCidade,
          ParceiroUFSigla: p.ParceiroUFSigla,
          ParceiroCEP: p.ParceiroCEP,
          ParceiroTelefone: p.ParceiroTelefone,
          ParceiroEmail: p.ParceiroEmail,
          ParceiroLatitude: p.ParceiroLatitude,
          ParceiroLongitude: p.ParceiroLongitude
        });
        if (p.CODPARC != null) todosCodparcs.add(p.CODPARC);
      });
    }

    const codparcsTodos = [...todosCodparcs];
    let culturasPorCliente = {};
    if (codparcsTodos.length > 0) {
      const paramsNames = codparcsTodos.map((_, i) => `@p${i}`).join(',');

      const sqlCulturas = `
        SELECT
          CODPARC,
          COD_CULTURA,
          NOME_CULTURA,
          AREA_PLANTADA,
          CODAREA,
          DT_PLANTIO,
          VLRHA_CUL,
          CODROTA,
          PESHAIR,
          IRRIGACAO,
          LATITUDE,
          LONGITUDE,
          CODSV,
          CODVEND
        FROM dbo.dimCulturaSkw
        WHERE CODPARC IN (${paramsNames});
      `;

      const resultCulturas = await runQuery(
        sqlCulturas,
        request => {
          codparcsTodos.forEach((codparcItem, index) => {
            request.input(`p${index}`, sql.Int, codparcItem);
          });
        },
        {
          requestTimeout: 60000
        }
      );

      culturasPorCliente = resultCulturas.recordset.reduce((acc, row) => {
        const key = row.CODPARC;
        if (!acc[key]) acc[key] = [];
        acc[key].push(row);
        return acc;
      }, {});
    }

    const carteiraAnalytics = rows.map(row => {
      const { total_count, rn, ...rest } = row;
      const chaveKey = `${row.CODVEND}||${row.ChaveCliente}`;
      const propriedades = propriedadesPorChave[chaveKey] || [];

      const codparcsCliente = new Set();
      if (row.CODPARC != null) codparcsCliente.add(row.CODPARC);
      propriedades.forEach(p => {
        if (p.CODPARC != null) codparcsCliente.add(p.CODPARC);
      });

      const culturasCliente = [];
      const culturasVistas = new Set();
      codparcsCliente.forEach(cp => {
        (culturasPorCliente[cp] || []).forEach(c => {
          const dedupKey = `${c.CODPARC}||${c.COD_CULTURA}||${c.CODAREA}`;
          if (!culturasVistas.has(dedupKey)) {
            culturasVistas.add(dedupKey);
            culturasCliente.push(c);
          }
        });
      });

      const culturasDistintas = new Set(
        culturasCliente
          .map(c => c.COD_CULTURA)
          .filter(v => v !== null && v !== undefined)
      ).size;

      return {
        ...rest,
        QtdeCulturasDistintas: culturasDistintas || rest.QtdeCulturasDistintas || 0,
        culturas: culturasCliente,
        propriedades
      };
    });

    res.json({
      carteiraAnalytics,
      pagination: {
        page: safePage,
        pageSize: finalPageSize,
        totalCount,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1
      }
    });
  } catch (e) {
    console.error('Erro GET /api/v1/carteira-analytics:', e);
    const status = e.code === 'ETIMEOUT' ? 504 : 500;
    res.status(status).json({
      error: 'Erro ao buscar carteira analytics',
      code: e.code || null,
      detail: e.message
    });
  }
});

module.exports = router;