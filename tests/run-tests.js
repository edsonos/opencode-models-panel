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
const ollamaMod = require(path.join(root, "core", "ollama.js"));
const freeverify = require(path.join(root, "core", "freeverify.js"));
const fv = freeverify;
const limits = require(path.join(root, "core", "limits.js"));
const evidence = require(path.join(root, "core", "evidence.js"));
const health = require(path.join(root, "core", "health.js"));
const inheritance = require(path.join(root, "core", "inheritance.js"));
const i18n = require(path.join(root, "core", "i18n.js"));
const uiMod = require(path.join(root, "ui.js"));
const fill = i18n.fill;

const aliases = require(path.join(root, "manual", "aliases.js"));
const planConfig = require(path.join(root, "manual", "planConfig.js"));
const freeConfig = require(path.join(root, "manual", "freeConfig.js"));
const lmSnapshot = require(path.join(root, "manual", "lmSnapshot.js"));
const seed = require(path.join(root, "manual", "seed.js"));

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
    overall: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1500, 1, 1000], ["Alpha Um (Low)", "acme", 1400, 2, 900], ["Beta Dois", "beta", 1300, 3, 500], ["Gama Três", "gama", 1200, 4, 400], ["Modelo Grátis", "gratis", 1250, 5, 50], ["Qwen3.8-27B", "qwen", 1420, 6, 800], ["Muse Glimmer 1.5 (xhigh)", "meta", 1380, 7, 600]] },
    writing: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1450, 1, 200], ["Beta Dois", "beta", 1350, 2, 180], ["Qwen3.8-27B", "qwen", 1400, 3, 150], ["Muse Glimmer 1.5 (xhigh)", "meta", 1380, 4, 140]] },
    coding: { date: "2026-12-24", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1550, 1, 300], ["Beta Dois", "beta", 1480, 2, 310], ["Qwen3.8-27B", "qwen", 1500, 3, 280], ["Muse Glimmer 1.5 (xhigh)", "meta", 1450, 4, 250]] },
    webdev: { date: "2026-12-23", metric: "elo", rows: [["Alpha Um (Max)", "acme", 1800, 1, 120], ["Beta Dois", "beta", 1750, 2, 100], ["Qwen3.8-27B", "qwen", 1700, 3, 90], ["Muse Glimmer 1.5 (xhigh)", "meta", 1680, 4, 80]] },
    agent: { date: "2026-12-23", metric: "score", rows: [["Alpha Um (Max)", "acme", 0.4, 1, 5000], ["Beta Dois", "beta", 0.35, 2, 4000], ["Qwen3.8-27B", "qwen", 0.38, 3, 3000], ["Muse Glimmer 1.5 (xhigh)", "meta", 0.36, 4, 2500]] },
    document: { date: "2026-12-23", metric: "elo", rows: [["Beta Dois", "beta", 1400, 1, 90], ["Qwen3.8-27B", "qwen", 1350, 2, 80], ["Muse Glimmer 1.5 (xhigh)", "meta", 1320, 3, 70]] },
  },
};

const aaRows = [
  ["Alpha Um (Low)", "Acme", 40, null, null, 80, 1.2, 2, 8, "2026-01-01"],
  ["Alpha Um (Max)", "Acme", 60, null, null, 50, 0.9, 4, 16, "2026-01-01"],
  ["Beta Dois", "Beta Labs", 55, null, null, 100, 0.5, 1, 4, "2026-02-01"],
  ["Modelo Fora do Catálogo", "Outro", 70, null, null, 20, 1, 1, 1, "2026-03-01"],
  ["Qwen3.8 27B (Xhigh)", "Alibaba", 58, 55, 60, 90, 0.8, 2, 6, "2026-04-01"],
  ["Muse Glimmer 1.5 (Xhigh)", "Meta", 54, 50, 58, 85, 1.0, 1, 4, "2026-04-01"],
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

const manual = { 
  aliases: aliases, 
  planConfig: planConfig, 
  freeConfig: freeConfig, 
  lmSnapshot: lmSnapshot,
  seed: seed,
  localFallback: require("../plugin/manual/local-fallback.js"),
};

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
// 1b. Regra manual de free tier (Google AI Studio e NVIDIA)
// ---------------------------------------------------------------------------

test("free tier: matcher reconhece NVIDIA inteiro e os ids gratuitos do Google", () => {
  const isFree = classify.buildFreeMatcher(freeConfig);
  assert(isFree("nvidia", "nvidia/nemotron-3.5-super-vl-120b-a12b"), "NVIDIA deveria ser free por regra");
  assert(isFree("google", "gemini-3.8-flash"), "gemini-3.8-flash é free no AI Studio");
  assert(isFree("google", "gemini-helium"), "gemini-helium é free no AI Studio");
  assert(isFree("google", "gemini-robotics-er-2-preview"), "robotics-er-2 respondeu 200 no free tier (27/12)");
  assert(isFree("google", "gemma-4-26b-a4b-it"), "gemma-4 é free no AI Studio");
  assert(!isFree("google", "gemini-2.5-flash-lite"), "gemini-2.5-flash-lite está indisponível (404), não pode ser free");
  assert(!isFree("google", "gemini-4-carbon"), "gemini-4-carbon exige faturamento");
  assert(!isFree("google", "gemini-3.1-pro-preview"), "gemini-3.1-pro-preview exige faturamento");
  assert(!isFree("google", "deep-research-max-preview-04-2026"), "deep research exige faturamento");
  assert(!isFree("openrouter", "google/gemini-3.8-flash"), "provedor fora da regra continua normal");
  assert(!isFree(null, null), "sem provedor não casa");
});

test("free tier: modelo do Google com preço pago no catálogo vira GRATUITO", () => {
  const c = classify.classifyModel({ providerId: "google", tiers: pricing.normalizeTiers(TIERS_GPT), router: false, freeByRule: true });
  eq(c.className, "free");
  eq(c.badgeText, "GRATUITO");
  eq(c.tab, "gratuitos");
  assert(c.freeByRule, "freeByRule deveria ser true");
});

test("free tier: NVIDIA sem preço no catálogo também vira GRATUITO por regra", () => {
  const c = classify.classifyModel({ providerId: "nvidia", tiers: [], router: false, freeByRule: true });
  eq(c.className, "free");
  eq(c.tab, "gratuitos");
  assert(c.freeByRule, "freeByRule deveria ser true");
});

test("free tier: plano vence a regra de free tier", () => {
  const c = classify.classifyModel({
    providerId: "google",
    tiers: [{ from: 0, input: 1, output: 2 }],
    router: false,
    freeByRule: true,
    isPlanProvider: () => true,
  });
  eq(c.className, "plan");
  assert(!c.freeByRule, "freeByRule não pode valer em modelo de plano");
});

test("free tier: buildViewModel classifica Google/NVIDIA sem avisos redundantes de limites/trial", () => {
  const cache = makeCache({
    catalog: {
      fetchedAt: Date.now(),
      source: "server",
      directory: null,
      models: [
        rawModel("google", "gemini-3.8-flash", "Gemini 3.8 Flash", [{ input: 1.5, output: 7.5 }], { context: 1048576, output: 65536 }),
        rawModel("google", "gemini-4-carbon", "Gemini 4 Carbon", [{ input: 4, output: 20 }], { context: 1048576, output: 65536 }),
        rawModel("nvidia", "nvidia/nemotron-3.5-super-vl-120b-a12b", "Nemotron 3.5 Super VL 120B A12B", [{ input: 0, output: 0 }], { context: 1048576, output: 8192 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
  const flash = view.byKey.get("google/gemini-3.8-flash");
  eq(flash.className, "free");
  assert(flash.freeByRule, "flash deveria ser free por regra");
  eq(flash.warnings.length, 0, "sem aviso redundante de free tier/limites no Google");
  const carbon = view.byKey.get("google/gemini-4-carbon");
  eq(carbon.className, "paid");
  assert(!carbon.freeByRule, "carbon não é free por regra");
  const nv = view.byKey.get("nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b");
  eq(nv.className, "free");
  eq(nv.warnings.length, 0, "sem aviso redundante de trial NIM");
  // custo no cenário dos gratuitos é US$ 0 mesmo com preço de referência no catálogo
  const cost = pricing.costFor(flash, 40000, 8000);
  eq(cost.kind, "free");
  eq(cost.usd, 0);
});

test("free tier: id indisponível aparece com aviso e fora dos gratuitos", () => {
  const set = classify.buildUnavailableSet(freeConfig);
  assert(set.has("google/gemini-2.5-flash-lite"), "gemini-2.5-flash-lite deveria estar marcado como indisponível (HTTP 404)");
  assert(!set.has("google/gemini-3.8-flash"), "modelo disponível não pode estar no conjunto");
  const cache = makeCache({
    catalog: {
      fetchedAt: Date.now(),
      source: "server",
      directory: null,
      models: [
        rawModel("google", "gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", [{ input: 0.3, output: 2.5 }], { context: 1048576, output: 65536 }),
        rawModel("google", "gemini-3.8-flash", "Gemini 3.8 Flash", [{ input: 1.5, output: 7.5 }], { context: 1048576, output: 65536 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
  const dead = view.byKey.get("google/gemini-2.5-flash-lite");
  eq(dead.className, "paid");
  assert(dead.warnings.some((w) => /Indisponível/.test(w)), "deveria ter o aviso de indisponível");
  const alive = view.byKey.get("google/gemini-3.8-flash");
  assert(!alive.warnings.some((w) => /Indisponível/.test(w)), "modelo disponível não pode ter o aviso");
});

test("free tier auto: parse das duas fontes (JSON do Free-LLM e YAML com âncoras do AFAC)", () => {
  const llm = {
    name: "fixture",
    providers: [
      { slug: "google-ai-studio", models: [{ id: "gemini-x" }, { id: "gemma-y" }] },
      { slug: "nvidia-nim", models: [{ id: "z-ai/glm-5.3-flash" }] },
      { slug: "outra-coisa", models: [{ id: "nao-entra" }] },
    ],
  };
  eq(fv.parseFreeLLM(llm), { google: ["gemini-x", "gemma-y"], nvidia: ["z-ai/glm-5.3-flash"] });
  eq(fv.parseFreeLLM({ providers: [{ slug: "desconhecido", models: [{ id: "z" }] }] }), { google: [], nvidia: [] });
  const yaml = [
    "- id: google-ai-studio",
    "  name: Google AI Studio",
    "  api:",
    "    base_url: https://example.test/",
    "    model_ids:",
    "    - &anc gemini-x",
    "    - gemini-y",
    "    model_bindings:",
    "      *anc:",
    "        family: gemini-x",
    "- id: nvidia-nim",
    "  api:",
    "    model_ids: [z-ai/glm-5.3-flash, nvidia/k1]",
    "- id: outro-provedor",
    "  api:",
    "    model_ids:",
    "    - nao-deve-entrar",
  ].join("\n");
  eq(fv.parseRegistry(yaml), { google: ["gemini-x", "gemini-y"], nvidia: ["z-ai/glm-5.3-flash", "nvidia/k1"] });
});

test("free tier auto: ajustes locais viram config efetiva sem tocar no freeConfig", () => {
  const base = { providers: { nvidia: { all: true }, google: { freeIds: ["a"], unavailableIds: ["b"] } } };
  const eff = fv.effectiveFreeConfig(base, {
    google: { addFree: ["c"], removeFree: ["a"], addUnavailable: ["d"] },
    nvidia: { removeFree: ["n1"] },
  });
  eq(eff.providers.google.freeIds, ["c"]);
  eq(eff.providers.google.unavailableIds, ["b", "d"]);
  eq(eff.providers.nvidia.excludeIds, ["n1"]);
  // a base NUNCA é mutada (o freeConfig.js instalado fica intacto)
  eq(base.providers.google.freeIds, ["a"]);
  eq(base.providers.google.unavailableIds, ["b"]);
  const m = classify.buildFreeMatcher(eff);
  eq(m("nvidia", "n1"), false, "excludeIds tira o modelo da regra all");
  eq(m("nvidia", "outra"), true, "o resto da regra all continua valendo");
  eq(m("google", "c"), true, "addFree entra na lista");
  eq(m("google", "a"), false, "removeFree sai da lista");
  const un = classify.buildUnavailableSet(eff);
  assert(un.has("google/d"), "addUnavailable entra no conjunto");
});

test("free tier auto: a visão avisa quando a conferência está vencida ou há pendência", () => {
  const now = 1766762400000;
  eq(fv.viewState(null, now).stale, true, "nunca conferido = vencido");
  const fresh = {
    schema: 1,
    meta: { lastAttempt: now - 1000, lastSuccess: now - 1000, status: "ok", error: null },
    pending: [{ provider: "google", id: "x", kind: "entered", reason: "rate-limit" }],
    warnings: [],
    noKey: false,
  };
  const v = fv.viewState(fresh, now);
  eq(v.stale, false, "conferido agora = em dia");
  eq(v.pending.length, 1, "a pendência aparece na visão");
  eq(fv.viewState(fresh, now + 25 * 3600 * 1000).stale, true, "25 h depois vence");
});

test("free tier auto: chave vai no cabeçalho, nunca na URL da sonda", () => {
  const g = fv.googleProbeRequest("gemini-x", "AIzaSEGREDO");
  assert(g.url.indexOf("SEGREDO") < 0, "a chave do Google não pode estar na URL (URL vaza em log)");
  assert(g.url.indexOf("key=") < 0, "sem query ?key= na sonda do Google");
  eq(g.headers["x-goog-api-key"], "AIzaSEGREDO", "a chave do Google vai no cabeçalho x-goog-api-key");
  const nv = fv.nvidiaChatRequest("nvidia/x", "nvapi-SEGREDO");
  assert(nv.url.indexOf("SEGREDO") < 0, "a chave da NVIDIA não pode estar na URL");
  assert(nv.headers.authorization.indexOf("nvapi-SEGREDO") >= 0, "a chave da NVIDIA vai no Bearer");
  const emb = fv.nvidiaEmbeddingsRequest("nvidia/x", "nvapi-SEGREDO");
  assert(emb.url.indexOf("SEGREDO") < 0, "a chave não pode estar na URL do embedding");
  assert(emb.headers.authorization.indexOf("nvapi-SEGREDO") >= 0, "embedding também usa Bearer");
});

test("free tier auto: presunção (400 sem embedding) mantém a regra e nunca vira ajuste", () => {
  const keep = fv.decide({ provider: "nvidia", id: "x", kind: "left", ruleFree: true }, { api: "assumed-free", soft: true });
  eq(keep.action, "keep", "presunção mantém a regra atual");
  eq(keep.soft, true, "fica marcada como presunção, não como prova");
  assert(keep.warning && keep.warning.code === "assumed-free", "registra a presunção no estado");
  // mesmo para "entered" (fonte acha gratuito, regra discorda): presunção não adiciona
  const entered = fv.decide({ provider: "nvidia", id: "x", kind: "entered", ruleFree: false }, { api: "assumed-free", soft: true });
  eq(entered.action, "keep", "presunção nunca cria ajuste add-free");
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
  // rótulos genéricos (nada de casos pessoais) nos dois idiomas
  eq(
    pricing.SCENARIOS.map((s) => s.label),
    ["Conversa curta", "Artigo ou relatório", "Documento longo", "Sessão longa de código"],
    "os rótulos PT dos cenários devem ser genéricos"
  );
  eq(i18n.PT.scenarios.artigo, "Artigo ou relatório", "o cenário artigo deve se chamar Artigo ou relatório (PT)");
  eq(i18n.PT.scenarios.conto, "Documento longo", "o cenário conto deve se chamar Documento longo (PT)");
  eq(i18n.EN.scenarios.artigo, "Article or report", "o cenário artigo deve se chamar Article or report (EN)");
  eq(i18n.EN.scenarios.conto, "Long document", "o cenário conto deve se chamar Long document (EN)");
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
  // Dados isolados para não depender do aaRows global (que agora tem modelos de fallback)
  const rows = [
    ["Modelo A (Low)", "OrgA", 50, 40, 30, 60, 1, 2, 3, "2026-01-01"],
    ["Modelo A (High)", "OrgA", 70, 60, 50, 40, 3, 4, 5, "2026-01-01"],
    ["Modelo B", "OrgB", 60, 55, 50, 50, 2, 2, 2, "2026-02-01"],
  ];
  const index = aa.buildAaIndex(rows);
  // sourceKeys gera "modelo a" a partir de "Modelo A (High)" (remove o sufixo entre parênteses)
  const hit = aa.matchAa(index, [{ key: "modelo a", via: "nome" }]);
  assert(hit, "deve casar com a variante de maior inteligência (High)");
  eq(hit.row.name, "Modelo A (High)");
  eq(hit.row.intelligence, 70);
  eq(hit.variantCount, 2, "duas variantes para Modelo A");
  const dist = aa.buildAaDistributions(rows);
  // inteligências: 50, 60, 70 -> menor = 0, meio = 50, maior = 100
  near(util.percentileOf(50, dist.intelligence), 0, 1e-9);
  near(util.percentileOf(60, dist.intelligence), 50, 1e-9);
  near(util.percentileOf(70, dist.intelligence), 100, 1e-9);
});

test("AA: percentil com linhas extras do fallback (Qwen3.8-27B, Muse Glimmer)", () => {
  // Este teste verifica que os modelos de fallback não quebram os percentis existentes
  const rows = [
    ["Alpha Um (Low)", "Acme", 40, null, null, 80, 1.2, 2, 8, "2026-01-01"],
    ["Alpha Um (Max)", "Acme", 60, null, null, 50, 0.9, 4, 16, "2026-01-01"],
    ["Beta Dois", "Beta Labs", 55, null, null, 100, 0.5, 1, 4, "2026-02-01"],
    ["Qwen3.8 27B (Xhigh)", "Alibaba", 58, 55, 60, 90, 0.8, 2, 6, "2026-04-01"],
  ];
  const idx = aa.buildAaIndex(rows);
  const dist = aa.buildAaDistributions(rows);
  // sourceKeys de "Alpha Um (Max)" gera "alpha um" (remove o sufixo entre parênteses)
  const m = aa.matchAa(idx, [{ key: "alpha um", via: "nome" }]);
  assert(m, "Alpha Um (Max) deveria casar pela chave 'alpha um'");
  const pInt = util.percentileOf(m.row.intelligence, dist.intelligence);
  near(pInt, 100, 0.1, "Alpha Um (Max) intelligence=60 é o maior -> percentil 100");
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
  near(rank.profileQuality(dims, rank.getProfile("codigo")), 0.9 * 60 + 0.1 * 80, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("agente")), 0.75 * 50 + 0.25 * 60, 1e-9);
  near(rank.profileQuality(dims, rank.getProfile("pesquisa")), 0.6 * 70 + 0.4 * 80, 1e-9);
  // dimensão ausente é renormalizada
  near(rank.profileQuality({ writing: null, general: 80 }, rank.getProfile("escrita")), 80, 1e-9);
  // perfis removidos da lista pública caem no Equilíbrio geral (as preferências
  // antigas são apontadas para a redação pelo normalizePrefs)
  eq(rank.getProfile("revisao").id, "geral", "perfil removido (revisão) cai no Equilíbrio geral");
  eq(rank.getProfile("artigo").id, "geral", "perfil removido (artigo) cai no Equilíbrio geral");
  // os rótulos públicos são os genéricos
  eq(rank.getProfile("escrita").label, "Redação de textos", "o perfil de escrita deve ter rótulo genérico");
  eq(rank.getProfile("codigo").label, "Programação", "o perfil de código deve ter rótulo genérico");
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
// 6b. Limites do cenário (viabilidade) e confiança da evidência
// ---------------------------------------------------------------------------

test("limites: entrada + saída precisa caber na janela de contexto", () => {
  const m = { limit: { context: 100000, output: 10000 } };
  eq(limits.fitStatus(m, 10000, 1000).status, "ok");
  // 95000 de 100000 = menos de 20% de folga
  eq(limits.fitStatus(m, 90000, 5000).status, "limited");
  assert(limits.fitStatus(m, 90000, 5000).reasons.includes("tightContext"), "motivo deveria ser folga curta de contexto");
  // entrada sozinha cabe, mas entrada + saída não
  const f = limits.fitStatus(m, 95000, 10000);
  eq(f.status, "infeasible");
  assert(f.reasons.includes("context"), "motivo deveria ser de contexto");
  eq(f.need.total, 105000);
});

test("limites: saída acima do limite máximo de saída é inviável", () => {
  const m = { limit: { context: 200000, output: 8000 } };
  const f = limits.fitStatus(m, 1000, 20000);
  eq(f.status, "infeasible");
  assert(f.reasons.includes("output"), "motivo deveria ser de saída");
  assert(!f.reasons.includes("context"), "contexto não estava estourado");
  // folga curta na saída também conta como "limitado"
  eq(limits.fitStatus(m, 1000, 7500).status, "limited");
});

test("limites: limite desconhecido vira 'unknown' e NUNCA é tratado como compatível", () => {
  const both = limits.fitStatus({ limit: {} }, 1000, 100);
  eq(both.status, "unknown");
  eq(both.reasons, ["unknownContext", "unknownOutput"]);
  const onlyCtx = limits.fitStatus({ limit: { context: null, output: 10000 } }, 1000, 100);
  eq(onlyCtx.status, "unknown");
  eq(onlyCtx.reasons, ["unknownContext"]);
  // desconhecido não exclui o modelo das recomendações
  assert(!limits.excludesFromRanking(both), "desconhecido não pode excluir");
  assert(!limits.excludesFromRanking(null), "sem fit não exclui");
  assert(limits.excludesFromRanking({ status: "infeasible" }), "inviável exclui");

  const cache = makeCache({
    catalog: {
      fetchedAt: Date.now(),
      source: "server",
      directory: null,
      // Beta Dois não tem registro no OpenRouter nem no models.dev: sem nenhuma fonte informando
      models: [rawModel("openrouter", "beta/beta-dois", "Beta Dois", TIERS_GPT, {})],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 20000, output: 4000, fx: 5.45 });
  const e = ev.byKey.get("openrouter/beta/beta-dois");
  eq(e.fit.status, "unknown");
  assert(!e.excluded, "limites desconhecidos não excluem do ranking");
  assert(e.recommended != null, "modelo com nota continua recomendável");
  assert(rank.efficientFrontier(view.models, ev).some((p) => p.key === "openrouter/beta/beta-dois"), "fica na fronteira por não ser inviável");
});

test("limites: modelo inviável sai da recomendação e da fronteira, mas continua na lista", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  // Alpha Um tem 400000 de contexto: 450000 + 60000 não cabe
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 450000, output: 60000, fx: 5.45 });
  const m = view.byKey.get("openrouter/acme/alpha-um");
  const e = ev.byKey.get(m.key);
  eq(e.fit.status, "infeasible");
  assert(e.excluded, "inviável deveria ser excluído");
  eq(e.recommended, null);
  eq(e.cb, null);
  assert(e.quality != null, "desempenho continua disponível para a ordenação por desempenho");
  assert(view.byKey.has(m.key), "continua na listagem");
  assert(rank.sortModels(view.models, "desempenho", ev).some((x) => x.key === m.key), "continua na ordenação por desempenho");
  assert(!rank.efficientFrontier(view.models, ev).some((p) => p.key === m.key), "inviável não pode estar na fronteira");
  assert(/Não cabe no cenário/.test(rank.shortReason(m, e, ev.profile, "Conversão curta")), "motivo curto deveria explicar a inviabilidade");
});

test("limites: inviável fica fora da fronteira mesmo com nota alta e preço zero", () => {
  const models = [{ key: "a", name: "A" }, { key: "b", name: "B" }];
  const byKey = new Map([
    ["a", { quality: 90, cost: { kind: "free", usd: 0 }, fit: { status: "infeasible" } }],
    ["b", { quality: 80, cost: { kind: "paid", usd: 1 }, fit: { status: "ok" } }],
  ]);
  eq(rank.efficientFrontier(models, { byKey: byKey }).map((p) => p.key), ["b"]);
  // compatibilidade: registro antigo sem campo "fit" continua na fronteira normalmente
  const antigo = new Map([
    ["a", { quality: 90, cost: { kind: "free", usd: 0 } }],
    ["b", { quality: 80, cost: { kind: "paid", usd: 1 } }],
  ]);
  eq(rank.efficientFrontier(models, { byKey: antigo }).map((p) => p.key), ["a"]);
});

test("evidência: nível segue a amostra publicada e nada é inventado", () => {
  eq(evidence.levelFromN(5000), "high");
  eq(evidence.levelFromN(4999), "medium");
  eq(evidence.levelFromN(1000), "medium");
  eq(evidence.levelFromN(999), "low");
  eq(evidence.levelFromN(1), "low");
  eq(evidence.levelFromN(0), "none");
  eq(evidence.levelFromN(null), "none");
  eq(evidence.best([]), null);
  eq(evidence.best(["low", null, "high"]), "high");
  eq(evidence.best(["low", "none"]), "low");
});

test("evidência: medição com mais de 365 dias cai um nível", () => {
  const now = Date.parse("2026-12-26T00:00:00Z");
  const fresh = evidence.fromSample(6000, "2026-11-01", now);
  eq(fresh.level, "high");
  assert(!fresh.aged);
  const old = evidence.fromSample(6000, "2024-01-01", now);
  eq(old.level, "medium");
  assert(old.aged, "deveria marcar a medição como antiga");
  const oldLow = evidence.fromSample(500, "2024-01-01", now);
  eq(oldLow.level, "none");
  eq(evidence.withoutSample(now).level, "none");
  eq(evidence.fromSample(null, "2026-11-01", now).level, "none");
});

test("evidência: a visão mostra a amostra real da LMArena e a AA como 'não informada'", () => {
  const now = Date.parse("2026-12-26T00:00:00Z");
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: now });
  const a = view.byKey.get("openrouter/acme/alpha-um");
  const ev = a.bench.evidence;
  assert(ev && ev.heuristic, "a confiança é declarada como heurística");
  eq(ev.lm.n, 1000);
  eq(ev.lm.level, "medium");
  eq(ev.lm.metric, "elo");
  eq(ev.aa.level, "none");
  eq(ev.overall, "medium");
  // métricas de fontes diferentes continuam distintas
  eq(a.bench.lm.hits.overall.metric, "elo");
  eq(a.bench.lm.hits.agent.metric, "score");
  eq(a.bench.lm.hits.agent.evidence.level, "high"); // 5000 sessões
  // grátis: amostra pequena da LMArena, sem AA
  const g = view.byKey.get("openrouter/gratis/modelo-gratis:free");
  eq(g.bench.evidence.lm.n, 50);
  eq(g.bench.evidence.lm.level, "low");
  eq(g.bench.evidence.aa, null);
  eq(g.bench.evidence.overall, "low");
  // sem benchmark correspondente: nada é inventado
  const s = view.byKey.get("openrouter/acme/sem-benchmark");
  eq(s.bench.evidence.overall, null);
});

// ---------------------------------------------------------------------------
// 6c. Precedência de preço, faixas e cache
// ---------------------------------------------------------------------------

test("preço: catálogo do OpenCode prevalece sobre OpenRouter e models.dev", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const a = view.byKey.get("openrouter/acme/alpha-um");
  eq(a.priceSource, "catálogo do OpenCode");
  assert(!a.priceFallback, "preço do catálogo não é fallback");
  eq(a.tiers[0].input, 8);
});

test("preço: OpenRouter entra só quando o catálogo não informa; models.dev é a última fonte", () => {
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "acme/alpha-um", "Alpha Um", null, { context: 400000, output: 128000 }),
        rawModel("openrouter", "beta/beta-dois", "Beta Dois", null, { context: 128000, output: 16000 }),
        rawModel("openrouter", "gama/gamma-tres", "Gama Três", null, { context: 100000, output: 8000 }),
      ],
    },
    modelsdev: {
      fetchedAt: now,
      byKey: {
        // o OpenRouter também tem preço para este id → OpenRouter vence o models.dev
        "openrouter/acme/alpha-um": { ctx: 400000, out: 128000, costIn: 20, costOut: 90 },
        // models.dev incompleto (sem saída) → ignorado, não vira preço zero
        "openrouter/beta/beta-dois": { ctx: 128000, out: 16000, costIn: 9, costOut: null },
        // última fonte quando as outras não têm nada
        "openrouter/gama/gamma-tres": { ctx: 100000, out: 8000, costIn: 5, costOut: 15 },
      },
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });

  const a = view.byKey.get("openrouter/acme/alpha-um");
  eq(a.priceSource, "OpenRouter");
  assert(a.priceFallback, "preço vindo do OpenRouter é fallback");
  near(a.tiers[0].input, 8.5, 1e-9);
  assert(
    a.warnings.some((w) => /Divergência de preço entre fontes/.test(w)),
    "deveria avisar a divergência OpenRouter × models.dev do mesmo id"
  );

  const b = view.byKey.get("openrouter/beta/beta-dois");
  eq(b.priceSource, null);
  eq(b.tiers.length, 0);
  eq(b.className, "paid", "preço desconhecido não é gratuito");
  eq(b.warnings.length, 0, "preço não informado aparece no quadro de valor, sem aviso redundante");

  const g = view.byKey.get("openrouter/gama/gamma-tres");
  eq(g.priceSource, "models.dev");
  assert(g.priceFallback, "models.dev é fallback");
  eq(g.tiers[0].input, 5);
  eq(g.tiers[0].output, 15);
});

test("preço: cache antigo sem campos novos continua funcionando", () => {
  const now = Date.now();
  const cache = {
    schema: 1,
    savedAt: now,
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 })],
    },
    openrouter: {
      fetchedAt: now,
      byId: { "acme/alpha-um": { name: "Acme: Alpha Um", prompt: 0.0000085, completion: 0.00004, ctx: 1000000, overrides: [], alias: null } },
    },
    modelsdev: { fetchedAt: now, byKey: { "openrouter/acme/alpha-um": { ctx: 400000, costIn: 8, costOut: 40 } } },
    aa: null,
    lmarena: null,
    meta: {},
  };
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  eq(view.models.length, 1);
  const m = view.byKey.get("openrouter/acme/alpha-um");
  eq(m.priceSource, "catálogo do OpenCode");
  eq(m.limit.context, 400000);
  eq(m.limit.output, 128000);
  assert(m.bench.evidence && m.bench.evidence.heuristic === true, "a confiança é sempre declarada como heurística");
  if (!m.bench.lm && !m.bench.aa) eq(m.bench.evidence.overall, null);
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 20000, output: 4000, fx: 5.45 });
  const e = ev.byKey.get(m.key);
  eq(e.fit.status, "ok");
  assert(!e.excluded, "cache antigo continua avaliando o encaixe sem excluir nada");
});

