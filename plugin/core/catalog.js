"use strict";

// Monta a "visão" do painel a partir do cache + arquivos manuais.
// Regra principal: a lista de modelos é SOMENTE o catálogo conectado do OpenCode.
// Artificial Analysis, LMArena, OpenRouter API e models.dev só enriquecem esses mesmos modelos.

const { normText, numOrNull, percentileOf, percentileFromRank, deepClone, stripVendorPrefix } = require("./util.js");
const { buildCandidates, stripFreeSuffix } = require("./normalize.js");
const inheritance = require("./inheritance.js");
const { buildAaIndex, matchAa, buildAaDistributions, rowToObject } = require("./aa.js");
const { LM_CATEGORIES, buildLmStore, matchLm, lmLatestDate } = require("./lmarena.js");
const { normalizeTiers, tiersFromOpenRouter } = require("./pricing.js");
const { buildPlanMatcher, buildFreeMatcher, buildUnavailableSet, classifyModel } = require("./classify.js");
const freeverify = require("./freeverify.js");
const { computeDims } = require("./rank.js");
const evidence = require("./evidence.js");
const { groupLocalModels } = require("./ollama.js");
const health = require("./health.js");
const { PT, fill } = require("./i18n.js");

// Roteadores conhecidos do OpenRouter (preço definido pelo modelo escolhido em tempo real).
const ROUTER_IDS = new Set(["openrouter/auto", "openrouter/fusion", "openrouter/pareto-code"]);

const PROVIDER_LABELS = {
  openrouter: "OpenRouter",
  opencode: "OpenCode",
  google: "Google AI Studio",
  nvidia: "NVIDIA NIM",
  ollama: "Ollama (local)",
};

function providerLabel(providerId) {
  return PROVIDER_LABELS[providerId] || providerId;
}

function anyQuality(dims) {
  return !!(dims && (dims.general != null || dims.writing != null || dims.coding != null || dims.agentic != null || dims.documents != null));
}

/**
 * Chave de família do modelo: agrupa as MESMAS ofertas do mesmo modelo espalhadas
 * por provedores e variantes de preço (ex.: GLM 5.3 gratuito e pago no OpenRouter,
 * grátis no OpenCode e no NVIDIA viram um só cartão com seleção de oferta).
 *
 * Regra CONSERVADORA — só sai o que não identifica o modelo:
 *   • tags de preço/infra no fim do nome: "(free)", "(TEE)" e o sufixo " Free"
 *     (o mesmo modelo com outro preço ou outra infraestrutura de execução);
 *   • tudo o mais fica: datas/snapshot ("(2024-11-20)"), "+" ("Command A+") e
 *     quaisquer outras tags distinguem modelos diferentes e jamais podem ser unidos.
 * A chave vem sempre do NOME, nunca do id: o mesmo modelo tem ids distintos em
 * cada provedor (ids não entram aqui de forma alguma).
 */
function familyKeyOf(name) {
  let s = String(name == null ? "" : name).trim();
  let guard = 0;
  while (guard++ < 6) {
    const next = s.replace(/\s*\((?:free|tee)\)\s*$/i, "");
    if (next === s) break;
    s = next;
  }
  // Normaliza mantendo o que DISTINGUE modelos: dígitos (datas/snapshots) e "+".
  const base = s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  // Variantes gratuitas também vêm como sufixo " Free" já normalizado.
  const free = stripFreeSuffix(base).base;
  return free || base || normText(name);
}

// ---------------------------------------------------------------------------
// Modelos locais do Ollama (aba "Locais"): NÃO entram na lista principal — a
// lista continua sendo só o catálogo conectado do OpenCode.
// ---------------------------------------------------------------------------

/** Token de tamanho no fim do nome normalizado: "27b", "a22b", "0.6b". */
const SIZE_TOKEN_RE = /^[a-z]?\d+(\.\d+)?b$/;

/** Remove até 2 tokens de tamanho do fim do nome ("qwen3 235b a22b" -> "qwen3"). */
function stripSizeTokens(norm) {
  const tokens = String(norm || "").split(" ").filter(Boolean);
  let end = tokens.length;
  let stripped = 0;
  while (end > 0 && stripped < 2 && SIZE_TOKEN_RE.test(tokens[end - 1])) {
    end--;
    stripped++;
  }
  return tokens.slice(0, end).join(" ");
}

