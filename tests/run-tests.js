"use strict";

// Testes do núcleo do plugin Modelos (sem interface e sem rede de verdade).
// Uso: node tests/run-tests.js

const path = require("path");
const root = path.join(__dirname, "..", "plugin");

const util = require(path.join(root, "core", "util.js"));
const fmt = require(path.join(root, "core", "format.js"));
const normalize = require(path.join(root, "core", "normalize.js"));
const classify = require(path.join(root, "core", "classify.js"));
const pricing = require(path.join(root, "core", "pricing.js"));
const rank = require(path.join(root, "core", "rank.js"));
const aa = require(path.join(root, "core", "aa.js"));
const lm = require(path.join(root, "core", "lmarena.js"));
const sources = require(path.join(root, "core", "sources.js"));
const catalog = require(path.join(root, "core", "catalog.js"));

const aliases = require(path.join(root, "manual", "aliases.js"));
const planConfig = require(path.join(root, "manual", "planConfig.js"));
const lmSnapshot = require(path.join(root, "manual", "lmSnapshot.js"));

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("ok   - " + name);
  } catch (e) {
    failed++;
    failures.push({ name, error: e });
    console.log("FALHOU - " + name + "\n         " + String((e && e.message) || e));
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log("ok   - " + name);
  } catch (e) {
    failed++;
    failures.push({ name, error: e });
    console.log("FALHOU - " + name + "\n         " + String((e && e.message) || e));
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "condição falsa");
}

function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg || "valores diferentes") + " — obtido " + a + ", esperado " + b);
}

function near(actual, expected, tol, msg) {
  if (actual == null || Math.abs(actual - expected) > tol) {
    throw new Error((msg || "valor fora da tolerância") + " — obtido " + actual + ", esperado ~" + expected);
  }
}

// ---------------------------------------------------------------------------
// Dados sintéticos
// ---------------------------------------------------------------------------

function rawModel(providerID, id, name, cost, limit, extra) {
  return Object.assign(
    {
      id,
      modelID: id,
      providerID,
      name,
      family: null,
      capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
      variants: [{ id: "high" }],
      time: { released: 1760000000000 },
      cost: cost,
      limit: limit || { context: 200000, output: 32000 },
      enabled: true,
      status: "active",
    },
    extra || {}
  );
}

const TIERS_GPT = [
  { input: 8, output: 40, cache: { read: 0.4, write: 10 } },
  { tier: { type: "context", size: 272000 }, input: 16, output: 60, cache: { read: 0.8, write: 20 } },
];

const lmMini = {
  categories: {
    overall: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1500, 1, 1000], ["Alpha Um (Low)", "acme", 1400, 2, 900], ["Beta Dois", "beta", 1300, 3, 500], ["Gama Três", "gama", 1200, 4, 400], ["Modelo Grátis", "gratis", 1250, 5, 50]] },
    writing: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1450, 1, 200], ["Beta Dois", "beta", 1350, 2, 180]] },
    coding: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1550, 1, 300], ["Beta Dois", "beta", 1480, 2, 310]] },
    webdev: { date: "2026-12-23", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1800, 1, 120], ["Beta Dois", "beta", 1750, 2, 100]] },
    agent: { date: "2026-12-23", metric: "score", rows: [["Alpha Um (Max)", "acme", 0.4, 1, 5000], ["Beta Dois", "beta", 0.35, 2, 4000]] },
    document: { date: "2026-12-23", metric: "elo", rows: [["Beta Dois", "beta", 1400, 1, 90]] },
  },
};

const aaRows = [
  ["Alpha Um (Low)", "Acme", 40, null, null, 80, 1.2, 2, 8, "2026-01-01"],
  ["Alpha Um (Max)", "Acme", 60, null, null, 50, 0.9, 4, 16, "2026-01-01"],
  ["Beta Dois", "Beta Labs", 55, null, null, 100, 0.5, 1, 4, "2026-02-01"],
  ["Modelo Fora do Catálogo", "Outro", 70, null, null, 20, 1, 1, 1, "2026-03-01"],
];

function makeCache(overrides) {
  const now = Date.now();
  const models = [
    rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 }),
    rawModel("openrouter", "beta/beta-dois", "Beta Dois", [{ input: 1, output: 4, cache: { read: 0.1, write: 1 } }], { context: 128000, output: 16000 }),
    rawModel("openrouter", "gratis/modelo-gratis:free", "Modelo Grátis (free)", [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], { context: 1048576, output: 131072 }),
    rawModel("openrouter", "openrouter/auto", "Auto Router", [{ input: 0, output: 0 }], { context: 2000000, output: 32000 }),
    rawModel("openrouter", "openrouter/free", "Free Models Router", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
    rawModel("openrouter", "acme/sem-benchmark", "Modelo Sem Benchmark", [{ input: 0.5, output: 2 }], { context: 64000, output: 8000 }),
  ];
  const catalog = {
    fetchedAt: now,
    source: "server",
    directory: null,
    models: sources.trimCatalogModel ? models.map(sources.trimCatalogModel) : models,
  };
  const base = {
    schema: 1,
    savedAt: now,
    catalog: catalog,
    openrouter: {
      fetchedAt: now,
      byId: {
        "openrouter/auto": { name: "Auto Router", prompt: -1, completion: -1, ctx: 2000000, overrides: [], alias: null, tools: true, vision: false, reasoning: false },
        "openrouter/free": { name: "Free Models Router", prompt: 0, completion: 0, ctx: 200000, overrides: [], alias: null, tools: true, vision: true, reasoning: true },
        "acme/alpha-um": { name: "Acme: Alpha Um", prompt: 0.0000085, completion: 0.00004, ctx: 1000000, maxOut: 128000, overrides: [], alias: null, tools: true, vision: true, reasoning: true },
      },
    },
    modelsdev: null,
    aa: { fetchedAt: now, indexVersion: "5.1", rows: aaRows },
    lmarena: { fetchedAt: now, categories: lmMini.categories },
    meta: {},
  };
  return Object.assign(base, overrides || {});
}

