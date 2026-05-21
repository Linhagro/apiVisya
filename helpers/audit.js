// src/helpers/audit.js
const { runQuery } = require('../db');

async function logAcesso({ email, usuarioId, ip, metodo, rota, acao, detalhes }) {
  try {
    const sql = `
      INSERT INTO dbo.LogAcessoApp
        (Email, UsuarioId, Ip, MetodoHttp, Rota, Acao, DetalhesJson)
      VALUES
        (@Email, @UsuarioId, @Ip, @MetodoHttp, @Rota, @Acao, @DetalhesJson);
    `;

    await runQuery(sql, request => {
      request.input('Email', email || null);
      request.input('UsuarioId', usuarioId || null);
      request.input('Ip', ip || null);
      request.input('MetodoHttp', metodo || null);
      request.input('Rota', rota || null);
      request.input('Acao', acao);
      request.input('DetalhesJson', detalhes ? JSON.stringify(detalhes) : null);
    });
  } catch (e) {
    console.error('Falha ao gravar LogAcessoApp:', e.message);
  }
}

module.exports = { logAcesso };