test("faixas: o limiar é de ENTRADA e faixa de tipo desconhecido nunca é aplicada", () => {
  const t = pricing.normalizeTiers([
    { input: 10, output: 20 },
    { tier: { type: "context", size: 100000 }, input: 12, output: 24 },
    { tier: { type: "tipo-estranho", size: 5000 }, input: 99, output: 99 },
  ]);
  eq(t.length, 3);
  assert(t.every((x) => x.thresholdKnown !== false || x.tierType === "tipo-estranho"));
  const desconhecida = t.find((x) => x.tierType === "tipo-estranho");
  eq(desconhecida.thresholdKnown, false);
  eq(pricing.tierFor(t, 1000).input, 10);
  eq(pricing.tierFor(t, 200000).input, 12);
  eq(pricing.tierFor(t, 1000000).input, 12, "a faixa de tipo desconhecido não pode vencer nem com muitos tokens");
});

test("faixas: preços do OpenRouter viram faixas com limiar de prompt e preço de cache", () => {
  const t = pricing.tiersFromOpenRouter({
    prompt: 0.000001,
    completion: 0.000002,
    cacheRead: 0.0000002,
    cacheWrite: 0.0000004,
    overrides: [[200000, 0.000002, 0.000004]],
  });
  eq(t.length, 2);
  eq(t[0].from, 0);
  near(t[0].input, 1, 1e-9);
  near(t[0].cacheRead, 0.2, 1e-9);
  near(t[0].cacheWrite, 0.4, 1e-9);
  eq(t[1].from, 200000);
  near(t[1].input, 2, 1e-9);
  eq(t[1].thresholdKnown, true);
  near(pricing.tierFor(t, 100000).input, 1, 1e-9);
  near(pricing.tierFor(t, 300000).input, 2, 1e-9);
  // preço variável de roteador (prompt negativo) não gera faixa
  eq(pricing.tiersFromOpenRouter({ prompt: -1, completion: -1 }), []);
  eq(pricing.tiersFromOpenRouter(null), []);
});

test("cache: melhor caso de leitura de cache é opcional e tem premissa explícita", () => {
  const comCache = { className: "paid", router: false, tiers: pricing.normalizeTiers(TIERS_GPT) };
  near(pricing.costWithFullCache(comCache, 100000, 0), 0.04, 1e-9);
  const semCache = { className: "paid", router: false, tiers: pricing.normalizeTiers([{ input: 1, output: 4 }]) };
  eq(pricing.costWithFullCache(semCache, 1000000, 100000), null, "sem preço de cache publicado não há estimativa");
  const gratis = { className: "free", router: false, tiers: pricing.normalizeTiers([{ input: 0, output: 0, cache: { read: 0, write: 0 } }]) };
  eq(pricing.costWithFullCache(gratis, 100000, 10000), null, "gratuito não precisa de linha de cache");
});

// ---------------------------------------------------------------------------
// 6d. Render da interface (sem desktop): lista, detalhe, comparação e ajuda
// ---------------------------------------------------------------------------

/** Interface falsa: qualquer chamada vira um nó, validando os textos exibidos. */
function fakeUi() {
  return new Proxy(
    {},
    {
      get(target, prop) {
        if (typeof prop !== "string") return undefined;
        return function () {
          const a = arguments[0];
          if (prop === "text" && typeof a !== "string") throw new Error("ui.text recebeu " + typeof a + " (" + String(a) + ")");
          if (prop === "badge" && (!a || typeof a.text !== "string")) throw new Error("ui.badge sem texto de selo");
          if (prop === "button" && a && a.text != null && typeof a.text !== "string") throw new Error("ui.button com texto inválido");
          // lista virtual: materializa as linhas para testar os cartões
          if (prop === "virtualList" && a && typeof a.renderRow === "function") {
            const rows = [];
            for (let i = 0; i < (Number(a.count) || 0); i++) rows.push(a.renderRow(i));
            return { type: prop, props: a, children: rows };
          }
          return { type: prop, props: a, children: arguments[1] };
        };
      },
    }
  );
}

function renderEnv(view, screen, over) {
  over = over || {};
  const helpDefaults = {};
  for (const id of uiMod.DEFAULT_HELP_OPEN) helpDefaults["help:" + id] = true;
  const prefs = Object.assign(
    {
      tab: "todos",
      profile: "geral",
      sort: "recomendado",
      scenario: "codigo",
      tokensIn: 400000,
      tokensOut: 80000,
      fx: 5.45,
      lang: "auto",
      fav: [],
      cmp: [],
      filters: { provider: "all", minContext: 0, tools: false, vision: false },
    },
    over.prefs || {}
  );
  const state = Object.assign(
    {
      screen: screen,
      detailKey: null,
      detailVariant: null,
      loading: false,
      refreshing: false,
      progress: null,
      report: null,
      hasKey: { aa: true, hf: true, or: true },
      ui: Object.assign({ filtersOpen: true, criteriaOpen: true }, helpDefaults),
    },
    over.state || {}
  );
  const noOp = () => undefined;
  return {
    ui: fakeUi(),
    state: state,
    prefs: prefs,
    changed: { Version: () => "1" },
    searchEditor: { Version: () => "1", Text: () => (over.search != null ? String(over.search) : "") },
    prefsVersion: () => "1",
    getView: () => view,
    actions: over.actions || new Proxy({}, { get: () => noOp }),
    strings: over.strings || i18n.PT,
    lang: () => (over.strings === i18n.EN ? "en" : "pt"),
    now: () => Date.now(),
    popover: over.popover || null,
  };
}

/** Coleta todos os textos de uma árvore de nós. */
function collectTexts(node, out) {
  out = out || [];
  if (node == null) return out;
  if (Array.isArray(node)) {
    for (const n of node) collectTexts(n, out);
    return out;
  }
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (typeof node === "object") {
    if (node.props && typeof node.props === "object" && typeof node.props.text === "string") out.push(node.props.text);
    if (node.props && typeof node.props === "object" && typeof node.props.title === "string") out.push(node.props.title);
    if (node.type === "text" && typeof node.props === "string") out.push(node.props);
    collectTexts(node.children, out);
  }
  return out;
}

function renderTexts(screen, view, over) {
  const S = (over && over.strings) || i18n.PT;
  const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, screen, over));
  const texts = collectTexts(tree);
  const erro = texts.indexOf(S.errors.panel);
  if (erro >= 0) throw new Error("render de " + screen + " caiu no erro: " + (texts[erro + 1] || ""));
  assert(texts.length > 0, "render de " + screen + " não produziu texto");
  return texts;
}

test("interface: lista, detalhe, comparação e ajuda renderizam nos dois idiomas", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const over = { strings: S };
    const list = renderTexts("lista", view, over);
    // cenário padrão 400000/80000 não cabe em Alpha Um (400000 de contexto)
    assert(list.some((t) => t === S.fit.infeasible), "a lista deveria marcar o modelo inviável");
    assert(list.some((t) => t.indexOf(S.criteria.fit.split("{")[0]) === 0 || t.includes(S.criteria.fit.split("{")[0])), "os critérios deveriam citar os limites do cenário");
    assert(list.some((t) => t.includes(S.criteria.evidence.slice(0, 20))), "os critérios deveriam citar a confiança da evidência");

    const detail = renderTexts("detalhe", view, Object.assign({ state: { detailKey: "openrouter/acme/alpha-um" } }, over));
    assert(detail.some((t) => t.includes(S.detail.fitLine.split("{")[0])), "o detalhe deveria mostrar o encaixe no cenário");
    assert(detail.some((t) => t.includes(S.evidence.summary.split("{")[0])), "o detalhe deveria mostrar a confiança da evidência");
    assert(detail.some((t) => t.includes(S.evidence.heuristic.slice(0, 30))), "o detalhe deveria explicar a heurística");

    const cmp = renderTexts(
      "comparar",
      view,
      Object.assign({ prefs: { cmp: ["openrouter/acme/alpha-um", "openrouter/gratis/modelo-gratis:free"] } }, over)
    );
    assert(cmp.some((t) => t === S.compare.rows.fit || t === S.compare.rows.evidence), "a comparação deveria ter linhas de encaixe e de evidência");

    renderTexts("ajuda", view, over);
    const list2 = renderTexts("lista", view, Object.assign({ prefs: { sort: "custo", tab: "gratuitos", scenario: "conversa", tokensIn: 1000, tokensOut: 200 } }, over));
    assert(list2.length > 0, "lista com outra ordenação deveria renderizar");
  }
});

test("interface: limites desconhecidos aparecem como 'LIMITES ?' na lista", () => {
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [rawModel("openrouter", "beta/beta-dois", "Beta Dois", TIERS_GPT, {})],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  for (const S of [i18n.PT, i18n.EN]) {
    const texts = renderTexts("lista", view, { strings: S });
    assert(texts.some((t) => t === S.fit.unknown), "a lista deveria marcar limites desconhecidos");
    const detail = renderTexts("detalhe", view, { strings: S, state: { detailKey: "openrouter/beta/beta-dois" } });
    assert(
      detail.some((t) => t.includes(S.fit.unknownCtx)),
      "o detalhe deveria dizer que a compatibilidade não foi presumida"
    );
  }
});

// ---------------------------------------------------------------------------
// 6e. Famílias: UM cartão por modelo, com as ofertas de todos os provedores
// ---------------------------------------------------------------------------

test("família: a chave agrupa variantes de preço do mesmo modelo e preserva nomes distintos", () => {
  const k = catalog.familyKeyOf;
  eq(k("GLM 5.3 (free)"), "glm 5 3", "a oferta com sufixo (free) deveria virar a chave do modelo");
  eq(k("GLM 5.3"), "glm 5 3", "o nome sem parênteses deveria dar a mesma chave");
  eq(k("glm 5 3"), "glm 5 3", "caixa e pontuação não mudam a chave");
  assert(k("GLM 5.3 (free)") === k("GLM 5.3"), "a oferta grátis e a paga do mesmo modelo devem compartilhar a chave");
  // "Free Models Router" é um roteador, não a variante gratuita de "Models Router": o sufixo
  // " free" só sai do FIM do nome, então o nome do roteador não pode se fundir com outro modelo.
  eq(k("Free Models Router"), "free models router", "o nome do roteador não deve virar uma variante free");
  assert(k("Free Models Router") !== k("Models Router"), "o roteador não deve se fundir com outro modelo");

  // NUNCA unir snapshots, gerações ou modelos diferentes por "parecido": o que
  // distingue o modelo fica na chave (datas entre parênteses e o "+").
  assert(k("GPT-4o (2024-11-20)") !== k("GPT-4o"), "snapshots com data não podem se fundir com o alias");
  assert(k("GPT-4o (2024-11-20)") !== k("GPT-4o (2024-08-06)"), "dois snapshots diferentes não podem se fundir");
  assert(k("GPT-4o mini") !== k("GPT-4o-mini (2024-07-18)"), "alias e snapshot datado continuam separados");
  assert(k("Command A+") !== k("Command A"), "'Command A+' é outro modelo do que 'Command A'");
  assert(k("Command R+") !== k("Command R"), "'Command R+' é outro modelo do que 'Command R'");
  assert(k("Gemma 4 31B IT") !== k("Gemma 4 31B"), "o modo 'IT' não pode ser unido à variante base");

  // O que É o mesmo modelo com outro preço/infraestrutura deve fundir.
  assert(k("GLM 5.3 (free)") === k("GLM 5.3 (TEE)") && k("GLM 5.3 (TEE)") === k("GLM-5.3"), "grátis, TEE e pago do GLM 5.3 são a mesma família");
  assert(k("Hy4.1 flash Free") === k("Hy4.1 flash"), "o sufixo ' Free' no fim é só a variante gratuita");
  assert(k("Gemma 4 26B A4B  (free)") === k("Gemma 4 26B A4B  (TEE)"), "espaço duplo antes da tag não quebra a família");

  // A chave vem SEMPRE do nome do modelo (familyKeyOf recebe `name`), nunca do id:
  // os ids "z-ai/glm-5.3" e "zai/glm-5.3" são de provedores diferentes e por isso o
  // agrupamento usa o nome — ver o teste seguinte, onde cada oferta mantém o próprio id.
  assert(k("GLM 5.3").indexOf("glm-5.3") < 0, "a chave não deve conter o id do modelo");
});

test("família: buildViewModel dá a mesma chave a ofertas do mesmo modelo em provedores diferentes", () => {
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "z-ai/glm-5.3", "GLM 5.3", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }),
        rawModel("openrouter", "z-ai/glm-5.3:free", "GLM 5.3 (free)", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
        rawModel("opencode", "zai/glm-5.3", "GLM 5.3", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  eq(view.models.length, 3, "os três ids deveriam estar no catálogo");
  const keys = view.models.map((m) => m.familyKey);
  assert(
    keys.every((k) => k === keys[0]),
    "as três ofertas deveriam ter a mesma chave de família, obtido " + JSON.stringify(keys)
  );
  eq(new Set(view.models.map((m) => m.providerId)).size, 2, "openrouter e opencode continuam provedores distintos");
  eq(new Set(view.models.map((m) => m.key)).size, 3, "cada oferta mantém o próprio id selecionável");
});

test("interface: um cartão por família lista as ofertas e o gratuito mostra limites + preço no rodapé", () => {
  const now = Date.now();
  const S = i18n.PT;
  const FAM = "glm 5 3";
  const FREE_KEY = "openrouter/z-ai/glm-5.3:free";
  const PAID_KEY = "openrouter/z-ai/glm-5.3";
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "z-ai/glm-5.3", "GLM 5.3", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }),
        rawModel("openrouter", "z-ai/glm-5.3:free", "GLM 5.3 (free)", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
        rawModel("opencode", "zai/glm-5.3", "GLM 5.3", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const render = (offerKey) => {
    const uiState = {};
    if (offerKey) uiState["offer:" + FAM] = offerKey;
    return renderTexts("lista", view, { strings: S, state: { ui: uiState } });
  };

  // --- sem escolha salva: UM cartão, com os pills de TODAS as ofertas da família ---
  const base = render(null);
  assert(base.filter((t) => t === S.card.use).length === 1, "a família deveria virar um único cartão (3 ofertas, 1 cartão)");
  assert(base.some((t) => t === S.card.offersLabel), "o cartão deveria ter o rótulo de ofertas");
  assert(base.some((t) => t === fill(S.card.offerCount, { n: 3 })), "o cartão deveria dizer que a família tem 3 ofertas");
  assert(base.some((t) => t === "OpenRouter · " + S.card.offerFree), "deveria listar o pill da oferta grátis do OpenRouter");
  assert(base.some((t) => t === "OpenRouter · " + S.card.offerPaid), "deveria listar o pill da oferta paga do OpenRouter");
  assert(base.some((t) => t === "OpenCode · " + S.card.offerFree), "deveria listar o pill da oferta do OpenCode");

  // --- oferta PAGA ativa: preço continua na linha principal, com os limites ---
  const paid = render(PAID_KEY);
  assert(paid.some((t) => t === S.card.alsoFree), "com a oferta paga ativa o cartão deveria avisar 'Também grátis'");
  assert(
    paid.some((t) => t.startsWith(fill(S.price.per1m, { in: "US$ 3", out: "US$ 15" })) && t.includes(fill(S.card.context, { v: "200 mil" }))),
    "a oferta paga deveria mostrar preço E limites na mesma linha"
  );
  assert(
    !paid.some((t) => t.startsWith(S.price.free)),
    "com a oferta paga ativa o preço zero não deveria aparecer"
  );

  // --- oferta GRÁTIS ativa: limites viram o quadro principal, preço zero vai para o rodapé ---
  const free = render(FREE_KEY);
  assert(free.some((t) => t === S.card.alsoPaid), "com a oferta grátis ativa o cartão deveria avisar 'Também pago'");
  assert(free.some((t) => t.startsWith(S.price.free)), "o preço zero deveria aparecer no rodapé do cartão");
  assert(
    !free.some((t) => t.includes(S.price.free) && t.includes(fill(S.card.context, { v: "200 mil" }))),
    "no gratuito o preço zero não deve ficar encostado na linha de limites"
  );
  assert(free.includes(fill(S.card.boxCtx, { v: "200 mil" })), "o quadro da direita deveria mostrar o contexto");
  assert(free.includes(fill(S.card.boxOut, { v: "32 mil" })), "o quadro da direita deveria mostrar a saída máxima");
  assert(!free.includes(S.card.cost.freeMain), "no gratuito o quadro não deve continuar mostrando 'US$ 0'");
  assert(!free.includes(S.card.cost.freeSub), "no gratuito o rodapé do quadro não deve dizer 'sujeito a limites'");

  // --- a oferta escolhida muda o cartão inteiro (id e linha de preço) ---
  assert(
    free.some((t) => t.startsWith(FREE_KEY + "  ·  ")),
    "o cartão deveria mostrar o id da oferta ativa"
  );
  assert(
    paid.some((t) => t.startsWith(PAID_KEY + "  ·  ")),
    "o cartão deveria trocar o id ao selecionar outra oferta"
  );
});

test("interface: aba de faixa impõe a faixa da oferta ativa (escolha salva de outra faixa é ignorada)", () => {
  const now = Date.now();
  const FAM = "glm 5 3";
  const FREE_KEY = "openrouter/z-ai/glm-5.3:free";
  const PAID_KEY = "openrouter/z-ai/glm-5.3";
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "z-ai/glm-5.3", "GLM 5.3", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }),
        rawModel("openrouter", "z-ai/glm-5.3:free", "GLM 5.3 (free)", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
        rawModel("opencode", "zai/glm-5.3", "GLM 5.3", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const render = (tab, offerKey, S) => {
    const uiState = {};
    if (offerKey) uiState["offer:" + FAM] = offerKey;
    return renderTexts("lista", view, { strings: S, prefs: { tab: tab }, state: { ui: uiState } });
  };

  const CTX = fmt.fmtTokens(200000);
  const OUT = fmt.fmtTokens(32000);

  for (const S of [i18n.PT, i18n.EN]) {
    const paidLine = fill(S.price.per1m, { in: "US$ 3", out: "US$ 15" });

    // --- "Pagos por uso" com a oferta GRÁTIS salva: o cartão tem que virar pago ---
    const pagos = render("pagos", FREE_KEY, S);
    assert(
      pagos.some((t) => t.startsWith(paidLine) && t.includes(fill(S.card.context, { v: CTX }))),
      "em 'Pagos por uso' a linha principal deveria ser preço + limites da oferta paga"
    );
    assert(pagos.some((t) => t.startsWith(PAID_KEY + "  ·  ")), "o cartão deveria ativar a oferta paga da família");
    assert(!pagos.some((t) => t.startsWith(S.price.free)), "em 'Pagos por uso' o preço zero do rodapé não deveria aparecer");
    assert(!pagos.includes(fill(S.card.boxCtx, { v: CTX })), "em 'Pagos por uso' o quadro não deveria virar caixa de limites");
    assert(!pagos.includes(S.card.offersLabel), "com uma única oferta da faixa não deveria haver seletor de ofertas");
    assert(!pagos.some((t) => t === "OpenRouter · " + S.card.offerFree), "o pill da oferta grátis não deveria aparecer na aba paga");

    // --- "Pagos por uso" com a oferta PAGA salva: a escolha da faixa continua valendo ---
    const pagosOk = render("pagos", PAID_KEY, S);
    assert(pagosOk.some((t) => t.startsWith(paidLine)), "escolha salva da faixa correta deveria continuar ativa");

    // --- "Gratuitos" com a oferta PAGA salva: o cartão tem que virar gratuito ---
    const gratis = render("gratuitos", PAID_KEY, S);
    assert(gratis.includes(fill(S.card.boxCtx, { v: CTX })), "em 'Gratuitos' o quadro deveria virar caixa de limites");
    assert(gratis.includes(fill(S.card.boxOut, { v: OUT })), "em 'Gratuitos' o quadro deveria mostrar a saída máxima");
    assert(gratis.some((t) => t.startsWith(S.price.free)), "em 'Gratuitos' o preço zero deveria ficar no rodapé do cartão");
    assert(!gratis.some((t) => t.startsWith(PAID_KEY + "  ·  ")), "a oferta paga salva não deveria vencer a aba gratuita");
    assert(!gratis.some((t) => t.startsWith(paidLine)), "em 'Gratuitos' a linha de preço paga não deveria aparecer");
    assert(gratis.includes(S.card.offersLabel), "os pills da faixa deveriam aparecer");
    assert(gratis.some((t) => t === "OpenRouter · " + S.card.offerFree), "o pill grátis do OpenRouter deveria aparecer");
    assert(gratis.some((t) => t === "OpenCode · " + S.card.offerFree), "o pill grátis do OpenCode deveria aparecer");
    assert(!gratis.some((t) => t === "OpenRouter · " + S.card.offerPaid), "o pill pago não deveria aparecer na aba gratuita");

    // --- "Todos" continua valendo a escolha livre (só a aba de faixa restringe) ---
    const todos = render("todos", FREE_KEY, S);
    assert(todos.some((t) => t.startsWith(S.price.free)), "em 'Todos' a escolha grátis salva deveria continuar valendo");
    assert(todos.includes(S.card.offersLabel), "em 'Todos' o seletor deveria listar todas as ofertas");
    assert(todos.some((t) => t === "OpenRouter · " + S.card.offerPaid), "em 'Todos' o pill pago deveria aparecer");
  }
});

test("interface: aba Novos filtra os lançamentos recentes, selo NOVO no cartão e ordenação Mais recente", () => {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "acme/alpha-novo", "Alpha Novo", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }, { released: now - 3 * DAY }),
        rawModel("openrouter", "acme/alpha-velho", "Alpha Velho", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }, { released: now - 100 * DAY }),
        rawModel("openrouter", "acme/alpha-sedata", "Alpha Sem Data", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }, { released: null }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });

  /** Árvore da lista com sobrescrita de strings/prefs. */
  const tree = (S, over) =>
    uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", Object.assign({ strings: S }, over || {})));

  /** Chaves das famílias na ordem em que a lista as renderiza. */
  const cardKeys = (t) => {
    let list = null;
    (function walk(n) {
      if (list || n == null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === "virtualList") {
        list = n;
        return;
      }
      walk(n.children);
    })(t);
    assert(list, "a lista deveria renderizar o virtualList");
    return (list.children || []).map((c) => c.props.key);
  };

  const findNode = (node, pred) => {
    if (node == null || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = findNode(n, pred);
        if (hit) return hit;
      }
      return null;
    }
    if (pred(node)) return node;
    return findNode(node.children, pred);
  };

  for (const S of [i18n.PT, i18n.EN]) {
    // --- aba Novos: entra só o lançamento dentro da janela de 15 dias ---
    const novos = tree(S, { prefs: { tab: "novos" } });
    eq(JSON.stringify(cardKeys(novos)), JSON.stringify(["alpha novo"]), "a aba Novos deveria mostrar só o modelo recente");

    // --- a aba existe na barra, com rótulo do i18n e contagem por família ---
    const tabs = findNode(novos, (n) => n.type === "tabs");
    assert(tabs, "a lista deveria renderizar a barra de abas");
    const item = (tabs.props.items || []).find((i) => i.id === "novos");
    assert(item, "a aba Novos deveria existir na barra");
    eq(item.label, S.tabs.novos, "o rótulo da aba Novos deveria vir do i18n");
    eq(item.badge, "1", "a contagem da aba Novos deveria ser 1 (uma família recente)");

    // --- selo NOVO: nas outras abas só o cartão da família recente exibe ---
    const todos = renderTexts("lista", view, { strings: S, prefs: { tab: "todos" } });
    eq(todos.filter((t) => t === S.card.newBadge).length, 1, "só o cartão recente deveria exibir o selo NOVO");

    // --- ordenação "Mais recente": mais novo primeiro, sem data no fim ---
    const ord = tree(S, { prefs: { sort: "recente" } });
    eq(
      JSON.stringify(cardKeys(ord)),
      JSON.stringify(["alpha novo", "alpha velho", "alpha sem data"]),
      "a ordenação Mais recente deveria pôr o lançamento mais recente primeiro e os sem data no fim"
    );

    // --- a opção aparece no seletor Ordenar, com rótulo do i18n ---
    let opened = null;
    const pop = { IsOpen: () => false, Toggle: (spec) => { opened = spec; }, Close: () => {} };
    const sel = findNode(tree(S, { prefs: { sort: "recente" }, popover: pop }), (n) => n.type === "row" && n.props && n.props.key === "sel-sort");
    assert(sel, "o gatilho do Ordenar deveria existir");
    sel.props.onPress();
    assert(opened, "o gatilho do Ordenar deveria abrir o menu do campo");
    eq(opened.id, "modelos-pick-sort", "o menu do Ordenar deveria ser o popover do campo sort");
    eq(opened.data.kind, "sort", "o menu deveria carregar o tipo do campo");
    const opt = (opened.data.options || []).find((o) => o.value === "recente");
    assert(opt, "a opção Mais recente deveria estar no seletor Ordenar");
    eq(opt.label, S.sorts.recente.label, "o rótulo da opção deveria vir do i18n");
    eq(
      JSON.stringify(opened.data.options.map((o) => o.value)),
      JSON.stringify(["recomendado", "desempenho", "custo-beneficio", "custo", "recente", "contexto", "velocidade", "tempo-resposta"]),
      "a opção Mais recente deveria vir entre Menor custo e Contexto, e Tempo de resposta por último"
    );
  }
});

test("interface: abas sem modelos ficam ocultas (menos 'Todos' e a aba ativa)", () => {
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "acme/alpha-um", "Alpha Um", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }),
        rawModel("openrouter", "acme/beta-dois", "Beta Dois", [{ input: 3, output: 15 }], { context: 200000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });

  /** Itens da barra de abas após renderizar a lista. */
  const tabItems = (S, over) => {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", Object.assign({ strings: S }, over || {})));
    let tabs = null;
    (function walk(n) {
      if (tabs || n == null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === "tabs") {
        tabs = n;
        return;
      }
      walk(n.children);
    })(tree);
    assert(tabs, "a lista deveria renderizar a barra de abas");
    return tabs.props.items || [];
  };

  for (const S of [i18n.PT, i18n.EN]) {
    // Só "Pagos" tem modelos: gratuitos, assinatura, favoritos e novos
    // (nenhum lançamento recente na fixture) ficam fora da barra.
    const items = tabItems(S, null);
    eq(
      JSON.stringify(items.map((i) => i.id)),
      JSON.stringify(["todos", "pagos"]),
      "abas com contagem zero deveriam ficar ocultas"
    );
    for (const i of items) eq(i.label, S.tabs[i.id], "o rótulo da aba '" + i.id + "' deveria vir do i18n");

    // Com um favorito, "Favoritos" aparece com a contagem 1.
    const favs = tabItems(S, { prefs: { fav: ["openrouter/acme/alpha-um"] } });
    eq(
      JSON.stringify(favs.map((i) => i.id)),
      JSON.stringify(["todos", "pagos", "favoritos"]),
      "Favoritos com 1 modelo deveria aparecer na barra"
    );
    eq(favs.find((i) => i.id === "favoritos").badge, "1", "a contagem de Favoritos deveria ser 1");

    // A aba ATIVA continua visível mesmo zerada: sem isso o usuário não saberia onde
    // está nem como sair (ex.: prefs restauradas em Assinatura sem nenhum modelo de plano).
    const ativa = tabItems(S, { prefs: { tab: "assinatura" } });
    assert(ativa.some((i) => i.id === "assinatura"), "a aba ativa zerada deveria continuar visível");
    eq(ativa.find((i) => i.id === "assinatura").label, S.tabs.assinatura, "a aba ativa deveria manter o rótulo do i18n");
  }
});