const manual = { aliases: aliases, planConfig: planConfig, lmSnapshot: lmSnapshot };

// ---------------------------------------------------------------------------
// 1. Classificação: gratuito, pago, assinatura, roteador
// ---------------------------------------------------------------------------

test("classificação: preço acima de zero é PAGO POR USO", () => {
  const c = classify.classifyModel({ providerId: "openrouter", tiers: pricing.normalizeTiers(TIERS_GPT), router: false });
  eq(c.className, "paid");
  eq(c.badgeText, "PAGO POR USO");
  eq(c.tab, "pagos");
});

test("classificação: todas as faixas em zero é GRATUITO", () => {
  const c = classify.classifyModel({ providerId: "openrouter", tiers: [{ from: 0, input: 0, output: 0 }], router: false });
  eq(c.className, "free");
  eq(c.badgeText, "GRATUITO");
  eq(c.tab, "gratuitos");
});

test("classificação: provedor de plano vira ASSINATURA/PLANO mesmo com custo zero", () => {
  const isPlan = classify.buildPlanMatcher({ providers: ["github-copilot"], patterns: ["coding-plan"] });
  assert(isPlan("github-copilot"), "github-copilot deveria ser plano");
  assert(isPlan("alibaba-coding-plan"), "padrão coding-plan deveria casar");
  assert(!isPlan("openrouter"), "openrouter não é plano");
  const c = classify.classifyModel({ providerId: "alibaba-coding-plan", tiers: [{ from: 0, input: 0, output: 0 }], router: false, isPlanProvider: isPlan });
  eq(c.className, "plan");
  eq(c.badgeText, "ASSINATURA/PLANO");
  eq(c.tab, "assinatura");
});

test("classificação: roteador com custo zero no catálogo NÃO vira gratuito", () => {
  const c = classify.classifyModel({ providerId: "openrouter", tiers: [{ from: 0, input: 0, output: 0 }], router: true });
  eq(c.className, "paid");
  eq(c.tab, "pagos");
  assert(c.badges.some((b) => /ROTEADOR/.test(b.text)), "deveria ter selo de roteador");
});

test("classificação: openrouter/free é gratuito (não é roteador)", () => {
  const c = classify.classifyModel({ providerId: "openrouter", tiers: [{ from: 0, input: 0, output: 0 }], router: false });
  eq(c.className, "free");
});

// ---------------------------------------------------------------------------
// 2. Preço e custo
// ---------------------------------------------------------------------------

test("preço: normaliza faixas do catálogo do OpenCode e do models.dev", () => {
  const t = pricing.normalizeTiers(TIERS_GPT);
  eq(t.length, 2);
  eq(t[0].from, 0);
  eq(t[1].from, 272000);
  eq([t[1].input, t[1].output], [16, 60]);
  eq(t[0].cacheRead, 0.4);
  const md = pricing.normalizeTiers({ input: 1, output: 2, cache_read: 0.1, cache_write: 1 });
  eq(md.length, 1);
  eq(md[0].from, 0);
});

test("preço: faixa de contexto é escolhida pelo total de tokens de entrada", () => {
  const t = pricing.normalizeTiers(TIERS_GPT);
  eq(pricing.tierFor(t, 100000).input, 8);
  eq(pricing.tierFor(t, 271999).input, 8);
  eq(pricing.tierFor(t, 272000).input, 16);
  eq(pricing.tierFor(t, 400000).input, 16);
});

test("custo: pago usa a faixa certa e soma entrada + saída", () => {
  const m = { className: "paid", router: false, tiers: pricing.normalizeTiers(TIERS_GPT) };
  // 400 mil entrada a US$ 16/1M + 80 mil saída a US$ 60/1M = 6,40 + 4,80 = 11,20
  const c = pricing.costFor(m, 400000, 80000);
  eq(c.kind, "paid");
  near(c.usd, 11.2, 1e-9);
  assert(c.tier.from === 272000, "deveria usar a faixa de 272 mil");
  // 20 mil / 4 mil fica na primeira faixa: 20.000*8/1e6 + 4.000*40/1e6 = 0,16 + 0,16 = 0,32
  const c2 = pricing.costFor(m, 20000, 4000);
  near(c2.usd, 0.32, 1e-9);
});

