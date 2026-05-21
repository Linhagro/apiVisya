// src/routes/visyaOperacoes.js
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const router = express.Router();
const { runQuery } = require('../db');
const { v2: cloudinary } = require('cloudinary');

// -----------------------------------------------------------------------------
// Cloudinary config
// -----------------------------------------------------------------------------

// Você já tem no .env algo como:
// CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
// O SDK do Cloudinary lê isso automaticamente, mas vamos garantir:
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

// -----------------------------------------------------------------------------
// Multer - agora usando memória (buffer) ao invés de salvar em disco
// -----------------------------------------------------------------------------

// Não precisamos mais de VISYA_UPLOAD_DIR para salvar localmente,
// mas se você quiser manter uma cópia local depois, dá pra usar o buffer.
const storageVisya = multer.memoryStorage();

const uploadVisya = multer({
  storage: storageVisya,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Somente arquivos de imagem são permitidos.'));
    }
    cb(null, true);
  }
});

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function getUsuarioEmailFromReq(req) {
  try {
    const header = req.headers['x-usuario-email'] || '';
    const val = String(header || '').trim();
    return val || null;
  } catch {
    return null;
  }
}

// Gera um "public_id" padrão p/ Cloudinary, equivalente ao nome de arquivo
function buildCloudinaryPublicId(req, file) {
  const idOperacao = req.params.id || 'op';
  const ts = new Date().toISOString().replace(/[:.-]/g, '');
  const baseName = `visya_${idOperacao}_${ts}`;
  // Opcional: prefixar com "visya" como folder lógico
  // Isso vira algo como: visya/visya_123_20260316T120000000Z
  return `visya/${baseName}`;
}

// Faz upload do buffer do Multer para o Cloudinary
async function uploadToCloudinary(req, file) {
  const publicId = buildCloudinaryPublicId(req, file);

  // Cloudinary v2 suporta upload por "buffer" se usarmos data URI
  const base64 = file.buffer.toString('base64');
  const dataUri = `data:${file.mimetype};base64,${base64}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    public_id: publicId,
    folder: 'visya', // se quiser manter pasta organizada
    overwrite: false,
    resource_type: 'image'
  });

  // result.secure_url é a URL pública HTTPS
  return result.secure_url;
}

// -----------------------------------------------------------------------------
// Rotas Visya
// -----------------------------------------------------------------------------

/**
 * POST /visya/operacoes
 */
router.post('/visya/operacoes', async (req, res) => {
  try {
    const {
      tipoOperacao,
      idMotorista,
      idCaminhao,
      idCliente,
      observacoes,
      idOperacaoCarregamentoRel
    } = req.body;

    const tipoUpper = typeof tipoOperacao === 'string'
      ? tipoOperacao.toUpperCase()
      : null;

    if (!tipoUpper || !['CARREGAMENTO', 'DESCARGA'].includes(tipoUpper)) {
      return res.status(400).json({
        error: 'Campo "tipoOperacao" deve ser "CARREGAMENTO" ou "DESCARGA".'
      });
    }

    if (!idMotorista || Number.isNaN(parseInt(idMotorista, 10))) {
      return res.status(400).json({
        error: 'Campo "idMotorista" é obrigatório e deve ser numérico.'
      });
    }

    if (!idCaminhao || Number.isNaN(parseInt(idCaminhao, 10))) {
      return res.status(400).json({
        error: 'Campo "idCaminhao" é obrigatório e deve ser numérico.'
      });
    }

    const sqlQuery = `
      INSERT INTO fatOperacaoVisya (
        idMotorista,
        idCaminhao,
        idCliente,
        tipoOperacao,
        statusOperacao,
        observacoes,
        idOperacaoCarregamentoRel
      )
      OUTPUT INSERTED.*
      VALUES (
        @idMotorista,
        @idCaminhao,
        @idCliente,
        @tipoOperacao,
        'PENDENTE',
        @observacoes,
        @idOperacaoCarregamentoRel
      );
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idMotorista', parseInt(idMotorista, 10));
      request.input('idCaminhao', parseInt(idCaminhao, 10));
      request.input('idCliente', idCliente || null);
      request.input('tipoOperacao', tipoUpper);
      request.input('observacoes', observacoes || null);
      request.input(
        'idOperacaoCarregamentoRel',
        idOperacaoCarregamentoRel ? parseInt(idOperacaoCarregamentoRel, 10) : null
      );
    });

    const inserted = (result.recordset || [])[0] || null;
    res.status(201).json(inserted);
  } catch (e) {
    console.error('Erro POST /visya/operacoes:', e);
    res.status(500).json({
      error: 'Erro ao criar operação Visya',
      detail: e.message
    });
  }
});

/**
 * GET /visya/operacoes
 */