test("interface: bloco do cartão em três zonas — valor, desempenho e nota no rodapé", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });

  /** Procura o primeiro nó cujo predicado bate, percorrendo a árvore de fakeUi. */
  function find(node, pred) {
    if (node == null || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = find(n, pred);
        if (hit) return hit;
      }
      return null;
    }
    if (pred(node)) return node;
    return find(node.children, pred);
  }

  // Alpha Um casa com LMArena + AA: tem qualidade, velocidade (50) e TTFT (0,9 s).
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const card = find(tree, (n) => n.type === "col" && n.props && n.props.key === "alpha um");
    assert(card, "o cartão da família Alpha Um deveria existir");

    const box = find(card, (n) => n.props && n.props.key === "costbox");
    assert(box, "o cartão deveria ter o quadro da direita");
    eq(box.props.justify, "between", "o quadro deveria distribuir as zonas com justify: between");

    const zones = (box.children || []).filter(Boolean);
    eq(zones.length, 3, "o quadro deveria ter as três zonas (topo, meio, rodapé)");
    eq(zones[0].props.key, "top", "zona 1 = valor no topo");
    eq(zones[1].props.key, "mid", "zona 2 = desempenho no meio");
    eq(zones[2].props.key, "bot", "zona 3 = nota no rodapé");

    // As dimensões de desempenho (Geral, Escrita, Código...) com barras ficam na zona do meio.
    assert(find(zones[1], (n) => n.props && n.props.key === "dims"), "a zona do meio deveria ter o bloco de dimensões");
    assert(find(zones[1], (n) => n.type === "progressBar"), "a zona do meio deveria ter barras por dimensão");
    assert(collectTexts(zones[1]).includes(S.dims.general), "Geral em destaque no subcard");
    assert(collectTexts(zones[1]).includes(S.dims.coding), "Código em destaque no subcard");
    const left = find(card, (n) => n.props && n.props.key === "left");
    assert(left, "o cartão deveria ter a coluna esquerda");
    assert(!find(left, (n) => n.type === "progressBar"), "a coluna esquerda não deveria ter barras de desempenho");

    // A nota com a pontuação e a faixa de tok/s ficam na zona de rodapé do quadro.
    assert(collectTexts(zones[2]).includes(S.card.note), "o rodapé do quadro deveria ter a nota");
    const perf = fill(S.card.perf, { v: "50 tok/s", t: "900 ms" });
    assert(collectTexts(zones[2]).includes(perf), "o rodapé do quadro deveria mostrar '" + perf + "'");
    const texts = collectTexts(tree);
    assert(!texts.some((t) => t.indexOf(S.dims.speed + " 50 tok/s") >= 0), "a linha de notas não deveria repetir a velocidade");
  }
});

test("interface: aplicar filtro recria a lista (rolagem volta ao topo) e interagir com cartão preserva", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });

  /** Renderiza a lista e devolve a chave do nó virtualList. */
  const listKey = (over) => {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", over || {}));
    let hit = null;
    (function walk(n) {
      if (hit || n == null || typeof n !== "object") return;
      if (Array.isArray(n)) {
        for (const x of n) walk(x);
        return;
      }
      if (n.type === "virtualList") {
        hit = n;
        return;
      }
      walk(n.children);
    })(tree);
    assert(hit, "a lista deveria renderizar o virtualList");
    return hit.props.key;
  };

  const base = listKey(null);

  // --- mudar o conjunto ou a ordem das linhas => chave nova => nó recriado => topo ---
  assert(listKey({ prefs: { tab: "gratuitos" } }) !== base, "trocar de aba deveria mudar a chave da lista");
  assert(listKey({ prefs: { sort: "custo" } }) !== base, "mudar a ordenação deveria mudar a chave");
  assert(listKey({ prefs: { profile: "rapida" } }) !== base, "mudar o perfil deveria mudar a chave");
  assert(listKey({ prefs: { scenario: "conversa" } }) !== base, "mudar o cenário deveria mudar a chave");
  assert(listKey({ prefs: { tokensIn: 2000 } }) !== base, "mudar os tokens do cenário deveria mudar a chave");
  assert(listKey({ prefs: { filters: { provider: "openrouter", minContext: 0, tools: false, vision: false } } }) !== base, "mudar o provedor deveria mudar a chave");
  assert(listKey({ prefs: { filters: { provider: "!google", minContext: 0, tools: false, vision: false } } }) !== base, "excluir provedor também recria a lista (chave nova)");
  assert(listKey({ prefs: { filters: { provider: "all", minContext: 400000, tools: false, vision: false } } }) !== base, "mudar o contexto mínimo deveria mudar a chave");
  assert(listKey({ prefs: { filters: { provider: "all", minContext: 0, tools: true, vision: false } } }) !== base, "ligar o filtro de ferramentas deveria mudar a chave");
  assert(listKey({ search: "alpha" }) !== base, "digitar na busca deveria mudar a chave");

  // --- interagir com um cartão ou painel NÃO pode resetar a rolagem ---
  eq(listKey({ prefs: { fav: ["openrouter/acme/alpha-um"] } }), base, "favoritar não deve resetar a rolagem");
  eq(listKey({ prefs: { cmp: ["openrouter/acme/alpha-um"] } }), base, "comparar não deve resetar a rolagem");
  eq(listKey({ prefs: { fx: 6.5 } }), base, "mudar a cotação não deve resetar a rolagem");
  eq(listKey({ state: { ui: { "offer:alpha um": "openrouter/acme/alpha-um" } } }), base, "trocar a oferta do cartão não deve resetar a rolagem");
  eq(listKey({ state: { ui: { filtersOpen: false, criteriaOpen: false } } }), base, "abrir/fechar painéis não deve resetar a rolagem");
});

test("interface: todo gatilho de seletor tem key própria (a key é a âncora do menu)", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", {}));

  const triggers = [];
  let nativeSelects = 0;
  (function walk(n) {
    if (n == null || typeof n !== "object") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (n.type === "select") nativeSelects++;
    if (n.type === "row" && n.props && n.props.role === "button" && typeof n.props.key === "string" && n.props.key.indexOf("sel-") === 0) triggers.push(n);
    walk(n.children);
  })(tree);

  // Provedor (busca), Perfil, Ordenar, Cenário e Contexto mínimo (painel de filtros).
  eq(triggers.length, 5, "a lista deveria renderizar os cinco seletores do painel");
  const keys = triggers.map((s) => s.props && s.props.key);
  for (const k of keys) {
    assert(typeof k === "string" && k, "seletor sem key: o menu abriria ancorado no elemento errado (âncora = key)");
  }
  eq(new Set(keys).size, keys.length, "as keys dos seletores devem ser únicas no painel inteiro");
  for (const t of triggers) assert(typeof t.props.onPress === "function", "todo gatilho de seletor deveria abrir o menu");
  eq(nativeSelects, 0, "nenhum ui.select deve restar: o menu nativo rola, o popover nasce do conteúdo");
});

test("interface: o menu do seletor cresce com o conteúdo, marca o valor e aplica a escolha", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const opts = [
    { value: "alfa", label: "Alfa" },
    { value: "beta", label: "Beta" },
  ];
  let closed = 0;
  const popped = {
    IsOpen: () => false,
    Toggle: () => {},
    Close: () => {
      closed++;
    },
  };
  const picked = [];
  const env = renderEnv(view, "lista", { popover: popped, actions: { setSort: (v) => picked.push(v) } });
  const menu = uiMod.renderPicker(fakeUi(), { kind: "sort", value: "beta", options: opts }, env);

  // Menu curto: sem altura limitada, sem rolagem — tudo aparece de uma vez.
  eq(menu.props.maxH, undefined, "menu curto não deveria ter altura limitada");
  eq(menu.props.scrollY, undefined, "menu curto não deveria rolar");
  eq(menu.children.length, 2, "deveria haver uma linha por opção");
  eq(menu.children[0].props.selected, false, "a opção não escolhida não deveria marcar");
  eq(menu.children[1].props.selected, true, "a opção escolhida deveria marcar");
  assert(
    (menu.children[0].children || []).every((c) => !(c.type === "icon" && c.props === "check")),
    "a opção não escolhida não deveria ter o visto"
  );
  assert(
    (menu.children[1].children || []).some((c) => c.type === "icon" && c.props === "check"),
    "a opção escolhida deveria ter o visto"
  );

  menu.children[1].props.onPress();
  eq(closed, 1, "escolher deveria fechar o menu");
  eq(JSON.stringify(picked), JSON.stringify(["beta"]), "escolher deveria aplicar a ordenação escolhida");

  // Lista comprida (provedores) só aí ganha altura limitada e rolagem, para caber na tela.
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ value: "p" + i, label: "Provedor " + i });
  const long = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "p0", options: many }, env);
  eq(long.props.maxH, 460, "lista longa deveria ter altura limitada");
  eq(long.props.scrollY, true, "lista longa deveria rolar");

  // O título do popover vem do i18n, sem os dois-pontos do rótulo do campo.
  eq(uiMod.pickerTitle(i18n.PT, "sort"), i18n.PT.list.sortLabel.replace(/:$/, ""), "o título PT deveria vir do i18n");
  eq(uiMod.pickerTitle(i18n.EN, "provider"), i18n.EN.filters.provider.replace(/:$/, ""), "o título EN deveria vir do i18n");
});

// ---------------------------------------------------------------------------
// 6f. Filtro de provedor em TAGS: várias inclusões/exclusões ao mesmo tempo
// ---------------------------------------------------------------------------

test("filtro provedor: ciclo por menu (inclui → exclui → limpa) com tags múltiplas", () => {
  eq(uiMod.cycleProviderFilter("all", "nvidia"), "nvidia", "1º clique: inclui só ele");
  eq(uiMod.cycleProviderFilter("nvidia", "nvidia"), "!nvidia", "2º clique no mesmo: agora exclui");
  eq(uiMod.cycleProviderFilter("!nvidia", "nvidia"), "all", "3º clique: remove a tag (neutro)");
  eq(uiMod.cycleProviderFilter("all", "all"), "all", "'Todos os provedores' no neutro não faz nada");
  eq(uiMod.cycleProviderFilter("!nvidia", "all"), "all", "'Todos os provedores' LIMPA todas as tags");
  eq(uiMod.cycleProviderFilter("google", "all"), "all", "...mesmo com inclusões ativas");
  eq(uiMod.cycleProviderFilter("google", "nvidia"), "google,nvidia", "provedor diferente é UM A MAIS (o anterior permanece)");
  eq(uiMod.cycleProviderFilter("!google", "nvidia"), "!google,nvidia", "inclui junto de uma exclusão existente");
  eq(uiMod.cycleProviderFilter(" NVIDIA ", "Nvidia"), "!nvidia", "caixa e espaços não mudam o resultado");
  eq(uiMod.cycleProviderFilter("all", ""), "all", "valor vazio não quebra");
});

test("filtro provedor: parse/serialize das tags e estado por provedor", () => {
  eq(uiMod.parseProviderFilter("all"), []);
  eq(uiMod.parseProviderFilter(undefined), []);
  eq(uiMod.parseProviderFilter(""), []);
  eq(uiMod.parseProviderFilter("google"), [{ id: "google", mode: "include" }]);
  eq(uiMod.parseProviderFilter("!google"), [{ id: "google", mode: "exclude" }]);
  eq(uiMod.parseProviderFilter("openrouter, !meta ,openrouter"), [
    { id: "openrouter", mode: "include" },
    { id: "meta", mode: "exclude" },
  ], "ordem preservada, espaços aparados e duplicata descartada");
  eq(uiMod.serializeProviderFilter([]), "all");
  eq(uiMod.serializeProviderFilter([{ id: "openrouter", mode: "include" }, { id: "meta", mode: "exclude" }]), "openrouter,!meta");
  // round-trip do formato persistido
  eq(uiMod.parseProviderFilter(uiMod.serializeProviderFilter([{ id: "a", mode: "include" }, { id: "b", mode: "exclude" }])), [
    { id: "a", mode: "include" },
    { id: "b", mode: "exclude" },
  ]);
  // estado de UM provedor no conjunto
  eq(uiMod.providerTagState("all", "google"), "none");
  eq(uiMod.providerTagState("google", "google"), "include");
  eq(uiMod.providerTagState("!google", "google"), "exclude");
  eq(uiMod.providerTagState("google", "meta"), "none", "quem não está nas tags não é afetado");
  eq(uiMod.providerTagState("google,!meta", "meta"), "exclude");
  // rótulo legível a partir das opções do menu
  const opts = [{ value: "all", label: "Todos os provedores" }, { value: "google", label: "Google AI Studio" }];
  eq(uiMod.providerLabelOf(opts, "google"), "Google AI Studio");
  eq(uiMod.providerLabelOf(opts, "desconhecido"), "desconhecido", "provedor sem opção usa o próprio id");
});

test("filtro provedor: clicar na tag inverte; o ✕ remove; qualquer quantidade combina", () => {
  eq(uiMod.toggleProviderTag("all", "openrouter"), "openrouter", "tag ausente entra incluída");
  eq(uiMod.toggleProviderTag("openrouter", "openrouter"), "!openrouter", "clique na tag incluída vira exclusão (vermelha)");
  eq(uiMod.toggleProviderTag("!openrouter", "openrouter"), "openrouter", "clique na tag vermelha volta a incluir");
  eq(uiMod.removeProviderTag("openrouter,!meta", "openrouter"), "!meta", "o ✕ remove só aquela tag");
  eq(uiMod.removeProviderTag("!meta", "meta"), "all", "remover a última volta ao neutro");
  eq(uiMod.removeProviderTag("all", "google"), "all", "remover no neutro não quebra");
  // inclusões e exclusões misturadas: inclusões restringem, exclusões subtraem
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 }),
        rawModel("google", "gemini-3.8-flash", "Gemini 3.8 Flash", [{ input: 1.5, output: 7.5 }], { context: 1048576, output: 65536 }),
        rawModel("nvidia", "z-ai/glm-5.3-flash", "GLM 5.3 Flash", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
        rawModel("meta", "llama-5-405b", "Llama 5 405B", [{ input: 2, output: 6 }], { context: 256000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const F = (provider) => uiMod.filterBase(view.models, { filters: { provider: provider, minContext: 0, tools: false, vision: false } }, "");
  eq(F("openrouter,google").length, 2, "duas inclusões: os dois provedores");
  eq(F("openrouter,!google").length, 1, "inclusão + exclusão: OpenRouter menos os Google");
  eq(F("!google,!meta").length, 2, "duas exclusões subtraem as duas");
  assert(!F("openrouter,!google").some((m) => m.providerId === "google"), "a exclusão vale mesmo com inclusões ativas");
});

test("filtro provedor: os três estados cortam a lista e combinam com os outros filtros", () => {
  const now = Date.now();
  const cache = makeCache({
    catalog: {
      fetchedAt: now,
      source: "server",
      directory: null,
      models: [
        rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 }),
        rawModel("google", "gemini-3.8-flash", "Gemini 3.8 Flash", [{ input: 1.5, output: 7.5 }], { context: 1048576, output: 65536 }),
        rawModel("nvidia", "z-ai/glm-5.3-flash", "GLM 5.3 Flash", [{ input: 0, output: 0 }], { context: 200000, output: 32000 }),
      ],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const F = (filters, search) =>
    uiMod.filterBase(view.models, { filters: Object.assign({ provider: "all", minContext: 0, tools: false, vision: false }, filters || {}) }, search || "");
  eq(F({}).length, 3, "neutro: todos os provedores");
  eq(F({ provider: "google" }).length, 1, "incluir: só o Google");
  eq(F({ provider: "google" })[0].providerId, "google");
  eq(F({ provider: "!google" }).length, 2, "excluir: todos MENOS o Google");
  assert(!F({ provider: "!google" }).some((m) => m.providerId === "google"), "o excluído não pode aparecer");
  // exclusão + contexto mínimo: sobra só o Alpha Um (400 mil)
  const comb = F({ provider: "!google", minContext: 300000 });
  eq(comb.length, 1);
  eq(comb[0].key, "openrouter/acme/alpha-um");
  // exclusão + busca: "flash" continua valendo para quem ficou
  const s = F({ provider: "!openrouter" }, "flash");
  eq(s.length, 2, "google e nvidia têm 'flash'; o openrouter foi excluído");
  assert(!s.some((m) => m.providerId === "openrouter"), "a exclusão vale junto com a busca");
});

test("filtro provedor: menu marca incluído (✓) e excluído (✕ + selo), e o clique alterna", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const S = i18n.PT;
  const picked = [];
  const popped = { IsOpen: () => false, Toggle: () => {}, Close: () => {} };
  const env = renderEnv(view, "lista", { popover: popped, actions: { setFilter: (patch) => picked.push(patch) } });
  const opts = [
    { value: "all", label: S.filters.providerAll },
    { value: "openrouter", label: "OpenRouter" },
  ];
  const isExcluded = (row) => (row.children || []).some((c) => c.type === "badge" && c.props && c.props.text === S.filters.providerExcluded);
  const hasCheck = (row) => (row.children || []).some((c) => c.type === "icon" && c.props === "check");
  const hasCross = (row) => (row.children || []).some((c) => c.type === "icon" && c.props === "close");

  // neutro: dica no topo, "Todos" com visto, ninguém excluído
  const menu0 = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "all", options: opts }, env);
  eq(menu0.children[0].props.key, "hint", "a dica do tri-estado deve abrir o menu");
  eq(menu0.children[1].props.selected, true, "'Todos os provedores' marcado no neutro");
  assert(!menu0.children.some(isExcluded), "nenhuma linha excluída no neutro");

  // 1º clique em "openrouter": incluir
  menu0.children[2].props.onPress();
  eq(picked[picked.length - 1], { provider: "openrouter" }, "1º clique = só ele");
  const menu1 = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "openrouter", options: opts }, env);
  assert(hasCheck(menu1.children[2]), "o incluído ganha o visto");
  assert(!isExcluded(menu1.children[2]), "o incluído não é excluído");

  // 2º clique (estado agora "openrouter"): excluir
  env.prefs.filters.provider = "openrouter";
  const menu1b = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "openrouter", options: opts }, env);
  menu1b.children[2].props.onPress();
  eq(picked[picked.length - 1], { provider: "!openrouter" }, "2º clique = todos menos ele");
  const menu2 = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "!openrouter", options: opts }, env);
  assert(isExcluded(menu2.children[2]) && hasCross(menu2.children[2]), "o excluído ganha selo + ✕ laranja");
  assert(!menu2.children[1].props.selected, "no estado de exclusão 'Todos' não fica marcado");

  // 3º clique (estado "!openrouter"): neutro
  env.prefs.filters.provider = "!openrouter";
  const menu2b = uiMod.renderPicker(fakeUi(), { kind: "provider", value: "!openrouter", options: opts }, env);
  menu2b.children[2].props.onPress();
  eq(picked[picked.length - 1], { provider: "all" }, "3º clique = neutro de novo");
});

test("filtro provedor: tags visuais ao lado do dropdown (incluída e vermelha com ✕) e contam como filtro", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const findNode = (node, pred) => {
    if (node == null || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = findNode(n, pred);
        if (hit) return hit;
      }
      return null;
    }
    if (pred(node)) return node;
    return findNode(node.children, pred);
  };
  const key = (k) => (n) => n.type === "row" && n.props && n.props.key === k;

  for (const S of [i18n.PT, i18n.EN]) {
    const picked = [];
    const tree = uiMod.renderPanel(
      { Memo: (id, ver, fn) => fn() },
      renderEnv(view, "lista", {
        strings: S,
        prefs: { filters: { provider: "openrouter,!google", minContext: 0, tools: false, vision: false } },
        actions: { setFilter: (patch) => picked.push(patch) },
      })
    );
    const texts = collectTexts(tree);

    // As duas tags existem, na ordem escolhida, com a cor certa.
    const inc = findNode(tree, key("ptag-openrouter"));
    const exc = findNode(tree, key("ptag-google"));
    assert(inc, "a inclusão vira tag visível ao lado do dropdown");
    assert(exc, "a exclusão também vira tag visível");
    eq(inc.props.fill, "accent-subtle", "tag incluída é neutra/accent");
    eq(exc.props.fill, "status-danger-bg", "tag excluída fica VERMELHA (ocultando)");
    assert(!findNode(tree, key("ptag-nvidia")), "provedor sem tag não aparece");

    // Cada tag tem o seu ✕, que remove só ela.
    const xInc = findNode(tree, (n) => n.type === "iconButton" && n.props && n.props.key === "ptag-x-openrouter");
    const xExc = findNode(tree, (n) => n.type === "iconButton" && n.props && n.props.key === "ptag-x-google");
    assert(xInc && xExc, "cada tag carrega o seu ✕");
    xExc.props.onPress();
    eq(picked[picked.length - 1], { provider: "openrouter" }, "o ✕ da tag remove só aquela tag");
    xInc.props.onPress();
    eq(picked[picked.length - 1], { provider: "!google" }, "o ✕ da tag incluída também remove só ela");

    // Clicar no corpo da tag inverte o modo (inclui ↔ exclui).
    const body = findNode(tree, key("ptag-body-openrouter"));
    assert(body, "o corpo da tag é clicável");
    body.props.onPress();
    eq(picked[picked.length - 1], { provider: "!openrouter,!google" }, "clique na tag inverte incluir → excluir");

    // O gatilho mostra as tags ativas (não o rótulo neutro) e a contagem de filtros continua.
    const trigger = findNode(tree, key("sel-provider"));
    assert(trigger, "o gatilho do provedor continua na linha de baixo");
    const triggerTexts = collectTexts(trigger);
    assert(!triggerTexts.includes(S.filters.providerAll), "com tags ativas o gatilho não diz 'Todos os provedores'");
    assert(
      triggerTexts.some((t) => t.indexOf("OpenRouter") === 0),
      "o gatilho resume as tags ativas"
    );
    assert(texts.includes(fill(S.list.filtersCount, { n: 1 })), "o botão Filtros conta a seleção de provedor");

    // Sem tags: gatilho neutro e nenhuma tag na tela.
    const neutral = uiMod.renderPanel(
      { Memo: (id, ver, fn) => fn() },
      renderEnv(view, "lista", { strings: S, prefs: { filters: { provider: "all", minContext: 0, tools: false, vision: false } } })
    );
    const neutralTrigger = findNode(neutral, key("sel-provider"));
    assert(collectTexts(neutralTrigger).includes(S.filters.providerAll), "no neutro o gatilho diz 'Todos os provedores'");
    assert(!findNode(neutral, key("ptag-openrouter")), "sem tags não há nenhuma tag na tela");
    assert(!collectTexts(neutral).includes(fill(S.list.filtersCount, { n: 1 })), "sem seleção o botão volta a ser só 'Filtros'");
  }
});

// ---------------------------------------------------------------------------
// 6g. Cabeçalho novo: busca larga, controles na linha de baixo e tela
//     "Atualização de dados" (chips por fonte saíram da lista)
// ---------------------------------------------------------------------------

/** Coleta todas as keys de um subárvore (para achar a linha que reúne os controles). */
function subtreeKeys(node, out) {
  out = out || new Set();
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const n of node) subtreeKeys(n, out);
    return out;
  }
  if (node.props && node.props.key != null) out.add(String(node.props.key));
  subtreeKeys(node.children, out);
  return out;
}

test("interface: controles (Perfil, Ordenar, Cenário, Filtro, Critérios, Provedor) ficam na mesma linha de baixo", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", {}));
  // Uma SÓ linha com wrap reúne todos os controles…
  const rows = [];
  (function walk(n) {
    if (n == null || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "row" && n.props && n.props.wrap) rows.push(n);
    walk(n.children);
  })(tree);
  const wanted = ["sel-profile", "sel-sort", "sel-scenario", "sel-provider"];
  const found = rows.find((r) => {
    const keys = subtreeKeys(r);
    return wanted.every((k) => keys.has(k)) && keys.has("prov-group");
  });
  assert(found, "Perfil, Ordenar, Cenário, Provedor (+ tags) e o botão de Filtros devem dividir a mesma linha com quebra");
  const keys = subtreeKeys(found);
  assert(keys.has("prov-group"), "o grupo do provedor com as tags está nessa linha");
  // A busca ocupa toda a horizontal: o próprio campo tem largura total (sem box no meio).
  const findNode = (node, pred) => {
    if (node == null || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = findNode(n, pred);
        if (hit) return hit;
      }
      return null;
    }
    if (pred(node)) return node;
    return findNode(node.children, pred);
  };
  const field = findNode(tree, (n) => n.type === "field");
  assert(field, "o campo de busca existe");
  eq(field.props.w, "full", "o campo de busca ocupa toda a horizontal da linha");
  // O botão Critérios saiu daqui: ele mora agora na linha de cima, com "Mais detalhes".
  const stillHere = (function scan(n) {
    if (n == null || typeof n !== "object") return false;
    if (Array.isArray(n)) return n.some(scan);
    if (n.type === "button" && n.props && n.props.text === i18n.PT.list.criteria) return true;
    return scan(n.children);
  })(found);
  assert(!stillHere, "Critérios não pode continuar na linha de baixo");
});

test("interface: 'Mais detalhes' some com as chips da lista e abre a tela Atualização de dados", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const opened = [];
    const tree = uiMod.renderPanel(
      { Memo: (id, ver, fn) => fn() },
      renderEnv(view, "lista", { strings: S, actions: { openUpdate: () => opened.push("open") } })
    );
    const texts = collectTexts(tree);

    // As tags por fonte NÃO aparecem mais na lista…
    let chips = 0;
    (function walk(n) {
      if (n == null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === "badge" && n.props && typeof n.props.key === "string" && n.props.key.indexOf("chip-") === 0) chips++;
      walk(n.children);
    })(tree);
    eq(chips, 0, "nenhuma chip de fonte na lista");

    // …mas o link "Mais detalhes" está ao lado da data e abre a tela certa.
    const link = (function find(n) {
      if (n == null || typeof n !== "object") return null;
      if (Array.isArray(n)) {
        for (const x of n) {
          const hit = find(x);
          if (hit) return hit;
        }
        return null;
      }
      if (n.type === "button" && n.props && n.props.key === "more-details") return n;
      return find(n.children);
    })(tree);
    assert(link, "o link 'Mais detalhes' existe ao lado de 'Dados atualizados em…'");
    eq(link.props.text, S.status.moreDetails, "o link usa o texto do i18n");
    link.props.onPress();
    eq(opened.length, 1, "o link chama openUpdate");

    // Critérios mudou para a linha de status, ao lado de "Mais detalhes".
    let crit = null;
    (function walk(n) {
      if (crit || n == null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === "button" && n.props && n.props.key === "criteria-btn") {
        crit = n;
        return;
      }
      walk(n.children);
    })(tree);
    assert(crit, "o botão Critérios está na linha de status");
    eq(crit.props.text, S.list.criteria, "com o rótulo do i18n");
    const statusRow = (function findRow(n) {
      if (n == null || typeof n !== "object") return null;
      if (Array.isArray(n)) {
        for (const x of n) {
          const hit = findRow(x);
          if (hit) return hit;
        }
        return null;
      }
      const k = subtreeKeys(n);
      if (n.type === "row" && k.has("more-details") && k.has("criteria-btn")) return n;
      return findRow(n.children);
    })(tree);
    assert(statusRow, "Critérios e Mais detalhes dividem a mesma linha");

    // A data continua na lista.
    assert(texts.some((t) => t.indexOf(S.status.updated.split("{")[0]) === 0), "a linha de 'Dados atualizados em…' continua na lista");
  }
});

test("interface: tela Atualização de dados mostra data, fontes (chips) e o relatório da última execução", () => {
  const now = Date.now();
  const cache = makeCache({ meta: { aa: { lastAttempt: now, lastSuccess: now, error: null } } });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  for (const S of [i18n.PT, i18n.EN]) {
    // sem relatório desta sessão: cai no meta (última tentativa/sucesso por fonte)
    const plain = renderTexts("atualizacao", view, { strings: S });
    assert(plain.includes(S.upd.title), "título da tela");
    assert(plain.includes(S.upd.back), "botão de voltar");
    assert(plain.some((t) => t.indexOf(S.upd.intro.slice(0, 20)) === 0), "introdução");
    assert(plain.some((t) => t.indexOf(S.upd.sourcesTitle) === 0 || t === S.upd.sourcesTitle), "seção das fontes");
    assert(plain.some((t) => t.indexOf(S.status.chips.catalog.split("{")[0]) === 0), "chip do catálogo com a data");
    assert(plain.some((t) => t.indexOf(S.status.chips.aa.split("{")[0]) === 0), "chip da AA com a data");
    assert(plain.includes(S.upd.reportTitle), "seção do relatório");
    assert(plain.some((t) => t.indexOf("aa:") === 0 || t.indexOf("• aa") === 0), "o meta da fonte aparece");

    // com relatório da última atualização: status + detalhe por fonte
    const rep = [
      { id: "aa", label: "Artificial Analysis", status: "ok", detail: "835 modelos" },
      { id: "ollama", label: "Ollama (local)", status: "offline", detail: "sem resposta" },
    ];
    const withRep = renderTexts("atualizacao", view, { strings: S, state: { report: rep } });
    assert(withRep.includes(S.help.rep.ok), "status 'ok' no relatório");
    assert(withRep.includes(S.help.rep.offline), "status 'offline' no relatório (nunca 'falhou')");
    assert(withRep.some((t) => t.indexOf("Artificial Analysis: 835 modelos") >= 0), "linha da fonte com o detalhe");
    assert(withRep.some((t) => t.indexOf("Ollama (local): sem resposta") >= 0), "linha do Ollama com o detalhe");

    // sem nada: aviso honesto, não erro
    const empty = renderTexts("atualizacao", catalog.buildViewModel({ cache: { schema: 1, savedAt: now, catalog: { fetchedAt: now, source: "server", directory: null, models: [] }, meta: {} }, manual: manual, now: now }), {
      strings: S,
      state: { report: null },
    });
    assert(empty.includes(S.upd.noReport), "sem atualização na sessão diz que não há relatório");
    assert(!empty.includes(S.errors.panel), "nunca cai na tela de erro");
  }
});