test("custo: gratuito = US$ 0, assinatura = consome limite do plano, roteador = variável", () => {
  const free = pricing.costFor({ className: "free", router: false, tiers: [{ from: 0, input: 0, output: 0 }] }, 1000000, 100000);
  eq(free.kind, "free");
  eq(free.usd, 0);
  const plan = pricing.costFor({ className: "plan", router: false, tiers: [] }, 1000, 1000);
  eq(plan.kind, "plan");
  eq(plan.usd, null);
  const router = pricing.costFor({ className: "paid", router: true, tiers: [{ from: 0, input: 0, output: 0 }] }, 1000, 1000);
  eq(router.kind, "router");
  eq(router.usd, null);
});

test("custo: conversão para reais usa cotação manual", () => {
  const m = { className: "paid", router: false, tiers: pricing.normalizeTiers(TIERS_GPT) };
  const c = pricing.costWithBrl(m, 400000, 80000, 5.45);
  near(c.brl, 11.2 * 5.45, 1e-9);
});

test("cenários de custo têm as premissas padrão", () => {
  eq(pricing.SCENARIOS.map((s) => s.id), ["conversa", "artigo", "conto", "codigo"]);
  eq([pricing.getScenario("conversa").input, pricing.getScenario("conversa").output], [2000, 500]);
  eq([pricing.getScenario("codigo").input, pricing.getScenario("codigo").output], [400000, 80000]);
});

// ---------------------------------------------------------------------------
// 3. Normalização e aliases
// ---------------------------------------------------------------------------

test("nomes: remove parênteses e normaliza pontuação", () => {
  const p = util.parseName("Claude Opus 5.6 (Max, Default Fallback)");
  eq(p.base, "claude opus 5 6");
  eq(p.tags, ["Max, Default Fallback"]);
  eq(util.parseName("GPT-5.1-Codex (High)").base, "gpt 5 1 codex");
});

test("candidatos: nome exato, sem 'Free', alias do OpenRouter e alias manual", () => {
  const c1 = normalize.buildCandidates({ name: "Modelo Grátis (free)", id: "x" }, null, aliases.entries);
  eq(c1[0].key, "modelo gratis");
  const c2 = normalize.buildCandidates({ name: "Gemini Helium Latest", id: "~google/gemini-helium-latest" }, { alias: { slug: "google/gemini-helium", name: "Google: Gemini Helium" } }, aliases.entries);
  assert(c2.some((c) => c.key === "gemini helium"), "alias do OpenRouter deveria gerar 'gemini helium'");
  const c3 = normalize.buildCandidates({ name: "Gemma 4 31B IT", id: "google/gemma-4-31b-it" }, null, aliases.entries);
  assert(c3.some((c) => c.key === "gemma 4 31b" && /alias manual/.test(c.via)), "alias manual de Gemma 4 31B IT deveria existir");
});

test("alias conhecido: 'Gemma 4 31B IT' casa com 'Gemma 4 31B' (LMArena) e não inventa para outros", () => {
  const index = lm.buildLmStore({ categories: { overall: { date: "2026-12-24", metric: "elo", rows: [["Gemma 4 31B", "google", 1400, 1, 10]] } } });
  const cands = normalize.buildCandidates({ name: "Gemma 4 31B IT", id: "google/gemma-4-31b-it" }, null, aliases.entries);
  const hit = lm.matchLm(index, cands);
  assert(hit && hit.hits.overall, "deveria casar via alias manual");
  assert(/alias manual/.test(hit.via), "via deveria ser alias manual: " + hit.via);
});

test("alias desconhecido: 'Hy4.1 flash' NÃO casa com 'Hy4 Flash' (gerações diferentes)", () => {
  const index = lm.buildLmStore({ categories: { overall: { date: "2026-12-24", metric: "elo", rows: [["Hy4 Flash", "tencent", 1400, 1, 10]] } } });
  const cands = normalize.buildCandidates({ name: "Hy4.1 flash", id: "tencent/hy4.1-flash" }, null, aliases.entries);
  const hit = lm.matchLm(index, cands);
  eq(hit, null);
  const hitFree = lm.matchLm(index, normalize.buildCandidates({ name: "Hy4.1 flash Free", id: "hy4-flash-free" }, null, aliases.entries));
  eq(hitFree, null);
});

test("alias: nome 'Pro' não é unido ao modelo base", () => {
  assert(!aliases.entries["gpt 6 2 astra pro"], "não deve existir alias para GPT-6.2 Astra Pro");
  assert(!aliases.entries["gpt 6 astra pro"], "não deve existir alias para GPT-6 Astra Pro");
  assert(!aliases.entries["grok 4 20"], "não deve existir alias para Grok 4.20");
});

// ---------------------------------------------------------------------------
// 4. Benchmarks: Artificial Analysis e LMArena
// ---------------------------------------------------------------------------