router.get('/visya/operacoes', async (req, res) => {
  try {
    const {
      tipoOperacao,
      statusOperacao,
      idMotorista,
      idCaminhao,
      idCliente
    } = req.query;

    const tipoUpper = tipoOperacao ? String(tipoOperacao).toUpperCase() : null;
    const statusUpper = statusOperacao ? String(statusOperacao).toUpperCase() : null;

    const sqlQuery = `
      SELECT
        f.*,
        m.nome  AS nomeMotorista,
        c.placa AS placaCaminhao
      FROM fatOperacaoVisya f
      LEFT JOIN dimMotorista m ON m.idMotorista = f.idMotorista
      LEFT JOIN dimCaminhao  c ON c.idCaminhao  = f.idCaminhao
      WHERE
        (@tipoOperacao   IS NULL OR f.tipoOperacao   = @tipoOperacao)
        AND (@statusOperacao IS NULL OR f.statusOperacao = @statusOperacao)
        AND (@idMotorista IS NULL OR f.idMotorista = @idMotorista)
        AND (@idCaminhao  IS NULL OR f.idCaminhao  = @idCaminhao)
        AND (@idCliente   IS NULL OR f.idCliente   = @idCliente)
      ORDER BY f.criadoEm DESC;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('tipoOperacao', tipoUpper || null);
      request.input('statusOperacao', statusUpper || null);
      request.input(
        'idMotorista',
        idMotorista ? parseInt(idMotorista, 10) : null
      );
      request.input(
        'idCaminhao',
        idCaminhao ? parseInt(idCaminhao, 10) : null
      );
      request.input(
        'idCliente',
        idCliente ? parseInt(idCliente, 10) : null
      );
    });

    res.json(result.recordset || []);
  } catch (e) {
    console.error('Erro GET /visya/operacoes:', e);
    res.status(500).json({
      error: 'Erro ao listar operações Visya',
      detail: e.message
    });
  }
});

/**
 * GET /visya/operacoes/:id
 * Detalhe da operação + fotos (JOIN em VisyaFotos)
 */
router.get('/visya/operacoes/:id', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlOp = `
      SELECT
        f.*,
        m.nome  AS nomeMotorista,
        c.placa AS placaCaminhao
      FROM fatOperacaoVisya f
      LEFT JOIN dimMotorista m ON m.idMotorista = f.idMotorista
      LEFT JOIN dimCaminhao  c ON c.idCaminhao  = f.idCaminhao
      WHERE f.idOperacao = @idOperacao;
    `;

    const sqlFotos = `
      SELECT
        IdFoto       AS idFoto,
        IdOperacao   AS idOperacao,
        UrlImagem    AS urlImagem,
        Tipo         AS tipo,
        DataRegistro AS dataRegistro,
        UsuarioEmail AS usuarioEmail
      FROM dbo.VisyaFotos
      WHERE IdOperacao = @idOperacao
      ORDER BY DataRegistro DESC, IdFoto DESC;
    `;

    const opResult = await runQuery(sqlOp, (request) => {
      request.input('idOperacao', idOperacao);
    });
    const op = (opResult.recordset || [])[0] || null;

    if (!op) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    const fotosResult = await runQuery(sqlFotos, (request) => {
      request.input('idOperacao', idOperacao);
    });
    const fotos = fotosResult.recordset || [];

    const payload = {
      idOperacao: op.idOperacao,
      tipoOperacao: op.tipoOperacao,
      statusOperacao: op.statusOperacao,
      idMotorista: op.idMotorista,
      nomeMotorista: op.nomeMotorista,
      idCaminhao: op.idCaminhao,
      placaCaminhao: op.placaCaminhao,
      idCliente: op.idCliente,
      inicioSeparacao: op.inicioSeparacao,
      fimSeparacao: op.fimSeparacao,
      inicioDescarga: op.inicioDescarga,
      fimDescarga: op.fimDescarga,
      observacoes: op.observacoes || null,
      tempoSeparacaoMinutos: op.tempoSeparacaoMinutos,
      tempoDescargaMinutos: op.tempoDescargaMinutos,
      urlFotoRomaneio: op.urlFotoRomaneio,
      urlFotoComprovanteEntrega: op.urlFotoComprovanteEntrega,
      fotos
    };

    res.json(payload);
  } catch (e) {
    console.error('Erro GET /visya/operacoes/:id:', e);
    res.status(500).json({
      error: 'Erro ao buscar detalhes da operação Visya',
      detail: e.message
    });
  }
});

/**
 * PATCH /visya/operacoes/:id/foto-romaneio
 */
router.patch('/visya/operacoes/:id/foto-romaneio', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoRomaneio } = req.body;

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    if (!urlFotoRomaneio || typeof urlFotoRomaneio !== 'string') {
      return res.status(400).json({ error: 'Campo "urlFotoRomaneio" é obrigatório.' });
    }

    const sqlQuery = `
      UPDATE fatOperacaoVisya
      SET
        urlFotoRomaneio = @urlFotoRomaneio,
        atualizadoEm     = SYSUTCDATETIME()
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      request.input('urlFotoRomaneio', urlFotoRomaneio);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PATCH /visya/operacoes/:id/foto-romaneio:', e);
    res.status(500).json({
      error: 'Erro ao atualizar foto de romaneio',
      detail: e.message
    });
  }
});