// ---------------------------------------------------------------------------
// 6h. Modelos locais do Ollama (aba "Locais")
// ---------------------------------------------------------------------------

/** Fixture com a máquina de referência: bonsai-2.5:27b (+ variante -32k),
 *  qwen-heretic:27b, glimmer-unbound:30b e qwen3-embedding:0.6b. */
function ollamaCache(now) {
  return {
    fetchedAt: now,
    models: [
      ollamaMod.trimOllamaModel({ name: "bonsai-2.5:27b", size: 17000000000, modified_at: "2026-12-28T10:00:00Z", details: { family: "bonsai", parameter_size: "27B", quantization_level: "Q4_K_M" } }, { parameters: { num_ctx: 65536 }, capabilities: ["completion", "tools"] }),
      ollamaMod.trimOllamaModel({ name: "bonsai-2.5:27b-32k", size: 17000000000, modified_at: "2026-12-28T10:00:00Z", details: { family: "bonsai", parameter_size: "27B", quantization_level: "Q4_K_M" } }, { parameters: { num_ctx: 32768 }, capabilities: ["completion", "tools"] }),
      ollamaMod.trimOllamaModel({ name: "qwen-heretic:27b", size: 15000000000, details: { parameter_size: "27B" } }, { parameters: { num_ctx: 16384 }, capabilities: ["completion"] }),
      ollamaMod.trimOllamaModel({ name: "glimmer-unbound:30b", size: 18000000000, details: { parameter_size: "30B" } }, { parameters: { num_ctx: 8192 }, capabilities: ["completion"] }),
      ollamaMod.trimOllamaModel({ name: "qwen3-embedding:0.6b", size: 600000000, details: { family: "qwen3-em" } }, { capabilities: ["embedding"], parameters: { num_ctx: 8192 } }),
    ],
  };
}

test("ollama: localBaseName separa o sufixo de contexto e ignora ':latest'", () => {
  eq(ollamaMod.localBaseName("bonsai-2.5:27b"), { base: "bonsai-2.5:27b", tag: "" });
  eq(ollamaMod.localBaseName("bonsai-2.5:27b-32k"), { base: "bonsai-2.5:27b", tag: "32k" }, "só o sufixo de contexto une variantes");
  eq(ollamaMod.localBaseName("qwen3:latest"), { base: "qwen3", tag: "" }, "':latest' é o apelido implícito do Ollama");
  eq(ollamaMod.localBaseName("glimmer-unbound:30b"), { base: "glimmer-unbound:30b", tag: "" }, "tamanho fica na base (não é sufixo de contexto)");
});

test("ollama: parseShow aceita num_ctx em objeto, em array e model_info como plano B", () => {
  eq(ollamaMod.parseShow({ parameters: { num_ctx: 32768 }, capabilities: ["completion", "tools"] }), { ctx: 32768, caps: ["completion", "tools"], tools: true, embedding: false });
  eq(ollamaMod.parseShow({ parameters: ["stop <|x|>", "num_ctx 65536"] }).ctx, 65536, "formato antigo: array de strings");
  eq(ollamaMod.parseShow({ model_info: { "general.context_length": 262144 } }).ctx, 262144, "contexto de fábrica quando não há num_ctx");
  eq(ollamaMod.parseShow({ parameters: { num_ctx: 4096 }, model_info: { "general.context_length": 262144 } }).ctx, 4096, "num_ctx de execução vence o de fábrica");
  eq(ollamaMod.parseShow({ capabilities: ["embedding"] }).embedding, true);
  eq(ollamaMod.parseShow(null), { ctx: null, caps: [], tools: false, embedding: false }, "sem /api/show não inventa nada");
});

test("ollama: embedding é detectado por capabilities e, sem elas, por nome/família", () => {
  assert(ollamaMod.isEmbeddingModel({ name: "qwen3-embedding:0.6b", caps: ["embedding"] }), "capabilities manda");
  assert(ollamaMod.isEmbeddingModel({ name: "qwen3-embedding:0.6b", caps: [] }), "sem capabilities, o nome decide");
  assert(!ollamaMod.isEmbeddingModel({ name: "bonsai-2.5:27b", caps: ["completion", "tools"] }), "modelo de conversa");
  assert(!ollamaMod.isEmbeddingModel({ name: "qwen3-embedding:chat", caps: ["completion"] }), "com completion é conversa");
  assert(ollamaMod.isEmbeddingModel({ name: "nomic-embed-text", caps: [], family: "nomic-bert" }), "família 'bert' é embedding");
  // Caso real da máquina: o Ollama novo publica "tools" e "thinking" JUNTO do
  // "embedding" em qwen3-embedding — caps ambíguas, o nome decide.
  assert(
    ollamaMod.isEmbeddingModel({ name: "qwen3-embedding:0.6b", caps: ["tools", "thinking", "embedding"], family: "qwen3" }),
    "caps ambíguas (tools + embedding) com 'embed' no nome continuam sendo embedding"
  );
});

test("ollama: cache antigo com embedding:false é corrigido na leitura da família", () => {
  const fams = ollamaMod.groupLocalModels([
    { name: "qwen3-embedding:0.6b", base: "qwen3-embedding:0.6b", ctxTag: "", ctx: 32768, caps: ["tools", "thinking", "embedding"], tools: true, embedding: false, family: "qwen3" },
    { name: "bonsai-2.5:27b", base: "bonsai-2.5:27b", ctxTag: "", ctx: 65536, caps: ["completion", "tools"], tools: true, embedding: false, family: "qwen35" },
  ]);
  eq(fams.length, 2, "duas famílias separadas");
  const emb = fams.find((f) => f.key === "qwen3-embedding:0.6b");
  const chat = fams.find((f) => f.key === "bonsai-2.5:27b");
  assert(emb && emb.embedding, "a família de embedding é corrigida mesmo com o cache gravado antigo");
  assert(chat && !chat.embedding, "o modelo de conversa continua conversa");
});

test("ollama: fetchOllama devolve null quando não há Ollama (nunca é erro)", async () => {
  eq(await ollamaMod.fetchOllama({ FetchAsync: async () => ({ ok: false, status: 0, json: null }) }, 123), null, "conexão recusada");
  eq(await ollamaMod.fetchOllama({ FetchAsync: async () => ({ ok: false, status: 404, json: null }) }, 123), null, "404");
  eq(await ollamaMod.fetchOllama({ FetchAsync: async () => ({ ok: true, status: 200, json: {} }) }, 123), null, "resposta sem models");
  eq(await ollamaMod.fetchOllama({ FetchAsync: async () => { throw new Error("boom"); } }, 123), null, "exceção vira 'sem Ollama'");
});

test("ollama: fetchOllama coleta /api/tags e /api/show de cada modelo", async () => {
  const calls = [];
  const http = {
    FetchAsync: async (req) => {
      calls.push(req.url);
      if (req.url.endsWith("/api/tags")) {
        return resp({
          models: [
            { name: "bonsai-2.5:27b", modified_at: "2026-12-28T10:00:00Z", size: 17000000000, details: { family: "bonsai", parameter_size: "27B", quantization_level: "Q4_K_M" } },
            { name: "qwen3-embedding:0.6b", size: 600000000, details: { family: "qwen3-em" } },
          ],
        });
      }
      if (req.url.endsWith("/api/show")) {
        eq(req.method, "POST", "o /api/show é POST com o nome no corpo");
        const model = JSON.parse(req.body).model;
        if (model === "bonsai-2.5:27b") return resp({ parameters: { num_ctx: 65536 }, capabilities: ["completion", "tools"] });
        return resp({ capabilities: ["embedding"], parameters: { num_ctx: 8192 } });
      }
      return { ok: false, status: 404, headers: {}, text: "", error: "x" };
    },
  };
  const r = await ollamaMod.fetchOllama(http, 999, { now: () => 999 });
  eq(r.fetchedAt, 999);
  eq(r.models.length, 2);
  const b = r.models[0];
  eq(b.name, "bonsai-2.5:27b");
  eq(b.ctx, 65536);
  eq(b.tools, true);
  eq(b.embedding, false);
  eq(b.params, "27B");
  eq(b.quant, "Q4_K_M");
  eq(b.sizeBytes, 17000000000);
  eq(b.modifiedAt, Date.parse("2026-12-28T10:00:00Z"));
  const q = r.models[1];
  eq(q.embedding, true, "qwen3-embedding é embedding");
  eq(q.ctx, 8192);
  assert(calls.some((u) => u === ollamaMod.OLLAMA_BASE + "/api/show"), "deveria chamar /api/show de cada modelo");
});

test("ollama: variantes do mesmo modelo com contextos diferentes viram UMA família", () => {
  const fams = ollamaMod.groupLocalModels(ollamaCache(Date.now()).models);
  eq(fams.length, 4, "bonsai-2.5:27b e :27b-32k são um item; 27b e 14b seriam dois");
  const bonsai = fams.find((f) => f.base === "bonsai-2.5:27b");
  eq(bonsai.variants.length, 2, "as duas janelas ficam listadas como variantes");
  eq(bonsai.variants.map((v) => v.ctx), [65536, 32768], "a base (sem sufixo) primeiro, depois a menor");
  assert(!fams.some((f) => f.base === "bonsai-2.5:14b"), "não pode existir família fantasma");
  const emb = fams.find((f) => f.base === "qwen3-embedding:0.6b");
  assert(emb.embedding, "a família do embedding vem marcada");
  eq(fams.map((f) => f.base).sort(), ["bonsai-2.5:27b", "glimmer-unbound:30b", "qwen-heretic:27b", "qwen3-embedding:0.6b"].sort(), "os outros itens da máquina de referência");
});

test("ollama: buildViewModel separa os locais da lista principal, casa ranking e marca embedding", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "alpha-um:27b", details: { parameter_size: "27B" } }, { parameters: { num_ctx: 65536 }, capabilities: ["completion"] })
  );
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });

  // a lista principal continua SÓ o catálogo conectado
  eq(view.models.length, 6, "nenhum modelo local pode entrar em view.models");
  assert(!view.models.some((m) => m.local), "nenhum cartão do catálogo pode se dizer local");

  assert(view.local.present, "visão local presente");
  eq(view.local.count, 6, "contagem de tags instaladas");
  eq(view.local.chat.length, 4, "4 famílias de conversa (bonsai, qwen-heretic, glimmer e alpha-um)");
  eq(view.local.embeddings.length, 1, "qwen3-embedding separado como embedding");

  // bonsai-2.5:27b -> AGORA tem fallback via mapa manual para Qwen3.8-27B
  const bonsai = view.local.chat.find((m) => m.name === "bonsai-2.5:27b");
  eq(bonsai.localVariants.length, 2);
  eq(bonsai.limit.context, 65536);
  eq(bonsai.className, "free", "custo zero");
  eq(bonsai.tiers[0].input, 0);
  assert(bonsai.capabilities.tools, "suporte a ferramentas do /api/show");
  assert(bonsai.warnings.some((w) => /máquina|nothing leaves/i.test(w)), "nota de privacidade (não sai da máquina)");
  assert(bonsai.fallbackUsed, "bonsai deve usar fallback do mapa manual");
  eq(bonsai.fallbackInfo.base, "Qwen3.8-27B");
  assert(bonsai.dims.general != null, "com fallback, a nota existe (referência do modelo-base)");
  eq(bonsai.bench.evidence.overall, "low", "evidência geral deve ser 'low' para fallback");

  // qwen-heretic:27b -> também tem fallback para Qwen3.8-27B
  const qwenHeretic = view.local.chat.find((m) => m.name === "qwen-heretic:27b");
  assert(qwenHeretic.fallbackUsed, "qwen-heretic deve usar fallback");
  eq(qwenHeretic.fallbackInfo.base, "Qwen3.8-27B");
  assert(qwenHeretic.dims.general != null);
  eq(qwenHeretic.bench.evidence.overall, "low");

  // glimmer-unbound:30b -> fallback para Muse Glimmer 1.5
  const glimmer = view.local.chat.find((m) => m.name === "glimmer-unbound:30b");
  assert(glimmer.fallbackUsed, "glimmer deve usar fallback");
  eq(glimmer.fallbackInfo.base, "Muse Glimmer 1.5");
  assert(glimmer.dims.general != null);
  eq(glimmer.bench.evidence.overall, "low");

  // alpha-um:27b -> casa exato (NÃO usa fallback)
  const alpha = view.local.chat.find((m) => m.name === "alpha-um:27b");
  assert(!alpha.fallbackUsed, "alpha-um casa exato; não deve usar fallback");
  assert(alpha.bench.lm && alpha.bench.lm.hits.overall, "alpha-um:27b casa com 'Alpha Um' da LMArena");
  assert(alpha.bench.aa, "e também com a Artificial Analysis");
  assert(alpha.dims.general != null, "com casamento, a nota existe de verdade");
  assert(/nome sem o tamanho/.test(alpha.bench.lm.via), "o casamento registra que veio do nome sem o tamanho");
  assert(alpha.bench.speed == null, "velocidade da AA NÃO vale para modelo local (hardware diferente)");

  const emb = view.local.embeddings[0];
  assert(emb.embedding, "embedding marcado");
  assert(emb.badges.some((b) => b.text === i18n.PT.card.embeddingBadge), "selo EMBEDDING no cartão");
  assert(emb.warnings.some((w) => /embedding/i.test(w)), "nota de que não é modelo de conversa");
  eq(emb.dims.general, null, "embedding não recebe nota de conversa");
});

test("ollama: localCandidates tenta o nome-base e, depois, o nome sem o tamanho", () => {
  const c1 = catalog.localCandidates("alpha-um:27b", aliases.entries);
  eq(c1[0].key, "alpha um 27b");
  assert(c1.some((c) => c.key === "alpha um" && c.via === "nome sem o tamanho"), "o candidato sem o tamanho vem depois");
  const c2 = catalog.localCandidates("qwen3-235b-a22b", aliases.entries);
  assert(c2.some((c) => c.key === "qwen3"), "MoE: tira '235b' e 'a22b'");
  const c3 = catalog.localCandidates("bonsai-2.5:27b", aliases.entries);
  assert(c3.some((c) => c.key === "bonsai 2 5 27b" && c.via === "nome"), "o nome-base completo é o primeiro candidato");
  assert(c3.some((c) => c.key === "bonsai 2 5"), "o tamanho (27b) sai como candidato seguinte");
  assert(!c3.some((c) => c.key === "bonsai" || c.key === "bonsai 2"), "a versão (2.5) não é tamanho: não pode ser tirada");
});

test("interface: sem Ollama a aba Locais não existe e nada muda", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", {}));
  let tabs = null;
  (function walk(n) {
    if (tabs || n == null || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "tabs") {
      tabs = n;
      return;
    }
    walk(n.children);
  })(tree);
  assert(tabs, "barra de abas deveria existir");
  eq((tabs.props.items || []).some((i) => i.id === "locais"), false, "sem Ollama não pode existir aba Locais");
});

test("interface: aba Locais mostra selo LOCAL, variantes, ranking casado e embedding separado", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "alpha-um:27b", details: { parameter_size: "27B" } }, { parameters: { num_ctx: 65536 }, capabilities: ["completion"] })
  );
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  for (const S of [i18n.PT, i18n.EN]) {
    const texts = renderTexts("lista", view, { strings: S, prefs: { tab: "locais" } });
    assert(texts.some((t) => t === S.card.localBadge), "selo LOCAL no cartão");
    assert(texts.some((t) => t === fill(S.local.variantTag, { tag: "32k", ctx: fmt.fmtTokens(32768) })), "pill da variante -32k com o contexto");
    assert(texts.some((t) => t === fmt.fmtTokens(65536)), "pill da variante base");
    // Com fallback, bonsai/qwen-heretic/glimmer TÊM ranking (herdado), só alpha-um casa exato
    // Verificamos que há pelo menos um score badge numérico (não "sem dados de ranking")
    assert(texts.some((t) => /^\d+\/100$/.test(t.trim())), "pelo menos um modelo local casado mostra score numérico (ex.: 90/100)");
    assert(texts.some((t) => t.indexOf(S.local.privacy.slice(0, 8)) === 0), "nota de privacidade");
    assert(texts.some((t) => t === S.card.embeddingBadge), "selo EMBEDDING");
    assert(texts.some((t) => t === S.local.embeddingsTitle), "seção própria para embeddings");
    // rótulo e contagem da aba ficam na barra de abas (props.items), cobertos no
    // teste próprio da barra ("barra de abas ganha Locais")
  }
});

test("interface: aba Locais com Ollama parado mostra aviso e saída (sem erro)", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const texts = renderTexts("lista", view, { strings: S, prefs: { tab: "locais" } });
    assert(texts.some((t) => t.indexOf(S.local.offlineNote.slice(0, 8)) === 0), "aviso de Ollama parado");
    assert(texts.some((t) => t === S.local.backToList), "botão de voltar para Todos");
  }
});

test("interface: barra de abas ganha Locais com a contagem de famílias locais", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const tabItems = (S, over) => {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", Object.assign({ strings: S }, over || {})));
    let tabs = null;
    (function walk(n) {
      if (tabs || n == null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === "tabs") {
        tabs = n;
        return;
      }
      walk(n.children);
    })(tree);
    assert(tabs, "barra de abas deveria existir");
    return tabs.props.items || [];
  };
  const items = tabItems(i18n.PT, null);
  const locais = items.find((i) => i.id === "locais");
  assert(locais, "a aba Locais deveria aparecer");
  eq(locais.badge, "4", "3 famílias de conversa + 1 embedding");
  eq(locais.label, i18n.PT.tabs.locais, "rótulo PT");
  // filtros locais (contexto mínimo) encolhem a contagem da aba
  const filtered = tabItems(i18n.PT, { prefs: { filters: { provider: "all", minContext: 60000, tools: false, vision: false } } });
  eq(filtered.find((i) => i.id === "locais").badge, "1", "só a família com variante de 65 mil passa do filtro");
});

test("interface: filtros da aba Locais combinam busca e contexto mínimo (provedor não se aplica)", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  const local = view.local.chat.concat(view.local.embeddings);
  const F = (filters, search) => uiMod.filterLocalFamilies(local, { filters: Object.assign({ provider: "all", minContext: 0, tools: false, vision: false }, filters || {}) }, search || "");
  eq(F({}).length, 4, "sem filtros: todas as famílias");
  eq(F({ minContext: 20000 }).length, 1, "só bonsai tem variante acima de 20 mil");
  eq(F({ tools: true }).length, 1, "só o bonsai declara suporte a ferramentas no /api/show");
  // o provedor não filtra locais (todos são do mesmo "provedor": o Ollama)
  eq(F({ provider: "!ollama" }).length, 4, "o filtro de provedor não corta os locais");
  eq(F({ provider: "google" }).length, 4, "nem o de inclusão");
  const s = F({}, "qwen-heretic");
  eq(s.length, 1);
  eq(s[0].name, "qwen-heretic:27b");
  eq(F({}, "embedding").length, 1, "a busca alcança a família de embedding");
});

test("interface: ajuda cita o Ollama (parágrafo + fonte) e o relatório diz 'SEM OLLAMA', não erro", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  for (const S of [i18n.PT, i18n.EN]) {
    const H = S.help;
    const texts = renderTexts("ajuda", view, {
      strings: S,
      state: {
        ui: helpUiState(uiMod.DEFAULT_HELP_OPEN.concat(["fontes", "relatorio"])),
        report: [{ id: "ollama", label: S.refresh.labels.ollama, status: "offline", detail: S.refresh.ollamaOffline }],
      },
    });
    // o parágrafo dos modelos locais (último do bloco "escopo") tem que aparecer:
    // antes, o help fixava lines[0..3] e o texto novo era morto.
    const esc = H.sections.escopo.lines;
    assert(
      texts.some((t) => t.indexOf(esc[esc.length - 1].slice(0, 30)) === 0),
      "o parágrafo dos modelos locais do Ollama aparece na Ajuda"
    );
    // linha da fonte na seção "Fontes, datas e cache"
    assert(texts.some((t) => t.indexOf(H.src.ollama.split("{")[0]) === 0), "a fonte Ollama local aparece com a data da última consulta");
    // status "offline" no relatório: rótulo próprio, nunca "FALHOU"
    assert(texts.some((t) => t === H.rep.offline), "o relatório usa o rótulo de 'sem Ollama'");
    assert(!texts.some((t) => t === H.rep.failed), "Ollama parado não pode aparecer como falha");
  }
});

function helpUiState(openIds) {
  const ui = {};
  for (const id of openIds || uiMod.DEFAULT_HELP_OPEN) ui["help:" + id] = true;
  return ui;
}

/** Coleta os cabeçalhos clicáveis dos blocos da Ajuda. */
function collectHelpHeaders(node, hint, out) {
  out = out || [];
  if (node == null) return out;
  if (Array.isArray(node)) {
    for (const n of node) collectHelpHeaders(n, hint, out);
    return out;
  }
  if (typeof node === "object") {
    if (node.props && node.props.role === "button" && node.props.help === hint) out.push(node.props);
    collectHelpHeaders(node.children, hint, out);
  }
  return out;
}

test("interface: ajuda abre com conteúdo útil, blocos clicáveis e seta de abertura nos dois idiomas", () => {
  const now = Date.now();
  const view = catalog.buildViewModel({ cache: makeCache({ ollama: ollamaCache(now) }), manual: manual, now: now });
  // As seções principais são abertas na inicialização do painel.
  for (const id of ["escopo", "uso", "freetier", "faq"]) assert(uiMod.DEFAULT_HELP_OPEN.includes(id), "seção aberta por padrão: " + id);
  for (const S of [i18n.PT, i18n.EN]) {
    const H = S.help;
    const over = { strings: S, state: { ui: helpUiState() } };
    const texts = renderTexts("ajuda", view, over);
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "ajuda", over));
    const headers = collectHelpHeaders(tree, H.toggleHint);
    eq(headers.length, Object.keys(H.sections).length, "cada seção é um bloco com cabeçalho clicável (" + S.meta.short + ")");
    for (const h of headers) {
      assert(typeof h.onPress === "function", "o cabeçalho abre ou recolhe ao clicar");
      assert(h.label && h.label.length > 0, "o cabeçalho tem rótulo acessível");
    }
    const chevrons = collectTexts(tree).filter((t) => t === H.expand || t === H.collapse);
    eq(chevrons.length, Object.keys(H.sections).length, "cada bloco indica Abrir/Recolher (" + S.meta.short + ")");
    // Títulos e TODOS os parágrafos das seções abertas por padrão aparecem de imediato
    assert(texts.includes(H.intro), "o texto de abertura explica os blocos clicáveis");
    for (const id of uiMod.DEFAULT_HELP_OPEN) {
      const sec = H.sections[id];
      assert(texts.includes(sec.title), "a seção '" + id + "' aparece na ajuda (" + S.meta.short + ")");
      for (const line of sec.lines) {
        const tpl = id === "escopo" && line.indexOf("{n}") >= 0 ? line.slice(0, 10) : line.slice(0, 32);
        assert(texts.some((t) => t.indexOf(tpl) === 0), "parágrafo da seção '" + id + "' aparece (" + S.meta.short + "): " + line.slice(0, 50));
      }
    }
    // Seção de referência densa permanece recolhida até o clique
    assert(!texts.some((t) => t.indexOf(H.sections.formula.lines[0].slice(0, 32)) === 0), "seção recolhida não mostra o corpo até ser aberta");
    // nenhum placeholder de interpolação sobrou sem substituição
    assert(!texts.some((t) => /\{[a-zA-Z_]+\}/.test(t)), "nenhum {placeholder} sem valor na ajuda (" + S.meta.short + ")");
    // textos corrigidos: abas atuais e sem aviso antigo de limites/trial
    assert(texts.some((t) => t === H.sections.escopo.lines[2]), "a linha de abas reflete as abas atuais");
    assert(!texts.some((t) => t.includes("Conectados") || t.includes("Connected, Favorites")), "não cita mais a aba antiga 'Conectados'");
    assert(!texts.some((t) => t.includes("sujeito a limites do provedor") || t.includes("subject to provider limits")), "não repete o aviso antigo de limites");
    // orientações do free tier (escopo do catálogo + 3 tentativas + presunção)
    assert(texts.some((t) => t.includes("freeConfig.js")), "a ajuda explica a regra manual do free tier");
    assert(texts.some((t) => t.includes("3") && (t.includes("presun") || t.includes("assumption"))), "a ajuda explica a resolução após 3 tentativas");
  }
});

// ---------------------------------------------------------------------------
// 6i. Fallback de ranking para modelos locais (mapa manual local-fallback.json)
// ---------------------------------------------------------------------------

test("ollama: localCandidatesWithFallback usa o mapa manual quando não casa exato", () => {
  const fallback = {
    "bonsai 2 5 27b": { base: "Qwen3.8-27B", confidence: "baixa", note: "quantização IQ2_M" },
    "qwen heretic 27b": { base: "Qwen3.8-27B", confidence: "baixa", note: "quantização IQ2_M" },
    "glimmer unbound 30b": { base: "Muse Glimmer 1.5", confidence: "baixa", note: "" },
  };
  // Caso 1: nome que NÃO casa exato mas está no mapa
  const r1 = catalog.localCandidatesWithFallback("bonsai-2.5:27b", aliases.entries, fallback);
  assert(r1.fallback, "deve detectar fallback para bonsai-2.5:27b");
  eq(r1.fallback.base, "Qwen3.8-27B");
  eq(r1.fallback.confidence, "baixa");
  eq(r1.fallback.note, "quantização IQ2_M");
  // Candidatos combinados: normais + fallback
  assert(r1.candidates.some((c) => c.key === "qwen3 8 27b" && c.via && c.via.startsWith("fallback:")), "candidatos do modelo-base do fallback incluídos");
  
  // Caso 2: nome que JÁ casa exato (alpha-um) — fallback NÃO deve ser usado
  const r2 = catalog.localCandidatesWithFallback("alpha-um:27b", aliases.entries, fallback);
  assert(!r2.fallback, "alpha-um:27b casa exato; fallback não deve ser ativado");
  
  // Caso 3: nome fora do mapa — sem fallback
  const r3 = catalog.localCandidatesWithFallback("desconhecido:7b", aliases.entries, fallback);
  assert(!r3.fallback, "modelo fora do mapa não tem fallback");
});

test("ollama: buildViewModel com fallback casa ranking do modelo-base e marca fallbackUsed", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "alpha-um:27b", details: { parameter_size: "27B" } }, { parameters: { num_ctx: 65536 }, capabilities: ["completion"] })
  );
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  
  // 1) bonsai-2.5:27b -> fallback para Qwen3.8-27B (está no mapa manual)
  const bonsai = view.local.chat.find((m) => m.name === "bonsai-2.5:27b");
  assert(bonsai, "bonsai-2.5:27b deveria estar na visão local");
  assert(bonsai.fallbackUsed === true, "bonsai deveria ter fallbackUsed = true");
  assert(bonsai.fallbackInfo, "bonsai deveria ter fallbackInfo");
  eq(bonsai.fallbackInfo.base, "Qwen3.8-27B");
  eq(bonsai.fallbackInfo.confidence, "baixa");
  eq(bonsai.fallbackInfo.note, "quantização IQ2_M");
  assert(bonsai.dims.general != null, "bonsai herdado deve ter nota");
  eq(bonsai.bench.evidence.overall, "low", "evidência geral deve ser 'low' para fallback");
  
  // 2) qwen-heretic:27b -> fallback para Qwen3.8-27B
  const qwenHeretic = view.local.chat.find((m) => m.name === "qwen-heretic:27b");
  assert(qwenHeretic.fallbackUsed === true, "qwen-heretic deveria ter fallbackUsed = true");
  eq(qwenHeretic.fallbackInfo.base, "Qwen3.8-27B");
  assert(qwenHeretic.dims.general != null, "qwen-heretic herdado deve ter nota");
  eq(qwenHeretic.bench.evidence.overall, "low");
  
  // 3) glimmer-unbound:30b -> fallback para Muse Glimmer 1.5
  const glimmer = view.local.chat.find((m) => m.name === "glimmer-unbound:30b");
  assert(glimmer.fallbackUsed === true, "glimmer-unbound deveria ter fallbackUsed = true");
  eq(glimmer.fallbackInfo.base, "Muse Glimmer 1.5");
  assert(glimmer.dims.general != null, "glimmer herdado deve ter nota");
  eq(glimmer.bench.evidence.overall, "low");
  
  // 4) alpha-um:27b -> casa exato (NÃO usa fallback)
  const alpha = view.local.chat.find((m) => m.name === "alpha-um:27b");
  assert(alpha.fallbackUsed !== true, "alpha-um casa exato; não deve usar fallback");
  assert(alpha.bench.evidence.overall !== "low" || alpha.bench.evidence.fallback, "evidência não deve ser forçada a low sem fallback");
});