/**
 * Candidatos (chaves EXATAS, em ordem de prioridade) para casar os benchmarks de
 * um modelo local pelo nome-base: 1) o nome-base normalizado; 2) alias manual
 * revisado; 3) o nome-base sem o sufixo de tamanho ("bonsai 2 5 27b" -> "bonsai 2 5").
 * Como no resto do painel, nunca há casamento por semelhança: ou a chave existe
 * na base, ou não casa (e o modelo fica "sem dados de ranking").
 */
function localCandidates(base, aliasEntries) {
  const out = buildCandidates({ name: base, id: base }, null, aliasEntries);
  const norm = normText(base);
  const stripped = stripSizeTokens(norm);
  if (stripped && stripped !== norm && !out.some((c) => c.key === stripped)) {
    out.push({ key: stripped, via: "nome sem o tamanho" });
  }
  return out;
}

/**
 * Tenta o mapa de fallback manual para modelos locais.
 * Retorna { baseModelKey, confidence, note } se houver entrada no mapa, senão null.
 * A chave do mapa é o nome normalizado do modelo LOCAL (ex.: "bonsai 2 5 27b").
 */
function localFallbackEntry(base, fallbackEntries) {
  if (!fallbackEntries) return null;
  const norm = normText(base);
  return fallbackEntries[norm] || null;
}

/**
 * Candidatos com fallback: primeiro tenta os candidatos normais (exato, alias manual, sem tamanho).
 * Se nenhum casar, tenta o mapa manual de fallback. Se o mapa tiver entrada, gera candidatos
 * para o modelo-base declarado no mapa (ex.: "Qwen3.8-27B").
 * Retorna { candidates, fallback: { baseModelKey, confidence, note } | null }.
 */
function localCandidatesWithFallback(base, aliasEntries, fallbackEntries) {
  const normal = localCandidates(base, aliasEntries);
  // Check if any normal candidate would actually match (we don't know here, but the caller
  // will try them first). The fallback is only used if normal candidates fail to match.
  const fallback = localFallbackEntry(base, fallbackEntries);
  if (!fallback) return { candidates: normal, fallback: null };
  // Build candidates for the fallback base model
  const fallbackCandidates = buildCandidates({ name: fallback.base, id: fallback.base }, null, aliasEntries);
  // Combine: normal first, then fallback candidates (marked)
  const combined = normal.concat(
    fallbackCandidates.map((c) => ({ ...c, via: "fallback: " + c.via, fallbackBase: fallback.base }))
  );
  return { candidates: combined, fallback };
}

/** Bench vazio para famílias de embedding (não são modelo de conversa). */
function emptyLocalBench() {
  return {
    lm: null,
    aa: null,
    speed: null,
    ttft: null,
    dims: { general: null, writing: null, coding: null, agentic: null, documents: null },
    hasQuality: false,
    percentiles: {},
    evidence: { lm: null, aa: null, overall: null, heuristic: true },
  };
}

/**
 * Monta a visão dos modelos locais: famílias de conversa separadas das de
 * embedding. `present` = havia dados de Ollama no cache (mesmo com zero modelos);
 * os modelos NÃO entram em `view.models` — a lista principal segue só catálogo.
 */
function buildLocalView(cache, opts) {
  const raw = cache && cache.ollama;
  const out = { present: false, fetchedAt: null, count: 0, chat: [], embeddings: [] };
  if (!raw) return out;
  out.present = true;
  out.fetchedAt = raw.fetchedAt || null;
  if (!Array.isArray(raw.models)) return out;
  out.count = raw.models.length;
  for (const fam of groupLocalModels(raw.models)) {
    const m = localFamilyModel(fam, opts.benchFor, opts.S, opts.aliasEntries, opts.fallbackEntries);
    if (fam.embedding) out.embeddings.push(m);
    else out.chat.push(m);
  }
  return out;
}