/**
 * PATCH /visya/operacoes/:id/comprovante-entrega
 */
router.patch('/visya/operacoes/:id/comprovante-entrega', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoComprovanteEntrega } = req.body;

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    if (!urlFotoComprovanteEntrega || typeof urlFotoComprovanteEntrega !== 'string') {
      return res.status(400).json({ error: 'Campo "urlFotoComprovanteEntrega" é obrigatório.' });
    }

    const sqlQuery = `
      UPDATE fatOperacaoVisya
      SET
        urlFotoComprovanteEntrega = @urlFotoComprovanteEntrega,
        atualizadoEm              = SYSUTCDATETIME()
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      request.input('urlFotoComprovanteEntrega', urlFotoComprovanteEntrega);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PATCH /visya/operacoes/:id/comprovante-entrega:', e);
    res.status(500).json({
      error: 'Erro ao atualizar comprovante de entrega',
      detail: e.message
    });
  }
});

/**
 * POST /visya/operacoes/:id/inicio-separacao
 */
router.post('/visya/operacoes/:id/inicio-separacao', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoInicioSeparacao } = req.body || {};

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      UPDATE fatOperacaoVisya
      SET
        inicioSeparacao = SYSUTCDATETIME(),
        statusOperacao  = 'EM_ANDAMENTO',
        atualizadoEm    = SYSUTCDATETIME()
        ${urlFotoInicioSeparacao ? ', urlFotoRomaneio = ISNULL(urlFotoRomaneio, @urlFotoInicioSeparacao)' : ''}
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      if (urlFotoInicioSeparacao) {
        request.input('urlFotoInicioSeparacao', urlFotoInicioSeparacao);
      }
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro POST /visya/operacoes/:id/inicio-separacao:', e);
    res.status(500).json({
      error: 'Erro ao registrar início da separação',
      detail: e.message
    });
  }
});

/**
 * POST /visya/operacoes/:id/fim-separacao
 */
router.post('/visya/operacoes/:id/fim-separacao', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoFimSeparacao } = req.body || {};

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      DECLARE @agora DATETIME2 = SYSUTCDATETIME();

      UPDATE fatOperacaoVisya
      SET
        fimSeparacao           = @agora,
        tempoSeparacaoMinutos  = CASE
                                    WHEN inicioSeparacao IS NOT NULL
                                      THEN DATEDIFF(MINUTE, inicioSeparacao, @agora)
                                    ELSE NULL
                                 END,
        atualizadoEm           = @agora
        ${urlFotoFimSeparacao ? ', urlFotoRomaneio = ISNULL(urlFotoRomaneio, @urlFotoFimSeparacao)' : ''}
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      if (urlFotoFimSeparacao) {
        request.input('urlFotoFimSeparacao', urlFotoFimSeparacao);
      }
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro POST /visya/operacoes/:id/fim-separacao:', e);
    res.status(500).json({
      error: 'Erro ao registrar fim da separação',
      detail: e.message
    });
  }
});

/**
 * POST /visya/operacoes/:id/inicio-descarga
 */
router.post('/visya/operacoes/:id/inicio-descarga', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoInicioDescarga } = req.body || {};

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      UPDATE fatOperacaoVisya
      SET
        inicioDescarga = SYSUTCDATETIME(),
        statusOperacao = 'EM_ANDAMENTO',
        atualizadoEm   = SYSUTCDATETIME()
        ${urlFotoInicioDescarga ? ', urlFotoRomaneio = ISNULL(urlFotoRomaneio, @urlFotoInicioDescarga)' : ''}
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      if (urlFotoInicioDescarga) {
        request.input('urlFotoInicioDescarga', urlFotoInicioDescarga);
      }
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro POST /visya/operacoes/:id/inicio-descarga:', e);
    res.status(500).json({
      error: 'Erro ao registrar início da descarga',
      detail: e.message
    });
  }
});

/**
 * POST /visya/operacoes/:id/fim-descarga
 */
router.post('/visya/operacoes/:id/fim-descarga', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { urlFotoFimDescarga, urlFotoComprovanteEntrega } = req.body || {};

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const sqlQuery = `
      DECLARE @agora DATETIME2 = SYSUTCDATETIME();

      UPDATE fatOperacaoVisya
      SET
        fimDescarga             = @agora,
        tempoDescargaMinutos    = CASE
                                     WHEN inicioDescarga IS NOT NULL
                                       THEN DATEDIFF(MINUTE, inicioDescarga, @agora)
                                     ELSE NULL
                                   END,
        statusOperacao          = 'CONCLUIDO',
        atualizadoEm            = @agora
        ${urlFotoFimDescarga ? ', urlFotoRomaneio = ISNULL(urlFotoRomaneio, @urlFotoFimDescarga)' : ''}
        ${urlFotoComprovanteEntrega ? ', urlFotoComprovanteEntrega = ISNULL(urlFotoComprovanteEntrega, @urlFotoComprovanteEntrega)' : ''}
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      if (urlFotoFimDescarga) {
        request.input('urlFotoFimDescarga', urlFotoFimDescarga);
      }
      if (urlFotoComprovanteEntrega) {
        request.input('urlFotoComprovanteEntrega', urlFotoComprovanteEntrega);
      }
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro POST /visya/operacoes/:id/fim-descarga:', e);
    res.status(500).json({
      error: 'Erro ao registrar fim da descarga',
      detail: e.message
    });
  }
});

