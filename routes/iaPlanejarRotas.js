// routes/iaPlanejarRotas.js
const express = require("express");
const fetch = require("node-fetch");
const { AbortController } = require("abort-controller");
const { runQuery } = require("../db");

const router = express.Router();

const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const ORIGEM_FIXA = {
  lat: -19.383910148506555,
  lng: -40.067508328835885
};

// ---------- LOG NO BANCO ----------
async function gravarLog({ origem, jsonReq, jsonResp, erro }) {
  try {
    await runQuery(
      `INSERT INTO dbo.IaPlanejarRotasLog (Origem, JsonRequisicao, JsonResposta, ErroMsg)
       VALUES (@Origem, @JsonRequisicao, @JsonResposta, @ErroMsg)`,
      request => {
        request.input("Origem", origem || "front-web");
        request.input("JsonRequisicao", jsonReq);
        request.input("JsonResposta", jsonResp || null);
        request.input("ErroMsg", erro || null);
      }
    );
  } catch (e) {
    console.warn("[IA-LOG] Falha ao gravar log (ignorando):", e.message);
  }
}

// ---------- CHAMADA À API DA OPENAI ----------
async function chamarOpenAI(systemPrompt, userPrompt) {
  // ← lê aqui, na hora da chamada, não no topo do arquivo
  const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY não configurada no ambiente.");
  }

  const controller = new AbortController();
  const TIMEOUT_MS = 30000;
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let resp;
  let rawText;

  try {
    resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 1000,
        response_format: { type: "json_object" }
      }),
      signal: controller.signal
    });

    rawText = await resp.text();
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }

  clearTimeout(timeoutId);

  if (!resp.ok) {
    throw new Error(`OpenAI HTTP ${resp.status}: ${rawText.slice(0, 300)}`);
  }

  let dataIa;
  try {
    dataIa = JSON.parse(rawText);
  } catch (e) {
    throw new Error("Resposta da OpenAI malformada (não é JSON).");
  }

  const text = dataIa?.choices?.[0]?.message?.content;
  if (!text || typeof text !== "string" || !text.trim()) {
    throw new Error("OpenAI não retornou conteúdo utilizável.");
  }

  return text;
}

/**
 * POST /api/v1/ia/planejar-rotas
 */