/** Família local -> modelo "comum" da visão (mesmo formato dos do catálogo, para
 *  reaproveitar avaliação, selos e encaixe de cenário). `benchFor` casa os
 *  benchmarks; velocidade/TTFT ficam de FORA de propósito: a AA mede no hardware
 *  dos provedores, não na máquina do usuário. */
function localFamilyModel(fam, benchFor, S, aliasEntries, fallbackEntries) {
  const base = String(fam.base || "");
  const key = "ollama/" + normText(base);
  const variants = fam.variants.map((v) => ({
    id: v.name,
    tag: v.ctxTag || "",
    ctx: v.ctx != null ? v.ctx : null,
    tools: !!v.tools,
    sizeBytes: v.sizeBytes != null ? v.sizeBytes : null,
    modifiedAt: v.modifiedAt || null,
    params: v.params || null,
    quant: v.quant || null,
  }));
  const primary = variants[0];
  const withCtx = variants.find((v) => v.ctx != null);
  // benchFor agora recebe o nome-base e retorna objeto com fallbackInfo
  const benchResult = fam.embedding ? emptyLocalBench() : benchFor(base);
  const bench = benchResult;
  const badges = [{ text: S.card.localBadge, variant: "accent" }];
  if (fam.embedding) badges.push({ text: S.card.embeddingBadge, variant: "warning" });
  return {
    key: key,
    familyKey: key,
    local: true,
    embedding: !!fam.embedding,
    providerId: "ollama",
    providerLabel: providerLabel("ollama"),
    id: primary.id,
    fullId: "ollama/" + primary.id,
    name: base,
    className: "free",
    tab: "locais",
    router: false,
    freeByRule: false,
    badgeText: fam.embedding ? S.card.embeddingBadge : S.card.localBadge,
    badges: badges,
    connected: true,
    offers: [], // preenchido em renderList quando o local entra na aba "Todos"
    capabilities: {
      tools: variants.some((v) => v.tools),
      vision: false,
      reasoning: false,
      structured: false,
      input: fam.embedding ? [] : ["text"],
      output: fam.embedding ? [] : ["text"],
    },
    localVariants: variants,
    variants: [],
    released: null,
    tiers: [{ from: 0, input: 0, output: 0 }],
    priceSource: "Ollama local",
    priceFallback: false,
    basePrice: { input: 0, output: 0, multiTier: false },
    limit: {
      context: withCtx ? withCtx.ctx : null,
      output: null,
      contextSource: "Ollama (/api/show)",
      outputSource: null,
      orContext: null,
    },
    dims: bench.dims,
    bench: bench,
    warnings: fam.embedding ? [S.local.privacy, S.local.embeddingNote] : [S.local.privacy],
    // Fallback info for UI rendering
    fallbackUsed: bench.fallbackUsed || false,
    fallbackInfo: bench.fallbackInfo || null,
  };
}

/**
 * Calcula o bloco de benchmarks a partir de candidatos de nome (chaves exatas nas fontes).
 * Compartilhado pelas ofertas do catálogo e pela resolução de alvo concreto de aliases.
 */
function computeBenchFromCandidates(candidates, ctx) {
  const { aaIndex, aaDist, lmStore, now } = ctx;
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
        evidence: Object.assign(evidence.fromSample(h.row.n, catStore.date, now), { metric: catStore.metric }),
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
  const lmEvidence = pickLmEvidence(lm);
  const aaEvidence = aa ? evidence.withoutSample(now) : null;
  return {
    lm: lm,
    aa: aa,
    speed: speed,
    ttft: ttft,
    dims: dims,
    hasQuality: anyQuality(dims),
    percentiles: p,
    evidence: {
      lm: lmEvidence,
      aa: aaEvidence,
      overall: evidence.best([lmEvidence && lmEvidence.level, aaEvidence && aaEvidence.level]),
      heuristic: true,
    },
  };
}