/**
 * PATCH /visya/operacoes/:id/status
 */
router.patch('/visya/operacoes/:id/status', async (req, res) => {
  try {
    const idOperacao = parseInt(req.params.id, 10);
    const { statusOperacao } = req.body;

    if (!idOperacao || Number.isNaN(idOperacao)) {
      return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
    }

    const statusUpper = typeof statusOperacao === 'string'
      ? statusOperacao.toUpperCase()
      : null;

    if (!statusUpper) {
      return res.status(400).json({ error: 'Campo "statusOperacao" é obrigatório.' });
    }

    const sqlQuery = `
      UPDATE fatOperacaoVisya
      SET
        statusOperacao = @statusOperacao,
        atualizadoEm   = SYSUTCDATETIME()
      WHERE idOperacao = @idOperacao;

      SELECT *
      FROM fatOperacaoVisya
      WHERE idOperacao = @idOperacao;
    `;

    const result = await runQuery(sqlQuery, request => {
      request.input('idOperacao', idOperacao);
      request.input('statusOperacao', statusUpper);
    });

    const updated = (result.recordset || [])[0] || null;
    if (!updated) {
      return res.status(404).json({ error: 'Operação não encontrada.' });
    }

    res.json(updated);
  } catch (e) {
    console.error('Erro PATCH /visya/operacoes/:id/status:', e);
    res.status(500).json({
      error: 'Erro ao atualizar status da operação',
      detail: e.message
    });
  }
});

/**
 * POST /visya/operacoes/:id/fotos
 * multipart/form-data: campo "arquivo" (file), opcional "tipo"
 * Agora: envia a imagem para o Cloudinary e grava a URL lá no banco.
 */
router.post(
  '/visya/operacoes/:id/fotos',
  uploadVisya.single('arquivo'),
  async (req, res) => {
    try {
      const idOperacao = parseInt(req.params.id, 10);
      if (!idOperacao || Number.isNaN(idOperacao)) {
        return res.status(400).json({ error: 'Parâmetro "id" inválido.' });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'Campo de arquivo "arquivo" é obrigatório.' });
      }

      const tipo = typeof req.body.tipo === 'string' && req.body.tipo.trim()
        ? req.body.tipo.trim()
        : null;

      const usuarioEmail = getUsuarioEmailFromReq(req);

      // 1) Upload para Cloudinary a partir do buffer
      const secureUrl = await uploadToCloudinary(req, req.file);

      // 2) Grava a URL retornada no banco
      const sql = `
        INSERT INTO dbo.VisyaFotos (
          IdOperacao,
          UrlImagem,
          Tipo,
          UsuarioEmail
        )
        OUTPUT INSERTED.*
        VALUES (@IdOperacao, @UrlImagem, @Tipo, @UsuarioEmail);
      `;

      const result = await runQuery(sql, (request) => {
        request.input('IdOperacao', idOperacao);
        request.input('UrlImagem', secureUrl);
        request.input('Tipo', tipo);
        request.input('UsuarioEmail', usuarioEmail || null);
      });

      const inserted = (result.recordset || [])[0] || null;
      res.status(201).json(inserted);
    } catch (e) {
      console.error('Erro POST /visya/operacoes/:id/fotos:', e);

      if (e instanceof multer.MulterError) {
        return res.status(400).json({
          error: 'Erro de upload',
          detail: e.message
        });
      }

      res.status(500).json({
        error: 'Erro ao salvar foto da operação Visya',
        detail: e.message
      });
    }
  }
);

module.exports = router;