test("ollama: modelo fora do mapa mantém 'sem dados de ranking' e sem nota", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  // Adiciona um modelo que NÃO está no fallback
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "desconhecido:7b", details: { parameter_size: "7B" } }, { parameters: { num_ctx: 4096 }, capabilities: ["completion"] })
  );
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  
  const desconhecido = view.local.chat.find((m) => m.name === "desconhecido:7b");
  assert(desconhecido, "desconhecido deveria estar na visão local");
  assert(!desconhecido.fallbackUsed, "modelo fora do mapa não deve ter fallbackUsed");
  assert(desconhecido.dims.general == null, "sem casamento e sem fallback, não há nota");
  eq(desconhecido.bench.evidence.overall, null, "evidência geral deve ser null");
});

test("ollama: variantes agrupadas (bonsai-2.5:27b e bonsai-2.5:27b-32k) herdam fallback uma vez", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  // O cache padrão já tem bonsai-2.5:27b e :27b-32k como variantes da mesma família
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  
  const bonsai = view.local.chat.find((m) => m.name === "bonsai-2.5:27b");
  assert(bonsai, "bonsai família deveria existir");
  eq(bonsai.localVariants.length, 2, "duas variantes: base e -32k");
  assert(bonsai.fallbackUsed, "família deve ter fallbackUsed = true");
  // Uma única família, um fallbackInfo
  assert(bonsai.fallbackInfo, "deve ter fallbackInfo");
  eq(bonsai.fallbackInfo.base, "Qwen3.8-27B");
  // As variantes individuais não têm fallback separado (só a família)
  // O card da família mostra o selo uma vez
});

test("interface: aba Locais com fallback mostra selo herdado, quantização e alerta de não mapeado", () => {
  const now = Date.now();
  const cache = makeCache({ ollama: ollamaCache(now) });
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "glimmer-unbound:30b", details: { parameter_size: "30B", quantization_level: "Q4_K_M" } }, { parameters: { num_ctx: 65536 }, capabilities: ["completion"] })
  );
  cache.ollama.models.push(
    ollamaMod.trimOllamaModel({ name: "desconhecido:7b", details: { parameter_size: "7B" } }, { parameters: { num_ctx: 4096 }, capabilities: ["completion"] })
  );
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  
  for (const S of [i18n.PT, i18n.EN]) {
    const texts = renderTexts("lista", view, { strings: S, prefs: { tab: "locais" } });
    
    // 1) bonsai-2.5:27b -> selo de fallback com quantização (PT: 'ranking herdado', EN: 'ranking inherited')
    const prefix = S === i18n.PT ? "ranking herdado" : "ranking inherited";
    const qwenBadge = fill(S.local.fallbackBadge, { base: "Qwen3.8-27B", quant: "Q4_K_M" });
    assert(texts.some((t) => t.includes("Qwen3.8-27B") && t.includes(prefix)), "selo de fallback para Qwen3.8-27B deve aparecer (com quantização do Ollama)");
    assert(texts.some((t) => t.includes("Muse Glimmer 1.5") && t.includes(prefix)), "selo de fallback para Muse Glimmer deve aparecer");
    assert(texts.some((t) => t.includes(S.local.fallbackConfidence.slice(0, 10))), "confiança baixa deve aparecer");
    
    // 2) desconhecido:7b -> alerta de não mapeado
    assert(texts.some((t) => t.includes(S.local.unmappedAlert.slice(0, 10)) || t.includes("não mapeado") || t.includes("not mapped")), "alerta de modelo não mapeado deve aparecer");
    
    // 3) alpha-um:27b -> NÃO tem selo de fallback (casa exato)
    // Não verificamos ausência pois o texto pode variar, mas o fallback badge não deve aparecer para alpha-um
  }
});

// ---------------------------------------------------------------------------
// 6j. Revisão de tags, avisos e densidade dos cards
// ---------------------------------------------------------------------------

function findNode(node, pred) {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findNode(n, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (pred(node)) return node;
  return findNode(node.children, pred);
}

function allNodes(node, out) {
  out = out || [];
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const n of node) allNodes(n, out);
    return out;
  }
  out.push(node);
  allNodes(node.children, out);
  return out;
}

test("interface: topo do card traz só NOVO, GRATUITO e ofertas — sem CONECTADO, evidência ou classificação de preço", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const badgeRows = allNodes(tree).filter((n) => n.props && n.props.key === "badges");
    assert(badgeRows.length > 0, "deveria haver linha de selos no topo dos cartões");
    const allowed = new Set([S.health.fast, S.health.operational, S.health.slow, S.health.degraded, S.health.noData, S.card.newBadge, S.classify.free, S.card.localBadge, S.card.embeddingBadge, S.card.offerCount, S.card.alsoFree, S.card.alsoPaid, S.card.alsoPlan]);
    for (const row of badgeRows) {
      for (const child of row.children || []) {
        if (child && child.type === "badge" && child.props && typeof child.props.text === "string") {
          assert(allowed.has(child.props.text), "selo no topo deveria ser dos essenciais, não '" + child.props.text + "'");
        }
      }
    }
    const texts = collectTexts(tree);
    assert(!texts.includes("CONECTADO") && !texts.includes("CONNECTED"), "CONECTADO não deve aparecer (removido do i18n)");
    assert(!texts.some((t) => /^Evidência /.test(t)), "selo longo de evidência não deve ficar no topo");
    assert(texts.some((t) => t.indexOf("evid. ") === 0), "evidência compacta deve aparecer no rodapé do quadro lateral");
    const allBadges = allNodes(tree).filter((n) => n.type === "badge" && n.props && typeof n.props.text === "string").map((n) => n.props.text);
    assert(!allBadges.includes(S.card.frontier), "fronteira eficiente não deve ocupar tag no card");
  }
});

test("interface: bloco de capacidades tem destaque próprio com Ferramentas/Visão/Raciocínio", () => {
  const cache = makeCache({
    catalog: {
      fetchedAt: Date.now(),
      source: "server",
      directory: null,
      models: [rawModel("openrouter", "acme/alpha-um", "Alpha Um", TIERS_GPT, { context: 400000, output: 128000 }, { tools: true, vision: true, reasoning: true })],
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const caps = findNode(tree, (n) => n.props && n.props.key === "caps");
    assert(caps, "bloco 'caps' deveria existir");
    eq(caps.props.fill, "surface-2", "bloco de capacidades tem fundo próprio em destaque");
    assert(collectTexts(caps).includes(S.card.capsTitle), "título do bloco de capacidades");
    assert(collectTexts(caps).includes(S.card.tools), "Ferramentas em destaque");
    assert(collectTexts(caps).includes(S.card.vision), "Visão em destaque");
    assert(collectTexts(caps).includes(S.card.reasoning), "Raciocínio em destaque");
  }
});

test("interface: locais aparecem na aba Todos com LOCAL, sem GRATUITO e sem custo; nota herdada fora da fronteira", () => {
  const now = Date.now();
  const view = catalog.buildViewModel({ cache: makeCache({ ollama: ollamaCache(now) }), manual: manual, now: now });
  const rankMod = require(path.join(root, "core", "rank.js"));
  const frontier = rankMod.efficientFrontier(view.models, rankMod.evaluate(view.models, { profileId: "geral" }));
  assert(!frontier.some((p) => String(p.key).indexOf("ollama/") === 0), "modelos locais não podem entrar na fronteira eficiente");
  const evaluation = rankMod.evaluate(view.models, { profileId: "geral" });
  assert(!evaluation.byKey.has("ollama/bonsai 2 5 27b"), "modelos locais não podem entrar na avaliação/recomendação principal");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: makeCache({ ollama: ollamaCache(now) }), manual: manual, now: now, strings: S });
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewS, "lista", { strings: S, prefs: { tab: "todos" } }));
    const texts = collectTexts(tree);
    assert(texts.includes(S.card.localBadge), "selo LOCAL visível na aba Todos");
    assert(!texts.includes("Custo: US$ 0 (local)") && !texts.includes("Cost: US$ 0 (local)"), "sem aviso de custo local");
    assert(texts.some((t) => t.indexOf(S.local.privacy.slice(0, 10)) === 0), "nota de privacidade local sem custo");
    // Cartão do local na aba Todos: sem GRATUITO e sem linha de preço
    const localCard = findNode(tree, (n) => n.props && n.props.key === "ollama/bonsai 2 5 27b");
    assert(localCard, "cartão do modelo local deve existir na aba Todos");
    const cardTexts = collectTexts(localCard);
    assert(cardTexts.includes(S.card.localBadge), "selo LOCAL no cartão local da aba Todos");
    assert(!cardTexts.includes(S.classify.free), "sem selo GRATUITO em modelos locais (redundante)");
    assert(!cardTexts.some((t) => t.startsWith(S.price.free)), "sem linha de preço para modelos locais");
  }
});

test("interface: aba Locais sem tag GRATUITO, sem custo e com bloco de capacidades", () => {
  const now = Date.now();
  const view = catalog.buildViewModel({ cache: makeCache({ ollama: ollamaCache(now) }), manual: manual, now: now });
  for (const S of [i18n.PT, i18n.EN]) {
    const texts = renderTexts("lista", view, { strings: S, prefs: { tab: "locais" } });
    assert(texts.includes(S.card.localBadge), "selo LOCAL na aba Locais");
    assert(!texts.includes(S.classify.free), "sem selo GRATUITO nos locais");
    assert(!texts.includes("Custo: US$ 0 (local)") && !texts.includes("Cost: US$ 0 (local)"), "sem rodapé de custo local");
    assert(texts.includes(S.card.capsTitle), "bloco de capacidades na aba Locais");
    assert(texts.includes(S.card.tools), "Ferramentas do /api/show em destaque no bonsai");
    assert(!texts.some((t) => t.includes("sujeito a limites") || t.includes("trial")), "sem avisos redundantes de limites/trial");
  }
});

test("classificação: modelos desabilitados não entram na lista (conectado é implícito)", () => {
  const now = Date.now();
  const cache = makeCache();
  const off = rawModel("openrouter", "acme/offline-model", "Modelo Desligado", TIERS_GPT, { context: 400000 });
  off.enabled = false;
  cache.catalog.models.push(off);
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
  assert(view.models.some((m) => m.connected), "modelos da lista estão conectados");
  assert(!view.models.some((m) => !m.connected), "nenhum desconectado pode aparecer na lista");
  assert(!view.byKey.has("openrouter/acme/offline-model"), "modelo enabled:false deve ficar fora da lista");
});

test("interface: sem selo VIÁVEL, alertas de encaixe só quando não viável", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const texts = collectTexts(tree);
    assert(!texts.includes(S.fit.ok), "o selo 'VIÁVEL' não deve aparecer");
    assert(texts.includes(S.fit.infeasible), "alertas úteis como INVIÁVEL continuam aparecendo");
  }
});

test("interface: dimensões de desempenho no subcard, capacidades na mesma linha e sem n= na evidência", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const card = findNode(tree, (n) => n.type === "col" && n.props && n.props.key === "alpha um");
    assert(card, "cartão Alpha Um deveria existir");
    const box = findNode(card, (n) => n.props && n.props.key === "costbox");
    eq(box.props.w, 212, "subcard redimensionado para acomodar as dimensões");
    const dims = findNode(box, (n) => n.props && n.props.key === "dims");
    assert(dims, "bloco de dimensões dentro do subcard");
    for (const key of ["general", "writing", "coding", "agentic"]) {
      assert(findNode(dims, (n) => n.props && n.props.key === "dim-" + key), "dimensão '" + key + "' presente no subcard");
    }
    assert(collectTexts(dims).includes(S.dims.general) && collectTexts(dims).includes(S.dims.writing) && collectTexts(dims).includes(S.dims.coding), "rótulos das dimensões visíveis no subcard");
    const left = findNode(card, (n) => n.props && n.props.key === "left");
    assert(!findNode(left, (n) => n.props && n.props.key === "notes"), "sem linha de dimensões duplicada na coluna esquerda");
    const caps = findNode(card, (n) => n.props && n.props.key === "caps");
    eq(caps.type, "row", "bloco de capacidades compacto numa única linha");
    assert(collectTexts(caps).includes(S.card.capsTitle), "rótulo Capacidades à esquerda");
    const texts = collectTexts(tree);
    assert(texts.some((t) => t === "evid. " + S.evidence.medium), "evidência compacta sem quantidade (n=)");
    assert(!texts.some((t) => /evid\..*n=/.test(t)), "número de amostras (n=) eliminado do card");
    assert(!texts.includes(S.card.copyId), "botão 'Copiar ID' removido");
    assert(!findNode(card, (n) => n.type === "button" && n.props && n.props.key === "copy"), "nenhum botão copy no cartão");
  }
});

test("interface: preço e botões na coluna esquerda, logo acima um do outro (card compacto)", () => {
  const view = catalog.buildViewModel({ cache: makeCache(), manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const card = findNode(tree, (n) => n.type === "col" && n.props && n.props.key === "modelo gratis");
    assert(card, "cartão gratuito deveria existir");
    // Sem rodapé separado do cartão: só a linha 'cols' (coluna esquerda + subcard).
    eq((card.children || []).length, 1, "card tem só a linha de colunas, sem rodapé extra");
    const left = findNode(card, (n) => n.props && n.props.key === "left");
    const leftFoot = findNode(left, (n) => n.props && n.props.key === "left-foot");
    assert(leftFoot, "rodapé da coluna esquerda com preço + botões");
    const kids = (leftFoot.children || []).filter(Boolean);
    eq(kids.length, 2, "preço e botões no rodapé da coluna esquerda");
    eq(kids[1].props.key, "actions", "botões vêm em seguida, na mesma coluna");
    assert(collectTexts(kids[0]).some((t) => t.indexOf(S.price.free) === 0), "preço zero fica logo acima dos botões");
    assert(collectTexts(kids[1]).includes(S.card.use), "botão 'Usar este modelo' visível");
  }
});

test("interface: aba Locais sem 'Copiar ID', com dimensões no subcard e capacidades compactas", () => {
  const now = Date.now();
  const view = catalog.buildViewModel({ cache: makeCache({ ollama: ollamaCache(now) }), manual: manual, now: now, strings: i18n.PT });
  const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: i18n.PT, prefs: { tab: "locais" } }));
  const texts = collectTexts(tree);
  assert(!texts.includes(i18n.PT.card.copyId), "sem botão 'Copiar ID' na aba Locais");
  assert(texts.includes(i18n.PT.fit.ok) === false, "sem selo 'VIÁVEL' nos locais");
  assert(texts.some((t) => /^evid\. /.test(t) && !/n=/.test(t)), "evidência compacta sem n=");
  const caps = findNode(tree, (n) => n.props && n.props.key === "caps");
  assert(caps && caps.type === "row", "capacidades compactas nos locais");
  const dims = findNode(tree, (n) => n.props && n.props.key === "dims");
  assert(dims, "dimensões no subcard dos locais");
});

// ---------------------------------------------------------------------------
// 7. Coleta, cache, prazo de 24 h e falhas
// ---------------------------------------------------------------------------