router.post("/ia/planejar-rotas", async (req, res) => {
  const inicioTotal = Date.now();
  const bodyOriginal = req.body || {};
  const jsonReq = JSON.stringify(bodyOriginal);

  try {
    const { pontos, caminhoes, config } = bodyOriginal;

    if (!Array.isArray(pontos) || pontos.length === 0) {
      const erroMsg = "Nenhum ponto informado.";
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: null, erro: erroMsg });
      return res.status(400).json({ error: erroMsg });
    }

    if (!Array.isArray(caminhoes) || caminhoes.length === 0) {
      const erroMsg = "Nenhum caminhão informado.";
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: null, erro: erroMsg });
      return res.status(400).json({ error: erroMsg });
    }

    // log da chave para diagnóstico (mostra só os primeiros 10 chars)
    const chaveAtual = process.env.OPENAI_API_KEY || "";
    console.log(`[IA] Chave carregada: ${chaveAtual.slice(0, 10)}... (${chaveAtual.length} chars)`);

    // ------- Compacta dados para a IA -------
    const pontosCompactos = pontos.map(p => ({
      nunota: p.nunota ?? p.id ?? p.clienteId ?? "",
      lat: p.latitude ?? p.lat,
      lng: p.longitude ?? p.lng,
      pesoKg: p.pesoTotalKg ?? p.pesoKg ?? 0,
      volumeM3: p.volumeTotalM3 ?? p.volumeM3 ?? 0
    }));

    const caminhoesCompactos = caminhoes.map(c => ({
      id: c.id,
      capacidadePesoKg: c.capacidadePesoKg,
      capacidadeVolumeM3: c.capacidadeVolumeM3
    }));

    const systemPrompt = `
Você é um planejador de rotas para entregas.
Seu papel é APENAS decidir a ordem de visitação dos pontos (nunota) e, se fizer sentido, dividir em até 5 rotas lógicas.
A rota SEMPRE começa na origem fixa fornecida em "origem" (latitude e longitude da base).
A origem NÃO entra na lista de "ordemNunota".
Use exclusivamente os "nunota" fornecidos.
NUNCA invente notas. NUNCA repita notas.
Responda APENAS com JSON válido no formato especificado, sem nenhuma frase extra.
`.trim();

    const userPrompt = `
Responda APENAS com JSON válido neste formato exato:

{
  "rotas": [
    {
      "id": "rota-1",
      "ordemNunota": [1001, 1002],
      "comentarios": ""
    }
  ],
  "comentariosGerais": ""
}

Regras:
- Use APENAS os nunota fornecidos abaixo.
- Cada nunota aparece no máximo uma vez.
- Até 5 rotas no máximo.
- Prefira 1 rota se couber tudo.
- Minimize a distância total considerando a origem fixa.
- NÃO inclua a origem em ordemNunota.

Dados:
${JSON.stringify({ origem: ORIGEM_FIXA, pontos: pontosCompactos, caminhoes: caminhoesCompactos, config })}
`.trim();

    // ------- Chama a OpenAI -------
    let textIA = null;

    try {
      console.log(`[IA] Chamando OpenAI modelo: ${process.env.OPENAI_MODEL || "gpt-4o-mini"}`);
      textIA = await chamarOpenAI(systemPrompt, userPrompt);
      console.log(`[IA] OpenAI respondeu | tempo: ${Date.now() - inicioTotal}ms`);
    } catch (err) {
      const erroMsg = `OpenAI falhou: ${err.message}`;
      console.error("[IA]", erroMsg);
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: null, erro: erroMsg });
      return res.status(502).json({ error: "Falha ao chamar a OpenAI.", detalhe: err.message });
    }

    // ------- Extrai JSON limpo -------
    let planoBruto;
    try {
      const cleanText = textIA.replace(/```(?:json)?\s*|\s*```/g, "").trim();
      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      planoBruto = JSON.parse(jsonMatch ? jsonMatch[0] : cleanText);
    } catch (e) {
      const erroMsg = "JSON inválido na resposta da OpenAI.";
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: null, erro: erroMsg });
      return res.status(502).json({ error: erroMsg, raw: textIA });
    }

    if (!Array.isArray(planoBruto.rotas)) {
      const erroMsg = "Formato de rotas inválido na resposta da OpenAI.";
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: JSON.stringify(planoBruto), erro: erroMsg });
      return res.status(502).json({ error: erroMsg });
    }

    // ------- Recalcula peso/volume e escolhe caminhão -------
    const mapaPontos = new Map(pontosCompactos.map(p => [String(p.nunota), p]));
    const todasNotas = new Set(pontosCompactos.map(p => String(p.nunota)));
    const rotasAjustadas = [];
    const notasUsadas = new Set();

    planoBruto.rotas.forEach((rota, idx) => {
      const ordemFiltrada = (Array.isArray(rota.ordemNunota) ? rota.ordemNunota : [])
        .map(n => String(n))
        .filter(chave => {
          if (todasNotas.has(chave) && !notasUsadas.has(chave)) {
            notasUsadas.add(chave);
            return true;
          }
          return false;
        });

      if (!ordemFiltrada.length) return;

      let pesoTotalKg = 0;
      let volumeTotalM3 = 0;
      ordemFiltrada.forEach(chave => {
        const p = mapaPontos.get(chave);
        if (p) {
          pesoTotalKg += p.pesoKg || 0;
          volumeTotalM3 += p.volumeM3 || 0;
        }
      });

      const camEscolhido =
        caminhoesCompactos.find(c =>
          pesoTotalKg <= (c.capacidadePesoKg || 0) &&
          volumeTotalM3 <= (c.capacidadeVolumeM3 || 0)
        ) || caminhoesCompactos[caminhoesCompactos.length - 1];

      rotasAjustadas.push({
        id: rota.id || `rota-${idx + 1}`,
        caminhaoId: camEscolhido.id,
        ordemNunota: ordemFiltrada.map(Number),
        pesoTotalKg,
        volumeTotalM3,
        comentarios: rota.comentarios || ""
      });
    });

    // Notas que a IA esqueceu
    const notasRestantes = [...todasNotas].filter(n => !notasUsadas.has(n));
    if (notasRestantes.length) {
      let pesoTotalKg = 0;
      let volumeTotalM3 = 0;
      notasRestantes.forEach(chave => {
        const p = mapaPontos.get(chave);
        if (p) {
          pesoTotalKg += p.pesoKg || 0;
          volumeTotalM3 += p.volumeM3 || 0;
        }
      });
      const camEscolhido =
        caminhoesCompactos.find(c =>
          pesoTotalKg <= (c.capacidadePesoKg || 0) &&
          volumeTotalM3 <= (c.capacidadeVolumeM3 || 0)
        ) || caminhoesCompactos[caminhoesCompactos.length - 1];

      rotasAjustadas.push({
        id: "rota-extra",
        caminhaoId: camEscolhido.id,
        ordemNunota: notasRestantes.map(Number),
        pesoTotalKg,
        volumeTotalM3,
        comentarios: "Notas agrupadas automaticamente."
      });
    }

    if (!rotasAjustadas.length) {
      const erroMsg = "OpenAI não produziu nenhuma rota válida.";
      await gravarLog({ origem: "front-web", jsonReq, jsonResp: null, erro: erroMsg });
      return res.status(502).json({ error: erroMsg });
    }

    // ------- Link HERE WeGo por rota -------
    rotasAjustadas.forEach(rota => {
      try {
        const todosWaypoints = [
          { lat: ORIGEM_FIXA.lat, lng: ORIGEM_FIXA.lng },
          ...rota.ordemNunota
            .map(n => {
              const p = mapaPontos.get(String(n));
              return p?.lat != null && p?.lng != null
                ? { lat: p.lat, lng: p.lng }
                : null;
            })
            .filter(Boolean)
        ];

        if (todosWaypoints.length >= 2) {
          const waypointParams = todosWaypoints
            .map((wp, idx) => `waypoint${idx}=${wp.lat},${wp.lng}`)
            .join("&");

          rota.linkHereWeGo =
            `https://wego.here.com/directions/drive/` +
            `?map=${ORIGEM_FIXA.lat},${ORIGEM_FIXA.lng},10,normal` +
            `&${waypointParams}`;
        } else {
          rota.linkHereWeGo = null;
        }
      } catch (e) {
        console.warn("[IA] Falha ao montar link HERE WeGo:", e.message);
        rota.linkHereWeGo = null;
      }
    });

    const respostaFinal = {
      rotas: rotasAjustadas,
      comentariosGerais: planoBruto.comentariosGerais || "",
      modeloUsado: process.env.OPENAI_MODEL || "gpt-4o-mini"
    };

    console.log(`[IA] /ia/planejar-rotas OK | modelo: ${process.env.OPENAI_MODEL || "gpt-4o-mini"} | rotas: ${rotasAjustadas.length} | tempo: ${Date.now() - inicioTotal}ms`);

    await gravarLog({
      origem: "front-web",
      jsonReq,
      jsonResp: JSON.stringify(respostaFinal),
      erro: null
    });

    return res.json(respostaFinal);

  } catch (e) {
    console.error("[IA] Erro geral:", e);
    await gravarLog({
      origem: "front-web",
      jsonReq,
      jsonResp: null,
      erro: `Erro interno: ${e.message}`
    });
    return res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = router;