// db.js
require('dotenv').config();
const sql = require('mssql');
const { ClientSecretCredential } = require('@azure/identity');

// Credencial do Service Principal
const credential = new ClientSecretCredential(
  process.env.AZURE_TENANT_ID,
  process.env.AZURE_CLIENT_ID,
  process.env.AZURE_CLIENT_SECRET
);

let poolPromise = null;
let currentToken = null;
let tokenExpiresOn = 0;

// Quanto tempo antes do vencimento vamos forçar renovação (ms)
const TOKEN_EARLY_REFRESH_MS = 5 * 60 * 1000; // 5 minutos

// ======== TOKEN AZURE AD ========

async function getAccessToken() {
  const now = Date.now();
  if (currentToken && tokenExpiresOn - now > TOKEN_EARLY_REFRESH_MS) {
    return currentToken;
  }

  const tokenResponse = await credential.getToken('https://database.windows.net/.default');
  if (!tokenResponse || !tokenResponse.token) {
    throw new Error('Falha ao obter access token do Azure AD');
  }

  currentToken = tokenResponse.token;
  tokenExpiresOn = tokenResponse.expiresOnTimestamp || (now + 60 * 60 * 1000); // fallback 1h

  return currentToken;
}

// ======== CRIAÇÃO DO POOL ========

async function criarPool() {
  const accessToken = await getAccessToken();

  const config = {
    server: process.env.DB_SERVER,
    authentication: {
      type: 'azure-active-directory-access-token',
      options: {
        token: accessToken
      }
    },
    options: {
      database: process.env.DB_DATABASE || 'dwLinhagro',
      encrypt: true,
      trustServerCertificate: false,
      // timeouts globais (ainda assim vamos sobrescrever no Request quando precisar)
      connectionTimeout: 30000,
      requestTimeout: 120000
    },
    pool: {
      max: 20,
      min: 0,
      idleTimeoutMillis: 30000
    }
  };

  console.log('Conectando em SQL:', {
    server: config.server,
    database: config.options.database
  });

  const pool = await sql.connect(config);

  pool.on('error', async err => {
    console.error('Erro no pool SQL:', err);
    try {
      await sql.close();
    } catch (_) {}
    poolPromise = null;
  });

  return pool;
}

// ======== OBTENÇÃO DO POOL ========

async function getPool() {
  const now = Date.now();
  if (tokenExpiresOn && tokenExpiresOn - now <= TOKEN_EARLY_REFRESH_MS) {
    console.warn('Token perto de expirar, fechando pool e renovando token...');
    try {
      await sql.close();
    } catch (_) {}
    poolPromise = null;
  }

  if (!poolPromise) {
    poolPromise = criarPool();
  }

  try {
    return await poolPromise;
  } catch (e) {
    console.error('Erro ao obter pool, recriando conexão:', e.message);
    try {
      await sql.close();
    } catch (_) {}
    poolPromise = criarPool();
    return await poolPromise;
  }
}

// Helper: obtém pool com retry especial para ELOGIN
async function getPoolWithRetry() {
  try {
    return await getPool();
  } catch (e) {
    if (e && e.code === 'ELOGIN') {
      console.error('ELOGIN ao obter pool. Fechando e recriando...');
      try {
        await sql.close();
      } catch (_) {}
      poolPromise = null;
      currentToken = null;
      tokenExpiresOn = 0;
      return await getPool();
    }
    throw e;
  }
}

/**
 * Executa uma query usando o pool atual.
 * Se ocorrer ELOGIN, fecha pool, renova token e tenta 1 vez de novo.
 * Aceita opts.requestTimeout para sobrescrever o timeout do Request.
 *
 * @param {string} query
 * @param {(req: sql.Request) => void} configureRequest
 * @param {{ requestTimeout?: number }} [opts]
 * @returns {Promise<sql.IResult<any>>}
 */
async function runQuery(query, configureRequest, opts = {}) {
  let pool = await getPoolWithRetry();

  try {
    const request = pool.request();

    // timeout por query (ms) — 0 = sem timeout, valor alto para pesado
    if (typeof opts.requestTimeout === 'number') {
      request.requestTimeout = opts.requestTimeout; // override do default 15000ms[web:29][web:11]
    }

    if (typeof configureRequest === 'function') {
      configureRequest(request);
    }

    return await request.query(query);
  } catch (err) {
    if (err && err.code === 'ELOGIN') {
      console.error('ELOGIN detectado (query). Fechando pool, renovando token e tentando novamente...');
      try {
        await sql.close();
      } catch (_) {}

      poolPromise = null;
      currentToken = null;
      tokenExpiresOn = 0;

      pool = await getPoolWithRetry();

      const request2 = pool.request();

      if (typeof opts.requestTimeout === 'number') {
        request2.requestTimeout = opts.requestTimeout;
      }

      if (typeof configureRequest === 'function') {
        configureRequest(request2);
      }

      return await request2.query(query);
    }

    throw err;
  }
}

module.exports = {
  getPool,
  getPoolWithRetry,
  runQuery,
  sql
};