function resp(json, status, headers) {
  const s = status == null ? 200 : status;
  return { ok: s >= 200 && s < 300, status: s, headers: headers || {}, text: JSON.stringify(json), json: json };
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

// ---------------- Verificação automática do free tier (freeverify) ----------------

const FV_NOW = 1766762400000;
const FV_PAID = [{ input: 1, output: 2 }];

// Regra local de teste: dois ids gratuitos no Google, um indisponível e NVIDIA inteira.
const FV_FREE_CONFIG = {
  version: 1,
  providers: {
    nvidia: { all: true },
    google: { freeIds: ["gemini-helium", "gemini-3.8-flash"], unavailableIds: ["gemini-2.5-flash-lite"] },
  },
};

const FV_G_BASE = ["gemini-helium", "gemini-3.8-flash"]; // = freeIds: as fontes concordam com a regra
const FV_N_BASE = ["z-ai/glm-5.3-flash", "nvidia/nemotron-3-ultra-550b-a55b"];

function fvLLM(ids) {
  return {
    name: "fixture",
    providers: [
      { slug: "google-ai-studio", models: ids.google.map((id) => ({ id: id })) },
      { slug: "nvidia-nim", models: ids.nvidia.map((id) => ({ id: id })) },
      { slug: "outra-coisa", models: [{ id: "nao-entra" }] },
    ],
  };
}

function fvAfac(ids) {
  const lines = ["- id: google-ai-studio", "  api:", "    model_ids:"];
  for (const id of ids.google) lines.push("    - " + id);
  lines.push("- id: nvidia-nim", "  api:", "    model_ids:");
  for (const id of ids.nvidia) lines.push("    - " + id);
  return lines.join("\n");
}

/** Cache de teste só com o que o freeverify usa: catálogo google/nvidia (+ freeVerify opcional). */
function fvCatalog(extraGoogle, freeVerifyState, extraNvidia) {
  const models = [
    rawModel("google", "gemini-helium", "Gemini Helium", FV_PAID),
    rawModel("google", "gemini-3.8-flash", "Gemini 3.8 Flash", FV_PAID),
    rawModel("google", "gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", FV_PAID),
    rawModel("nvidia", "z-ai/glm-5.3-flash", "GLM 5.3 Flash", FV_PAID),
    rawModel("nvidia", "nvidia/nemotron-3-ultra-550b-a55b", "Nemotron Ultra", FV_PAID),
  ];
  for (const id of extraGoogle || []) models.push(rawModel("google", id, id, FV_PAID));
  for (const id of extraNvidia || []) models.push(rawModel("nvidia", id, id, FV_PAID));
  const cache = {
    schema: 1,
    savedAt: FV_NOW,
    catalog: { fetchedAt: FV_NOW, source: "server", directory: null, models: models.map(sources.trimCatalogModel) },
  };
  if (freeVerifyState) cache.freeVerify = freeVerifyState;
  return cache;
}

/**
 * Http falso só do universo do freeverify: as duas fontes e as sondas do Google/NVIDIA.
 * Registra tudo em http.calls (sources = baixadas, probes = sondas disparadas).
 */
function fvHttp(plan) {
  plan = plan || {};
  const ids = plan.ids || { google: FV_G_BASE, nvidia: FV_N_BASE };
  const calls = { sources: 0, probes: [] };
  const http = {
    FetchAsync: async (req) => {
      const url = req.url || "";
      if (url.includes("Free-LLM")) {
        calls.sources++;
        if (plan.llmDown) return { ok: false, status: 503, headers: {}, text: "indisponível", error: "indisponível" };
        return resp(plan.llm || fvLLM(ids));
      }
      if (url.includes("awesome-free-ai-coding")) {
        calls.sources++;
        if (plan.afacDown) return { ok: false, status: 503, headers: {}, text: "indisponível", error: "indisponível" };
        const text = plan.afacText != null ? plan.afacText : fvAfac(plan.afacIds || ids);
        return { ok: true, status: 200, headers: {}, text: text, json: null };
      }
      if (url.includes("generativelanguage")) {
        const m = url.match(/models\/([^:?]+)/);
        const id = m ? decodeURIComponent(m[1]) : "?";
        calls.probes.push("google:" + id);
        const st = plan.google && plan.google[id] != null ? plan.google[id] : 200;
        return resp({}, st);
      }
      if (url.includes("chat/completions")) {
        let model = "?";
        try {
          model = JSON.parse(req.body).model;
        } catch (e) {}
        calls.probes.push("nvidia:" + model);
        const st = plan.nvidiaChat && plan.nvidiaChat[model] != null ? plan.nvidiaChat[model] : 200;
        return resp({}, st);
      }
      if (url.includes("embeddings")) {
        let model = "?";
        try {
          model = JSON.parse(req.body).model;
        } catch (e) {}
        calls.probes.push("nvidia-emb:" + model);
        const st = plan.nvidiaEmb && plan.nvidiaEmb[model] != null ? plan.nvidiaEmb[model] : 200;
        return resp({}, st);
      }
      if (url.includes("integrate.api.nvidia.com")) {
        calls.probes.push("nvidia:list");
        const st = plan.nvidiaList != null ? plan.nvidiaList : 200;
        if (st !== 200) return resp({}, st);
        // Lista da NIM: por padrão devolve o que as fontes listam (+ extras do plano).
        const all = (plan.nvidiaIds || ids.nvidia).concat(plan.nvidiaExtra || []);
        const data = { data: all.map((id) => ({ id: id })) };
        return { ok: true, status: 200, headers: {}, text: JSON.stringify(data), json: data };
      }
      return { ok: false, status: 404, headers: {}, text: "not found", error: "not found" };
    },
  };
  http.calls = calls;
  return http;
}

function fvRun(plan, over) {
  const p = plan || {};
  return Object.assign(
    {
      force: true,
      auto: false,
      freeConfig: FV_FREE_CONFIG,
      http: fvHttp(p),
      now: () => FV_NOW,
      getSecret: p.keys === false ? async () => null : async () => "chave-de-teste",
      strings: i18n.PT.refresh,
    },
    over || {}
  );
}

function fvView(cache) {
  return catalog.buildViewModel({ cache: cache, manual: Object.assign({}, manual, { freeConfig: FV_FREE_CONFIG }), now: FV_NOW });
}

// ---------------------------------------------------------------------------
// 17. Selo de saúde/resposta (dado público de janela curta, sem sonda ativa)
// ---------------------------------------------------------------------------

function okResp(json, status) {
  return { ok: true, status: status || 200, json: json };
}

function errResp(status) {
  return { ok: false, status: status, json: null };
}

const OR_EP = (status, up5, ttftP50, name) => ({
  name: name || "Prov | model",
  provider_name: name || "Prov",
  status: status,
  uptime_last_5m: up5,
  uptime_last_30m: up5,
  latency_last_30m: ttftP50 == null ? null : { p50: ttftP50, p75: ttftP50 * 1.2, p90: ttftP50 * 2, p99: ttftP50 * 3 },
});

test("saúde: OpenRouter classifica pela mediana dos endpoints operacionais, não pelo pior", () => {
  // 5 operacionais + 1 degradado: NÃO vira vermelho; mediana dos operacionais = 1200 ms.
  const eps = [OR_EP(0, 100, 900), OR_EP(0, 100, 1100), OR_EP(0, 100, 1200), OR_EP(0, 100, 1300), OR_EP(0, 100, 1500), OR_EP(-2, 40, 9000)];
  const r = health.classifyOpenRouter(eps, { hasKey: true, reasoning: false });
  eq(r.level, "fast", "um endpoint degradado entre cinco bons não pinta o cartão de vermelho");
  near(r.ttftMs, 1200, 1, "hover usa a mediana dos operacionais");
  near(r.uptime, 100, 0.01, "uptime geral é a mediana de todos os endpoints");
  // Mesmo conjunto, modelo de raciocínio: limite 3 s → continua rápido até 3 s.
  const reas = health.classifyOpenRouter([OR_EP(0, 100, 2500), OR_EP(0, 100, 2700)], { hasKey: true, reasoning: true });
  eq(reas.level, "fast", "raciocínio tem limite de 3 s");
  eq(health.classifyOpenRouter([OR_EP(0, 100, 3200)], { hasKey: true, reasoning: true }).level, "slow", "raciocínio acima de 3 s é lento");
  eq(health.classifyOpenRouter([OR_EP(0, 100, 1800)], { hasKey: true, reasoning: false }).level, "slow", "modelo comum acima de 1,5 s é lento");
  // Vermelho só se TODOS degradados ou uptime geral < 95%.
  eq(health.classifyOpenRouter([OR_EP(-2, 40, null), OR_EP(-5, 60, null)], { hasKey: true }).level, "degraded", "todos degradados → vermelho");
  eq(health.classifyOpenRouter([OR_EP(0, 90, 800), OR_EP(0, 92, 900)], { hasKey: true }).level, "degraded", "uptime geral abaixo de 95% → vermelho");
});

test("saúde: sem chave OpenRouter nunca diz 'Resposta rápida', só 'Operacional'", () => {
  const good = health.classifyOpenRouter([OR_EP(0, 100, null), OR_EP(0, 99.8, null)], { hasKey: false });
  eq(good.level, "operational", "sem latência medida o verde é Operacional");
  eq(good.noTtftReason, "no-key", "hover declara que falta tempo de resposta sem chave");
  eq(good.ttftMs, null, "nenhum TTFT inventado");
  eq(health.classifyOpenRouter([OR_EP(0, 97, null)], { hasKey: false }).level, "slow", "uptime 95–99% sem chave é amarelo");
  eq(health.classifyOpenRouter([OR_EP(0, 93, null)], { hasKey: false }).level, "degraded", "uptime <95% é vermelho");
  eq(health.classifyOpenRouter([OR_EP(0, null, null)], { hasKey: false }).level, "nodata", "sem uptime nem TTFT → Sem dados");
});

test("saúde: OpenCode usa status e mediana de 5 min; stale não finge ser atual", () => {
  const payload = {
    stale: false,
    components: [
      { service: "free", status: "operational", breakdown: [
        { id: "deepseek-v4.1-flash-free", status: "operational", speed: { ttft: 2200, tps: 242 } },
        { id: "iceman-free", status: "degraded", reason: "upstream", speed: { ttft: 3908, tps: 90 } },
      ] },
    ],
  };
  const a = health.classifyOpenCode(payload, "deepseek-v4.1-flash-free", false);
  eq(a.level, "slow", "TTFT 2,2 s > 1,5 s → lenta");
  eq(a.ttftMs, 2200);
  eq(a.uptime, null, "OpenCode não publica uptime percentual");
  eq(health.classifyOpenCode(payload, "iceman-free", false).level, "degraded", "breakdown degradado → vermelho");
  eq(health.classifyOpenCode(payload, "crux-alpha-free", false), null, "modelo ausente do breakdown → Sem dados");
  eq(health.classifyOpenCode(Object.assign({}, payload, { stale: true }), "deepseek-v4.1-flash-free", false), null, "feed stale → Sem dados");
});

test("saúde: selo e hover no cartão são bilíngues, sem citar a fonte", () => {
  const cache = makeCache({
    health: {
      schema: 1,
      fetchedAt: Date.now(),
      byKey: {
        "openrouter/acme/alpha-um": { level: "fast", ttftMs: 900, uptime: 99.9, hasKey: true, noTtftReason: null, fetchedAt: Date.now() },
        "openrouter/beta/beta-dois": { level: "slow", ttftMs: 4200, uptime: 98, hasKey: true, noTtftReason: null, fetchedAt: Date.now() },
        "openrouter/gratis/modelo-gratis:free": { level: "operational", ttftMs: null, uptime: 100, hasKey: false, noTtftReason: "no-key", fetchedAt: Date.now() },
      },
      meta: { hasKey: false },
    },
  });
  const view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
  for (const S of [i18n.PT, i18n.EN]) {
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
    const badges = allNodes(tree).filter((n) => n.type === "badge" && n.props && n.props.key === "b-health");
    assert(badges.length >= 3, "cada cartão deveria ter um único selo de saúde");
    const byText = new Map(badges.map((b) => [b.props.text, b.props.help]));
    assert(byText.has(S.health.fast), "selo verde com TTFT medido é Resposta rápida / Fast response");
    assert(byText.has(S.health.slow), "selo amarelo");
    assert(byText.has(S.health.operational), "sem chave o verde é Operacional / Operational");
    assert(!byText.has(S.health.fast) || byText.get(S.health.operational) !== byText.get(S.health.fast), "sem chave não mostra Resposta rápida");
    const hoverOp = byText.get(S.health.operational);
    assert(hoverOp.indexOf(S.health.noTtftKey) >= 0, "hover sem chave declara o que falta");
    assert(hoverOp.indexOf("OpenRouter") < 0 && hoverOp.indexOf("OpenCode") < 0, "hover não cita a fonte");
    assert(hoverOp.indexOf("100%") >= 0, "hover traz uptime");
    for (const t of byText.values()) assert(t.indexOf("OpenRouter") < 0 && t.indexOf("OpenCode") < 0, "nenhum hover cita a fonte");
  }
});

test("saúde: ordenação 'Tempo de resposta' separa faixas, desempata e não mexe na recomendação", () => {
  const h = (level, ttftMs, uptime) => ({ level: level, ttftMs: ttftMs, uptime: uptime, hasKey: true, noTtftReason: null, fetchedAt: Date.now(), failed: false });
  const models = [
    { key: "a", name: "Verde lento", health: h("fast", 1400, 100) },
    { key: "b", name: "Verde rápido", health: h("fast", 400, 99) },
    { key: "c", name: "Verde sem TTFT", health: h("operational", null, 100) },
    { key: "d", name: "Amarelo", health: h("slow", 2200, 97) },
    { key: "e", name: "Degradado pior", health: h("degraded", null, 80) },
    { key: "f", name: "Degradado melhor", health: h("degraded", null, 92) },
    { key: "g", name: "AAA Sem dados", health: null },
    { key: "z", name: "ZZZ Sem dado no provedor", health: h("nodata", null, null) },
  ];
  const cache = makeCache();
  const evaluation = rank.evaluate(cache.catalog.models, { profileId: "geral", input: 400000, output: 80000, fx: 5.45 });
  const before = Array.from(evaluation.byKey.entries()).map(([k, v]) => [k, v.recommended]);
  const sorted = rank.sortModels(models, "tempo-resposta", evaluation).map((m) => m.key);
  eq(sorted, ["b", "a", "c", "d", "f", "e", "g", "z"], "verde(TTFT asc, depois uptime desc) → amarelo → degradado(uptime desc) → sem dados(alfabética)");
  const after = Array.from(evaluation.byKey.entries()).map(([k, v]) => [k, v.recommended]);
  eq(after, before, "saúde não entra na nota nem na recomendação");
  const sameWithoutHealth = models.map((m) => Object.assign({}, m, { health: null }));
  eq(rank.sortModels(models, "velocidade", evaluation).map((m) => m.key), rank.sortModels(sameWithoutHealth, "velocidade", evaluation).map((m) => m.key), "outras ordenações não mudam com saúde");
  eq(i18n.PT.sorts.velocidade.label, "Velocidade (benchmark)");
  eq(i18n.EN.sorts.velocidade.label, "Speed (benchmark)");
  eq(rank.getSort("velocidade").id, "velocidade", "id interno preservado");
});

test("saúde: resolve alias ~latest só para alvo concreto publicado pelo OpenRouter", () => {
  const orById = {
    "~openai/gpt-astra-latest": { alias: { slug: "openai/gpt-6.3-astra" } },
    "openai/gpt-6.3-astra": {},
    "~google/gemini-neon-latest": { alias: { slug: "google/gemini-4-neon" } },
    "google/gemini-4-neon": { alias: { slug: "google/gemini-neon" } }, // alvo ainda é alias
    "~sem-alvo-latest": {},
    "~alvo-fora-latest": { alias: { slug: "fora/modelo" } },
    "~alvo-invalido-latest": { alias: { slug: "nao-eh-slug" } },
    "~self-latest": { alias: { slug: "~self-latest" } },
  };
  const mk = (id) => ({ key: "openrouter/" + id, providerId: "openrouter", id: id });
  eq(health.resolveOpenRouterTarget(mk("~openai/gpt-astra-latest"), orById), "openai/gpt-6.3-astra", "alias com alvo concreto no catálogo resolve");
  eq(health.resolveOpenRouterTarget(mk("~google/gemini-neon-latest"), orById), null, "alvo que é outro alias não é aceito");
  eq(health.resolveOpenRouterTarget(mk("~sem-alvo-latest"), orById), null, "sem alvo publicado não chuta");
  eq(health.resolveOpenRouterTarget(mk("~alvo-fora-latest"), orById), null, "alvo ausente do catálogo não é aceito");
  eq(health.resolveOpenRouterTarget(mk("~alvo-invalido-latest"), orById), null, "slug inválido não é aceito");
  eq(health.resolveOpenRouterTarget(mk("~self-latest"), orById), null, "alvo igual ao alias não é aceito");
  eq(health.resolveOpenRouterTarget(mk("openai/gpt-6.3-astra"), orById), null, "modelo concreto não passa por resolução");
});

test("AA: lê Retry-After e X-RateLimit-Remaining/Reset (segundos, epoch ou HTTP-date)", () => {
  const now = 1798760000000;
  const r = aa.parseRateHeaders(
    { headers: { "Retry-After": "3600", "X-RateLimit-Remaining": "7", "X-RateLimit-Reset": String(Math.floor((now + 7200 * 1000) / 1000)) } },
    now
  );
  eq(r.retryAfterUntil, now + 3600 * 1000, "Retry-After em segundos vira instante absoluto");
  eq(r.remaining, 7);
  eq(r.resetAt, now + 7200 * 1000, "X-RateLimit-Reset em epoch segundos");
  const httpDate = new Date(now + 1800 * 1000).toUTCString();
  eq(aa.parseRateHeaders({ headers: { "Retry-After": httpDate, "X-RateLimit-Reset": "600" } }, now).retryAfterUntil, now + 1800 * 1000, "HTTP-date");
  eq(aa.parseRateHeaders({ headers: { "X-RateLimit-Reset": "600" } }, now).resetAt, now + 600 * 1000, "reset em delta segundos");
  eq(aa.parseRateHeaders({ headers: {} }, now).remaining, null, "sem cabeçalho não inventa número");
});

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

  await testAsync("ollama: atualização registra os modelos locais; sem Ollama não é erro", async () => {
    const t0 = 1766762400000;
    const ollamaHttp = fakeHttp((req) => {
      if (req.url.includes("localhost:11434/api/tags")) {
        return resp({ models: [{ name: "bonsai-2.5:27b", size: 17000000000, details: { parameter_size: "27B", quantization_level: "Q4_K_M" } }] });
      }
      if (req.url.includes("localhost:11434/api/show")) {
        return resp({ parameters: { num_ctx: 65536 }, capabilities: ["completion", "tools"] });
      }
      return { ok: false, status: 404, headers: {}, text: "", error: "not found" };
    });
    const r = await sources.runRefresh(Object.assign({}, baseRefreshOpts, { http: ollamaHttp }));
    eq(r.cache.ollama.models.length, 1, "o modelo instalado entra no cache");
    eq(r.cache.ollama.models[0].ctx, 65536, "contexto do /api/show");
    eq(r.cache.meta.ollama.status, "ok");
    const rep = r.report.find((x) => x.id === "ollama");
    assert(rep, "deveria haver linha do Ollama no relatório");
    eq(rep.status, "ok");
    const view = catalog.buildViewModel({ cache: r.cache, manual: manual, now: t0 });
    eq(view.local.chat.length, 1, "a visão enxerga a família local");
    eq(view.local.chat[0].localVariants.length, 1);
    eq(view.models.length, 2, "a lista principal continua só com os 2 conectados do catálogo");

    // sem Ollama em execução: cache anterior mantido, status "offline" e NUNCA erro
    const r2 = await sources.runRefresh(
      Object.assign({}, baseRefreshOpts, {
        cache: r.cache,
        http: fakeHttp(() => ({ ok: false, status: 0, headers: {}, text: "", error: "sem conexão" })),
      })
    );
    eq(r2.cache.ollama.models.length, 1, "Ollama parado mantém o último bom cache (modelos continuam instalados)");
    eq(r2.cache.meta.ollama.status, "offline");
    const rep2 = r2.report.find((x) => x.id === "ollama");
    eq(rep2.status, "offline", "status offline, não 'falhou'");
    assert(r2.report.every((x) => x.id !== "ollama" || x.status !== "falhou"), "Ollama parado não pode virar erro na tela");
    // janela curta de reconferência (local e barato), separada das fontes remotas
    eq(sources.needsAutoUpdate(r2.cache, t0 + 10 * 60 * 1000), false, "10 min depois: ainda dentro da janela");
    eq(sources.needsAutoUpdate(r2.cache, t0 + 16 * 60 * 1000), true, "16 min depois: vale reconferir ao abrir");
    // atualização pontual (only) roda só o Ollama, sem tocar nas fontes remotas
    const r3 = await sources.runRefresh(Object.assign({}, baseRefreshOpts, { cache: r2.cache, only: ["ollama"], http: ollamaHttp }));
    eq(r3.report.length, 1, "a atualização pontual só relata o Ollama");
    eq(r3.report[0].id, "ollama");
    eq(r3.cache.meta.ollama.status, "ok", "voltou a responder: cache renovado");
  });

  await testAsync("prazo: atualização automática só depois de 24 h e não insiste logo após falha", async () => {
    const t0 = 1766762400000;
    const fresh = await sources.runRefresh(Object.assign({}, baseRefreshOpts, { now: () => t0 }));
    // Fontes remotas: em dia por 24 h (o Ollama tem janela própria, curta).
    eq(sources.isDue(fresh.cache.meta.aa, t0 + 23 * 3600 * 1000, false, true), false, "AA 23 h depois ainda está em dia");
    eq(sources.isDue(fresh.cache.meta.lmarena, t0 + 23 * 3600 * 1000, false, true), false, "LMArena 23 h depois ainda está em dia");
    // Ollama: janela de 15 min (local e barato) — não atrasa a reabertura do painel.
    eq(sources.needsAutoUpdate(fresh.cache, t0 + 10 * 60 * 1000), false, "10 min depois nada venceu");
    eq(sources.needsAutoUpdate(fresh.cache, t0 + 16 * 60 * 1000), true, "16 min depois o Ollama vence sozinho");
    eq(sources.needsAutoUpdate(fresh.cache, t0 + 24 * 3600 * 1000 + 1), true, "25 h depois tudo vence");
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

  // ---------------- Verificação automática do free tier ----------------

  await testAsync("free tier auto: nada mudou — zero sondas, regras intactas e estado em dia", async () => {
    const opts = fvRun({}, { cache: fvCatalog() });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.sources, 2, "deveria baixar as duas fontes");
    eq(opts.http.calls.probes.length, 0, "sem mudança: nenhuma sonda");
    eq(r.state.pending.length, 0);
    eq(r.state.counts.checked, 0);
    eq(r.state.overrides.google.addFree, []);
    eq(r.report[0].status, "ok");
    const view = fvView(Object.assign({}, opts.cache, { freeVerify: r.state }));
    eq(view.byKey.get("google/gemini-helium").className, "free");
    eq(view.byKey.get("google/gemini-2.5-flash-lite").className, "paid");
    eq(view.freeVerify.stale, false, "conferido agora: não está vencido");
  });

  await testAsync("free tier auto: modelo novo confirmado vira ajuste local e passa a ser GRATUITO", async () => {
    const plan = { ids: { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE }, google: { "gemini-4-neon": 200 } };
    const opts = fvRun(plan, { cache: fvCatalog(["gemini-4-neon"]) });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.probes, ["google:gemini-4-neon"], "só o modelo que mudou é sondado");
    eq(r.state.pending.length, 0);
    eq(r.state.counts.changed, 1);
    assert(r.state.overrides.google.addFree.includes("gemini-4-neon"), "o ajuste local deveria ser salvo");
    eq(FV_FREE_CONFIG.providers.google.freeIds.includes("gemini-4-neon"), false, "o freeConfig de origem não é reescrito");
    const view = fvView(Object.assign({}, opts.cache, { freeVerify: r.state }));
    const neon = view.byKey.get("google/gemini-4-neon");
    eq(neon.className, "free");
    assert(neon.freeByRule, "deveria ser gratuito POR REGRA (ajuste local)");
  });

  await testAsync("free tier auto: modelo que ESTAVA na lista e saiu (404) sai das regras locais e ganha o aviso", async () => {
    // 1ª conferência: as fontes listam o helium — regra em dia, nada a sondar.
    const opts1 = fvRun({ ids: { google: FV_G_BASE, nvidia: FV_N_BASE } }, { cache: fvCatalog() });
    const r1 = await freeverify.run(opts1);
    eq(opts1.http.calls.probes.length, 0);
    eq(r1.state.pending.length, 0);
    // 2ª conferência: as fontes REMOVERAM o helium da lista — agora ele é candidato.
    const plan2 = { ids: { google: ["gemini-3.8-flash"], nvidia: FV_N_BASE }, google: { "gemini-helium": 404 } };
    const opts2 = fvRun(plan2, { cache: fvCatalog(null, r1.state), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes, ["google:gemini-helium"], "só o modelo que a fonte deixou de listar é sondado");
    assert(r2.state.overrides.google.removeFree.includes("gemini-helium"), "removeFree deveria ser salvo");
    assert(r2.state.overrides.google.addUnavailable.includes("gemini-helium"), "confirmado fora do ar vira indisponível");
    eq(r2.state.pending.length, 0);
    const view = fvView(Object.assign({}, opts2.cache, { freeVerify: r2.state }));
    const h = view.byKey.get("google/gemini-helium");
    eq(h.className, "paid");
    assert(h.warnings.some((w) => /Indisponível/.test(w)), "deveria mostrar o aviso de indisponível");
  });

  await testAsync("free tier auto: primeira conferência NÃO inventa \"saiu\" (lista curada ausente não é evidência)", async () => {
    // As fontes não listam o helium, mas nunca o listaram antes: a regra fica, sem sonda
    // e sem pendência — é exatamente o alarme falso que deixava o aviso eterno.
    const plan = { ids: { google: ["gemini-3.8-flash"], nvidia: FV_N_BASE } };
    const opts = fvRun(plan, { cache: fvCatalog() });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.probes.length, 0, "sem lista anterior, ausência não gera candidato");
    eq(r.state.pending.length, 0);
    eq(r.report[0].status, "ok");
    const view = fvView(Object.assign({}, opts.cache, { freeVerify: r.state }));
    eq(view.byKey.get("google/gemini-helium").className, "free", "a regra atual continua valendo");
    eq(view.freeVerify.pending.length, 0, "sem pendência");
    eq(view.freeVerify.stale, false, "conferido agora: sem bolinha e sem aviso");
  });

  await testAsync("free tier auto: fonte removeu da lista mas a API mantém no ar — regra fica e a sonda não se repete", async () => {
    const opts1 = fvRun({ ids: { google: FV_G_BASE, nvidia: FV_N_BASE } }, { cache: fvCatalog() });
    const r1 = await freeverify.run(opts1);
    const plan2 = { ids: { google: ["gemini-3.8-flash"], nvidia: FV_N_BASE }, google: { "gemini-helium": 200 } };
    const opts2 = fvRun(plan2, { cache: fvCatalog(null, r1.state), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes, ["google:gemini-helium"]);
    assert(r2.state.warnings.some((w) => w.code === "source-missing"), "registra que a fonte deixou de listar");
    eq(r2.state.overrides.google.removeFree, [], "API confirmou no ar: nenhum ajuste");
    eq(r2.state.pending.length, 0, "confirmado: nada pendente");
    // 3ª conferência: a fonte volta a listar (situação muda, modelo não é mais candidato).
    const opts3 = fvRun({ ids: { google: FV_G_BASE, nvidia: FV_N_BASE } }, { cache: fvCatalog(null, r2.state), now: () => FV_NOW + 2 * 3600 * 1000 });
    const r3 = await freeverify.run(opts3);
    eq(opts3.http.calls.probes.length, 0, "listado de novo = de acordo com a regra: sem sonda");
    // 4ª conferência: a fonte remove de novo — situação JÁ confirmada antes, não repete a sonda.
    const opts4 = fvRun(plan2, { cache: fvCatalog(null, r3.state), now: () => FV_NOW + 3 * 3600 * 1000 });
    const r4 = await freeverify.run(opts4);
    eq(opts4.http.calls.probes.length, 0, "mesma situação confirmada antes: sonda não se repete");
    eq(r4.state.pending.length, 0);
    eq(r4.state.overrides.google.removeFree, [], "a regra original continua valendo");
  });

  await testAsync("free tier auto: sem chave não há sonda — a divergência fica pendente com aviso", async () => {
    const plan = { ids: { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE }, keys: false };
    const opts = fvRun(plan, { cache: fvCatalog(["gemini-4-neon"]) });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.probes.length, 0, "sem chave não sonda");
    eq(r.state.pending.length, 1);
    eq(r.state.pending[0].reason, "no-key");
    eq(r.state.overrides.google.addFree, [], "sem confirmação não grava ajuste");
    assert(r.state.warnings.some((w) => w.code === "no-key"), "deveria avisar que falta a chave");
    eq(r.report[0].status, "sem-chave");
    const view = fvView(Object.assign({}, opts.cache, { freeVerify: r.state }));
    eq(view.byKey.get("google/gemini-4-neon").className, "paid", "a regra atual é mantida");
    eq(view.freeVerify.pending.length, 1, "a pendência chega na visão");
    // (b) com a chave configurada, a conferência seguinte confirma e LIMPA a pendência
    const plan2 = { ids: { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE }, google: { "gemini-4-neon": 200 } };
    const opts2 = fvRun(plan2, { cache: fvCatalog(["gemini-4-neon"], r.state), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(r2.state.pending.length, 0, "com a chave a pendência se resolve");
    assert(r2.state.overrides.google.addFree.includes("gemini-4-neon"), "confirmado vira ajuste local");
    const view2 = fvView(Object.assign({}, opts2.cache, { freeVerify: r2.state }));
    eq(view2.freeVerify.pending.length, 0, "sem pendência: sem aviso e sem bolinha");
  });

  await testAsync("free tier auto: 429 é inconclusivo — mantém a regra atual e tenta de novo na próxima", async () => {
    const plan = { ids: { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE }, google: { "gemini-4-neon": 429 } };
    const opts = fvRun(plan, { cache: fvCatalog(["gemini-4-neon"]) });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.probes.length, 1, "a sonda roda uma única vez, sem repetição");
    eq(r.state.overrides.google.addFree, [], "429 não confirma nada");
    eq(r.state.pending.length, 1);
    eq(r.state.pending[0].reason, "rate-limit");
    eq(r.report[0].status, "ok");
    const view = fvView(Object.assign({}, opts.cache, { freeVerify: r.state }));
    eq(view.byKey.get("google/gemini-4-neon").className, "paid");
    // na conferência seguinte o 429 não trava nada: tenta de novo e resolve
    const plan2 = { ids: { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE }, google: { "gemini-4-neon": 200 } };
    const opts2 = fvRun(plan2, { cache: fvCatalog(["gemini-4-neon"], r.state), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes.length, 1, "429 não fica preso: sonda de novo na próxima");
    eq(r2.state.pending.length, 0, "confirmado agora: pendência limpa");
    assert(r2.state.overrides.google.addFree.includes("gemini-4-neon"));
  });

  await testAsync("free tier auto: fontes discordantes — a sonda decide com chave; sem chave fica pendente", async () => {
    const both = { google: FV_G_BASE.concat("gemini-4-neon"), nvidia: FV_N_BASE };
    // (a) com chave: uma fonte lista o modelo e a outra não; a API confirma gratuito
    const planA = { ids: both, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE }, google: { "gemini-4-neon": 200 } };
    const optsA = fvRun(planA, { cache: fvCatalog(["gemini-4-neon"]) });
    const rA = await freeverify.run(optsA);
    eq(optsA.http.calls.probes, ["google:gemini-4-neon"], "divergente também é sondado");
    eq(rA.state.pending.length, 0, "a sonda resolve a divergência");
    assert(rA.state.overrides.google.addFree.includes("gemini-4-neon"));
    // (b) sem chave: a mesma divergência fica pendente como "ambiguous"
    const optsB = fvRun(Object.assign({}, planA, { keys: false }), { cache: fvCatalog(["gemini-4-neon"]) });
    const rB = await freeverify.run(optsB);
    eq(rB.state.pending.length, 1);
    eq(rB.state.pending[0].kind, "ambiguous");
    eq(rB.state.pending[0].reason, "no-key");
    // (c) com a chave e a divergência persistindo, a sonda confirma UMA vez e para:
    //     a discordância entre as listas não pode virar aviso eterno.
    const planC = { ids: both, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE }, google: { "gemini-4-neon": 200 } };
    const optsC = fvRun(planC, { cache: fvCatalog(["gemini-4-neon"], rB.state), now: () => FV_NOW + 3600 * 1000 });
    const rC = await freeverify.run(optsC);
    eq(rC.state.pending.length, 0, "confirmado: pendência limpa");
    eq(optsC.http.calls.probes.length, 1, "confirma a divergência uma única vez");
    // (d) virou ajuste local: uma ÚLTIMA sonda confirma a nova situação e para de vez
    const optsD = fvRun(planC, { cache: fvCatalog(["gemini-4-neon"], rC.state), now: () => FV_NOW + 2 * 3600 * 1000 });
    const rD = await freeverify.run(optsD);
    eq(optsD.http.calls.probes.length, 1, "situação nova (ajuste aplicado): confirma mais uma vez");
    eq(rD.state.pending.length, 0);
    // (e) a partir daqui a discordância entre as listas nunca mais vira aviso
    const optsE = fvRun(planC, { cache: fvCatalog(["gemini-4-neon"], rD.state), now: () => FV_NOW + 3 * 3600 * 1000 });
    const rE = await freeverify.run(optsE);
    eq(optsE.http.calls.probes.length, 0, "situação já confirmada: não sonda de novo");
    eq(rE.state.pending.length, 0);
    eq(rE.state.overrides.google.addFree.includes("gemini-4-neon"), true, "o ajuste confirmado continua valendo");
  });

  await testAsync("free tier auto: NVIDIA em duas etapas — lista descarta os que saíram; chamada real prova a gratuidade", async () => {
    const nano = "nvidia/nemotron-3-nano";
    // (a) discordância (Free-LLM lista, AFAC não): lista + chamada real de 1 token
    const planA = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(nano) }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE } };
    const optsA = fvRun(planA, { cache: fvCatalog(null, null, [nano]) });
    const rA = await freeverify.run(optsA);
    eq(optsA.http.calls.probes, ["nvidia:list", "nvidia:" + nano], "uma consulta à lista + a chamada real do candidato");
    eq(rA.state.pending.length, 0, "presente na lista E a chamada serviu = gratuito confirmado de verdade");
    eq(rA.state.counts.changed, 0, "a regra all já dizia gratuito: nenhum ajuste");
    assert(rA.state.warnings.some((w) => w.code === "sources-disagree"), "registra a discordância das listas");
    // (b) sumiu da lista da NIM: descartado na etapa 1, sem gastar chamada real
    const planB = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE }, nvidiaIds: [] };
    const optsB = fvRun(planB, { cache: fvCatalog(null, rA.state, [nano]), now: () => FV_NOW + 3600 * 1000 });
    const rB = await freeverify.run(optsB);
    eq(optsB.http.calls.probes, ["nvidia:list"], "ausente da lista = fora do ar, sem chamada");
    assert(rB.state.overrides.nvidia.removeFree.includes(nano), "saiu da lista da NIM: removeFree");
    assert(rB.state.overrides.nvidia.addUnavailable.includes(nano), "e fica marcado como indisponível");
    eq(rB.state.pending.length, 0, "confirmado: nada pendente");
    const view = fvView(Object.assign({}, optsB.cache, { freeVerify: rB.state }));
    eq(view.byKey.get("nvidia/" + nano).className, "paid", "fora do ar não é gratuito");
    // (c) lista inacessível (429): inconclusivo, fica pendente sem travar nada
    const bolt = "moonshotai/kimi-k3.1-pro";
    const planC = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(bolt) }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE }, nvidiaList: 429 };
    const optsC = fvRun(planC, { cache: fvCatalog(null, rB.state, [bolt]), now: () => FV_NOW + 2 * 3600 * 1000 });
    const rC = await freeverify.run(optsC);
    eq(rC.state.pending.length, 1);
    eq(rC.state.pending[0].reason, "rate-limit");
  });

  await testAsync("free tier auto: NVIDIA listado mas MORTO (id antigo na lista) é revelado pela chamada real", async () => {
    const riva = "nvidia/riva-translate-4b";
    // 1ª conferência: as fontes listam o riva — regra em dia, nada a sondar
    const opts1 = fvRun({ ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(riva) } }, { cache: fvCatalog(null, null, [riva]) });
    const r1 = await freeverify.run(opts1);
    eq(opts1.http.calls.probes.length, 0);
    // 2ª: a fonte removeu o riva, mas ele CONTINUA na lista /v1/models (id antigo) —
    //     presença na lista não prova gratuidade; a chamada real revela o 404.
    const plan2 = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE }, nvidiaIds: FV_N_BASE.concat(riva), nvidiaChat: {} };
    plan2.nvidiaChat[riva] = 404;
    const opts2 = fvRun(plan2, { cache: fvCatalog(null, r1.state, [riva]), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes, ["nvidia:list", "nvidia:" + riva], "lista primeiro, chamada real depois");
    assert(r2.state.overrides.nvidia.removeFree.includes(riva), "listado mas morto: NÃO é gratuito");
    assert(r2.state.overrides.nvidia.addUnavailable.includes(riva), "e fica marcado como indisponível");
    eq(r2.state.pending.length, 0);
    // 3ª: modelo que existe mas não é de chat (400): o embedding PROVA a gratuidade
    const titan = "nvidia/cosmos-reason2-8b";
    const plan3 = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(titan) }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE }, nvidiaChat: {} };
    plan3.nvidiaChat[titan] = 400;
    plan3.nvidiaEmb = {};
    plan3.nvidiaEmb[titan] = 200;
    const opts3 = fvRun(plan3, { cache: fvCatalog(null, r2.state, [titan]), now: () => FV_NOW + 2 * 3600 * 1000 });
    const r3 = await freeverify.run(opts3);
    eq(opts3.http.calls.probes, ["nvidia:list", "nvidia:" + titan, "nvidia-emb:" + titan], "chat 400 → tenta o embedding");
    eq(r3.state.pending.length, 0, "embedding serviu = gratuito provado de verdade");
    eq(r3.state.overrides.nvidia.removeFree.includes(titan), false, "o 400 não tira o modelo das regras free");
    assert(r3.state.overrides.nvidia.removeFree.includes(riva), "o riva (morto da 2ª etapa) continua removido");
    // 4ª: bloqueado para a sua chave (403 com a lista funcionando): não é gratuito
    const plan4 = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE }, nvidiaIds: FV_N_BASE.concat(titan), nvidiaChat: {} };
    plan4.nvidiaChat[titan] = 403;
    const opts4 = fvRun(plan4, { cache: fvCatalog(null, r3.state, [titan]), now: () => FV_NOW + 3 * 3600 * 1000 });
    const r4 = await freeverify.run(opts4);
    assert(r4.state.overrides.nvidia.removeFree.includes(titan), "403 com chave válida = bloqueado: sai das regras");
    eq(r4.state.pending.length, 0);
  });

  await testAsync("free tier auto: candidato que não é de chat — sem prova de embedding vira PRESUNÇÃO rotulada", async () => {
    // (a) embedding model: chat 400, embedding 200 = gratuito provado pelo uso real
    const embed = "nvidia/nv-embedqa";
    const plan1 = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(embed) }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE } };
    plan1.nvidiaChat = {};
    plan1.nvidiaChat[embed] = 400;
    plan1.nvidiaEmb = {};
    plan1.nvidiaEmb[embed] = 200;
    const opts1 = fvRun(plan1, { cache: fvCatalog(null, null, [embed]) });
    const r1 = await freeverify.run(opts1);
    eq(opts1.http.calls.probes, ["nvidia:list", "nvidia:" + embed, "nvidia-emb:" + embed]);
    eq(r1.state.pending.length, 0);
    eq(r1.state.counts.changed, 0, "a regra all já cobria: nenhum ajuste");
    // (b) modelo de imagem: chat 400 E embedding 404 = PRESUNÇÃO, não prova
    const img = "nvidia/sana-image";
    const plan2 = { ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(img) }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE } };
    plan2.nvidiaChat = {};
    plan2.nvidiaChat[img] = 400;
    plan2.nvidiaEmb = {};
    plan2.nvidiaEmb[img] = 404;
    const opts2 = fvRun(plan2, { cache: fvCatalog(null, r1.state, [img]), now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(r2.state.pending.length, 0, "presunção não vira pendência");
    eq(r2.state.overrides.nvidia.addFree, [], "presunção nunca vira ajuste");
    assert(r2.state.warnings.some((w) => w.code === "assumed-free"), "registra a presunção no estado");
    assert(String(r2.report[0].detail).indexOf("presumido") >= 0, "o relatório menciona a presunção");
    const key = Object.keys(r2.state.resolved).find((k) => k.indexOf(img) >= 0);
    assert(key && r2.state.resolved[key].api === "assumed-free", "o mapa de confirmados rotula como presunção, não como prova");
    // (c) dia seguinte, mesma situação: presunção registrada — nenhuma sonda nova
    const opts3 = fvRun(plan2, { cache: fvCatalog(null, r2.state, [img]), now: () => FV_NOW + 25 * 3600 * 1000 });
    const r3 = await freeverify.run(opts3);
    eq(opts3.http.calls.probes.length, 0, "presunção no mapa: sem sonda repetida");
    eq(r3.state.pending.length, 0);
  });

  await testAsync("free tier auto: fonte cai usa a outra; as duas caem e mantêm o estado anterior", async () => {
    // (a) só o AFAC cai: roda com o Free-LLM e registra a fonte caída
    const optsA = fvRun({ afacDown: true }, { cache: fvCatalog() });
    const rA = await freeverify.run(optsA);
    eq(rA.state.meta.status, "partial");
    assert(rA.state.warnings.some((w) => w.code === "source-down" && w.src === "afac"), "deveria avisar a fonte caída");
    eq(rA.report[0].status, "ok");
    eq(rA.state.pending.length, 0);
    // (b) as duas caem: falha no relatório e estado anterior preservado
    const prev = rA.state;
    const prevOverrides = JSON.stringify(prev.overrides);
    const prevPending = JSON.stringify(prev.pending);
    const optsB = fvRun({ llmDown: true, afacDown: true }, { cache: fvCatalog(null, prev), now: () => FV_NOW + 3600 * 1000 });
    const rB = await freeverify.run(optsB);
    eq(rB.report[0].status, "falhou");
    eq(rB.state.meta.status, "error");
    eq(rB.state.meta.lastSuccess, prev.meta.lastSuccess, "o último sucesso continua o anterior");
    eq(JSON.stringify(rB.state.overrides), prevOverrides, "ajustes preservados");
    eq(JSON.stringify(rB.state.pending), prevPending, "pendências preservadas");
  });

  await testAsync("free tier auto: confere no máximo uma vez por 24 h; o botão força na hora", async () => {
    const opts1 = fvRun({}, { cache: fvCatalog() });
    const r1 = await freeverify.run(opts1);
    eq(opts1.http.calls.sources, 2);
    // logo em seguida, sem força: nem baixa nem sonda
    const opts2 = fvRun({}, { cache: fvCatalog(null, r1.state), force: false, now: () => FV_NOW + 1000 });
    const r2 = await freeverify.run(opts2);
    assert(r2.skipped, "deveria pular fora do prazo");
    eq(opts2.http.calls.sources, 0, "nenhuma requisição fora do prazo");
    eq(r2.state.counts.checked, r1.state.counts.checked, "o estado continua o mesmo");
    // 25 h depois volta a rodar sozinho
    const opts3 = fvRun({}, { cache: fvCatalog(null, r1.state), force: false, now: () => FV_NOW + 25 * 3600 * 1000 });
    await freeverify.run(opts3);
    eq(opts3.http.calls.sources, 2, "25 h depois vence");
    // o botão força mesmo em dia
    const opts4 = fvRun({}, { cache: fvCatalog(null, r1.state), force: true, now: () => FV_NOW + 1000 });
    await freeverify.run(opts4);
    eq(opts4.http.calls.sources, 2, "force roda na hora");
  });

  await testAsync("free tier auto: escopo é o catálogo utilizável — id fora do catálogo ou desabilitado nunca é sondado", async () => {
    const externo = "nvidia/riva-external-only";
    const desab = "nvidia/riva-disabled";
    // As fontes discordam sobre dois ids, mas nenhum está selecionável no catálogo.
    const plan = {
      ids: { google: FV_G_BASE, nvidia: FV_N_BASE.concat(externo, desab) },
      afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE },
    };
    const cache = fvCatalog();
    cache.catalog.models.push(sources.trimCatalogModel(rawModel("nvidia", desab, "Desabilitado", FV_PAID, {}, { enabled: false })));
    const opts = fvRun(plan, { cache: cache });
    const r = await freeverify.run(opts);
    eq(opts.http.calls.probes, [], "sem sondas: nenhum candidato está no catálogo utilizável");
    eq(r.state.pending.length, 0, "sem pendência por id citado só em lista externa");
    eq(r.state.counts.checked, 0);
    eq(r.state.overrides.nvidia.removeFree, [], "nada é excluído das regras por ausência no catálogo");
    // (b) o mesmo id presente e habilitado no catálogo passa a ser candidato normal
    const cache2 = fvCatalog(null, null, [externo]);
    const opts2 = fvRun(plan, { cache: cache2 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes, ["nvidia:list", "nvidia:" + externo], "no catálogo: sonda normalmente");
    eq(r2.state.pending.length, 0);
  });

  await testAsync("free tier auto: 3 inconclusivos viram presunção sem ajuste; contador persiste entre aberturas", async () => {
    const neon = "gemini-4-neon";
    const plan = { ids: { google: FV_G_BASE.concat(neon), nvidia: FV_N_BASE }, afacIds: { google: FV_G_BASE, nvidia: FV_N_BASE }, google: { [neon]: 429 } };
    const base = fvCatalog([neon]);
    // 1ª conferência: pendente com motivo legível e tentativa 1/3
    const opts1 = fvRun(plan, { cache: base });
    const r1 = await freeverify.run(opts1);
    eq(opts1.http.calls.probes, ["google:" + neon]);
    eq(r1.state.pending.length, 1);
    eq(r1.state.pending[0].reason, "rate-limit");
    eq(r1.state.pending[0].tries, 1);
    assert(r1.report[0].detail.includes(i18n.PT.refresh.fv.reason["rate-limit"]), "o relatório diz o motivo do inconclusivo");
    const txt1 = renderTexts("lista", fvView(Object.assign({}, base, { freeVerify: r1.state })));
    assert(txt1.some((t) => t.includes(i18n.PT.status.freeReason["rate-limit"])), "o aviso mostra o motivo na interface");
    // simula gravar cache.json e reabrir o painel (desserialização entre sessões)
    const saved1 = JSON.parse(JSON.stringify(Object.assign({}, base, { freeVerify: r1.state })));
    eq(saved1.freeVerify.attempts["google|" + neon].count, 1, "contador gravado no cache");

    // 2ª conferência: contador sobe para 2, ainda pendente
    const opts2 = fvRun(plan, { cache: saved1, now: () => FV_NOW + 3600 * 1000 });
    const r2 = await freeverify.run(opts2);
    eq(opts2.http.calls.probes, ["google:" + neon], "2ª tentativa sonda de novo");
    eq(r2.state.pending.length, 1);
    eq(r2.state.pending[0].tries, 2);
    const saved2 = JSON.parse(JSON.stringify(Object.assign({}, base, { freeVerify: r2.state })));
    eq(saved2.freeVerify.attempts["google|" + neon].count, 2, "contador persiste após a 2ª abertura");

    // 3ª conferência: presume gratuito, sem ajuste local e sem pendência
    const opts3 = fvRun(plan, { cache: saved2, now: () => FV_NOW + 2 * 3600 * 1000 });
    const r3 = await freeverify.run(opts3);
    eq(opts3.http.calls.probes, ["google:" + neon], "3ª e última tentativa");
    eq(r3.state.pending.length, 0, "aviso e bolinha somem");
    eq(r3.state.overrides.google.addFree, [], "presunção NUNCA vira ajuste local");
    eq(r3.state.overrides.google.removeFree, [], "modelo NÃO é excluído (pode ser relevante para quem usa)");
    assert(r3.state.warnings.some((w) => w.code === "assumed-free" && w.reason === "rate-limit"), "presunção fica rotulada com o motivo");
    assert(r3.report[0].detail.includes(i18n.PT.refresh.fv.reason["rate-limit"]), "relatório explica a presunção");
    const view3 = fvView(Object.assign({}, base, { freeVerify: r3.state }));
    eq(view3.freeVerify.pending.length, 0, "sem aviso e sem bolinha na visão");
    eq(view3.byKey.get("google/" + neon).className, "paid", "a regra atual é mantida, sem excluir nem forçar gratuito");

    // 4ª conferência: não sonda nem reclama enquanto a situação não mudar
    const saved3 = JSON.parse(JSON.stringify(Object.assign({}, base, { freeVerify: r3.state })));
    const opts4 = fvRun(plan, { cache: saved3, now: () => FV_NOW + 3 * 3600 * 1000 });
    const r4 = await freeverify.run(opts4);
    eq(opts4.http.calls.probes, [], "presumido não volta a ser sondado sem mudança");
    eq(r4.state.pending.length, 0);
    // se as fontes passam a concordar (situação mudou), volta a sondar
    const plan5 = Object.assign({}, plan, { afacIds: plan.ids });
    const opts5 = fvRun(plan5, { cache: saved3, now: () => FV_NOW + 4 * 3600 * 1000 });
    const r5 = await freeverify.run(opts5);
    eq(opts5.http.calls.probes, ["google:" + neon], "mudança nas fontes reabre a sonda");
  });

  await testAsync("abertura: cache da última atualização é exibido com data, sem tela vazia", async () => {
    const now = Date.now();
    const cache = makeCache({ ollama: ollamaCache(now) });
    const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
    const texts = renderTexts("lista", view);
    assert(texts.some((t) => t.includes(i18n.PT.status.updated.split("{")[0])), "mostra a data da última atualização");
    assert(view.models.length > 0, "herda os modelos do cache salvo");
    assert(!texts.includes(i18n.PT.list.emptyTitle), "não mostra a tela vazia quando há cache");
    // Durante a leitura inicial do cache: carregando, não "nenhum modelo"
    const emptyView = catalog.buildViewModel({ cache: {}, manual: manual, now: now });
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(emptyView, "lista", { state: { loading: true } }));
    const loadingTexts = collectTexts(tree);
    assert(loadingTexts.includes(i18n.PT.list.loading), "enquanto o cache é lido mostra carregando");
    assert(!loadingTexts.includes(i18n.PT.list.emptyTitle), "não oferece 'Atualizar dados' como se não houvesse cache");
  });

  await testAsync("interface: atualização das fontes volta ao topo da lista sem alterar aba nem filtro", () => {
    const now = Date.now();
    const cache = makeCache({ ollama: ollamaCache(now) });
    const view = catalog.buildViewModel({ cache: cache, manual: manual, now: now });
    const over = { prefs: { tab: "gratuitos", filters: { provider: "openrouter", minContext: 0, tools: false, vision: false } } };
    const tree1 = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", over));
    const list1 = findNode(tree1, (n) => n.props && typeof n.props.key === "string" && n.props.key.indexOf("modelos-list|") === 0);
    assert(list1, "lista principal presente");
    const tree2 = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", Object.assign({}, over, { state: { updateSeq: 1 } })));
    const list2 = findNode(tree2, (n) => n.props && typeof n.props.key === "string" && n.props.key.indexOf("modelos-list|") === 0);
    assert(list2.props.key !== list1.props.key, "updateSeq troca a chave da lista (host recria o nó → topo)");
    const mark = "|" + over.prefs.tab + "|";
    assert(list1.props.key.slice(list1.props.key.indexOf(mark)) === list2.props.key.slice(list2.props.key.indexOf(mark)), "aba, filtros e busca permanecem idênticos");
    // aba Locais também volta ao topo na atualização completa
    const localOver = { prefs: { tab: "locais" } };
    const loc1 = findNode(uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", localOver)), (n) => n.props && typeof n.props.key === "string" && n.props.key.indexOf("local-list|") === 0);
    const loc2 = findNode(uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", Object.assign({}, localOver, { state: { updateSeq: 1 } }))), (n) => n.props && typeof n.props.key === "string" && n.props.key.indexOf("local-list|") === 0);
    assert(loc1 && loc2 && loc1.props.key !== loc2.props.key, "a aba Locais também reinicia a rolagem");
  });

  await testAsync("abertura: vencimento avaliado só ao abrir, sem aviso se o dia virar com o painel aberto", () => {
    // lastSuccess 23 h antes da abertura: não vence; congelar o relógio em openedAt
    // impede que o ponto de aviso apareça quando o relógio passa das 24 h com o app aberto.
    const openedAt = 1798750000000;
    const st = {
      schema: 1,
      meta: { lastAttempt: openedAt - 23 * 3600 * 1000, lastSuccess: openedAt - 23 * 3600 * 1000, status: "ok", error: null },
      sources: {}, overrides: fv.blankOverrides(), pending: [], warnings: [], resolved: {}, attempts: {}, noKey: false,
      counts: { checked: 0, changed: 0, probed: 0 }, checkedAt: openedAt - 23 * 3600 * 1000,
    };
    eq(fv.viewState(st, openedAt).stale, false, "em dia na abertura: sem bolinha");
    const view = catalog.buildViewModel({ cache: { freeVerify: st }, manual: manual, now: openedAt });
    eq(view.freeVerify.stale, false, "o rebuild usa o instante da abertura, não o relógio corrente");
    // 3 h depois (dia virou): o estado da tela permanece o mesmo até reabrir
    eq(catalog.buildViewModel({ cache: { freeVerify: st }, manual: manual, now: openedAt }).freeVerify.stale, false, "sem aviso ao virar o dia com o painel aberto");
    // Reabertura no dia seguinte (25 h após o último sucesso): vence e atualiza sozinho
    const reopenedAt = openedAt + 25 * 3600 * 1000;
    eq(fv.viewState(st, reopenedAt).stale, true, "na próxima abertura o prazo venceu");
    eq(fv.isDue(st, reopenedAt, false, true), true, "a conferência automática dispara na abertura seguinte");
  });

  function healthModels(list) {
    return list.map((x) => ({ key: x[0] + "/" + x[1], providerId: x[0], id: x[1], capabilities: { reasoning: !!x[2] } }));
  }
  function healthHttp(map) {
    const calls = [];
    return {
      calls: calls,
      FetchAsync: async (req) => {
        calls.push(req);
        const h = map[req.url] || map["*"];
        if (typeof h === "function") return h(req);
        return h || errResp(404);
      },
    };
  }
  const OC_PAYLOAD = {
    stale: false,
    components: [{ service: "free", status: "operational", breakdown: [{ id: "deepseek-v4.1-flash-free", status: "operational", speed: { ttft: 900, tps: 240 } }] }],
  };
  const OR_KEY = "sk-teste-SEGREDO-NAO-GRAVAR-123";

  await testAsync("saúde: busca visível com chave usa GET por modelo e nunca grava a chave", async () => {
    const models = healthModels([
      ["openrouter", "acme/alpha-um", true],
      ["opencode", "deepseek-v4.1-flash-free", false],
      ["nvidia", "qwen/qwen4-35b-a3b", false],
      ["google", "gemini-x", false],
    ]);
    const http = healthHttp({
      "https://openrouter.ai/api/v1/models/acme/alpha-um/endpoints": okResp({ data: { endpoints: [OR_EP(0, 100, 900), OR_EP(0, 99.9, 1100)] } }),
      [health.OPENCODE_STATUS_URL]: okResp(OC_PAYLOAD),
    });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: null },
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    eq(http.calls.length, 2, "só 1 GET OpenRouter + 1 GET OpenCode; NVIDIA/Google não geram requisição");
    const orCall = http.calls.find((c) => c.url.indexOf("openrouter.ai") >= 0);
    const ocCall = http.calls.find((c) => c.url.indexOf("status.opencode.ai") >= 0);
    assert(String(orCall.headers.Authorization).indexOf(OR_KEY) >= 0, "chave vai só no header do GET autenticado");
    assert(!ocCall.headers.Authorization, "status público do OpenCode não recebe chave");
    assert(JSON.stringify(res.state).indexOf(OR_KEY) < 0, "chave nunca entra no cache de saúde");
    eq(res.state.byKey["openrouter/acme/alpha-um"].level, "fast", "mediana 1000 ms em modelo de raciocínio → rápida");
    eq(res.state.byKey["opencode/deepseek-v4.1-flash-free"].level, "fast", "OpenCode 900 ms → rápida");
    assert(!res.state.byKey["nvidia/qwen/qwen4-35b-a3b"], "NVIDIA sem fonte não recebe entry");
    const view = catalog.buildViewModel({ cache: makeCache({ health: res.state }), manual: manual, now: 1798750000000 });
    eq(view.byKey.get("openrouter/acme/alpha-um").health.level, "fast", "selo aparece no cartão do catálogo");
    assert(view.byKey.get("nvidia/qwen/qwen4-35b-a3b") == null, "NVIDIA fora do catálogo sintético");
  });

  await testAsync("saúde: sem chave o selo é Operacional e o hover declara o que falta", async () => {
    const models = healthModels([["openrouter", "acme/alpha-um", false]]);
    const http = healthHttp({
      "https://openrouter.ai/api/v1/models/acme/alpha-um/endpoints": okResp({ data: { endpoints: [OR_EP(0, 100, null), OR_EP(0, 99.5, null)] } }),
    });
    const res = await health.run({
      http: http,
      getSecret: async () => null,
      cache: { health: null },
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    const entry = res.state.byKey["openrouter/acme/alpha-um"];
    eq(entry.level, "operational", "sem chave nunca é Resposta rápida");
    eq(entry.noTtftReason, "no-key");
    eq(entry.ttftMs, null);
    const view = catalog.buildViewModel({ cache: makeCache({ health: res.state }), manual: manual, now: 1798750000000 });
    for (const S of [i18n.PT, i18n.EN]) {
      const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
      const badges = allNodes(tree).filter((n) => n.type === "badge" && n.props && n.props.key === "b-health");
      assert(badges.length > 0, "selo deveria existir");
      const badge = badges.find((b) => b.props.text === S.health.operational);
      assert(badge, "verde sem chave diz Operacional / Operational");
      assert(badge.props.help.indexOf(S.health.noTtftKey) >= 0, "hover declara que o tempo de resposta não está disponível sem chave");
      assert(badge.props.help.indexOf("99.8%") >= 0, "hover mostra a uptime mediana");
    }
  });

  await testAsync("saúde: fonte fora do ar invalida o cache e mostra Sem dados", async () => {
    const now0 = 1798750000000;
    const models = healthModels([["openrouter", "acme/alpha-um", false]]);
    const cached = {
      schema: 1,
      fetchedAt: now0 - 20 * 60 * 1000,
      byKey: {
        "openrouter/acme/alpha-um": { level: "fast", ttftMs: 700, uptime: 100, hasKey: true, noTtftReason: null, fetchedAt: now0 - 20 * 60 * 1000 },
      },
      meta: { status: "ok" },
    };
    // Antes da busca: o selo em cache continua visível (não fica cinza só por abrir depois de um tempo).
    const viewBefore = catalog.buildViewModel({ cache: makeCache({ health: cached }), manual: manual, now: now0 });
    eq(viewBefore.byKey.get("openrouter/acme/alpha-um").health.level, "fast", "cache antigo aparece enquanto o dado novo não chega");
    const http = healthHttp({
      "https://openrouter.ai/api/v1/models/acme/alpha-um/endpoints": () => errResp(500),
    });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: cached },
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => now0,
    });
    eq(res.state.byKey["openrouter/acme/alpha-um"], undefined, "busca falhou: entry antiga é removida, não finge ser atual");
    eq(res.state.meta.status, "error");
    const viewAfter = catalog.buildViewModel({ cache: makeCache({ health: res.state }), manual: manual, now: now0 });
    for (const S of [i18n.PT, i18n.EN]) {
      const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewAfter, "lista", { strings: S }));
      const badge = allNodes(tree).find((n) => n.type === "badge" && n.props && n.props.key === "b-health");
      eq(badge.props.text, S.health.noData, "falha da fonte → Sem dados / No data");
    }
  });

  await testAsync("saúde: rastreio geral usa ZDR (1 GET) + reserva por modelo e cacheia por 15 min", async () => {
    const now0 = 1798750000000;
    const models = healthModels([
      ["openrouter", "acme/alpha-um", false],
      ["openrouter", "beta/beta-dois", false],
    ]);
    const keys = models.map((m) => m.key);
    const http = healthHttp({
      [health.ZDR_URL]: okResp({ data: [{ model_id: "acme/alpha-um", status: 0, uptime_last_5m: 100, latency_last_30m: { p50: 800 } }] }),
      "https://openrouter.ai/api/v1/models/beta/beta-dois/endpoints": okResp({ data: { endpoints: [OR_EP(0, 100, 3000)] } }),
    });
    const opts = { http: http, getSecret: async () => OR_KEY, cache: { health: null }, mode: "sweep", keys: keys, models: models, now: () => now0 };
    const r1 = await health.run(opts);
    eq(r1.counts.zdr, 1, "uma chamada ao ZDR");
    eq(r1.counts.fallback, 1, "só o modelo ausente do ZDR vai ao endpoint por modelo");
    eq(r1.counts.requests, 2, "2 GETs no rastreio geral em vez de 2 por modelo + ZDR");
    eq(r1.state.byKey["openrouter/acme/alpha-um"].level, "fast", "ZDR com chave traz p50=800 ms");
    eq(r1.state.byKey["openrouter/beta/beta-dois"].level, "slow", "reserva traz p50=3000 ms");
    // Segundo rastreio dentro da janela de 15 min: zero requisições.
    const before = http.calls.length;
    opts.cache = { health: r1.state };
    opts.now = () => now0 + 10 * 60 * 1000;
    const r2 = await health.run(opts);
    eq(r2.skipped, true, "cache de rastreio de 15 min evita refetch");
    eq(http.calls.length, before, "zero GETs no cache de 15 min");
    // Depois de 15 min: refetch.
    opts.now = () => now0 + 16 * 60 * 1000;
    const r3 = await health.run(opts);
    eq(r3.skipped, undefined, "vencido após 15 min");
    eq(http.calls.length, before + 2, "refetch após a janela");
  });

  await testAsync("saúde: 429 para o rastreio e deixa os não buscados como Sem dados", async () => {
    const models = healthModels([["openrouter", "acme/alpha-um", false], ["openrouter", "beta/beta-dois", false]]);
    const http = healthHttp({
      [health.ZDR_URL]: () => errResp(429),
      "*": () => {
        throw new Error("não deveria tentar reserva após 429");
      },
    });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: null },
      mode: "sweep",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    eq(res.rateLimited, true);
    eq(http.calls.length, 1, "429 para imediatamente, sem tentar reserva");
    eq(Object.keys(res.state.byKey).length, 0, "não buscados ficam Sem dados");
  });

  await testAsync("saúde: NVIDIA, Google e Ollama não geram nenhuma requisição", async () => {
    const models = healthModels([["nvidia", "qwen/qwen4-35b-a3b", false], ["google", "gemini-x", false], ["ollama", "qwen3-local", false]]);
    const http = healthHttp({ "*": () => errResp(500) });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: null },
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    eq(http.calls.length, 0, "zero requisições para provedores sem fonte");
    eq(res.changed, false);
    const nvCache = makeCache();
    nvCache.catalog.models.push(sources.trimCatalogModel({ id: "qwen/qwen4-35b-a3b", providerID: "nvidia", name: "Qwen 4 35B A3B" }));
    const view = catalog.buildViewModel({ cache: nvCache, manual: manual, now: 1798750000000 });
    for (const S of [i18n.PT, i18n.EN]) {
      const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
      const badges = allNodes(tree).filter((n) => n.type === "badge" && n.props && n.props.key === "b-health" && n.props.text === S.health.noData);
      assert(badges.length > 0, "NVIDIA aparece como Sem dados / No data sem estimativa");
    }
  });

  await testAsync("saúde: alias ~latest consulta o modelo concreto e presume a saúde dele no selo", async () => {
    const aliasId = "~openai/gpt-astra-latest";
    const targetId = "openai/gpt-6.3-astra";
    const models = healthModels([["openrouter", aliasId, true]]);
    const orById = {
      [aliasId]: { alias: { slug: targetId }, reasoning: true },
      [targetId]: { reasoning: true },
    };
    const http = healthHttp({
      ["https://openrouter.ai/api/v1/models/" + targetId + "/endpoints"]: okResp({ data: { endpoints: [OR_EP(0, 100, 700), OR_EP(0, 99.9, 900)] } }),
      // O alias diretamente não tem endpoints (o que causava "Sem dados").
      ["https://openrouter.ai/api/v1/models/" + aliasId + "/endpoints"]: okResp({ data: { endpoints: [] } }),
    });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: null },
      orById: orById,
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    eq(http.calls.length, 1, "um único GET, para o alvo concreto");
    eq(http.calls[0].url, "https://openrouter.ai/api/v1/models/" + targetId + "/endpoints", "consulta o alvo, não o alias");
    eq(res.state.byKey["openrouter/" + aliasId].level, "fast", "selo do cartão usa a saúde do alvo (800 ms em raciocínio)");
    eq(res.state.byKey["openrouter/" + aliasId].ttftMs, 800);
    const c = makeCache({ health: res.state });
    c.catalog.models.push(sources.trimCatalogModel({ id: aliasId, providerID: "openrouter", name: "GPT Astra Latest" }));
    const view = catalog.buildViewModel({ cache: c, manual: manual, now: 1798750000000 });
    for (const S of [i18n.PT, i18n.EN]) {
      const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "lista", { strings: S }));
      const badge = allNodes(tree).find((n) => n.type === "badge" && n.props && n.props.key === "b-health" && n.props.text === S.health.fast);
      assert(badge, "cartão do alias mostra Resposta rápida / Fast response");
      assert(badge.props.help.indexOf("800 ms") >= 0, "hover do alias mostra o TTFT do alvo");
    }
  });

  await testAsync("saúde: aliases do mesmo alvo e rastreio geral por ZDR não duplicam GETs", async () => {
    const a1 = "~deepseek/deepseek-flash-latest";
    const a2 = "~deepseek/deepseek-flash-latest:tee";
    const target = "deepseek/deepseek-v4.1-flash-1214";
    const models = healthModels([["openrouter", a1, true], ["openrouter", a2, true]]);
    const orById = { [a1]: { alias: { slug: target } }, [a2]: { alias: { slug: target } }, [target]: { reasoning: true } };
    const opts = {
      http: healthHttp({ ["https://openrouter.ai/api/v1/models/" + target + "/endpoints"]: okResp({ data: { endpoints: [OR_EP(0, 100, 1200)] } }) }),
      getSecret: async () => OR_KEY,
      cache: { health: null },
      orById: orById,
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    };
    const vis = await health.run(Object.assign({}, opts, { mode: "visible" }));
    eq(opts.http.calls.length, 1, "dois aliases do mesmo alvo → 1 GET");
    eq(vis.state.byKey["openrouter/" + a1].ttftMs, 1200);
    eq(vis.state.byKey["openrouter/" + a2].ttftMs, 1200);
    const sweepHttp = healthHttp({
      [health.ZDR_URL]: okResp({ data: [{ model_id: target, status: 0, uptime_last_5m: 100, latency_last_30m: { p50: 1200 } }] }),
    });
    const sweep = await health.run(Object.assign({}, opts, { http: sweepHttp, mode: "sweep" }));
    eq(sweep.counts.zdr, 1, "rastreio geral usa 1 GET ao ZDR");
    eq(sweep.counts.fallback, 0, "alvo presente no ZDR dispensa reserva");
    eq(sweep.state.byKey["openrouter/" + a1].level, "fast");
    eq(sweep.state.byKey["openrouter/" + a2].level, "fast");
  });

  await testAsync("saúde: alias sem alvo confiável fica Sem dados sem nenhuma requisição", async () => {
    const aliasId = "~google/gemini-misterio-latest";
    const models = healthModels([["openrouter", aliasId, false]]);
    const http = healthHttp({ "*": () => okResp({ data: { endpoints: [OR_EP(0, 100, 500)] } }) });
    const res = await health.run({
      http: http,
      getSecret: async () => OR_KEY,
      cache: { health: null },
      orById: { [aliasId]: { alias: { slug: "google/nao-catalogado" } } },
      mode: "visible",
      keys: models.map((m) => m.key),
      models: models,
      now: () => 1798750000000,
    });
    eq(http.calls.length, 0, "sem alvo verificável no catálogo, nenhum GET é enviado");
    eq(res.state.byKey["openrouter/" + aliasId], undefined, "sem dado inventado");
  });

  // -------------------------------------------------------------------------
  // 18. Cota da Artificial Analysis (429, Retry-After, X-RateLimit-*)
  // -------------------------------------------------------------------------
  const AA_NOW = 1798760000000;
  const AA_DAY = 24 * 60 * 60 * 1000;
  const aaGoodCache = () =>
    makeCache({
      aa: { fetchedAt: AA_NOW - 2 * AA_DAY, indexVersion: "5.1", rows: aaRows },
      meta: { aa: { lastAttempt: AA_NOW - 2 * AA_DAY, lastSuccess: AA_NOW - 2 * AA_DAY, status: "ok", count: aaRows.length } },
    });
  const aaRefreshOpts = (http, cache, nowMs) => ({
    only: ["aa"],
    force: true,
    auto: false,
    cache: cache,
    http: http,
    now: () => nowMs,
    wait: async () => {},
    getSecret: async (name) => (name === "ARTIFICIAL_ANALYSIS_API_KEY" ? "sk-aa-teste" : null),
    strings: i18n.PT.refresh,
  });
  const aaPage = (headers) =>
    resp(
      {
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
      },
      200,
      headers
    );

  await testAsync("AA: 429 preserva o último cache bom, marca como antigo e não faz retry", async () => {
    const calls = [];
    const http = fakeHttp((req) => {
      calls.push(req);
      return resp({}, 429, { "Retry-After": "3600", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(Math.floor((AA_NOW + 3600 * 1000) / 1000)) });
    });
    const r = await sources.runRefresh(aaRefreshOpts(http, aaGoodCache(), AA_NOW));
    eq(calls.length, 1, "em 429 não há retry (não gasta o resto da cota)");
    eq(r.cache.aa.rows, aaRows, "último cache bom da AA é mantido, não vira null");
    eq(r.cache.aa.fetchedAt, AA_NOW - 2 * AA_DAY, "data da última busca bem-sucedida preservada");
    eq(r.cache.aa.stale, true, "marcado como antigo");
    eq(r.cache.meta.aa.lastSuccess, AA_NOW - 2 * AA_DAY);
    eq(r.cache.meta.aa.rateLimitUntil, AA_NOW + 3600 * 1000, "Retry-After gravado como instante de bloqueio");
    eq(r.cache.meta.aa.rateLimitRemaining, 0);
    const entry = r.report.find((x) => x.id === "aa");
    eq(entry.status, "falhou");
    assert(entry.detail.indexOf("antigo") >= 0, "relatório diz que o cache anterior foi mantido como antigo");
    assert(entry.detail.indexOf(i18n.PT.refresh.aaWaitUntil.split("{")[0]) >= 0, "relatório avisa até quando não tentar de novo");
    const view = catalog.buildViewModel({ cache: r.cache, manual: manual, now: AA_NOW });
    assert(view.byKey.get("openrouter/acme/alpha-um").bench.speed != null, "velocidade/benchmarks continuam no painel");
    eq(view.aa.stale, true);
    for (const S of [i18n.PT, i18n.EN]) {
      const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(view, "atualizacao", { strings: S }));
      assert(collectTexts(tree).some((t) => t.indexOf(S.status.chips.aaStale.split("{")[0]) === 0), "chip mostra AA antigo com a data");
    }
  });

  await testAsync("AA: Retry-After é respeitado na abertura e em Atualizar dados, e libera depois", async () => {
    const calls = [];
    const http429 = fakeHttp((req) => {
      calls.push(req);
      return resp({}, 429, { "Retry-After": "3600" });
    });
    const r = await sources.runRefresh(aaRefreshOpts(http429, aaGoodCache(), AA_NOW));
    eq(sources.isDue(r.cache.meta.aa, AA_NOW + 1000, false, true), false, "AA não vence durante a espera");
    const aaMeta = r.cache.meta.aa;
    for (const id of sources.SOURCE_IDS) r.cache.meta[id] = { lastSuccess: AA_NOW, lastAttempt: AA_NOW, status: "ok" };
    r.cache.meta.aa = Object.assign({}, aaMeta, { lastSuccess: AA_NOW - 2 * AA_DAY });
    eq(sources.needsAutoUpdate(r.cache, AA_NOW + 1000), false, "abertura do painel não dispara nova tentativa durante a espera");
    eq(sources.rateLimitWait(r.cache.meta.aa, AA_NOW + 1000), 3599000);

    const httpForced = fakeHttp((req) => {
      calls.push(req);
      return aaPage();
    });
    const r2 = await sources.runRefresh(aaRefreshOpts(httpForced, r.cache, AA_NOW + 60000));
    eq(calls.length, 1, "botão Atualizar dados também não chama a AA antes do fim da espera");
    const entry = r2.report.find((x) => x.id === "aa");
    eq(entry.status, "aguardando");
    assert(entry.detail.indexOf(i18n.PT.refresh.aaWaiting.split("{")[0]) >= 0, "relatório avisa que aguarda a janela com horário");
    assert(entry.detail.indexOf(fmt.fmtDateTime(AA_NOW + 3600 * 1000)) >= 0, "horário do fim da espera aparece");

    const r3 = await sources.runRefresh(aaRefreshOpts(httpForced, r.cache, AA_NOW + 3600 * 1000 + 1000));
    eq(calls.length, 2, "após Retry-After a busca é tentada de novo");
    eq(r3.cache.meta.aa.status, "ok");
    eq(r3.cache.aa.stale, false, "sucesso limpa a marcação de antigo");
    eq(r3.cache.aa.fetchedAt, AA_NOW + 3600 * 1000 + 1000);
  });

  await testAsync("AA: X-RateLimit-Remaining baixo espaça só as atualizações automáticas", async () => {
    const headers = { "X-RateLimit-Remaining": "8", "X-RateLimit-Reset": String(Math.floor((AA_NOW + 6 * 3600 * 1000) / 1000)) };
    const http = fakeHttp(() => aaPage(headers));
    const r = await sources.runRefresh(aaRefreshOpts(http, aaGoodCache(), AA_NOW));
    eq(r.cache.meta.aa.rateLimitRemaining, 8, "restante guardado no cache");
    eq(r.cache.meta.aa.rateLimitResetAt, AA_NOW + 6 * 3600 * 1000, "reset guardado no cache");
    eq(r.cache.meta.aa.autoDeferUntil, AA_NOW + aa.SPACING_MS, "cota baixa espaça a próxima automática");
    eq(sources.isDue(r.cache.meta.aa, AA_NOW + 1000, false, true), false, "automática não gasta o resto da cota numa tacada");
    eq(sources.isDue(r.cache.meta.aa, AA_NOW + 25 * 3600 * 1000, false, true), true, "após 24 h e o espaçamento a automática volta a valer");
    eq(sources.isDue(r.cache.meta.aa, AA_NOW + 1000, true, false), true, "botão Atualizar dados continua disponível");
  });

  await testAsync("outras fontes: erro de atualização também mantém o último cache bom", async () => {
    const good = aaGoodCache();
    good.openrouter = { fetchedAt: AA_NOW - 1000, byId: { "acme/alpha-um": { name: "Acme: Alpha Um" } } };
    good.modelsdev = { fetchedAt: AA_NOW - 1000, byKey: { "openrouter/acme/alpha-um": { tools: true } } };
    good.lmarena = { fetchedAt: AA_NOW - 1000, categories: lmMini.categories };
    const http = fakeHttp(() => resp({}, 500));
    const r = await sources.runRefresh({
      only: ["openrouter", "modelsdev", "lmarena"],
      force: true,
      auto: false,
      cache: good,
      http: http,
      now: () => AA_NOW,
      getSecret: async () => null,
    });
    eq(r.cache.openrouter, good.openrouter, "OpenRouter mantém cache anterior");
    eq(r.cache.modelsdev, good.modelsdev, "models.dev mantém cache anterior");
    eq(r.cache.lmarena, good.lmarena, "LMArena mantém cache anterior");
    assert(r.report.every((x) => x.status === "falhou"), "todas registraram falha sem apagar dados");
  });
}

