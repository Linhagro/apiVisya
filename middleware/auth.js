// src/middleware/auth.js
const jwt = require("jsonwebtoken");

/**
 * Autenticação via Bearer JWT.
 * Espera header: Authorization: Bearer <token>
 */
function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const [type, token] = header.split(" ");

  if (type !== "Bearer" || !token) {
    return res.status(401).json({ error: "Token ausente" });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // payload vem do login:
    // {
    //   sub, email, nome,
    //   empresas, perfis,
    //   idVendedorErp, idVendedorCrm
    // }
    req.user = payload;
    next();
  } catch (e) {
    console.error("[AUTH] Erro ao verificar token:", e.message);
    return res.status(401).json({ error: "Token inválido ou expirado" });
  }
}

/**
 * Autorização por perfil (role).
 * Exemplo: authorize({ perfis: ['ADMIN'] })
 */
function authorize({ perfis } = {}) {
  return (req, res, next) => {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ error: "Não autenticado" });
    }

    if (perfis && perfis.length) {
      const userPerfis = Array.isArray(user.perfis) ? user.perfis : [];
      const hasRole = userPerfis.some((p) => perfis.includes(p));
      if (!hasRole) {
        return res.status(403).json({ error: "Sem permissão" });
      }
    }

    next();
  };
}

module.exports = { authMiddleware, authorize };