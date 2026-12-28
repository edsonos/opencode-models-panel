"use strict";

// Classificação de cada modelo em: Gratuito, Pago por uso, Assinatura/plano (e o aviso de roteador).
// Regra: plano primeiro (pelo provedor), depois a regra manual de free tier (freeConfig.js,
// ex.: NVIDIA inteiro e a lista do Google AI Studio), depois preço zero -> gratuito, senão
// pago por uso. Roteadores do OpenRouter têm preço variável: ficam em "Pagos por uso" com
// selo de roteador, exceto openrouter/free, que é realmente gratuito (preço 0).

const { normText } = require("./util.js");
const { PT } = require("./i18n.js");

function buildPlanMatcher(planConfig) {
  const ids = new Set(((planConfig && planConfig.providers) || []).map((p) => normText(p).replace(/ /g, "-")));
  const patterns = ((planConfig && planConfig.patterns) || []).map((p) => String(p).toLowerCase());
  return function isPlanProvider(providerId) {
    const id = String(providerId || "").toLowerCase();
    if (ids.has(id)) return true;
    for (const p of patterns) {
      if (p && id.includes(p)) return true;
    }
    return false;
  };
}

function isZeroCost(tiers) {
  if (!Array.isArray(tiers) || !tiers.length) return false;
  return tiers.every((t) => Number(t.input || 0) === 0 && Number(t.output || 0) === 0);
}

/**
 * Monta o verificador de gratuidade por regra manual (freeConfig.js + ajustes locais).
 * Regra "all": todos os modelos do provedor são gratuitos.
 * Regra "freeIds": somente os ids listados são gratuitos (comparação por id exato, em minúsculas).
 * Regra "excludeIds": ids que NÃO são gratuitos mesmo sob "all" — é o que os ajustes
 * locais gravados pelo freeverify.js usam para tirar um modelo da regra geral sem
 * reescrever o freeConfig.js instalado.
 * @param {object|null} freeConfig
 * @returns {(providerId:string, modelId:string) => boolean}
 */
function buildFreeMatcher(freeConfig) {
  const providers = (freeConfig && freeConfig.providers) || {};
  const byProvider = {};
  for (const key of Object.keys(providers)) {
    byProvider[String(key).toLowerCase()] = providers[key] || {};
  }
  return function isFreeByRule(providerId, modelId) {
    const rule = byProvider[String(providerId || "").toLowerCase()];
    if (!rule) return false;
    const id = String(modelId || "").toLowerCase();
    const exclude = Array.isArray(rule.excludeIds) ? rule.excludeIds : [];
    for (const x of exclude) {
      if (String(x).toLowerCase() === id) return false;
    }
    if (rule.all) return true;
    const ids = Array.isArray(rule.freeIds) ? rule.freeIds : [];
    for (const x of ids) {
      if (String(x).toLowerCase() === id) return true;
    }
    return false;
  };
}

/**
 * Ids marcados como indisponíveis pela fonte oficial (verificação empírica).
 * @param {object|null} freeConfig
 * @returns {Set<string>} conjunto de "<provider>/<id>" em minúsculas
 */
function buildUnavailableSet(freeConfig) {
  const out = new Set();
  const providers = (freeConfig && freeConfig.providers) || {};
  for (const key of Object.keys(providers)) {
    const rule = providers[key] || {};
    const ids = Array.isArray(rule.unavailableIds) ? rule.unavailableIds : [];
    for (const id of ids) out.add(String(key).toLowerCase() + "/" + String(id).toLowerCase());
  }
  return out;
}

/**
 * @param {{providerId:string, tiers:Array, router:boolean, isPlanProvider:Function, freeByRule:boolean}} input
 * @returns {{className:"free"|"paid"|"plan", router:boolean, freeByRule:boolean, badgeText:string, badges:Array, tab:"gratuitos"|"pagos"|"assinatura"}}
 */
function classifyModel(input, C) {
  const c = C || PT.classify;
  const plan = input.isPlanProvider ? !!input.isPlanProvider(input.providerId) : false;
  const router = !!input.router;
  const freeRule = !plan && !!input.freeByRule; // regra manual de free tier (ex.: Google AI Studio, NVIDIA)
  let className = "paid";
  if (plan) className = "plan";
  else if (freeRule) className = "free"; // regra manual vence o preço pago listado no catálogo
  else if (router) className = "paid"; // roteador nunca é gratuito, mesmo com custo 0 no catálogo (exceto openrouter/free, que não é roteador)
  else if (isZeroCost(input.tiers)) className = "free";

  let badgeText;
  let badges;
  let tab;
  if (className === "plan") {
    badgeText = c.plan;
    badges = [{ text: badgeText, variant: "accent" }];
    tab = "assinatura";
  } else if (className === "free") {
    badgeText = c.free;
    badges = [{ text: badgeText, variant: "success" }];
    tab = "gratuitos";
  } else {
    badgeText = c.paid;
    badges = [{ text: badgeText, variant: "neutral" }];
    if (router) badges.push({ text: c.router, variant: "warning" });
    tab = "pagos";
  }
  return { className: className, router: router, freeByRule: className === "free" && freeRule, badgeText: badgeText, badges: badges, tab: tab };
}

module.exports = {
  buildPlanMatcher,
  buildFreeMatcher,
  buildUnavailableSet,
  isZeroCost,
  classifyModel,
};
