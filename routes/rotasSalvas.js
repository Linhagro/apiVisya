// src/routes/rotasSalvas.js
const express = require('express');
const router = express.Router();
const { runQuery, getPoolWithRetry, sql } = require('../db');

/* ===========================================================
   VISYA · Logística · ROTAS SALVAS · BACKEND
   ===========================================================
   Endpoints (todos sob /api/v1):
     POST   /rotas-salvas           cria rota + paradas
     GET    /rotas-salvas           lista (filtros opcionais)
     GET    /rotas-salvas/:id       detalhes + paradas
     PUT    /rotas-salvas/:id       atualiza (substitui paradas)
     DELETE /rotas-salvas/:id       exclui (cascade nas paradas)
     PATCH  /rotas-salvas/:id/arquivar    arquiva/desarquiva
     GET    /rotas-salvas/:id/status      cruza nunotas → status atual
   =========================================================== */

/* --------------------- helpers --------------------- */

function emailDoHeader(req) {
  return (req.headers['x-usuario-email'] || '').toString().trim() || null;
}

function asInt(v, def = null) {
  if (v == null || v === '') return def;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

function asBool(v, def = false) {
  if (v == null) return def;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  if (['1', 'true', 'sim', 's', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'nao', 'não', 'n', 'no'].includes(s)) return false;
  return def;
}

function asDecimalOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function asStrOrNull(v, max) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return max && s.length > max ? s.slice(0, max) : s;
}

const TIPOS_VALIDOS = new Set(['pedido', 'cliente', 'carteira', 'manual']);

function normalizarParada(p, ordem) {
  const tipo = asStrOrNull(p?.tipo, 20);
  if (!tipo || !TIPOS_VALIDOS.has(tipo)) {
    throw new Error(`Parada #${ordem}: campo "tipo" inválido. Use pedido|cliente|carteira|manual.`);
  }
  return {
    ordem: Number(ordem) || 0,
    tipo,
    nunota: asInt(p?.nunota),
    codparc: asInt(p?.codparc),
    codvend: asInt(p?.codvend),
    nome_cliente: asStrOrNull(p?.nome_cliente ?? p?.nomeCliente, 200),
    nome_vendedor: asStrOrNull(p?.nome_vendedor ?? p?.nomeVendedor, 120),
    endereco: asStrOrNull(p?.endereco, 400),
    lat: asDecimalOrNull(p?.lat),
    lng: asDecimalOrNull(p?.lng),
    peso_kg: asDecimalOrNull(p?.peso_kg ?? p?.pesoKg),
    volume_m3: asDecimalOrNull(p?.volume_m3 ?? p?.volumeM3),
    label_manual: asStrOrNull(p?.label_manual ?? p?.labelManual ?? p?.label, 300),
    chave_selecao: asStrOrNull(p?.chave_selecao ?? p?.chaveSelecao, 120)
  };
}

async function inserirParadas(transaction, idRota, paradas) {
  for (const p of paradas) {
    const req = new sql.Request(transaction);
    req.input('id_rota', sql.BigInt, idRota);
    req.input('ordem', sql.Int, p.ordem);
    req.input('tipo', sql.NVarChar(20), p.tipo);
    req.input('nunota', sql.BigInt, p.nunota);
    req.input('codparc', sql.BigInt, p.codparc);
    req.input('codvend', sql.Int, p.codvend);
    req.input('nome_cliente', sql.NVarChar(200), p.nome_cliente);
    req.input('nome_vendedor', sql.NVarChar(120), p.nome_vendedor);
    req.input('endereco', sql.NVarChar(400), p.endereco);
    req.input('lat', sql.Decimal(10, 7), p.lat);
    req.input('lng', sql.Decimal(10, 7), p.lng);
    req.input('peso_kg', sql.Decimal(14, 3), p.peso_kg);
    req.input('volume_m3', sql.Decimal(14, 4), p.volume_m3);
    req.input('label_manual', sql.NVarChar(300), p.label_manual);
    req.input('chave_selecao', sql.NVarChar(120), p.chave_selecao);

    await req.query(`
      INSERT INTO dbo.AD_ROTAS_SALVAS_PARADAS
        (id_rota, ordem, tipo, nunota, codparc, codvend,
         nome_cliente, nome_vendedor, endereco, lat, lng,
         peso_kg, volume_m3, label_manual, chave_selecao)
      VALUES
        (@id_rota, @ordem, @tipo, @nunota, @codparc, @codvend,
         @nome_cliente, @nome_vendedor, @endereco, @lat, @lng,
         @peso_kg, @volume_m3, @label_manual, @chave_selecao);
    `);
  }
}

