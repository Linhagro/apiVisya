// src/middleware/auditRequest.js
const { logAcesso } = require('../helpers/audit');

function auditRequest(req, res, next) {
  const start = Date.now();

  res.on('finish', () => {
    const user = req.user || {};
    const duracaoMs = Date.now() - start;

    // Já logamos login separadamente
    if (req.originalUrl.startsWith('/api/v1/auth/login')) return;

    logAcesso({
      email: user.email || null,
      usuarioId: user.sub || null,
      ip: req.ip,
      metodo: req.method,
      rota: req.originalUrl,
      acao: 'API_CALL',
      detalhes: {
        statusCode: res.statusCode,
        duracaoMs
      }
    });
  });

  next();
}

module.exports = { auditRequest };