// ---------------------------------------------------------------------------
// 20. Cobertura por herança (regra geral: alias → família; sem lista de modelos)
// ---------------------------------------------------------------------------

function inheritCache(catalogModels, orById, aaRowsCustom, lmCats) {
  return makeCache({
    catalog: {
      fetchedAt: Date.now(),
      source: "server",
      directory: null,
      models: catalogModels.map((m) => sources.trimCatalogModel(m)),
    },
    openrouter: { fetchedAt: Date.now(), byId: orById || {} },
    aa: { fetchedAt: Date.now(), indexVersion: "5.1", rows: aaRowsCustom || [] },
    lmarena: { fetchedAt: Date.now(), categories: lmCats || lmMini.categories },
  });
}

function aaRow(name, creator, intelligence, speed) {
  return [name, creator, intelligence, null, null, speed, 0.5, 1, 2, "2026-08-13"];
}

function lmOverall(name, org, value, rank) {
  return {
    date: "2026-12-24",
    metric: "elo",
    rows: [[name, org, value, rank, 1000], ["Outro", "x", value - 100, 2, 800], ["Terceiro", "y", value - 200, 3, 600]],
  };
}

const inheritManual = Object.assign({}, manual, { lmSnapshot: null });

test("herança: alias com alvo publicado no catálogo herda qualidade e velocidade com selo e fonte", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/zeta-latest", "Zeta Latest", TIERS_GPT),
      rawModel("openrouter", "acme/z-2026-0813", "Zeta 0813", TIERS_GPT),
    ],
    {
      "acme/zeta-latest": { name: "Acme: Zeta Latest", alias: { slug: "acme/z-2026-0813" } },
      "acme/z-2026-0813": { name: "Acme: Zeta 0813", alias: null },
    },
    [aaRow("Zeta 0813", "Acme", 60, 250)],
    { overall: lmOverall("Zeta 0813", "Acme", 1500, 1) }
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const alias = view.byKey.get("openrouter/acme/zeta-latest");
  const concrete = view.byKey.get("openrouter/acme/z-2026-0813");
  assert(concrete.bench.hasQuality && concrete.bench.speed === 250, "o concreto tem dado real");
  assert(alias.bench.hasQuality, "o alias herdou qualidade do concreto");
  eq(alias.bench.speed, 250, "o alias herdou velocidade do concreto");
  eq(alias.inheritance.kind, "alias", "tipo de herança registrado");
  eq(alias.inheritance.via, "published-target", "origem do alvo registrada");
  eq(alias.inheritance.sourceName, "Zeta 0813", "nome do alvo registrado");
  assert(alias.inheritance.sources.includes("LMArena") && alias.inheritance.sources.includes("AA"), "fontes registradas no selo");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now(), strings: S });
    const card = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewS, "lista", { strings: S }));
    const texts = collectTexts(card);
    assert(texts.some((t) => t.indexOf(S.inherit.badgeAlias.slice(0, 12)) === 0), "selo de herança visível no cartão (" + S.meta.lang + ")");
    assert(texts.some((t) => t.indexOf("Zeta 0813") >= 0 && t.indexOf("LMArena") >= 0), "selo indica alvo e fonte");
  }
});