function contarTotaisParadas(paradas) {
  const totalParadas = paradas.length;
  const totalPedidos = paradas.filter((p) => p.tipo === 'pedido' && p.nunota).length;
  return { totalParadas, totalPedidos };
}

/* ============================================================
   POST /rotas-salvas
   Body: {
     nome (obrigatório),
     origem_lat?, origem_lng?, destino_texto?,
     evitar_pedagios?, evitar_pontes?, obs?,
     paradas: [
       { ordem, tipo, nunota?, codparc?, codvend?, nome_cliente?,
         nome_vendedor?, endereco?, lat?, lng?, peso_kg?, volume_m3?,
         label_manual?, chave_selecao? }
     ]
   }
   ============================================================ */
router.post('/rotas-salvas', async (req, res) => {
  try {
    const body = req.body || {};

    const nome = asStrOrNull(body.nome, 120);
    if (!nome) {
      return res.status(400).json({ error: 'Campo "nome" é obrigatório.' });
    }

    const paradasRaw = Array.isArray(body.paradas) ? body.paradas : [];
    if (!paradasRaw.length) {
      return res.status(400).json({ error: 'A rota precisa de pelo menos 1 parada.' });
    }

    // Normaliza paradas, atribuindo ordem caso não venha
    const paradas = paradasRaw.map((p, idx) => normalizarParada(p, p?.ordem ?? (idx + 1)));

    const { totalParadas, totalPedidos } = contarTotaisParadas(paradas);

    const pool = await getPoolWithRetry();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      const reqRota = new sql.Request(transaction);
      reqRota.input('nome', sql.NVarChar(120), nome);
      reqRota.input('email_usuario', sql.NVarChar(160), emailDoHeader(req));
      reqRota.input('origem_lat', sql.Decimal(10, 7), asDecimalOrNull(body.origem_lat));
      reqRota.input('origem_lng', sql.Decimal(10, 7), asDecimalOrNull(body.origem_lng));
      reqRota.input('destino_texto', sql.NVarChar(300), asStrOrNull(body.destino_texto, 300));
      reqRota.input('evitar_pedagios', sql.Bit, asBool(body.evitar_pedagios));
      reqRota.input('evitar_pontes', sql.Bit, asBool(body.evitar_pontes));
      reqRota.input('total_paradas', sql.Int, totalParadas);
      reqRota.input('total_pedidos', sql.Int, totalPedidos);
      reqRota.input('obs', sql.NVarChar(500), asStrOrNull(body.obs, 500));

      const inserted = await reqRota.query(`
        INSERT INTO dbo.AD_ROTAS_SALVAS
          (nome, email_usuario, origem_lat, origem_lng, destino_texto,
           evitar_pedagios, evitar_pontes, total_paradas, total_pedidos, obs)
        OUTPUT INSERTED.id_rota, INSERTED.data_criacao
        VALUES
          (@nome, @email_usuario, @origem_lat, @origem_lng, @destino_texto,
           @evitar_pedagios, @evitar_pontes, @total_paradas, @total_pedidos, @obs);
      `);

      const rotaRow = inserted.recordset && inserted.recordset[0];
      if (!rotaRow || !rotaRow.id_rota) {
        await transaction.rollback();
        return res.status(500).json({ error: 'Falha ao inserir rota.' });
      }

      await inserirParadas(transaction, rotaRow.id_rota, paradas);

      await transaction.commit();

      return res.status(201).json({
        id_rota: Number(rotaRow.id_rota),
        nome,
        total_paradas: totalParadas,
        total_pedidos: totalPedidos,
        data_criacao: rotaRow.data_criacao
      });
    } catch (innerErr) {
      try { await transaction.rollback(); } catch (_) {}
      throw innerErr;
    }
  } catch (e) {
    console.error('Erro POST /rotas-salvas:', e);
    return res.status(500).json({ error: 'Erro ao salvar rota.', detail: e.message });
  }
});

/* ============================================================
   GET /rotas-salvas
   Query opcional: ?busca=texto&arquivada=0&email=...&limit=50
   ============================================================ */
