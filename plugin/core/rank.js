"use strict";

// Rankings, perfis, economia, custo-benefício, recomendação e fronteira eficiente.
// Todos os cálculos são explicados em português no painel (tela Ajuda) e em docs/formula.md.

const { percentileOf, percentileFromRank, median } = require("./util.js");
const { costWithBrl } = require("./pricing.js");
const { fitStatus, excludesFromRanking } = require("./limits.js");
const fmt = require("./format.js");
const health = require("./health.js");
const { PT, fill } = require("./i18n.js");

const DIMENSION_LABELS = {
  general: "Geral",
  writing: "Escrita",
  coding: "Código",
  agentic: "Agente",
  documents: "Documentos",
};

const PROFILES = [
  {
    id: "geral",
    label: "Equilíbrio geral",
    weights: { general: 1 },
    text: "Qualidade geral (70% LMArena geral + 30% índice de inteligência da Artificial Analysis).",
  },
  {
    id: "escrita",
    label: "Redação de textos",
    weights: { writing: 0.7, general: 0.3 },
    text: "70% escrita criativa (LMArena) + 30% qualidade geral.",
  },
  {
    id: "codigo",
    label: "Programação",
    weights: { coding: 0.9, general: 0.1 },
    text: "90% código/agente + 10% qualidade geral.",
  },
  {
    id: "agente",
    label: "Agente no projeto",
    weights: { agentic: 0.75, coding: 0.25 },
    text: "75% agente (tarefas reais) + 25% código/agente.",
  },
  {
    id: "pesquisa",
    label: "Pesquisa e documentos longos",
    weights: { documents: 0.6, general: 0.4 },
    text: "60% documentos longos + 40% qualidade geral.",
  },
  {
    id: "rapida",
    label: "Tarefa rápida e barata",
    weights: { general: 1 },
    text: "Qualidade geral (mesma do equilíbrio geral), mas a recomendação pesa 50% qualidade e 50% economia.",
  },
];

const SORTS = [
  { id: "recomendado", label: "Recomendado", help: "80% qualidade do perfil + 20% economia (no perfil Tarefa rápida e barata: 50% + 50%)." },
  { id: "desempenho", label: "Desempenho", help: "Maior nota de qualidade do perfil ativo." },
  { id: "custo-beneficio", label: "Custo-benefício", help: "Qualidade dividida pelo custo no cenário (gratuitos não são penalizados)." },
  { id: "custo", label: "Menor custo", help: "Menor custo total no cenário escolhido." },
  { id: "recente", label: "Mais recente", help: "Lançamentos mais recentes primeiro, pela data do catálogo; sem data vão para o fim." },
  { id: "contexto", label: "Contexto", help: "Maior janela de contexto." },
  { id: "velocidade", label: "Velocidade (benchmark)", help: "Média de tokens de saída por segundo da Artificial Analysis." },
  { id: "tempo-resposta", label: "Tempo de resposta", help: "Saúde observada do momento: rápida/operacional, lenta, degradada; sem dados vai para o fim." },
];

function getProfile(id) {
  return PROFILES.find((p) => p.id === id) || PROFILES[0];
}

function getSort(id) {
  return SORTS.find((s) => s.id === id) || SORTS[0];
}

/** Média ponderada ignorando valores ausentes (renormaliza sobre o que existe). */
function wavg(pairs) {
  let sum = 0;
  let weight = 0;
  for (const pair of pairs) {
    const v = pair[0];
    const w = pair[1];
    if (v != null && Number.isFinite(v) && w > 0) {
      sum += v * w;
      weight += w;
    }
  }
  return weight > 0 ? sum / weight : null;
}

/** Nota de qualidade (0 a 100) de um modelo no perfil escolhido. */
function profileQuality(dims, profile) {
  if (!dims) return null;
  const pairs = [];
  for (const key of Object.keys(profile.weights)) {
    pairs.push([dims[key], profile.weights[key]]);
  }
  return wavg(pairs);
}

/**
 * Junta os percentis das fontes em 5 dimensões de qualidade (0 a 100 cada).
 * @param {object} p percentis: lmOverall, lmWriting, lmCoding, lmWebdev, lmAgent, lmDocument, aaIntelligence, aaCoding, aaAgentic
 */
function computeDims(p) {
  return {
    general: wavg([
      [p.lmOverall, 70],
      [p.aaIntelligence, 30],
    ]),
    writing: p.lmWriting != null ? p.lmWriting : null,
    coding: wavg([
      [p.lmCoding, 35],
      [p.lmWebdev, 20],
      [p.lmAgent, 25],
      [p.aaCoding, 10],
      [p.aaAgentic, 10],
    ]),
    agentic: wavg([
      [p.lmAgent, 60],
      [p.aaAgentic, 40],
    ]),
    documents: p.lmDocument != null ? p.lmDocument : null,
  };
}