test("AA: escolhe a variante de maior índice de inteligência e calcula percentis", () => {
  const index = aa.buildAaIndex(aaRows);
  const hit = aa.matchAa(index, [{ key: "alpha um", via: "nome" }]);
  assert(hit, "Alpha Um deveria casar (removendo prefixo do fabricante 'Acme')");
  eq(hit.row.name, "Alpha Um (Max)");
  eq(hit.row.intelligence, 60);
  eq(hit.variantCount, 2);
  const dist = aa.buildAaDistributions(aaRows);
  // inteligências: 40, 55, 60, 70 -> 60 fica no percentil 66,67 e 70 no topo
  near(util.percentileOf(60, dist.intelligence), 66.6666667, 1e-6);
  near(util.percentileOf(70, dist.intelligence), 100, 1e-9);
  near(util.percentileOf(40, dist.intelligence), 0, 1e-9);
});

test("AA: linha da API é convertida em linha compacta", () => {
  const row = aa.rowFromApi({
    name: "Modelo Teste (High)",
    model_creator: { name: "Fabricante" },
    evaluations: { artificial_analysis_intelligence_index: 55, artificial_analysis_coding_index: null, artificial_analysis_agentic_index: null },
    performance_v3: { mean_output_tokens_per_second: 120, mean_time_to_first_token_seconds: 0.8 },
    pricing: { price_1m_input_tokens: 1.5, price_1m_output_tokens: 6 },
    release_date: "2026-05-01",
  });
  eq(row[0], "Modelo Teste (High)");
  eq(row[1], "Fabricante");
  eq(row[2], 55);
  eq(row[5], 120);
  eq(row[8], 6);
  eq(aa.rowToObject(row).speed, 120);
});

test("LMArena: índice escolhe a melhor linha por chave e percentil por posição", () => {
  const store = lm.buildLmStore(lmMini);
  assert(store.hasData, "store deveria ter dados");
  const hit = lm.matchLm(store, [{ key: "alpha um", via: "nome" }]);
  assert(hit && hit.hits.overall && hit.hits.writing && hit.hits.coding, "deveria casar em overall, writing e coding");
  eq(hit.hits.overall.name, "Alpha Um (Max)");
  eq(hit.hits.overall.value, 1500);
  near(util.percentileFromRank(1, 5), 100, 1e-9);
  near(util.percentileFromRank(5, 5), 0, 1e-9);
});

async function lmArenaFetchTest() {
  const calls = [];
  const http = {
    FetchAsync: async (req) => {
      calls.push(req.url);
      const isAgent = /config=agent/.test(req.url);
      const json = isAgent
        ? { num_rows_total: 1, rows: [{ row: { model_name: "Agente X", organization: "org", score: 0.123456, session_count: 77, rank: 1, leaderboard_publish_date: "2026-12-23" } }] }
        : { num_rows_total: 1, rows: [{ row: { model_name: "Elo Y", organization: "org", rating: 1500.555, vote_count: 10, rank: 2, leaderboard_publish_date: "2026-12-24" } }] };
      return { ok: true, status: 200, json: json };
    },
  };
  const res = await lm.fetchLmarena(http, null, { now: () => 123, wait: async () => {} });
  eq(Object.keys(res.categories).sort(), ["agent", "coding", "document", "overall", "webdev", "writing"]);
  eq(res.categories.agent.rows[0], ["Agente X", "org", 0.1235, 1, 77]);
  eq(res.categories.overall.rows[0], ["Elo Y", "org", 1500.56, 2, 10]);
  eq(res.categories.overall.date, "2026-12-24");
  assert(calls.every((u) => /datasets-server\.huggingface\.co\/filter\?/.test(u)), "deveria usar o endpoint /filter");
  assert(calls.some((u) => /where=%22category%22%3D'coding'/.test(u)), "deveria filtrar por categoria");
}

// ---------------------------------------------------------------------------
// 5. Visão do catálogo: só modelos conectados
// ---------------------------------------------------------------------------

test("visão: somente modelos do catálogo conectado (fontes externas não adicionam modelos)", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  eq(view.models.length, 6);
  const keys = view.models.map((m) => m.key);
  assert(!keys.some((k) => /fora|outro/i.test(k)), "modelo só da AA não pode aparecer");
  // 'Modelo Fora do Catálogo' existe na AA mas não no catálogo
  assert(!view.models.some((m) => m.name === "Modelo Fora do Catálogo"), "modelo externo não deve entrar");
});

test("visão: classifica pagos, gratuito, roteadores e identifica sem benchmark", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const by = view.byKey;
  eq(by.get("openrouter/acme/alpha-um").className, "paid");
  eq(by.get("openrouter/gratis/modelo-gratis:free").className, "free");
  eq(by.get("openrouter/openrouter/auto").className, "paid");
  eq(by.get("openrouter/openrouter/auto").router, true);
  eq(by.get("openrouter/openrouter/free").className, "free");
  eq(by.get("openrouter/openrouter/free").router, false);
  eq(by.get("openrouter/acme/sem-benchmark").bench.hasQuality, false);
  eq(by.get("openrouter/acme/sem-benchmark").bench.lm, null);
  eq(by.get("openrouter/acme/sem-benchmark").bench.aa, null);
});

