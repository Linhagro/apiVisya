// src/app.js
try { require("dotenv").config(); } catch (_) {}

const express = require("express");
const cors = require("cors");
const path = require("path");

const { authMiddleware } = require("./middleware/auth");
const { auditRequest } = require("./middleware/auditRequest");

const app = express();

/* ================== MIDDLEWARES GLOBAIS ================== */

app.use(cors());
app.use(express.json());

// Confia em proxy (Azure/AppService, etc.)
app.set("trust proxy", true);

// Log básico de requisições
app.use((req, res, next) => {
  console.log(`[REQ] ${req.method} ${req.originalUrl}`);
  next();
});

/* ================== STATIC / UPLOADS ================== */

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

/* ================== ROTAS PÚBLICAS ================== */

// Login público (não exige token)
app.use("/api/v1", require("./routes/auth"));

/* ================== ROTAS AUTENTICADAS ================== */

// A partir daqui, tudo exige token JWT válido
app.use("/api/v1", authMiddleware);

// Auditoria de chamadas autenticadas
app.use("/api/v1", auditRequest);

/* ================== BÁSICAS / TESTE ================== */

app.use("/api/v1", require("./routes/ping"));
app.use("/api/v1", require("./routes/testDb"));
app.use("/api/v1", require("./routes/health"));

/* ================== GEO / TOMTOM ================== */

app.use("/api/v1", require("./routes/geocode"));
app.use("/api/v1", require("./routes/logisticaTomtomIncidentes"));

/* ================== CLIENTES / COMERCIAL ================== */

app.use("/api/v1", require("./routes/clientes"));
app.use("/api/v1", require("./routes/vendedores"));
app.use("/api/v1", require("./routes/carteira"));
app.use("/api/v1", require("./routes/carteira-analytics"));
app.use("/api/v1", require("./routes/pedidosPendentes"));
app.use("/api/v1", require("./routes/pedidosPendentesItens"));
app.use("/api/v1", require("./routes/vendas"));
app.use("/api/v1", require("./routes/conversao"));

/* ================== CONTATOS ================== */

app.use("/api/v1", require("./routes/contatos"));

/* ================== FINANCEIRO / DESPESAS ================== */

app.use("/api/v1", require("./routes/despesas"));
app.use("/api/v1", require("./routes/despesasFinanceiro"));

/* ================== DASHBOARDS ================== */

app.use("/api/v1", require("./routes/inadimplenciaDashboard"));
app.use("/api/v1", require("./routes/vendasDashboard"));
app.use("/api/v1", require("./routes/dashboards"));
app.use("/api/v1", require("./routes/rh_dashboard"));
app.use("/api/v1", require("./routes/atividadesDashboard"));

/* ================== ESTOQUE / GAMIFICAÇÃO / PREÇOS ================== */

app.use("/api/v1", require("./routes/estoque"));
app.use("/api/v1", require("./routes/gamificacao"));
app.use("/api/v1", require("./routes/precos"));

/* ================== USUÁRIOS / ACESSO ================== */

app.use("/api/v1", require("./routes/usuarios"));
app.use("/api/v1", require("./routes/telas"));
app.use("/api/v1", require("./routes/gruposUsuarios"));
app.use("/api/v1", require("./routes/usuariosPermissoes"));

// Administração de telas (somente seu usuário, validado dentro da própria rota)
app.use("/api/v1", require("./routes/telasAdmin"));

/* ================== LOGÍSTICA / VISYA ================== */

app.use("/api/v1", require("./routes/motorista"));
app.use("/api/v1", require("./routes/caminhao"));
app.use("/api/v1", require("./routes/visyaOperacoes"));
app.use("/api/v1", require("./routes/atividades"));
app.use("/api/v1", require("./routes/rotasSalvas"));

/* ================== RH ================== */

app.use("/api/v1", require("./routes/rh-formulario-treinamento"));
app.use("/api/v1", require("./routes/rh_treinamentos"));

/* ================== IA ================== */

app.use("/api/v1", require("./routes/iaPlanejarRotas"));

module.exports = app;