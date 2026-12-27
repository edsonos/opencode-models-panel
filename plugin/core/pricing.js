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
 * { from, input, output, cacheRead, cacheWrite, thresholdKnown }.
 * "from" = tokens de entrada a partir dos quais a faixa vale.
 *
 * Semântica verificada nas APIs (docs/fontes.md):
 *  - catálogo do OpenCode: `tier: { type: "context", size }` vem do models.dev, cujo
 *    `when.context` (gt/ggte) é avaliado contra o tamanho de ENTRADA da chamada;
 *  - OpenRouter: `pricing.overrides[].min_prompt_tokens` é explicitamente de prompt.
 * Um tipo de faixa diferente de "context" tem limiar de significado desconhecido:
 * marcamos thresholdKnown = false e essa faixa NUNCA é escolhida por tokens.
 */
function normalizeTiers(cost) {
  if (!cost) return [];
  const arr = Array.isArray(cost) ? cost : [cost];
  const tiers = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const hasTier = raw.tier != null && typeof raw.tier === "object";
    const tierType = hasTier && raw.tier.type != null ? String(raw.tier.type) : null;
    const thresholdKnown = !hasTier || tierType == null || tierType === "context";
    const tierSize = hasTier && raw.tier.size != null ? numOrNull(raw.tier.size) : raw.from != null ? numOrNull(raw.from) : 0;
    const input = numOrNull(raw.input);
    const output = numOrNull(raw.output);
    if (input == null && output == null) continue;
    const cache = raw.cache || {};
    tiers.push({
      from: tierSize || 0,
      thresholdKnown: thresholdKnown,
      tierType: tierType,
      input: input == null ? 0 : input,
      output: output == null ? 0 : output,
      cacheRead: numOrNull(raw.cache_read != null ? raw.cache_read : cache.read),
      cacheWrite: numOrNull(raw.cache_write != null ? raw.cache_write : cache.write),
    });
  }
  return sortTiers(tiers);
}

/** Ordena por limiar e remove faixas duplicadas com o mesmo "from" (a última vence). */
function sortTiers(tiers) {
  const sorted = tiers.slice().sort((a, b) => (a.from || 0) - (b.from || 0));
  const out = [];
  for (const t of sorted) {
    if (out.length && out[out.length - 1].from === t.from) out[out.length - 1] = t;
    else out.push(t);
  }
  return out;
}

/**
 * Faixas a partir de um registro público do OpenRouter (id exato — nunca por parecido).
 * Usado como fonte complementar quando o catálogo do OpenCode não informa preço.
 * Respeita `min_prompt_tokens` dos overrides (limiar em tokens de entrada).
 */
function tiersFromOpenRouter(orRec) {
  if (!orRec) return [];
  const prompt = numOrNull(orRec.prompt);
  const completion = numOrNull(orRec.completion);
  if (prompt == null || completion == null || prompt < 0 || completion < 0) return [];
  const cacheRead = numOrNull(orRec.cacheRead);
  const cacheWrite = numOrNull(orRec.cacheWrite);
  // preços do OpenRouter são POR TOKEN: entrada, saída e cache viram valores por 1M
  const cacheRead1m = cacheRead != null ? cacheRead * 1000000 : null;
  const cacheWrite1m = cacheWrite != null ? cacheWrite * 1000000 : null;
  const base = {
    from: 0,
    thresholdKnown: true,
    tierType: null,
    input: prompt * 1000000,
    output: completion * 1000000,
    cacheRead: cacheRead1m,
    cacheWrite: cacheWrite1m,
  };
  const tiers = [base];
  const overrides = Array.isArray(orRec.overrides) ? orRec.overrides : [];
  for (const ov of overrides) {
    if (!Array.isArray(ov) || ov.length < 3) continue;
    const from = numOrNull(ov[0]);
    const p = numOrNull(ov[1]);
    const c = numOrNull(ov[2]);
    if (p == null || c == null || p < 0 || c < 0 || !from || from <= 0) continue;
    tiers.push({ from: from, thresholdKnown: true, tierType: "min_prompt_tokens", input: p * 1000000, output: c * 1000000, cacheRead: cacheRead1m, cacheWrite: cacheWrite1m });
  }
  return sortTiers(tiers);
}

/**
 * Faixa aplicável para uma quantidade de tokens de entrada.
 * Faixas com limiar de significado desconhecido são ignoradas (valem a faixa base).
 */
function tierFor(tiers, inputTokens) {
  if (!Array.isArray(tiers) || !tiers.length) return null;
  let chosen = tiers[0];
  for (const t of tiers) {
    if (t.thresholdKnown === false) continue;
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

/**
 * Custo do cenário assumindo 100% de acerto na leitura de cache (melhor caso).
 * Premissa explícita: só a ENTRADA é lida do cache; a escrita de cache não é
 * estimada porque depende do estado do cache em cada chamada.
 * @returns {number|null} US$ ou null quando não há preço de cache publicado
 */
function costWithFullCache(model, inputTokens, outputTokens) {
  const c = costFor(model, inputTokens, outputTokens);
  if (c.kind !== "paid" || !c.tier || c.tier.cacheRead == null) return null;
  const inp = Number(inputTokens) || 0;
  const out = Number(outputTokens) || 0;
  const usd = (inp / 1000000) * c.tier.cacheRead + (out / 1000000) * c.tier.output;
  return Number.isFinite(usd) ? usd : null;
}

module.exports = {
  SCENARIOS,
  getScenario,
  normalizeTiers,
  sortTiers,
  tiersFromOpenRouter,
  tierFor,
  costFor,
  costWithBrl,
  costWithFullCache,
  basePrice,
};