function costRank(cost) {
  if (!cost) return 9;
  switch (cost.kind) {
    case "free":
      return 0;
    case "plan":
      return 1;
    case "paid":
      return 2;
    case "router":
      return 3;
    default:
      return 4;
  }
}

function compareCost(a, b) {
  const ra = costRank(a);
  const rb = costRank(b);
  if (ra !== rb) return ra - rb;
  if (a && b && a.usd != null && b.usd != null && a.usd !== b.usd) return a.usd - b.usd;
  return 0;
}

/**
 * Calcula, para cada modelo, custo no cenário, encaixe nos limites, economia,
 * qualidade, custo-benefício e recomendação.
 * Modelos INVIÁVEIS no cenário (não cabem em contexto ou saída máxima) ficam com
 * recomendação e custo-benefício nulos e saem da fronteira eficiente, mas continuam
 * na listagem, na ordenação por desempenho/custo e nos detalhes.
 * @returns {{byKey: Map, ref: number|null, profile: object}}
 */
function evaluate(models, opts) {
  const profile = getProfile(opts.profileId);
  const fx = Number(opts.fx) || 0;
  const costs = new Map();
  const paidUsd = [];
  for (const m of models) {
    const c = costWithBrl(m, opts.input, opts.output, fx);
    costs.set(m.key, c);
    if (c.kind === "paid" && c.usd != null) paidUsd.push(c.usd);
  }
  const ref = median(paidUsd);
  const byKey = new Map();
  for (const m of models) {
    const cost = costs.get(m.key);
    const fit = fitStatus(m, opts.input, opts.output);
    const excluded = excludesFromRanking(fit);
    const quality = profileQuality(m.dims, profile);
    let economy;
    if (cost.kind === "free") economy = 100;
    else if (cost.kind === "plan") economy = 65;
    else if (cost.kind === "router") economy = 50;
    else if (cost.kind === "paid" && cost.usd != null) economy = ref && ref > 0 ? (100 * ref) / (ref + cost.usd) : cost.usd === 0 ? 100 : 0;
    else economy = 20;

    let recommended = null;
    if (quality != null && !excluded) {
      recommended = profile.id === "rapida" ? 0.5 * quality + 0.5 * economy : 0.8 * quality + 0.2 * economy;
    }

    let cb = null;
    let cbFactor = null;
    if (quality != null && !excluded) {
      if (cost.kind === "free") cbFactor = 0;
      else if (cost.kind === "plan") cbFactor = 0.35;
      else if (cost.kind === "router") cbFactor = 1;
      else if (cost.kind === "paid" && cost.usd != null) cbFactor = ref && ref > 0 ? cost.usd / ref : cost.usd > 0 ? 1 : 0;
      else cbFactor = 1;
      cb = quality / (1 + cbFactor);
    }

    byKey.set(m.key, {
      cost: cost,
      fit: fit,
      excluded: excluded,
      economy: economy,
      quality: quality,
      recommended: recommended,
      cb: cb,
      cbFactor: cbFactor,
    });
  }
  return { byKey: byKey, ref: ref, profile: profile };
}