// Índices AA/LMArena são reconstruídos só quando os dados mudam (o cache é o
// mesmo objeto durante toda a sessão do painel). Sempre feitos fora da herança,
// para não repetir trabalho síncrono a cada atualização de selos ou preferências.
let indicesMemo = null;
function getSourceIndices(aaRows, lmData) {
  if (indicesMemo && indicesMemo.aaRows === aaRows && indicesMemo.lmData === lmData) return indicesMemo;
  const aaIndex = buildAaIndex(aaRows);
  const aaDist = buildAaDistributions(aaRows);
  const lmStore = buildLmStore(lmData);
  indicesMemo = { aaRows: aaRows, aaIndex: aaIndex, aaDist: aaDist, lmData: lmData, lmStore: lmStore };
  return indicesMemo;
}

/** Constrói a visão completa. `manual` = { aliases, planConfig, freeConfig, lmSnapshot, localFallback }. */
function buildViewModel(opts) {
  const cache = opts.cache || {};
  const manual = opts.manual || {};
  const now = opts.now || Date.now();
  const S = opts.strings || PT;
  const catalog = cache.catalog && Array.isArray(cache.catalog.models) ? cache.catalog : null;
  const orMap = (cache.openrouter && cache.openrouter.byId) || {};
  const mdMap = (cache.modelsdev && cache.modelsdev.byKey) || {};
  const aaRows = cache.aa && Array.isArray(cache.aa.rows) ? cache.aa.rows : [];
  const healthByKey = health.normalizeHealth(cache.health).byKey;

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
  const indices = getSourceIndices(aaRows, lmData);
  const aaIndex = indices.aaIndex;
  const aaDist = indices.aaDist;
  const lmStore = indices.lmStore;
  const isPlan = buildPlanMatcher(manual.planConfig);
  // Regra de free tier VIGENTE = freeConfig.js instalado + ajustes locais confirmados
  // pela verificação automática (freeVerify.overrides no cache); o freeConfig nunca é reescrito.
  const freeCfg = freeverify.effectiveFreeConfig(manual.freeConfig, cache.freeVerify && cache.freeVerify.overrides);
  const isFreeByRule = buildFreeMatcher(freeCfg);
  const unavailableIds = buildUnavailableSet(freeCfg);
  const aliasEntries = (manual.aliases && manual.aliases.entries) || {};
  const fallbackEntries = (manual.localFallback && manual.localFallback.entries) || {};

  const models = [];
  const list = catalog ? catalog.models : [];

  for (const raw of list) {
    if (!raw) continue;
    // Só entra na lista o modelo realmente conectado/habilitado no OpenCode.
    // Assim a tag "CONECTADO" é desnecessária: aparecer na lista já significa estar conectado.
    if (raw.enabled === false) continue;
    const providerId = String(raw.providerID || "");
    const id = String(raw.id || raw.modelID || raw.name || "");
    const key = providerId + "/" + id;
    const name = String(raw.name || id);
    const orRec = orMap[id] || null;
    const mdRec = mdMap[key] || null;

    // ---- preço ----
    // Precedência: catálogo do OpenCode (o preço que você realmente paga) →
    // OpenRouter (preço público exato, pelo MESMO id — nunca por nome parecido) →
    // models.dev (só quando os anteriores não têm informação confiável).
    const catTiers = normalizeTiers(raw.cost);
    const orTiers = orRec ? tiersFromOpenRouter(orRec) : [];
    const mdTiers =
      mdRec && mdRec.costIn != null && mdRec.costOut != null
        ? normalizeTiers({ input: mdRec.costIn, output: mdRec.costOut, cache: { read: mdRec.cacheRead, write: mdRec.cacheWrite } })
        : [];
    let tiers = [];
    let priceSource = null;
    if (catTiers.length) {
      tiers = catTiers;
      priceSource = "catálogo do OpenCode";
    } else if (orTiers.length) {
      tiers = orTiers;
      priceSource = "OpenRouter";
    } else if (mdTiers.length) {
      tiers = mdTiers;
      priceSource = "models.dev";
    }
    // Preço zero real (todas as faixas em 0) continua sendo gratuito; ausência de
    // informação continua sendo "não informado" — os dois nunca se misturam.
    const priceFallback = !!priceSource && priceSource !== "catálogo do OpenCode";

    // ---- roteador ----
    const orPrompt = orRec && orRec.prompt != null ? Number(orRec.prompt) : null;
    const router = (orPrompt != null && orPrompt < 0) || ROUTER_IDS.has(id);

    // ---- classificação ----
    const freeRule = isFreeByRule(providerId, id);
    const cls = classifyModel({ providerId: providerId, tiers: tiers, router: router, isPlanProvider: isPlan, freeByRule: freeRule }, S.classify);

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

    // ---- benchmarks (dado REAL; herança é aplicada depois, sem sobrescrever) ----
    const candidates = buildCandidates({ name: name, id: id }, orRec, aliasEntries);
    const bench = computeBenchFromCandidates(candidates, { aaIndex, aaDist, lmStore, now });
    const dims = bench.dims;
    const hasQuality = bench.hasQuality;
    const benchEvidence = bench.evidence;

    // ---- avisos (só o que não é redundante com o quadro de valor / badges) ----
    const warnings = [];
    if (unavailableIds.has(String(providerId).toLowerCase() + "/" + String(id).toLowerCase())) warnings.push(S.w.unavailable);
    if (catCtx != null && orCtx != null && catCtx !== orCtx) {
      warnings.push(fill(S.w.ctxDiff, { a: catCtx, b: orCtx }));
    }
    for (const w of priceDivergenceWarnings(
      [
        catTiers.length ? { src: "catálogo do OpenCode", t: catTiers[0] } : null,
        orTiers.length ? { src: "OpenRouter", t: orTiers[0] } : null,
        mdTiers.length ? { src: "models.dev", t: mdTiers[0] } : null,
      ].filter(Boolean),
      cls.className,
      S
    )) {
      warnings.push(w);
    }

    const base = tiers.length ? tiers[0] : null;
    models.push({
      key: key,
      familyKey: familyKeyOf(name),
      providerId: providerId,
      providerLabel: providerLabel(providerId),
      id: id,
      fullId: key,
      name: name,
      className: cls.className,
      tab: cls.tab,
      router: cls.router,
      freeByRule: cls.freeByRule,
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
      priceFallback: priceFallback,
      basePrice: base ? { input: base.input, output: base.output, multiTier: tiers.length > 1 } : null,
      limit: {
        context: context,
        output: output,
        contextSource: contextSource,
        outputSource: outputSource,
        orContext: orCtx,
      },
      dims: dims,
      bench: bench,
      warnings: warnings,
      health: healthByKey[key] || null,
    });
  }

  // ---- herança por regra (alias → família), nunca sobrescrevendo dado real ----
  const byKey = new Map(models.map((m) => [m.key, m]));
  const realBench = new Map(models.map((m) => [m.key, deepClone(m.bench)]));
  const computeBenchForTarget = (targetId) => {
    const orRec = orMap[targetId] || null;
    const name = orRec && orRec.name ? stripVendorPrefix(orRec.name) : targetId.split("/").pop();
    const candidates = buildCandidates({ name: name, id: targetId }, orRec, aliasEntries);
    const b = computeBenchFromCandidates(candidates, { aaIndex, aaDist, lmStore, now });
    return {
      model: { key: targetId, id: targetId, name: name, providerId: targetId.split("/")[0] },
      bench: b,
    };
  };
  inheritance.applyInheritance(models, {
    models: models,
    byKey: byKey,
    realBench: realBench,
    orById: orMap,
    computeBenchForTarget: computeBenchForTarget,
  });

  // ---- benchmarks de modelos LOCAIS: mesmo casamento do catálogo (chaves exatas),
  // ---- sem velocidade/TTFT (a AA mede no hardware dos provedores, não na sua GPU).
  // ---- Com fallback manual: se não casar exato, tenta o mapa local-fallback.json.
  const benchForLocal = (baseName) => {
    const { candidates, fallback } = localCandidatesWithFallback(baseName, aliasEntries, fallbackEntries);
    const p = {};
    let lm = null;
    let aa = null;
    let matchedVia = null;
    let matchedFallback = null;

    // Try normal candidates first
    const lmHit = matchLm(lmStore, candidates.filter((c) => !c.fallbackBase));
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
          evidence: Object.assign(evidence.fromSample(h.row.n, catStore.date, now), { metric: catStore.metric }),
        };
      }
      lm = { hits: hits, via: lmHit.via };
      matchedVia = lmHit.via;
      if (hits.overall) p.lmOverall = hits.overall.percentile;
      if (hits.writing) p.lmWriting = hits.writing.percentile;
      if (hits.coding) p.lmCoding = hits.coding.percentile;
      if (hits.webdev) p.lmWebdev = hits.webdev.percentile;
      if (hits.agent) p.lmAgent = hits.agent.percentile;
      if (hits.document) p.lmDocument = hits.document.percentile;
    }

    const aaHit = matchAa(aaIndex, candidates.filter((c) => !c.fallbackBase));
    if (aaHit) {
      const r = aaHit.row;
      aa = {
        name: r.name,
        creator: r.creator,
        intelligence: r.intelligence,
        coding: r.coding,
        agentic: r.agentic,
        via: aaHit.via,
        matchedKey: aaHit.matchedKey,
        variantCount: aaHit.variantCount,
        releaseDate: r.releaseDate,
      };
      if (!matchedVia) matchedVia = aaHit.via;
      if (r.intelligence != null) p.aaIntelligence = percentileOf(r.intelligence, aaDist.intelligence);
      if (r.coding != null) p.aaCoding = percentileOf(r.coding, aaDist.coding);
      if (r.agentic != null) p.aaAgentic = percentileOf(r.agentic, aaDist.agentic);
    }

    // If no match with normal candidates AND we have a fallback entry, try fallback candidates
    // `usedFallback` só vira true se o modelo-base do mapa REALMENTE casar com uma fonte.
    let usedFallback = false;
    if ((!lm && !aa) && fallback) {
      const fallbackCandidates = candidates.filter((c) => c.fallbackBase);
      const lmHitFb = matchLm(lmStore, fallbackCandidates);
      if (lmHitFb) {
        const hits = {};
        for (const spec of LM_CATEGORIES) {
          const h = lmHitFb.hits[spec.id];
          if (!h) continue;
          const catStore = lmStore.categories[spec.id];
          const pct = h.row.rank != null ? percentileFromRank(h.row.rank, catStore.count) : percentileOf(h.row.value, catStore.values);
          hits[spec.id] = {
            value: h.row.value,
            rank: h.row.rank,
            n: h.row.n,
            percentile: pct,
            name: h.row.name,
            via: h.via,  // already has "fallback: " prefix from localCandidatesWithFallback
            date: catStore.date,
            metric: catStore.metric,
            label: spec.label,
            evidence: Object.assign(evidence.fromSample(h.row.n, catStore.date, now), { metric: catStore.metric }),
          };
        }
        lm = { hits: hits, via: lmHitFb.via };  // already has "fallback: " prefix
        matchedVia = lmHitFb.via;
        matchedFallback = fallback;
        if (hits.overall) p.lmOverall = hits.overall.percentile;
        if (hits.writing) p.lmWriting = hits.writing.percentile;
        if (hits.coding) p.lmCoding = hits.coding.percentile;
        if (hits.webdev) p.lmWebdev = hits.webdev.percentile;
        if (hits.agent) p.lmAgent = hits.agent.percentile;
        if (hits.document) p.lmDocument = hits.document.percentile;
      }
      const aaHitFb = matchAa(aaIndex, fallbackCandidates);
      if (aaHitFb) {
        const r = aaHitFb.row;
        aa = {
          name: r.name,
          creator: r.creator,
          intelligence: r.intelligence,
          coding: r.coding,
          agentic: r.agentic,
          via: aaHitFb.via,  // already has "fallback: " prefix
          matchedKey: aaHitFb.matchedKey,
          variantCount: aaHitFb.variantCount,
          releaseDate: r.releaseDate,
        };
        if (!matchedVia) matchedVia = aaHitFb.via;
        matchedFallback = fallback;
        if (r.intelligence != null) p.aaIntelligence = percentileOf(r.intelligence, aaDist.intelligence);
        if (r.coding != null) p.aaCoding = percentileOf(r.coding, aaDist.coding);
        if (r.agentic != null) p.aaAgentic = percentileOf(r.agentic, aaDist.agentic);
      }
    }

    const dims = computeDims(p);
    const lmEvidence = pickLmEvidence(lm);
    const aaEvidence = aa ? evidence.withoutSample(now) : null;
    const overallLevel = evidence.best([lmEvidence && lmEvidence.level, aaEvidence && aaEvidence.level]);

    // If we used fallback, force confidence to "low" (baixa) as declared in the map
    let evidenceObj = {
      lm: lmEvidence,
      aa: aaEvidence,
      overall: overallLevel,
      heuristic: true,
    };
    if (matchedFallback) {
      usedFallback = true;
      evidenceObj = {
        lm: lmEvidence,
        aa: aaEvidence,
        overall: "low", // confidence baixa declarada no mapa
        heuristic: true,
        fallback: {
          base: matchedFallback.base,
          confidence: matchedFallback.confidence || "baixa",
          note: matchedFallback.note || "",
          matchedVia: matchedVia,
        },
      };
    }

    return {
      lm: lm,
      aa: aa,
      speed: null,
      ttft: null,
      dims: dims,
      hasQuality: anyQuality(dims),
      percentiles: p,
      evidence: evidenceObj,
      fallbackUsed: usedFallback,
      fallbackInfo: usedFallback ? matchedFallback : null,
    };
  };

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
      stale: !!(cache.aa && cache.aa.stale),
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
    freeVerify: freeverify.viewState(cache.freeVerify, now),
    health: health.normalizeHealth(cache.health),
    local: buildLocalView(cache, { benchFor: benchForLocal, S: S, aliasEntries: aliasEntries, fallbackEntries: fallbackEntries }),
  };
  return view;
}

