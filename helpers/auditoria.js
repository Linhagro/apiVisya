// src/helpers/auditoria.js

/* ========= HELPERS DE AUDITORIA ========= */

function getUsuarioFromReq(req) {
  return (req.headers['x-usuario-email'] || '').toString();
}

async function logDespesa(
  pool,
  { operacao, usuarioEmail, idDespesa, empresa, antes, depois, detalhes }
) {
  try {
    const reqSql = pool
      .request()
      .input('Operacao', operacao)
      .input('UsuarioEmail', usuarioEmail || 'desconhecido')
      .input('IdDespesa', idDespesa || null)
      .input('Empresa', empresa || null)
      .input('AntesJson', antes ? JSON.stringify(antes) : null)
      .input('DepoisJson', depois ? JSON.stringify(depois) : null)
      .input('DetalhesJson', detalhes ? JSON.stringify(detalhes) : null);

    await reqSql.query(`
      INSERT INTO dbo.dimlogDespesasVisya
        (Operacao, UsuarioEmail, IdDespesa, Empresa, AntesJson, DepoisJson, DetalhesJson)
      VALUES
        (@Operacao, @UsuarioEmail, @IdDespesa, @Empresa, @AntesJson, @DepoisJson, @DetalhesJson);
    `);
  } catch (e) {
    console.error('Falha ao gravar dimlogDespesasVisya:', e.message);
  }
}

async function logAuditGenerico(
  pool,
  { entidade, entidadeId, acao, usuarioEmail, empresa, detalhes }
) {
  try {
    const reqSql = pool
      .request()
      .input('entidade', entidade)
      .input('entidade_id', entidadeId || null)
      .input('acao', acao)
      .input('usuario', usuarioEmail || 'desconhecido')
      .input('empresa', empresa || null)
      .input('detalhes', detalhes ? JSON.stringify(detalhes) : null);

    await reqSql.query(`
      INSERT INTO dbo.dimAudit_log
        (entidade, entidade_id, acao, usuario, empresa, detalhes)
      VALUES
        (@entidade, @entidade_id, @acao, @usuario, @empresa, @detalhes);
    `);
  } catch (e) {
    console.error('Falha ao gravar dimAudit_log:', e.message);
  }
}

module.exports = {
  getUsuarioFromReq,
  logDespesa,
  logAuditGenerico
};
