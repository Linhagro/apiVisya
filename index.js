// src/index.js

if (process.env.NODE_ENV !== "production") {
  try {
    require("dotenv").config();
    console.log("[BOOT] dotenv carregado com sucesso.");
  } catch (err) {
    console.warn("[BOOT] dotenv não encontrado. Seguindo com variáveis do ambiente.");
  }
} else {
  console.log("[BOOT] produção: usando variáveis de ambiente do Azure.");
}

const app = require("./app");

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`API rodando na porta ${PORT}`);
});