test("visão: casa benchmarks pelos nomes e escolhe a variante de maior destaque", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const a = view.byKey.get("openrouter/acme/alpha-um");
  assert(a.bench.lm && a.bench.lm.hits.overall, "Alpha Um deveria casar na LMArena");
  assert(a.bench.aa, "Alpha Um deveria casar na AA");
  eq(a.bench.aa.name, "Alpha Um (Max)");
  eq(a.bench.aa.intelligence, 60);
  eq(a.bench.speed, 50);
  assert(a.dims.general != null && a.dims.coding != null && a.dims.writing != null && a.dims.agentic != null, "dimensões deveriam existir");
  eq(a.dims.documents, null);
});

test("visão: preço e contexto do catálogo prevalecem e divergências viram aviso", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const a = view.byKey.get("openrouter/acme/alpha-um");
  eq(a.limit.context, 400000);
  eq(a.limit.contextSource, "catálogo do OpenCode");
  assert(a.limit.orContext === 1000000, "deveria guardar o contexto anunciado pelo OpenRouter");
  assert(a.warnings.some((w) => /Contexto: o catálogo do OpenCode informa 400000/.test(w)), "deveria avisar sobre contexto diferente");
  assert(a.warnings.some((w) => /preço no OpenRouter/.test(w)), "deveria avisar sobre preço diferente do OpenRouter (US$ 8,50/1M contra US$ 8,00 no catálogo)");
});

test("visão: painel sem provedor conectado fica vazio, sem erro", () => {
  const view = catalog.buildViewModel({ cache: { schema: 1, catalog: { source: "seed", models: [] }, meta: {} }, manual: manual, now: Date.now() });
  eq(view.models.length, 0);
  eq(view.byKey.size, 0);
  const empty = rank.evaluate(view.models, { profileId: "geral", input: 1000, output: 100, fx: 5.45 });
  eq(empty.byKey.size, 0);
  eq(empty.ref, null);
  eq(rank.sortModels(view.models, "recomendado", empty).length, 0);
  eq(rank.efficientFrontier(view.models, empty).length, 0);
});

test("visão: sem dados de benchmark, o modelo recebe 'Sem benchmark' no motivo", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const m = view.byKey.get("openrouter/acme/sem-benchmark");
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 20000, output: 4000, fx: 5.45 });
  const e = ev.byKey.get(m.key);
  eq(e.quality, null);
  eq(e.recommended, null);
  assert(/Sem benchmark/.test(rank.shortReason(m, e, ev.profile, "Conversão curta")), "motivo deveria dizer Sem benchmark");
});

// ---------------------------------------------------------------------------
// 6. Ranking
// ---------------------------------------------------------------------------

test("ranking: economia, recomendação e custo-benefício seguem a fórmula", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 20000, output: 4000, fx: 5.45 });
  const free = ev.byKey.get("openrouter/gratis/modelo-gratis:free");
  eq(free.economy, 100);
  eq(free.recommended, 0.8 * free.quality + 0.2 * 100);
  eq(free.cb, free.quality);
  const paidA = ev.byKey.get("openrouter/acme/alpha-um");
  near(paidA.economy, (100 * ev.ref) / (ev.ref + paidA.cost.usd), 1e-9);
  near(paidA.recommended, 0.8 * paidA.quality + 0.2 * paidA.economy, 1e-9);
  near(paidA.cb, paidA.quality / (1 + paidA.cost.usd / ev.ref), 1e-9);
  const router = ev.byKey.get("openrouter/openrouter/auto");
  eq(router.economy, 50);
  eq(router.cost.kind, "router");
  const r = rank.getProfile("rapida");
  const evR = rank.evaluate(view.models, { profileId: "rapida", input: 20000, output: 4000, fx: 5.45 });
  const q = evR.byKey.get("openrouter/acme/alpha-um");
  near(q.recommended, 0.5 * q.quality + 0.5 * q.economy, 1e-9);
});

test("ranking: perfis usam os pesos documentados", () => {
  const dims = { general: 80, writing: 40, coding: 60, agentic: 50, documents: 70 };
  near(rank.profileQuality(dims, rank.getProfile("geral")), 80, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("escrita")), 0.7 * 40 + 0.3 * 80, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("revisao")), 0.45 * 40 + 0.25 * 70 + 0.3 * 80, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("artigo")), 0.55 * 40 + 0.25 * 80 + 0.2 * 70, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("codigo")), 0.9 * 60 + 0.1 * 80, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("agente")), 0.75 * 50 + 0.25 * 60, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("pesquisa")), 0.6 * 70 + 0.4 * 80, 1e-9);
  // dimensão ausente é renormalizada
  near(rank.profileQuality({ writing: null, general: 80 }, rank.getProfile("escrita")), 80, 1e-9);
});

