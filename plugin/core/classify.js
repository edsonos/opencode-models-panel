"use strict";

// Classificação de cada modelo em: Gratuito, Pago por uso, Assinatura/plano (e o aviso de roteador).
// Regra: plano primeiro (pelo provedor), depois preço zero -> gratuito, senão pago por uso.
// Roteadores do OpenRouter têm preço variável: ficam em "Pagos por uso" com selo de roteador,
// exceto openrouter/free, que é realmente gratuito (preço 0).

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
 * @param {{providerId:string, tiers:Array, router:boolean, isPlanProvider:Function}} input
 * @returns {{className:"free"|"paid"|"plan", router:boolean, badgeText:string, badges:Array, tab:"gratuitos"|"pagos"|"assinatura"}}
 */
function classifyModel(input, C) {
  const c = C || PT.classify;
  const plan = input.isPlanProvider ? !!input.isPlanProvider(input.providerId) : false;
  const router = !!input.router;
  let className = "paid";
  if (plan) className = "plan";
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
  return { className: className, router: router, badgeText: badgeText, badges: badges, tab: tab };
}

module.exports = {
  buildPlanMatcher,
  isZeroCost,
  classifyModel,
};
