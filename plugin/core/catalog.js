"use strict";

// Monta a "visão" do painel a partir do cache + arquivos manuais.
// Regra principal: a lista de modelos é SOMENTE o catálogo conectado do OpenCode.
// Artificial Analysis, LMArena, OpenRouter API e models.dev só enriquecem esses mesmos modelos.

const { normText, numOrNull, percentileOf, percentileFromRank } = require("./util.js");
const { buildCandidates } = require("./normalize.js");
const { buildAaIndex, matchAa, buildAaDistributions, rowToObject } = require("./aa.js");
const { LM_CATEGORIES, buildLmStore, matchLm, lmLatestDate } = require("./lmarena.js");
const { normalizeTiers } = require("./pricing.js");
const { buildPlanMatcher, classifyModel } = require("./classify.js");
const { computeDims } = require("./rank.js");
const { PT, fill } = require("./i18n.js");

// Roteadores conhecidos do OpenRouter (preço definido pelo modelo escolhido em tempo real).
const ROUTER_IDS = new Set(["openrouter/auto", "openrouter/fusion", "openrouter/pareto-code"]);

const PROVIDER_LABELS = {
  openrouter: "OpenRouter",
  opencode: "OpenCode",
};

function providerLabel(providerId) {
  return PROVIDER_LABELS[providerId] || providerId;
}

function anyQuality(dims) {
  return !!(dims && (dims.general != null || dims.writing != null || dims.coding != null || dims.agentic != null || dims.documents != null));
}