test("ranking: ordenações colocam sem benchmark e sem velocidade no fim", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 20000, output: 4000, fx: 5.45 });
  const keys = (sort) => rank.sortModels(view.models, sort, ev).map((m) => m.key);
  for (const sort of ["recomendado", "desempenho", "custo-beneficio"]) {
    const k = keys(sort);
    eq(k[k.length - 1], "openrouter/acme/sem-benchmark", "sem benchmark deveria ser o último em " + sort);
  }
  const byCusto = keys("custo");
  eq(byCusto[0], "openrouter/gratis/modelo-gratis:free");
  eq(byCusto[1], "openrouter/openrouter/free");
  assert(byCusto.indexOf("openrouter/openrouter/auto") > byCusto.indexOf("openrouter/acme/alpha-um"), "roteador fica depois dos pagos");
  const byDes = keys("desempenho");
  assert(byDes.indexOf("openrouter/acme/alpha-um") < byDes.indexOf("openrouter/acme/sem-benchmark"), "maior nota primeiro");
  const byVel = keys("velocidade");
  assert(byVel.indexOf("openrouter/acme/alpha-um") < byVel.indexOf("openrouter/acme/sem-benchmark"), "com velocidade antes de sem velocidade");
  const byCtx = keys("contexto");
  eq(byCtx[0], "openrouter/openrouter/auto");
  eq(byCtx[byCtx.length - 1], "openrouter/acme/sem-benchmark");
});

test("fronteira eficiente ignora modelos dominados", () => {
  const models = [
    { key: "a", name: "A" },
    { key: "b", name: "B" },
    { key: "c", name: "C" },
    { key: "d", name: "D" },
    { key: "e", name: "E" },
  ];
  const byKey = new Map([
    ["a", { quality: 50, cost: { kind: "free", usd: 0 } }],
    ["b", { quality: 80, cost: { kind: "paid", usd: 1 } }],
    ["c", { quality: 60, cost: { kind: "paid", usd: 1 } }],
    ["d", { quality: 80, cost: { kind: "paid", usd: 0.5 } }],
    ["e", { quality: 99, cost: { kind: "router", usd: null } }],
  ]);
  const fr = rank.efficientFrontier(models, { byKey });
  eq(fr.map((p) => p.key), ["a", "d"]);
});

test("percentis: funções básicas", () => {
  near(util.percentileOf(5, [1, 3, 5, 7, 9]), 50, 1e-9);
  near(util.percentileOf(1, [1, 3, 5, 7, 9]), 0, 1e-9);
  near(util.percentileOf(9, [1, 3, 5, 7, 9]), 100, 1e-9);
  near(util.percentileFromRank(1, 11), 100, 1e-9);
  near(util.percentileFromRank(6, 11), 50, 1e-9);
});

// ---------------------------------------------------------------------------
// 7. Coleta, cache, prazo de 24 h e falhas
// ---------------------------------------------------------------------------

function resp(json, status) {
  const s = status == null ? 200 : status;
  return { ok: s >= 200 && s < 300, status: s, headers: {}, text: JSON.stringify(json), json: json };
}

function fakeHttp(handler) {
  return {
    FetchAsync: async (req) => handler(req),
  };
}

function fakeHttpAll() {
  return fakeHttp((req) => {
    const url = req.url;
    if (url.includes("openrouter.ai/api/v1/models")) {
      return resp({
        data: [
          {
            id: "acme/alpha-um",
            name: "Acme: Alpha Um",
            context_length: 1050000,
            pricing: { prompt: "0.000008", completion: "0.00004", overrides: [] },
            top_provider: { max_completion_tokens: 128000 },
            supported_parameters: ["tools", "reasoning"],
            architecture: { input_modalities: ["text", "image"] },
          },
          {
            id: "~acme/alpha-latest",
            name: "Acme: Alpha Latest",
            alias_target: { slug: "acme/alpha-um", name: "Acme: Alpha Um" },
            pricing: { prompt: "0.000008", completion: "0.00004" },
            context_length: 1050000,
          },
        ],
      });
    }
    if (url.includes("models.dev/api.json")) {
      return resp({
        openrouter: {
          models: {
            "acme/alpha-um": { id: "acme/alpha-um", tool_call: true, reasoning: true, attachments: true, structured_output: true, modalities: { input: ["text"], output: ["text"] }, limit: { context: 400000, output: 128000 }, cost: { input: 8, output: 40 } },
            "gratis/modelo-gratis:free": { id: "gratis/modelo-gratis:free", tool_call: true, modalities: { input: ["text"], output: ["text"] }, limit: { context: 1048576, output: 131072 }, cost: { input: 0, output: 0 } },
          },
        },
      });
    }
    if (url.includes("artificialanalysis.ai")) {
      return resp({
        tier: "free",
        intelligence_index_version: 5.1,
        pagination: { page: 1, page_size: 200, total_pages: 1, has_more: false },
        data: [
          {
            id: "1",
            name: "Alpha Um (Max)",
            model_creator: { name: "Acme" },
            evaluations: { artificial_analysis_intelligence_index: 60, artificial_analysis_coding_index: null, artificial_analysis_agentic_index: null },
            performance_v3: { mean_output_tokens_per_second: 50, mean_time_to_first_token_seconds: 1.1 },
            pricing: { price_1m_input_tokens: 8, price_1m_output_tokens: 40 },
            release_date: "2026-01-01",
          },
        ],
      });
    }
    if (url.includes("datasets-server.huggingface.co")) {
      const isAgent = /config=agent/.test(url);
      const row = isAgent
        ? { model_name: "Alpha Um (Max)", organization: "acme", score: 0.4, session_count: 5000, rank: 1, leaderboard_publish_date: "2026-12-23" }
        : { model_name: "Alpha Um (Max)", organization: "acme", rating: 1500, vote_count: 1000, rank: 1, leaderboard_publish_date: "2026-12-24" };
      return resp({ num_rows_total: 1, rows: [{ row: row }] });
    }
    return { ok: false, status: 404, headers: {}, text: "not found", error: "not found" };
  });
}