/** Evidência de confiança da LMArena usada no nível geral do modelo (prefere a categoria "Geral"). */
function pickLmEvidence(lm) {
  if (!lm || !lm.hits) return null;
  const list = Object.keys(lm.hits)
    .map((k) => lm.hits[k].evidence)
    .filter(Boolean);
  if (!list.length) return null;
  const ov = lm.hits.overall && lm.hits.overall.evidence;
  if (ov) return ov;
  const level = evidence.best(list.map((e) => e.level));
  return list.find((e) => e.level === level) || list[0];
}

/** Diferença relevante entre dois preços (> 2% e > US$ 0,0005 por 1M). */
function priceDiffers(a, b) {
  return Math.abs(a - b) > Math.max(0.0005, Math.max(Math.abs(a), Math.abs(b)) * 0.02);
}

function tierDiffers(t, u) {
  return priceDiffers(t.input, u.input) || priceDiffers(t.output, u.output);
}

function priceShortPair(t) {
  return fmtPriceShort(t.input) + " / " + fmtPriceShort(t.output);
}

/**
 * Avisos de divergência entre as fontes que têm preço para o MESMO modelo.
 * Só comparações por id/chave exatos entram aqui (catálogo ↔ OpenRouter ↔ models.dev);
 * nunca há associação por semelhança de nome.
 */
function priceDivergenceWarnings(offers, className, S) {
  const out = [];
  if (className !== "paid" || !Array.isArray(offers) || offers.length < 2) return out;
  const T = S && S.w ? S.w : PT.w;
  for (let i = 0; i < offers.length; i++) {
    for (let j = i + 1; j < offers.length; j++) {
      const a = offers[i];
      const b = offers[j];
      if (!tierDiffers(a.t, b.t)) continue;
      const catOr =
        (a.src === "catálogo do OpenCode" && b.src === "OpenRouter") || (b.src === "catálogo do OpenCode" && a.src === "OpenRouter");
      if (catOr) {
        const other = a.src === "OpenRouter" ? a : b;
        out.push(fill(T.priceDiff, { v: priceShortPair(other.t) + " por 1M" }));
      } else {
        out.push(fill(T.priceDiffAny, { a: a.src, av: priceShortPair(a.t), b: b.src, bv: priceShortPair(b.t) }));
      }
    }
  }
  return out;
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
  familyKeyOf,
  localCandidates,
  localCandidatesWithFallback,
  localFallbackEntry,
  buildLocalView,
  buildViewModel,
  priceDivergenceWarnings,
  pickLmEvidence,
};