/** Constrói a visão completa. `manual` = { aliases, planConfig, lmSnapshot }. */
function buildViewModel(opts) {
  const cache = opts.cache || {};
  const manual = opts.manual || {};
  const now = opts.now || Date.now();
  const S = opts.strings || PT;
  const catalog = cache.catalog && Array.isArray(cache.catalog.models) ? cache.catalog : null;
  const orMap = (cache.openrouter && cache.openrouter.byId) || {};
  const mdMap = (cache.modelsdev && cache.modelsdev.byKey) || {};
  const aaRows = cache.aa && Array.isArray(cache.aa.rows) ? cache.aa.rows : [];
  const aaIndex = buildAaIndex(aaRows);
  const aaDist = buildAaDistributions(aaRows);

  let lmSource = "embutido";
  let lmData = null;
  let lmFetchedAt = null;
  if (cache.lmarena && cache.lmarena.categories && Object.keys(cache.lmarena.categories).length) {
    lmData = cache.lmarena;
    lmSource = "coletado";
    lmFetchedAt = cache.lmarena.fetchedAt || null;
  } else if (manual.lmSnapshot && manual.lmSnapshot.categories) {
    lmData = { categories: manual.lmSnapshot.categories };
    lmSource = "embutido";
  }
  const lmStore = buildLmStore(lmData);
  const isPlan = buildPlanMatcher(manual.planConfig);
  const aliasEntries = (manual.aliases && manual.aliases.entries) || {};

  const models = [];
  const list = catalog ? catalog.models : [];

  for (const raw of list) {
    if (!raw) continue;
    const providerId = String(raw.providerID || "");
    const id = String(raw.id || raw.modelID || raw.name || "");
    const key = providerId + "/" + id;
    const name = String(raw.name || id);
    const orRec = orMap[id] || null;
    const mdRec = mdMap[key] || null;

    // ---- preço (faixas) ----
    let tiers = normalizeTiers(raw.cost);
    let priceSource = tiers.length ? "catálogo do OpenCode" : null;
    if (!tiers.length && mdRec && (mdRec.costIn != null || mdRec.costOut != null)) {
      tiers = normalizeTiers({ input: mdRec.costIn == null ? 0 : mdRec.costIn, output: mdRec.costOut == null ? 0 : mdRec.costOut });
      priceSource = "models.dev";
    }

    // ---- roteador ----
    const orPrompt = orRec && orRec.prompt != null ? Number(orRec.prompt) : null;
    const router = (orPrompt != null && orPrompt < 0) || ROUTER_IDS.has(id);

    // ---- classificação ----
    const cls = classifyModel({ providerId: providerId, tiers: tiers, router: router, isPlanProvider: isPlan }, S.classify);

    // ---- limites ----
    const catCtx = raw.limit && raw.limit.context != null ? numOrNull(raw.limit.context) : null;
    const orCtx = orRec && orRec.ctx != null ? numOrNull(orRec.ctx) : null;
    const mdCtx = mdRec && mdRec.ctx != null ? numOrNull(mdRec.ctx) : null;
    const context = catCtx != null ? catCtx : orCtx != null ? orCtx : mdCtx;
    const contextSource = catCtx != null ? "catálogo do OpenCode" : orCtx != null ? "OpenRouter" : mdCtx != null ? "models.dev" : null;
    const catOut = raw.limit && raw.limit.output != null ? numOrNull(raw.limit.output) : null;
    const orOut = orRec && orRec.maxOut != null ? numOrNull(orRec.maxOut) : null;
    const mdOut = mdRec && mdRec.out != null ? numOrNull(mdRec.out) : null;
    const output = catOut != null ? catOut : orOut != null ? orOut : mdOut;
    const outputSource = catOut != null ? "catálogo do OpenCode" : orOut != null ? "OpenRouter" : mdOut != null ? "models.dev" : null;

    // ---- capacidades ----
    const caps = raw.capabilities || {};
    const inputMods = (caps.input && caps.input.length ? caps.input : mdRec && mdRec.input ? mdRec.input : []) || [];
    const outputMods = (caps.output && caps.output.length ? caps.output : mdRec && mdRec.output ? mdRec.output : []) || [];
    const tools = caps.tools != null ? !!caps.tools : mdRec ? !!mdRec.tools : orRec ? !!orRec.tools : false;
    const vision = inputMods.includes("image") || inputMods.includes("video") || !!(orRec && orRec.vision);
    const variants = Array.isArray(raw.variants) ? raw.variants.slice() : [];
    const reasoning = variants.length > 0 || !!(mdRec && mdRec.reasoning) || !!(orRec && orRec.reasoning);
    const structured = mdRec ? !!mdRec.structured : false;

    // ---- benchmarks ----
    const candidates = buildCandidates({ name: name, id: id }, orRec, aliasEntries);
    const aaHit = matchAa(aaIndex, candidates);
    const lmHit = matchLm(lmStore, candidates);

    const p = {};
    let lm = null;
    let aa = null;
    let speed = null;
    let ttft = null;

    if (lmHit) {
      const hits = {};
      for (const spec of LM_CATEGORIES) {
        const h = lmHit.hits[spec.id];
        if (!h) continue;
        const catStore = lmStore.categories[spec.id];
        const pct = h.row.rank != null ? percentileFromRank(h.row.rank, catStore.count) : percentileOf(h.row.value, catStore.values);
        hits[spec.id] = {
          value: h.row.value,
          rank: h.row.rank,
          n: h.row.n,
          percentile: pct,
          name: h.row.name,
          via: h.via,
          date: catStore.date,
          metric: catStore.metric,
          label: spec.label,
        };
      }
      lm = { hits: hits, via: lmHit.via };
      if (hits.overall) p.lmOverall = hits.overall.percentile;
      if (hits.writing) p.lmWriting = hits.writing.percentile;
      if (hits.coding) p.lmCoding = hits.coding.percentile;
      if (hits.webdev) p.lmWebdev = hits.webdev.percentile;
      if (hits.agent) p.lmAgent = hits.agent.percentile;
      if (hits.document) p.lmDocument = hits.document.percentile;
    }

    if (aaHit) {
      const r = aaHit.row;
      aa = {
        name: r.name,
        creator: r.creator,
        intelligence: r.intelligence,
        coding: r.coding,
        agentic: r.agentic,
        speed: r.speed,
        ttft: r.ttft,
        via: aaHit.via,
        matchedKey: aaHit.matchedKey,
        variantCount: aaHit.variantCount,
        releaseDate: r.releaseDate,
        inputPrice: r.inputPrice,
        outputPrice: r.outputPrice,
      };
      speed = r.speed;
      ttft = r.ttft;
      if (r.intelligence != null) p.aaIntelligence = percentileOf(r.intelligence, aaDist.intelligence);
      if (r.coding != null) p.aaCoding = percentileOf(r.coding, aaDist.coding);
      if (r.agentic != null) p.aaAgentic = percentileOf(r.agentic, aaDist.agentic);
    }

    const dims = computeDims(p);
    const hasQuality = anyQuality(dims);

    // ---- avisos ----
    const warnings = [];
    if (cls.className === "free") warnings.push(S.w.freeNote);
    if (cls.className === "paid" && router) warnings.push(S.w.routerNote);
    if (cls.className === "plan") warnings.push(S.w.planNote);
    if (!tiers.length && cls.className === "paid" && !router) warnings.push(S.w.noPrice);
    if (catCtx != null && orCtx != null && catCtx !== orCtx) {
      warnings.push(fill(S.w.ctxDiff, { a: catCtx, b: orCtx }));
    }
    const priceDiff = computePriceDiff(tiers, orRec, cls.className);
    if (priceDiff) warnings.push(fill(S.w.priceDiff, { v: priceDiff }));

    const base = tiers.length ? tiers[0] : null;
    models.push({
      key: key,
      providerId: providerId,
      providerLabel: providerLabel(providerId),
      id: id,
      fullId: key,
      name: name,
      className: cls.className,
      tab: cls.tab,
      router: cls.router,
      badgeText: cls.badgeText,
      badges: cls.badges,
      connected: raw.enabled !== false,
      capabilities: {
        tools: tools,
        vision: vision,
        reasoning: reasoning,
        structured: structured,
        input: inputMods,
        output: outputMods,
      },
      variants: variants,
      released: raw.released != null ? raw.released : null,
      tiers: tiers,
      priceSource: priceSource,
      basePrice: base ? { input: base.input, output: base.output, multiTier: tiers.length > 1 } : null,
      limit: {
        context: context,
        output: output,
        contextSource: contextSource,
        outputSource: outputSource,
        orContext: orCtx,
      },
      dims: dims,
      bench: {
        lm: lm,
        aa: aa,
        speed: speed,
        ttft: ttft,
        dims: dims,
        hasQuality: hasQuality,
        percentiles: p,
      },
      warnings: warnings,
    });
  }

  const lmDate = lmLatestDate(lmData);
  const aaFetchedAt = cache.aa && cache.aa.fetchedAt ? cache.aa.fetchedAt : null;
  const view = {
    builtAt: now,
    models: models,
    byKey: new Map(models.map((m) => [m.key, m])),
    lm: {
      source: lmSource,
      date: lmDate,
      fetchedAt: lmFetchedAt,
      categories: LM_CATEGORIES.reduce((acc, spec) => {
        const c = lmStore.categories[spec.id];
        acc[spec.id] = c ? { date: c.date, count: c.count } : null;
        return acc;
      }, {}),
    },
    aa: {
      fetchedAt: aaFetchedAt,
      indexVersion: cache.aa && cache.aa.indexVersion ? cache.aa.indexVersion : null,
      count: aaRows.length,
    },
    or: { fetchedAt: cache.openrouter && cache.openrouter.fetchedAt ? cache.openrouter.fetchedAt : null },
    md: { fetchedAt: cache.modelsdev && cache.modelsdev.fetchedAt ? cache.modelsdev.fetchedAt : null },
    catalog: {
      source: catalog ? catalog.source : null,
      fetchedAt: catalog ? catalog.fetchedAt : null,
      directory: catalog ? catalog.directory : null,
      count: list.length,
    },
    meta: cache.meta || {},
    savedAt: cache.savedAt || null,
  };
  return view;
}

/** Compara o primeiro preço do catálogo com o preço público do OpenRouter; devolve texto ou null. */
function computePriceDiff(tiers, orRec, className) {
  if (className !== "paid" || !tiers || !tiers.length || !orRec) return null;
  const op = orRec.prompt;
  const oc = orRec.completion;
  if (op == null || oc == null || op < 0 || oc < 0) return null;
  const orIn = op * 1000000;
  const orOut = oc * 1000000;
  const t = tiers[0];
  const different = (a, b) => Math.abs(a - b) > Math.max(0.0005, Math.max(Math.abs(a), Math.abs(b)) * 0.02);
  if (different(t.input, orIn) || different(t.output, orOut)) {
    return fmtPriceShort(orIn) + " / " + fmtPriceShort(orOut) + " por 1M";
  }
  return null;
}

function fmtPriceShort(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const s = (Math.abs(n) < 0.01 ? n.toFixed(4) : Math.abs(n) < 1 ? n.toFixed(3) : n.toFixed(2)).replace(/\.?0+$/, "");
  return "US$ " + s.replace(".", ",");
}

module.exports = {
  ROUTER_IDS,
  PROVIDER_LABELS,
  providerLabel,
  buildViewModel,
  computePriceDiff,
};
