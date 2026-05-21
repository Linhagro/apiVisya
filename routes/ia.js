// routes/ia.js
import express from "express";
import fetch from "node-fetch";

const router = express.Router();

// IDEAL: colocar a chave em variável de ambiente
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "SUA_CHAVE_AQUI";
const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent";

router.post("/planejar-rotas", async (req, res) => {
  try {
    const { pontos, caminhoes, config } = req.body;

    if (!Array.isArray(pontos) || pontos.length === 0) {
      return res.status(400).json({ error: "Nenhum ponto informado." });
    }
    if (!Array.isArray(caminhoes) || caminhoes.length === 0) {
      return res.status(400).json({ error: "Nenhum caminhão informado." });
    }

    // Aqui você poderia chamar um motor de rota e montar "matriz"
    const matriz = null; // placeholder

    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                "Você é um planejador de rotas e frota para entregas no Brasil. " +
                "Com base nos pedidos (pontos) e caminhões, proponha rotas e atribuição de caminhões. " +
                "Responda em JSON válido, SEM comentários, neste formato:\n\n" +
                `{
  "rotas": [
    {
      "id": "rota-1",
      "caminhaoId": "M710",
      "ordemNunota": [12345, 23456],
      "pesoTotalKg": 3500,
      "volumeTotalM3": 18.3,
      "comentarios": "texto opcional"
    }
  ],
  "comentariosGerais": "texto"
}\n\n` +
                "Regra: nunca ultrapasse capacidade de peso/volume do caminhão."
            },
            {
              text: "\n\nDados de entrada:\n" +
                JSON.stringify({ pontos, caminhoes, config, matriz })
            }
          ]
        }
      ]
    };

    const resp = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!resp.ok) {
      const txt = await resp.text();
      console.error("[IA] Erro Gemini:", resp.status, txt);
      return res
        .status(500)
        .json({ error: "Erro ao chamar IA", detail: txt.slice(0, 500) });
    }

    const data = await resp.json();
    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

    // tentar extrair o JSON de dentro da resposta
    let plano;
    try {
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      plano = JSON.parse(jsonMatch ? jsonMatch[0] : text);
    } catch (e) {
      console.error("[IA] Falha ao fazer parse do JSON:", text);
      return res
        .status(500)
        .json({ error: "Resposta da IA em formato inesperado." });
    }

    return res.json(plano);
  } catch (e) {
    console.error("[IA] Erro interno:", e);
    return res.status(500).json({ error: "Erro interno na IA." });
  }
});

export default router;