function sortModels(models, sortId, evaluation) {
  const list = models.slice();
  const ev = (m) => evaluation.byKey.get(m.key) || {};
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), "pt-BR");

  if (sortId === "custo") {
    list.sort((a, b) => {
      const ca = ev(a).cost;
      const cb = ev(b).cost;
      const r = compareCost(ca, cb);
      if (r !== 0) return r;
      const qa = ev(a).quality;
      const qb = ev(b).quality;
      if (qa != null || qb != null) return (qb == null ? -1 : qb) - (qa == null ? -1 : qa);
      return byName(a, b);
    });
    return list;
  }
  if (sortId === "velocidade") {
    list.sort((a, b) => {
      const sa = a.bench && a.bench.speed != null ? a.bench.speed : null;
      const sb = b.bench && b.bench.speed != null ? b.bench.speed : null;
      if (sa == null && sb == null) return byName(a, b);
      if (sa == null) return 1;
      if (sb == null) return -1;
      if (sb !== sa) return sb - sa;
      return byName(a, b);
    });
    return list;
  }
  if (sortId === "tempo-resposta") {
    // Faixas: rápida/operacional -> lenta -> degradada -> sem dados (só no fim desta ordenação).
    // Dentro das faixas verdes/amarelas: TTFT crescente, depois uptime decrescente, depois nome.
    // Entre degradados: uptime decrescente (menos quebrado primeiro), depois TTFT, depois nome.
    const tier = (m) => health.healthLevelRank(m.health);
    const ttft = (m) => (m.health && m.health.ttftMs != null ? m.health.ttftMs : null);
    const up = (m) => (m.health && m.health.uptime != null ? m.health.uptime : null);
    list.sort((a, b) => {
      const ta = tier(a);
      const tb = tier(b);
      if (ta !== tb) return ta - tb;
      if (ta === 3) return byName(a, b);
      const tta = ttft(a);
      const ttb = ttft(b);
      const ua = up(a);
      const ub = up(b);
      if (ta === 2) {
        // Sem uptime publicado vai depois de quem tem uptime; números maiores = menos degradado.
        if (ua != null || ub != null) {
          if (ua == null) return 1;
          if (ub == null) return -1;
          if (ua !== ub) return ub - ua;
        }
        if (tta != null || ttb != null) {
          if (tta == null) return 1;
          if (ttb == null) return -1;
          if (tta !== ttb) return tta - ttb;
        }
        return byName(a, b);
      }
      if (tta != null || ttb != null) {
        if (tta == null) return 1;
        if (ttb == null) return -1;
        if (tta !== ttb) return tta - ttb;
      }
      if (ua != null || ub != null) {
        if (ua == null) return 1;
        if (ub == null) return -1;
        if (ua !== ub) return ub - ua;
      }
      return byName(a, b);
    });
    return list;
  }
  if (sortId === "contexto") {
    list.sort((a, b) => {
      const ca = a.limit && a.limit.context != null ? a.limit.context : null;
      const cb = b.limit && b.limit.context != null ? b.limit.context : null;
      if (ca == null && cb == null) return byName(a, b);
      if (ca == null) return 1;
      if (cb == null) return -1;
      if (cb !== ca) return cb - ca;
      return byName(a, b);
    });
    return list;
  }
  if (sortId === "recente") {
    // Mais recente primeiro pela data do catálogo; quem não tem data vai para o fim.
    list.sort((a, b) => {
      const ra = a.released != null ? a.released : null;
      const rb = b.released != null ? b.released : null;
      if (ra == null && rb == null) return byName(a, b);
      if (ra == null) return 1;
      if (rb == null) return -1;
      if (rb !== ra) return rb - ra;
      return byName(a, b);
    });
    return list;
  }
  const key = sortId === "desempenho" ? "quality" : sortId === "custo-beneficio" ? "cb" : "recommended";
  list.sort((a, b) => {
    const va = ev(a)[key];
    const vb = ev(b)[key];
    if (va == null && vb == null) return byName(a, b);
    if (va == null) return 1;
    if (vb == null) return -1;
    if (vb !== va) return vb - va;
    const r = compareCost(ev(a).cost, ev(b).cost);
    if (r !== 0) return r;
    return byName(a, b);
  });
  return list;
}

/**
 * Fronteira eficiente: entre modelos com custo numérico (gratuitos = 0 e pagos), os que não são dominados
 * (nenhum outro tem custo menor ou igual E qualidade maior ou igual com pelo menos uma desigualdade).
 */
function efficientFrontier(models, evaluation) {
  const pts = [];
  for (const m of models) {
    const e = evaluation.byKey.get(m.key);
    if (!e || e.quality == null) continue;
    if (e.fit && e.fit.status === "infeasible") continue;
    const c = e.cost;
    if (c.kind === "free") pts.push({ key: m.key, name: m.name, cost: 0, quality: e.quality });
    else if (c.kind === "paid" && c.usd != null) pts.push({ key: m.key, name: m.name, cost: c.usd, quality: e.quality });
  }
  const frontier = [];
  for (const p of pts) {
    let dominated = false;
    for (const o of pts) {
      if (o === p) continue;
      if (o.cost <= p.cost && o.quality >= p.quality && (o.cost < p.cost || o.quality > p.quality)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) frontier.push(p);
  }
  frontier.sort((a, b) => a.cost - b.cost || b.quality - a.quality);
  return frontier;
}

/** Motivo curto da recomendação, exibido no cartão quando ordenado por "Recomendado". */
function shortReason(model, e, profile, scenarioLabel, S) {
  const R = (S && S.reason) || PT.reason;
  if (!e) return "";
  if (e.fit && e.fit.status === "infeasible") return fill(R.infeasible, { sc: scenarioLabel || "" });
  if (e.quality == null) return R.none;
  const q = Math.round(e.quality);
  const c = e.cost;
  if (c.kind === "free") return fill(R.free, { q: q, p: profile.label });
  if (c.kind === "plan") return fill(R.plan, { q: q });
  if (c.kind === "router") return fill(R.router, { q: q });
  if (c.kind === "paid" && c.usd != null) {
    return fill(R.paid, { q: q, p: profile.label, usd: fmt.fmtUsd(c.usd), sc: scenarioLabel });
  }
  return fill(R.plain, { q: q });
}

module.exports = {
  DIMENSION_LABELS,
  PROFILES,
  SORTS,
  getProfile,
  getSort,
  wavg,
  profileQuality,
  computeDims,
  evaluate,
  sortModels,
  efficientFrontier,
  shortReason,
  costRank,
  compareCost,
  percentileOf,
  percentileFromRank,
};