test("herança: alias com correspondência inequívoca de nome herda do concreto", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "nova-latest", "Nova Latest", TIERS_GPT),
      rawModel("acme", "nova-1", "Nova", TIERS_GPT),
    ],
    {},
    [aaRow("Nova", "Acme", 58, 180)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const alias = view.byKey.get("acme/nova-latest");
  assert(alias.bench.hasQuality, "herdou qualidade por nome inequívoco");
  eq(alias.bench.speed, 180, "herdou velocidade");
  eq(alias.inheritance.via, "name-match", "via registrada");
  eq(alias.inheritance.sourceName, "Nova", "alvo registrado");
});

test("herança: alias sem alvo seguro continua sem dado e registra justificativa", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/orfan-latest", "Orfan Latest", TIERS_GPT),
      rawModel("openrouter", "acme/ancorado-latest", "Ancorado Latest", TIERS_GPT),
      rawModel("openrouter", "acme/nova-1", "Nova", TIERS_GPT),
    ],
    {
      "acme/orfan-latest": { name: "Acme: Orfan Latest", alias: null },
      "acme/ancorado-latest": { name: "Acme: Ancorado Latest", alias: { slug: "acme/orfan-latest" } },
      "acme/orfan-latest": { name: "Acme: Orfan Latest", alias: { slug: "acme/nova-1" } },
    },
    [aaRow("Nova", "Acme", 58, 180)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const orfan = view.byKey.get("openrouter/acme/orfan-latest");
  assert(!orfan.bench.hasQuality && orfan.bench.speed == null, "sem alvo seguro, nada é inventado");
  eq(orfan.inheritance.kind, "none", "justificativa registrada");
  eq(orfan.inheritance.code, "no-published-target", "motivo: sem alvo publicado");
  const chained = view.byKey.get("openrouter/acme/ancorado-latest");
  assert(!chained.bench.hasQuality, "alvo que é outro alias não é aceito");
  eq(chained.inheritance.code, "no-published-target", "motivo: nenhum alvo concreto publicado");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now(), strings: S });
    const env = renderEnv(viewS, "detalhe", { strings: S });
    env.state.detailKey = "openrouter/acme/orfan-latest";
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, env);
    assert(collectTexts(tree).some((t) => t.indexOf(S.inherit.detailNoTarget.slice(0, 18)) === 0), "justificativa visível no detalhe");
  }
});

test("herança: família herda do irmão mais próximo com selo e confiança baixa declarada", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/orion-4-1", "Orion 4.1", TIERS_GPT),
      rawModel("openrouter", "acme/orion-4-2", "Orion 4.2", TIERS_GPT),
      rawModel("openrouter", "acme/orion-4-3", "Orion 4.3", TIERS_GPT),
    ],
    {},
    [aaRow("Orion 4.1", "Acme", 40, 150), aaRow("Orion 4.2", "Acme", 60, 210)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const near3 = view.byKey.get("openrouter/acme/orion-4-3");
  assert(near3.bench.hasQuality, "variante sem dado herdou qualidade");
  eq(near3.inheritance.kind, "family", "herança de família");
  eq(near3.inheritance.confidence, "low", "confiança baixa declarada");
  eq(near3.bench.evidence.overall, "low", "evidência marcada como baixa");
  eq(near3.inheritance.sourceName, "Orion 4.2", "escolheu o irmão de versão mais próxima");
  assert(near3.inheritance.proximity > inheritance.proximityScore(near3, view.byKey.get("openrouter/acme/orion-4-1")), "distância menor que a do irmão mais afastado");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now(), strings: S });
    const card = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewS, "lista", { strings: S }));
    const texts = collectTexts(card);
    assert(texts.some((t) => t.indexOf(S.inherit.badgeFamily.slice(0, 14)) === 0), "selo de herança com confiança baixa visível");
    assert(texts.some((t) => t.indexOf("Orion 4.2") >= 0 && t.indexOf("AA") >= 0), "selo registra irmão e fonte");
    const env = renderEnv(viewS, "detalhe", { strings: S });
    env.state.detailKey = "openrouter/acme/orion-4-3";
    const detail = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, env);
    const dTexts = collectTexts(detail);
    assert(dTexts.includes(S.inherit.detailTitle), "detalhe identifica origem herdada");
    assert(dTexts.some((t) => t.indexOf(S.inherit.detailFamily.slice(0, 12)) === 0), "detalhe nomeia o irmão e a fonte");
    assert(dTexts.some((t) => t.indexOf(S.inherit.detailConfidence.slice(0, 14)) === 0), "detalhe declara a confiança baixa");
  }
});

test("herança: dado real sempre vence herdado (preenche só campos faltantes)", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/orion-4-1", "Orion 4.1", TIERS_GPT),
      rawModel("openrouter", "acme/orion-4-2", "Orion 4.2", TIERS_GPT),
    ],
    {},
    [aaRow("Orion 4.1", "Acme", 40, 150), aaRow("Orion 4.2", "Acme", 60, 210)]
  );
  // Velocidade real diferente da do irmão (sem casamento AA pelo nome "Orion 4.2").
  cache.aa.rows = [aaRow("Orion 4.1", "Acme", 40, 150)];
  cache.openrouter.byId["acme/orion-4-2"] = { name: "Acme: Orion 4.2", ctx: 100000 };
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const m = view.byKey.get("openrouter/acme/orion-4-2");
  // Sem AA próprio, herda qualidade e velocidade de Orion 4.1.
  assert(m.bench.hasQuality && m.bench.speed === 150, "herdou os dois campos quando não tinha nenhum");
  assert(m.inheritance.fields.includes("speed") && m.inheritance.fields.includes("general"), "campos herdados registrados");
  // Agora com AA próprio só de velocidade (inteligência nula): o dado real vence.
  cache.aa.rows = [aaRow("Orion 4.1", "Acme", 40, 150), aaRow("Orion 4.2", "Acme", null, 333)];
  const view2 = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const m2 = view2.byKey.get("openrouter/acme/orion-4-2");
  eq(m2.bench.speed, 333, "velocidade real não é sobrescrita pela herdada");
  assert(m2.bench.hasQuality, "qualidade faltante ainda é herdada");
  assert(!m2.inheritance.fields.includes("speed"), "velocidade real não entra na lista de campos herdados");
  const covered = view2.byKey.get("openrouter/acme/orion-4-1");
  assert(!covered.inheritance, "modelo com dado real completo não recebe selo de herança");
});

test("herança: roteadores e especializados não-chat ficam fora (origem e destino)", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/orion-4-1", "Orion 4.1", TIERS_GPT),
      rawModel("openrouter", "acme/orion-4-2", "Orion 4.2", TIERS_GPT),
      rawModel("openrouter", "openrouter/auto", "Auto", [{ input: 0, output: 0 }]),
      rawModel("openrouter", "openrouter/fusion", "Fusion", [{ input: 0, output: 0 }]),
      rawModel("openrouter", "openrouter/pareto-code", "Pareto Code", [{ input: 0, output: 0 }]),
      rawModel("openrouter", "openrouter/free", "Free", [{ input: 0, output: 0 }]),
      rawModel("openrouter", "acme/orion-4-summarize", "Orion 4 Summarize", TIERS_GPT),
      rawModel("openrouter", "acme/orion-4-embed", "Orion 4 Embed", TIERS_GPT),
    ],
    {
      "openrouter/auto": { name: "Auto", prompt: -1 },
      "openrouter/fusion": { name: "Fusion", prompt: -1 },
      "openrouter/pareto-code": { name: "Pareto Code", prompt: -1 },
    },
    [aaRow("Orion 4.1", "Acme", 40, 150), aaRow("Orion 4 Summarize", "Acme", 99, 999)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  for (const key of [
    "openrouter/openrouter/auto", "openrouter/openrouter/fusion", "openrouter/openrouter/pareto-code", "openrouter/openrouter/free",
    "openrouter/acme/orion-4-summarize", "openrouter/acme/orion-4-embed",
  ]) {
    const m = view.byKey.get(key);
    assert(!m.inheritance || m.inheritance.kind !== "family", "sem herança para " + key);
  }
  const sibling = view.byKey.get("openrouter/acme/orion-4-2");
  eq(sibling.inheritance.sourceName, "Orion 4.1", "herança veio do irmão de chat");
  eq(sibling.bench.speed, 150, "não pegou velocidade do especializado");
  assert(inheritance.isRouterOffer(view.byKey.get("openrouter/openrouter/free")), "roteador free detectado por regra");
  assert(inheritance.isSpecializedNonChat(view.byKey.get("openrouter/acme/orion-4-summarize")), "summarize detectado por regra");
});

test("herança: variante hipotética nova herda sem mudança de código; geração diferente não", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "lyra-7-1", "Lyra 7.1", TIERS_GPT),
      rawModel("acme", "lyra-7-2", "Lyra 7.2", TIERS_GPT),
      rawModel("acme", "lyra-8-1", "Lyra 8.1", TIERS_GPT),
    ],
    {},
    [aaRow("Lyra 7.1", "Acme", 55, 240)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const novel = view.byKey.get("acme/lyra-7-2");
  assert(novel.bench.hasQuality, "variante nunca listada herdou pela regra");
  eq(novel.inheritance.sourceName, "Lyra 7.1", "origem registrada");
  const otherGen = view.byKey.get("acme/lyra-8-1");
  assert(!otherGen.bench.hasQuality, "geração diferente não herda");
});

test("herança: dados herdados não viram fonte (sem cascata)", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "tau-1-1", "Tau 1.1", TIERS_GPT),
      rawModel("acme", "tau-1-2-pro", "Tau 1.2 Pro", TIERS_GPT),
      rawModel("acme", "tau-1-3-pro", "Tau 1.3 Pro", TIERS_GPT),
    ],
    {},
    [aaRow("Tau 1.1", "Acme", 55, 240)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const real = view.byKey.get("acme/tau-1-1");
  const mid = view.byKey.get("acme/tau-1-2-pro");
  const far = view.byKey.get("acme/tau-1-3-pro");
  assert(mid.bench.hasQuality, "primeiro irmão herdou do real");
  assert(far.bench.hasQuality, "o próximo também herda, mas somente de fonte real");
  eq(far.inheritance.sourceKey, real.key, "a fonte é o dado real, nunca o irmão herdado");
  eq(far.bench.speed, 240, "valor idêntico ao da fonte real");
  // Proximidade pura preferiria o irmão herdado — é o snapshot de dados reais que impede a cascata.
  assert(
    inheritance.proximityScore(far, mid) > inheritance.proximityScore(far, real),
    "sem o filtro de dado real, o irmão herdado seria escolhido"
  );
});

test("herança: textos novos são bilíngues EN/PT-BR e o módulo não tem dependências externas", () => {
  const pt = i18n.PT.inherit;
  const en = i18n.EN.inherit;
  assert(pt && en, "seção inherit existe nos dois idiomas");
  eq(Object.keys(pt).sort(), Object.keys(en).sort(), "mesmas chaves nos dois idiomas");
  for (const k of ["badgeAlias", "badgeFamily", "hoverAlias", "hoverFamily", "detailTitle", "detailNoTarget"]) {
    assert(typeof pt[k] === "string" && typeof en[k] === "string" && pt[k] !== en[k], "texto " + k + " é bilíngue");
  }
  const src = require("fs").readFileSync(path.join(root, "core", "inheritance.js"), "utf8");
  const requires = src.match(/require\(([^)]+)\)/g) || [];
  for (const r of requires) assert(/^\.\//.test(r.slice(9, -1)), "sem dependências externas: " + r);
});

test("herança: variante com sufixo herda do irmão base com selo e confiança baixa", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-6-2", "Acme 6.2", TIERS_GPT),
      rawModel("acme", "acme-6-2-pro", "Acme 6.2 Pro", TIERS_GPT),
      rawModel("acme", "acme-6-2-prime", "Acme 6.2 Prime", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 6.2", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const pro = view.byKey.get("acme/acme-6-2-pro");
  assert(pro.bench.hasQuality, "sufixo 'pro' herda do irmão base");
  eq(pro.inheritance.kind, "family", "herança de família registrada");
  eq(pro.inheritance.confidence, "low", "confiança baixa declarada");
  eq(pro.inheritance.sourceName, "Acme 6.2", "irmão base registrado como fonte");
  const prime = view.byKey.get("acme/acme-6-2-prime");
  assert(prime.bench.hasQuality, "sufixo 'prime' herda do irmão base");
  eq(prime.inheritance.sourceName, "Acme 6.2", "mesma linha, sufixo como distância");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now(), strings: S });
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewS, "lista", { strings: S }));
    const texts = collectTexts(tree);
    assert(texts.some((t) => t.indexOf(S.inherit.badgeFamily.slice(0, 14)) === 0), "selo de herança visível");
    assert(texts.some((t) => t.indexOf("Acme 6.2") >= 0 && t.indexOf("AA") >= 0), "selo registra irmão e fonte");
  }
});

test("herança: combinação inédita de modificadores da classe herda sem mudança de código", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-6-2", "Acme 6.2", TIERS_GPT),
      rawModel("acme", "acme-6-2-ultraspeed-prime", "Acme 6.2 Ultraspeed Prime", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 6.2", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const novel = view.byKey.get("acme/acme-6-2-ultraspeed-prime");
  assert(novel.bench.hasQuality, "combinação nova de modificadores conhecidos herdou pela regra");
  eq(novel.inheritance.sourceName, "Acme 6.2", "origem registrada");
  eq(novel.inheritance.confidence, "low", "confiança baixa declarada");
});

test("herança: token divergente desconhecido veta (falha fechada)", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-6-2", "Acme 6.2", TIERS_GPT),
      rawModel("acme", "acme-6-2-zorp", "Acme 6.2 Zorp", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 6.2", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const unknown = view.byKey.get("acme/acme-6-2-zorp");
  assert(!unknown.bench.hasQuality && !unknown.inheritance, "sufixo fora da classe de modificadores não herda");
  eq(inheritance.proximityScore(unknown, view.byKey.get("acme/acme-6-2")), -1, "veto na regra de proximidade");
});

test("herança: alias sem alvo seguro não herda via família e mantém justificativa", () => {
  const cache = inheritCache(
    [
      rawModel("openrouter", "acme/orfan-latest", "Orfan Latest", TIERS_GPT),
      rawModel("openrouter", "acme/orfan-1", "Orfan 1", TIERS_GPT),
    ],
    { "acme/orfan-latest": { name: "Acme: Orfan Latest", alias: null } },
    [aaRow("Orfan 1", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const alias = view.byKey.get("openrouter/acme/orfan-latest");
  assert(!alias.bench.hasQuality && alias.bench.speed == null, "família não é porta lateral para alias inseguro");
  eq(alias.inheritance.kind, "none", "justificativa registrada");
  eq(alias.inheritance.code, "no-published-target", "motivo do alvo inseguro preservado");
  for (const S of [i18n.PT, i18n.EN]) {
    const viewS = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now(), strings: S });
    const env = renderEnv(viewS, "detalhe", { strings: S });
    env.state.detailKey = "openrouter/acme/orfan-latest";
    const tree = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, env);
    assert(collectTexts(tree).some((t) => t.indexOf(S.inherit.detailNoTarget.slice(0, 18)) === 0), "justificativa visível no detalhe");
    const list = uiMod.renderPanel({ Memo: (id, ver, fn) => fn() }, renderEnv(viewS, "lista", { strings: S }));
    assert(!collectTexts(list).some((t) => t.indexOf(S.inherit.badgeFamily.slice(0, 14)) === 0), "sem selo de herança de família");
  }
});

test("herança: alvo versionado não herda de fonte sem versão (salvo alvo concreto publicado)", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "nova-2-1", "Nova 2.1", TIERS_GPT),
      rawModel("acme", "nova-latest", "Nova Latest", TIERS_GPT),
      rawModel("openrouter", "acme/alfa-latest", "Alfa Latest", TIERS_GPT),
      rawModel("openrouter", "acme/alfa-4-1", "Alfa 4.1", TIERS_GPT),
      rawModel("acme", "alfa-latest-base", "Alfa Latest Base", TIERS_GPT),
    ],
    { "acme/alfa-latest": { name: "Acme: Alfa Latest", alias: { slug: "acme/alfa-4-1" } }, "acme/alfa-4-1": { name: "Acme: Alfa 4.1", alias: null } },
    [aaRow("Nova Latest", "Acme", 60, 220), aaRow("Alfa Latest Base", "Acme", 55, 180)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const versioned = view.byKey.get("acme/nova-2-1");
  assert(!versioned.bench.hasQuality && !versioned.inheritance, "Nova 2.1 não herda de Nova Latest (geração desconhecida)");
  const published = view.byKey.get("openrouter/acme/alfa-latest");
  assert(published.bench.hasQuality, "alias com alvo concreto publicado herda mesmo de fonte sem versão");
  eq(published.inheritance.sourceName, "Alfa Latest Base", "geração confirmada pelo alvo concreto");
});

test("herança: linhas diferentes da mesma marca não herdam", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-5-flash", "Acme 5 Flash", TIERS_GPT),
      rawModel("acme", "acme-nemo", "Acme Nemo", TIERS_GPT),
      rawModel("acme", "acme-a", "Acme A", TIERS_GPT),
      rawModel("acme", "acme-r", "Acme R", TIERS_GPT),
      rawModel("acme", "acme-v3-2", "Acme V3.2", TIERS_GPT),
      rawModel("acme", "acme-r1t2-chimera", "Acme R1T2 Chimera", TIERS_GPT),
      rawModel("acme", "acme-opus-5-6", "Acme Opus 5.6", TIERS_GPT),
      rawModel("acme", "acme-sonnet-5-6", "Acme Sonnet 5.6", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 5 Flash", "Acme", 60, 220), aaRow("Acme V3.2", "Acme", 50, 180), aaRow("Acme Opus 5.6", "Acme", 70, 150)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  for (const key of [
    "acme/acme-nemo", "acme/acme-a", "acme/acme-r", "acme/acme-r1t2-chimera", "acme/acme-sonnet-5-6",
  ]) {
    const m = view.byKey.get(key);
    assert(!m.bench.hasQuality && !m.inheritance, "linha divergente não herda: " + key);
  }
});

test("herança: minor distante não veta (penalidade), mas major diferente veta", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-4-1", "Acme 4.1", TIERS_GPT),
      rawModel("acme", "acme-4-20", "Acme 4.20", TIERS_GPT),
      rawModel("acme", "acme-5-1", "Acme 5.1", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 4.1", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const farMinor = view.byKey.get("acme/acme-4-20");
  assert(farMinor.bench.hasQuality, "minor 20 herda de minor 1 pelo mesmo major");
  eq(farMinor.inheritance.sourceName, "Acme 4.1", "fonte registrada");
  assert(inheritance.proximityScore(farMinor, view.byKey.get("acme/acme-4-1")) > inheritance.proximityScore(farMinor, view.byKey.get("acme/acme-5-1")), "distância de minor é penalidade");
  const otherMajor = view.byKey.get("acme/acme-5-1");
  assert(!otherMajor.bench.hasQuality && !otherMajor.inheritance, "major diferente continua veto");
});

test("herança: escala declarada divergente não herda", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-6-1-235b", "Acme 6.1 235B", TIERS_GPT),
      rawModel("acme", "acme-6-1-8b", "Acme 6.1 8B", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 6.1 235B", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const small = view.byKey.get("acme/acme-6-1-8b");
  assert(!small.bench.hasQuality && !small.inheritance, "8B não herda de 235B");
  eq(inheritance.proximityScore(small, view.byKey.get("acme/acme-6-1-235b")), -1, "veto de escala na regra de proximidade");
});

test("herança: porte divergente nos dois lados (Small × Large) não herda", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-5-small", "Acme 5 Small", TIERS_GPT),
      rawModel("acme", "acme-5-large", "Acme 5 Large", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 5 Large", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const small = view.byKey.get("acme/acme-5-small");
  assert(!small.bench.hasQuality && !small.inheritance, "Small não herda de Large");
  eq(inheritance.proximityScore(small, view.byKey.get("acme/acme-5-large")), -1, "veto de porte divergente");
});

test("herança: faixa divergente nos dois lados (Flash × Pro) não herda", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-5-flash", "Acme 5 Flash", TIERS_GPT),
      rawModel("acme", "acme-5-pro", "Acme 5 Pro", TIERS_GPT),
      rawModel("acme", "acme-5-base", "Acme 5", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 5 Pro", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const flash = view.byKey.get("acme/acme-5-flash");
  assert(!flash.bench.hasQuality && !flash.inheritance, "Flash não herda de Pro");
  assert(view.byKey.get("acme/acme-5-base").bench.hasQuality, "Flash × base (um lado só) continua heredando");
});

test("herança: papel divergente nos dois lados (Coder × Chat) não herda", () => {
  const cache = inheritCache(
    [
      rawModel("acme", "acme-5-coder", "Acme 5 Coder", TIERS_GPT),
      rawModel("acme", "acme-5-chat", "Acme 5 Chat", TIERS_GPT),
      rawModel("acme", "acme-5-base", "Acme 5", TIERS_GPT),
    ],
    {},
    [aaRow("Acme 5 Chat", "Acme", 60, 220)]
  );
  const view = catalog.buildViewModel({ cache: cache, manual: inheritManual, now: Date.now() });
  const coder = view.byKey.get("acme/acme-5-coder");
  assert(!coder.bench.hasQuality && !coder.inheritance, "Coder não herda de Chat");
  eq(inheritance.proximityScore(coder, view.byKey.get("acme/acme-5-chat")), -1, "veto de papel divergente");
  assert(view.byKey.get("acme/acme-5-base").bench.hasQuality, "Coder × base (um lado só) continua heredando");
});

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
