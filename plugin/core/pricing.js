"use strict";

// Preços, faixas de contexto e cenários de custo.
// Valores em dólar por 1 milhão de tokens. A conversão para reais é manual (o usuário ajusta a cotação).

const { numOrNull } = require("./util.js");

const SCENARIOS = [
  { id: "conversa", label: "Conversa curta", input: 2000, output: 500 },
  { id: "artigo", label: "Revisão de artigo", input: 20000, output: 4000 },
  { id: "conto", label: "Revisão pesada de conto", input: 60000, output: 12000 },
  { id: "codigo", label: "Sessão longa de código", input: 400000, output: 80000 },
];

function getScenario(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}

/**
 * Converte as várias formas de custo em faixas normalizadas:
 * { from, input, output, cacheRead, cacheWrite } — "from" = tokens de entrada a partir dos quais a faixa vale.
 * Aceita o formato do catálogo do OpenCode (array com tier) e o formato do models.dev.
 */
function normalizeTiers(cost) {
  if (!cost) return [];
  const arr = Array.isArray(cost) ? cost : [cost];
  const tiers = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const tierSize = raw.tier && raw.tier.size != null ? numOrNull(raw.tier.size) : raw.from != null ? numOrNull(raw.from) : 0;
    const input = numOrNull(raw.input);
    const output = numOrNull(raw.output);
    if (input == null && output == null) continue;
    const cache = raw.cache || {};
    tiers.push({
      from: tierSize || 0,
      input: input == null ? 0 : input,
      output: output == null ? 0 : output,
      cacheRead: numOrNull(raw.cache_read != null ? raw.cache_read : cache.read),
      cacheWrite: numOrNull(raw.cache_write != null ? raw.cache_write : cache.write),
    });
  }
  tiers.sort((a, b) => a.from - b.from);
  // remove faixas duplicadas com o mesmo "from"
  const out = [];
  for (const t of tiers) {
    if (out.length && out[out.length - 1].from === t.from) out[out.length - 1] = t;
    else out.push(t);
  }
  return out;
}

/** Faixa aplicável para uma quantidade de tokens de entrada (total de entrada). */
function tierFor(tiers, inputTokens) {
  if (!Array.isArray(tiers) || !tiers.length) return null;
  let chosen = tiers[0];
  for (const t of tiers) {
    if (inputTokens != null && t.from <= inputTokens) chosen = t;
  }
  return chosen;
}

/**
 * Custo de um modelo em um cenário.
 * @returns {{kind:"free"|"plan"|"router"|"paid"|"unknown", usd:number|null, tier:object|null, note:string}}
 */
function costFor(model, inputTokens, outputTokens) {
  const cls = model.className;
  const inp = Number(inputTokens) || 0;
  const out = Number(outputTokens) || 0;
  if (cls === "plan") return { kind: "plan", usd: null, tier: null, note: "consome limite do plano" };
  if (cls === "free") return { kind: "free", usd: 0, tier: null, note: "sujeito a limites do provedor" };
  if (model.router) return { kind: "router", usd: null, tier: null, note: "preço variável (o roteador escolhe o modelo)" };
  const tiers = model.tiers || [];
  if (!tiers.length) return { kind: "unknown", usd: null, tier: null, note: "preço não informado" };
  const tier = tierFor(tiers, inp);
  const usd = (inp / 1000000) * tier.input + (out / 1000000) * tier.output;
  return {
    kind: "paid",
    usd: usd,
    tier: tier,
    note: tier.from > 0 ? "faixa de " + tier.from + " tokens de entrada aplicada" : "",
  };
}

/** Custo total já com a conversão para reais. */
function costWithBrl(model, inputTokens, outputTokens, fx) {
  const c = costFor(model, inputTokens, outputTokens);
  const brl = c.usd != null && fx ? c.usd * fx : null;
  return { kind: c.kind, usd: c.usd, brl: brl, tier: c.tier, note: c.note };
}

/** Preço de tabela da primeira faixa (usado no cartão). */
function basePrice(model) {
  const tiers = model.tiers || [];
  if (!tiers.length) return null;
  const t = tiers[0];
  return { input: t.input, output: t.output, multiTier: tiers.length > 1, tiers: tiers };
}

module.exports = {
  SCENARIOS,
  getScenario,
  normalizeTiers,
  tierFor,
  costFor,
  costWithBrl,
  basePrice,
};