router.get('/rotas-salvas', async (req, res) => {
  try {
    const busca = asStrOrNull(req.query.busca, 120);
    const arquivada = req.query.arquivada == null ? null : asBool(req.query.arquivada);
    const email = asStrOrNull(req.query.email, 160);
    const limit = Math.min(asInt(req.query.limit, 100) || 100, 500);

    const wheres = [];
    if (busca) wheres.push('r.nome LIKE @busca');
    if (arquivada !== null) wheres.push('r.arquivada = @arquivada');
    if (email) wheres.push('r.email_usuario = @email');

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

    const sqlQuery = `
      SELECT TOP (@limit)
        r.id_rota,
        r.nome,
        r.email_usuario,
        r.origem_lat,
        r.origem_lng,
        r.destino_texto,
        r.evitar_pedagios,
        r.evitar_pontes,
        r.total_paradas,
        r.total_pedidos,
        r.data_criacao,
        r.data_atualizacao,
        r.arquivada,
        r.obs
      FROM dbo.AD_ROTAS_SALVAS r
      ${whereSql}
      ORDER BY r.data_criacao DESC;
    `;

    const result = await runQuery(sqlQuery, (request) => {
      request.input('limit', sql.Int, limit);
      if (busca) request.input('busca', sql.NVarChar(140), `%${busca}%`);
      if (arquivada !== null) request.input('arquivada', sql.Bit, arquivada);
      if (email) request.input('email', sql.NVarChar(160), email);
    });

    return res.json({ rotas: result.recordset || [] });
  } catch (e) {
    console.error('Erro GET /rotas-salvas:', e);
    return res.status(500).json({ error: 'Erro ao listar rotas.', detail: e.message });
  }
});

/* ============================================================
   GET /rotas-salvas/:id  — cabeçalho + paradas
   ============================================================ */
router.get('/rotas-salvas/:id', async (req, res) => {
  try {
    const id = asInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const headerSql = `
      SELECT
        r.id_rota, r.nome, r.email_usuario, r.origem_lat, r.origem_lng,
        r.destino_texto, r.evitar_pedagios, r.evitar_pontes,
        r.total_paradas, r.total_pedidos, r.data_criacao, r.data_atualizacao,
        r.arquivada, r.obs
      FROM dbo.AD_ROTAS_SALVAS r
      WHERE r.id_rota = @id;
    `;

    const paradasSql = `
      SELECT
        p.id_parada, p.ordem, p.tipo, p.nunota, p.codparc, p.codvend,
        p.nome_cliente, p.nome_vendedor, p.endereco, p.lat, p.lng,
        p.peso_kg, p.volume_m3, p.label_manual, p.chave_selecao
      FROM dbo.AD_ROTAS_SALVAS_PARADAS p
      WHERE p.id_rota = @id
      ORDER BY p.ordem;
    `;

    const headerResult = await runQuery(headerSql, (r) => r.input('id', sql.BigInt, id));
    const rota = headerResult.recordset && headerResult.recordset[0];
    if (!rota) {
      return res.status(404).json({ error: 'Rota não encontrada.' });
    }

    const paradasResult = await runQuery(paradasSql, (r) => r.input('id', sql.BigInt, id));
    rota.paradas = paradasResult.recordset || [];

    return res.json({ rota });
  } catch (e) {
    console.error('Erro GET /rotas-salvas/:id:', e);
    return res.status(500).json({ error: 'Erro ao carregar rota.', detail: e.message });
  }
});

/* ============================================================
   PUT /rotas-salvas/:id  — atualiza nome/preferências/paradas
   Estratégia: substitui paradas inteiras se vier "paradas" no body.
   ============================================================ */