const catalogModels = [
  rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 }),
  rawModel("openrouter", "gratis/modelo-gratis:free", "Modelo Grátis (free)", [{ input: 0, output: 0 }], { context: 1048576, output: 131072 }),
].map(sources.trimCatalogModel);

const baseRefreshOpts = {
  force: true,
  auto: false,
  cache: null,
  http: fakeHttpAll(),
  now: () => 1766762400000,
  wait: async () => {},
  netWait: async () => {},
  getSecret: async () => "chave-de-teste",
  catalogFromServer: async () => ({ models: catalogModels, source: "server", directory: "C:/projeto" }),
  catalogFromList: () => [],
  seed: { models: [], capturedAt: null },
};

async function runTestsAsync() {
  await testAsync("LMArena: busca paginada usa /filter e mapeia campos de Elo e de score", lmArenaFetchTest);

  await testAsync("coleta: atualização completa grava catálogo, fontes e metadados", async () => {
    const r = await sources.runRefresh(Object.assign({}, baseRefreshOpts));
    eq(r.cache.catalog.models.length, 2);
    eq(r.cache.catalog.source, "server");
    eq(r.cache.meta.catalog.status, "ok");
    eq(r.cache.meta.openrouter.status, "ok");
    eq(r.cache.meta.modelsdev.status, "ok");
    eq(r.cache.meta.aa.status, "ok");
    eq(r.cache.meta.lmarena.status, "ok");
    assert(r.cache.aa.rows.length === 1, "AA deveria ter 1 linha");
    assert(r.cache.lmarena.categories.overall, "LMArena deveria ter categoria overall");
    eq(r.report.filter((x) => x.status === "ok").length, 5);
    // a visão mostra só os 2 modelos conectados
    const view = catalog.buildViewModel({ cache: r.cache, manual: manual, now: 1766762400000 });
    eq(view.models.length, 2);
    const a = view.byKey.get("openrouter/acme/alpha-um");
    assert(a.bench.aa && a.bench.lm, "Alpha Um deveria ter AA e LMArena");
    eq(a.bench.aa.name, "Alpha Um (Max)");
    assert(a.bench.lm.hits.overall, "deveria casar overall");
  });

  await testAsync("coleta: modelo 'latest' usa o alias do OpenRouter para achar o benchmark", async () => {
    const cat = [
      sources.trimCatalogModel(rawModel("openrouter", "~acme/alpha-latest", "Alpha Latest", TIERS_GPT, { context: 400000, output: 128000 })),
    ];
    const r = await sources.runRefresh(Object.assign({}, baseRefreshOpts, { catalogFromServer: async () => ({ models: cat, source: "server", directory: null }) }));
    const view = catalog.buildViewModel({ cache: r.cache, manual: manual, now: 1766762400000 });
    const m = view.byKey.get("openrouter/~acme/alpha-latest");
    assert(m.bench.aa, "alias do OpenRouter deveria achar a AA");
    eq(m.bench.aa.name, "Alpha Um (Max)");
    assert(m.bench.lm && m.bench.lm.hits.overall, "alias do OpenRouter deveria achar a LMArena");
  });

  await testAsync("cache: falha de fonte mantém os dados bons anteriores e registra o erro", async () => {
    const first = await sources.runRefresh(Object.assign({}, baseRefreshOpts));
    const good = first.cache;
    const failingHttp = fakeHttp(() => ({ ok: false, status: 503, headers: {}, text: "indisponível", error: "indisponível" }));
    const second = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        cache: good,
        http: failingHttp,
        now: () => 1766762400000 + 25 * 3600 * 1000,
        catalogFromServer: async () => {
          throw new Error("servidor caiu");
        },
        catalogFromList: () => [],
        seed: { models: [], capturedAt: null },
      })
    );
    // dados antigos preservados
    eq(second.cache.aa.rows.length, good.aa.rows.length);
    eq(Object.keys(second.cache.openrouter.byId).length, Object.keys(good.openrouter.byId).length);
    eq(Object.keys(second.cache.lmarena.categories).length, Object.keys(good.lmarena.categories).length);
    eq(second.cache.catalog.models.length, good.catalog.models.length);
    // metadados de falha
    eq(second.cache.meta.openrouter.status, "error");
    eq(second.cache.meta.aa.status, "error");
    eq(second.cache.meta.lmarena.status, "error");
    eq(second.cache.meta.catalog.status, "error");
    // último sucesso continua o antigo
    eq(second.cache.meta.aa.lastSuccess, good.meta.aa.lastSuccess);
    const failedReports = second.report.filter((x) => x.status === "falhou");
    assert(failedReports.length >= 4, "deveria relatar falhas");
    // a visão continua funcionando com o cache anterior
    const view = catalog.buildViewModel({ cache: second.cache, manual: manual, now: 1766762400000 });
    eq(view.models.length, 2);
    assert(view.byKey.get("openrouter/acme/alpha-um").bench.aa, "benchmark antigo continua disponível");
  });

  await testAsync("cache: sem chave da AA e sem token HF não apaga o que já existia", async () => {
    const first = await sources.runRefresh(Object.assign({}, baseRefreshOpts));
    const good = first.cache;
    const r = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        cache: good,
        getSecret: async () => null,
        now: () => 1766762400000 + 25 * 3600 * 1000,
      })
    );
    eq(r.cache.meta.aa.status, "no-key");
    eq(r.cache.aa.rows.length, good.aa.rows.length);
    const aaReport = r.report.find((x) => x.id === "aa");
    eq(aaReport.status, "sem-chave");
    assert(/não configurada/.test(aaReport.detail), "deveria dizer que a chave não está configurada");
  });

  await testAsync("cache: catálogo cai para captura embutida quando o servidor não responde", async () => {
    const r = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        catalogFromServer: async () => null,
        catalogFromList: () => [],
        seed: { models: catalogModels, capturedAt: "2026-12-26", directory: "C:/x" },
      })
    );
    eq(r.cache.catalog.source, "seed");
    eq(r.cache.meta.catalog.status, "seed");
    eq(r.cache.meta.catalog.lastSuccess, null);
    const rep = r.report.find((x) => x.id === "catalog");
    eq(rep.status, "reserva");
  });

  await testAsync("cache: lista local do OpenCode é usada quando tem modelos suficientes", async () => {
    const list = [];
    for (let i = 0; i < 12; i++) list.push({ providerId: "openrouter", modelId: "x/modelo-" + i, name: "Modelo " + i });
    const r = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        catalogFromServer: async () => null,
        catalogFromList: () => list,
        seed: { models: catalogModels, capturedAt: "2026-12-26" },
      })
    );
    eq(r.cache.catalog.source, "models.list");
    eq(r.cache.catalog.models.length, 12);
    eq(r.cache.meta.catalog.status, "ok");
  });

  await testAsync("prazo: atualização automática só depois de 24 h e não insiste logo após falha", async () => {
    const t0 = 1766762400000;
    const fresh = await sources.runRefresh(Object.assign({}, baseRefreshOpts, { now: () => t0 }));
    eq(sources.needsAutoUpdate(fresh.cache, t0 + 23 * 3600 * 1000), false, "23 h depois ainda está em dia");
    eq(sources.needsAutoUpdate(fresh.cache, t0 + 24 * 3600 * 1000 + 1), true, "25 h depois vence");
    eq(sources.isDue(fresh.cache.meta.aa, t0 + 1000, true, false), true, "botão força mesmo em dia");
    // falha recente: em automático, espera 30 min
    const failedMeta = { lastAttempt: t0 + 25 * 3600 * 1000, lastSuccess: t0, status: "error" };
    eq(sources.isDue(failedMeta, t0 + 25 * 3600 * 1000 + 5 * 60 * 1000, false, true), false, "5 min após falha não repete em automático");
    eq(sources.isDue(failedMeta, t0 + 25 * 3600 * 1000 + 31 * 60 * 1000, false, true), true, "31 min após falha tenta de novo");
    eq(sources.isDue(failedMeta, t0 + 25 * 3600 * 1000 + 60 * 1000, true, true), true, "modo forçado ignora a espera");
  });

  await testAsync("fallback offline: falha total na primeira execução devolve cache vazio utilizável", async () => {
    const r = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        http: fakeHttp(() => ({ ok: false, status: 0, headers: {}, text: "", error: "sem conexão" })),
        catalogFromServer: async () => null,
        catalogFromList: () => [],
        seed: { models: [], capturedAt: null },
        getSecret: async () => null,
      })
    );
    eq(r.cache.catalog, null);
    eq(r.cache.aa, null);
    const view = catalog.buildViewModel({ cache: r.cache, manual: manual, now: 1 });
    eq(view.models.length, 0);
    assert(r.report.some((x) => x.id === "openrouter" && x.status === "falhou"), "deveria relatar falha do OpenRouter");
  });
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

(async () => {
  await runTestsAsync();
  console.log("\n" + passed + " passaram, " + failed + " falharam.");
  if (failed) {
    for (const f of failures) console.log("\n[" + f.name + "]\n" + (f.error && f.error.stack ? f.error.stack : f.error));
    process.exitCode = 1;
  }
})().catch((e) => {
  console.error("Erro inesperado nos testes:", e);
  process.exitCode = 1;
});