router.put('/rotas-salvas/:id', async (req, res) => {
  try {
    const id = asInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const body = req.body || {};
    const nome = asStrOrNull(body.nome, 120);
    if (!nome) {
      return res.status(400).json({ error: 'Campo "nome" é obrigatório.' });
    }

    const paradasRaw = Array.isArray(body.paradas) ? body.paradas : null;
    let paradas = null;
    let totais = null;
    if (paradasRaw) {
      if (!paradasRaw.length) {
        return res.status(400).json({ error: 'A rota precisa de pelo menos 1 parada.' });
      }
      paradas = paradasRaw.map((p, idx) => normalizarParada(p, p?.ordem ?? (idx + 1)));
      totais = contarTotaisParadas(paradas);
    }

    const pool = await getPoolWithRetry();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      // 1) Confere existência
      const checkReq = new sql.Request(transaction);
      checkReq.input('id', sql.BigInt, id);
      const exists = await checkReq.query(`SELECT 1 AS ok FROM dbo.AD_ROTAS_SALVAS WHERE id_rota = @id;`);
      if (!exists.recordset.length) {
        await transaction.rollback();
        return res.status(404).json({ error: 'Rota não encontrada.' });
      }

      // 2) Atualiza cabeçalho
      const updReq = new sql.Request(transaction);
      updReq.input('id', sql.BigInt, id);
      updReq.input('nome', sql.NVarChar(120), nome);
      updReq.input('origem_lat', sql.Decimal(10, 7), asDecimalOrNull(body.origem_lat));
      updReq.input('origem_lng', sql.Decimal(10, 7), asDecimalOrNull(body.origem_lng));
      updReq.input('destino_texto', sql.NVarChar(300), asStrOrNull(body.destino_texto, 300));
      updReq.input('evitar_pedagios', sql.Bit, asBool(body.evitar_pedagios));
      updReq.input('evitar_pontes', sql.Bit, asBool(body.evitar_pontes));
      updReq.input('obs', sql.NVarChar(500), asStrOrNull(body.obs, 500));
      updReq.input('total_paradas', sql.Int, totais ? totais.totalParadas : 0);
      updReq.input('total_pedidos', sql.Int, totais ? totais.totalPedidos : 0);

      // Se paradas vieram: atualiza totais; senão preserva os antigos
      const updTotaisSql = totais
        ? 'total_paradas = @total_paradas, total_pedidos = @total_pedidos,'
        : '';

      await updReq.query(`
        UPDATE dbo.AD_ROTAS_SALVAS
           SET nome = @nome,
               origem_lat = @origem_lat,
               origem_lng = @origem_lng,
               destino_texto = @destino_texto,
               evitar_pedagios = @evitar_pedagios,
               evitar_pontes = @evitar_pontes,
               obs = @obs,
               ${updTotaisSql}
               data_atualizacao = GETDATE()
         WHERE id_rota = @id;
      `);

      // 3) Se paradas vieram: dropa as antigas e insere as novas
      if (paradas) {
        const delReq = new sql.Request(transaction);
        delReq.input('id', sql.BigInt, id);
        await delReq.query(`DELETE FROM dbo.AD_ROTAS_SALVAS_PARADAS WHERE id_rota = @id;`);

        await inserirParadas(transaction, id, paradas);
      }

      await transaction.commit();
      return res.json({ ok: true, id_rota: id });
    } catch (innerErr) {
      try { await transaction.rollback(); } catch (_) {}
      throw innerErr;
    }
  } catch (e) {
    console.error('Erro PUT /rotas-salvas/:id:', e);
    return res.status(500).json({ error: 'Erro ao atualizar rota.', detail: e.message });
  }
});

/* ============================================================
   DELETE /rotas-salvas/:id  — exclui (cascade)
   ============================================================ */
router.delete('/rotas-salvas/:id', async (req, res) => {
  try {
    const id = asInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const result = await runQuery(
      `DELETE FROM dbo.AD_ROTAS_SALVAS WHERE id_rota = @id;`,
      (r) => r.input('id', sql.BigInt, id)
    );

    if (result.rowsAffected && result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: 'Rota não encontrada.' });
    }

    return res.json({ ok: true });
  } catch (e) {
    console.error('Erro DELETE /rotas-salvas/:id:', e);
    return res.status(500).json({ error: 'Erro ao excluir rota.', detail: e.message });
  }
});

/* ============================================================
   PATCH /rotas-salvas/:id/arquivar  — alterna arquivada
   Body: { arquivada: true|false }
   ============================================================ */
router.patch('/rotas-salvas/:id/arquivar', async (req, res) => {
  try {
    const id = asInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const arquivada = asBool(req.body?.arquivada, true);

    const result = await runQuery(
      `
      UPDATE dbo.AD_ROTAS_SALVAS
         SET arquivada = @arquivada,
             data_atualizacao = GETDATE()
       WHERE id_rota = @id;
      `,
      (r) => {
        r.input('id', sql.BigInt, id);
        r.input('arquivada', sql.Bit, arquivada);
      }
    );

    if (result.rowsAffected && result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: 'Rota não encontrada.' });
    }

    return res.json({ ok: true, arquivada });
  } catch (e) {
    console.error('Erro PATCH /rotas-salvas/:id/arquivar:', e);
    return res.status(500).json({ error: 'Erro ao arquivar.', detail: e.message });
  }
});

/* ============================================================
   GET /rotas-salvas/:id/status
   Executa a stored procedure SP_AD_ROTAS_STATUS_PEDIDOS
   Retorna: { paradas: [{id_parada, nunota, ordem, status_atual, ...}] }
   ============================================================ */
router.get('/rotas-salvas/:id/status', async (req, res) => {
  try {
    const id = asInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const result = await runQuery(
      `EXEC dbo.SP_AD_ROTAS_STATUS_PEDIDOS @id_rota = @id;`,
      (r) => r.input('id', sql.BigInt, id),
      { requestTimeout: 60000 }
    );

    return res.json({
      id_rota: id,
      verificado_em: new Date().toISOString(),
      paradas: result.recordset || []
    });
  } catch (e) {
    console.error('Erro GET /rotas-salvas/:id/status:', e);
    return res.status(500).json({ error: 'Erro ao consultar status.', detail: e.message });
  }
});

module.exports = router;