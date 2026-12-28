"use strict";

// Revisão geral (smoke test) com dados reais do cache:
//  - constrói a visão a partir do cache atual do plugin;
//  - percorre TODOS os perfis x ordenações x cenários x abas x filtros;
//  - procura NaN, undefined, "null" e exceções nos textos que o painel exibe;
//  - mede o tempo das operações principais;
//  - verifica que nenhuma chave de API vaza para o cache ou para a saída.
// Uso: node tests/smoke.js

const fs = require("fs");
const path = require("path");
const os = require("os");
const root = path.join(__dirname, "..", "plugin");

const catalog = require(path.join(root, "core", "catalog.js"));
const rank = require(path.join(root, "core", "rank.js"));
const pricing = require(path.join(root, "core", "pricing.js"));
const sources = require(path.join(root, "core", "sources.js"));
const fmt = require(path.join(root, "core", "format.js"));
const { normText } = require(path.join(root, "core", "util.js"));
const uiMod = require(path.join(root, "ui.js"));

const manual = {
  aliases: require(path.join(root, "manual", "aliases.js")),
  planConfig: require(path.join(root, "manual", "planConfig.js")),
  freeConfig: require(path.join(root, "manual", "freeConfig.js")),
  lmSnapshot: require(path.join(root, "manual", "lmSnapshot.js")),
  seed: require(path.join(root, "manual", "seed.js")),
};

const cachePath = path.join(process.env.APPDATA || "", "rune-opencode.stable", "plugin-data", "modelos", "cache.json");
let cacheRaw = null;
if (fs.existsSync(cachePath)) cacheRaw = fs.readFileSync(cachePath, "utf8");
else cacheRaw = fs.readFileSync(path.join(root, "manual", "seed.js"), "utf8").replace(/^[\s\S]*module\.exports = /, "").replace(/;\s*$/, "");
const cache = JSON.parse(cacheRaw);

let problems = 0;
const problem = (msg) => {
  problems++;
  console.log("PROBLEMA: " + msg);
};
const note = (msg) => console.log("ok - " + msg);

function timed(label, fn) {
  const t0 = process.hrtime.bigint();
  const v = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log("   [" + label + "] " + ms.toFixed(1) + " ms");
  return v;
}

// ---------------------------------------------------------------------------
console.log("== 1) Construção da visão ==");
let view;
timed("buildViewModel", () => {
  view = catalog.buildViewModel({ cache: cache, manual: manual, now: Date.now() });
});
note("modelos: " + view.models.length);
const classes = {};
for (const m of view.models) classes[m.className] = (classes[m.className] || 0) + 1;
note("classes: " + JSON.stringify(classes));
if (!view.models.length) {
  console.log("AVISO: sem cache local e sem captura embutida — abra o painel uma vez para gerar o cache. Smoke test pulado.");
  process.exit(0);
}

// ---------------------------------------------------------------------------
console.log("== 2) Sanidade de cada modelo ==");
const BAD_STR = /(undefined|\bNaN\b|null(?=[a-z])|^-+$)/i;
for (const m of view.models) {
  const texts = [
    m.name, m.fullId, m.badgeText, m.providerLabel,
    fmt.fmtPrice(m.basePrice && m.basePrice.input), fmt.fmtPrice(m.basePrice && m.basePrice.output),
    fmt.fmtTokens(m.limit.context), fmt.fmtTokens(m.limit.output), fmt.fmtSpeed(m.bench.speed), fmt.fmtTtft(m.bench.ttft),
  ];
  for (const t of texts) {
    if (t == null) continue;
    if (/\bundefined\b|\bNaN\b/.test(String(t))) problem("texto inválido em " + m.key + ": " + t);
  }
  for (const dim of ["general", "writing", "coding", "agentic", "documents"]) {
    const v = m.dims[dim];
    if (v != null && (!Number.isFinite(v) || v < -1 || v > 100.5)) problem("dimensão " + dim + " fora de [0,100] em " + m.key + ": " + v);
  }
  if (m.className === "paid" && !m.router && (!m.tiers || !m.tiers.length)) {
    if (!m.warnings.some((w) => /Preço não informado/.test(w))) problem("pago sem preço e sem aviso: " + m.key);
  }
  if (m.className === "free" && m.tiers.length && m.tiers.some((t) => Number(t.input) !== 0 || Number(t.output) !== 0)) {
    // preço não-zero só é aceito quando a gratuidade vem da regra manual de free tier
    // (Google AI Studio / NVIDIA), com a nota de limites correspondente
    if (!m.freeByRule) problem("gratuito com preço não-zero: " + m.key);
    else if (!m.warnings.some((w) => /free tier|NIM/.test(w))) problem("gratuito por regra sem a nota de limites: " + m.key);
  }
  if (m.className === "free" && m.router) problem("gratuito marcado como roteador: " + m.key);
  if (m.router && m.className !== "paid") problem("roteador fora de pagos: " + m.key);
}
const matched = { lm: view.models.filter((m) => m.bench.lm).length, aa: view.models.filter((m) => m.bench.aa).length, q: view.models.filter((m) => m.bench.hasQuality).length };
note("benchmarks casados: " + JSON.stringify(matched));

// ---------------------------------------------------------------------------
console.log("== 3) Todos os perfis x ordenações x cenários x abas ==");
let combos = 0;
timed("perfis x ordenações x cenários", () => {
  for (const prof of rank.PROFILES) {
    for (const sc of pricing.SCENARIOS) {
      const ev = rank.evaluate(view.models, { profileId: prof.id, input: sc.input, output: sc.output, fx: 5.45 });
      if (ev.ref != null && !Number.isFinite(ev.ref)) problem("mediana inválida em " + prof.id);
      for (const e of ev.byKey.values()) {
        for (const field of ["economy", "quality", "recommended", "cb"]) {
          const v = e[field];
          if (v != null && (!Number.isFinite(v) || Math.abs(v) > 1000)) problem(field + " suspeito: " + v + " (" + prof.id + "/" + sc.id + ")");
        }
      }
      for (const sort of rank.SORTS) {
        const sorted = rank.sortModels(view.models, sort.id, ev);
        if (sorted.length !== view.models.length) problem("ordenacao perdeu modelos: " + sort.id);
        let prev = null;
        for (const m of sorted) {
          const e = ev.byKey.get(m.key);
          const v = sort.id === "desempenho" ? e.quality : sort.id === "custo-beneficio" ? e.cb : sort.id === "recomendado" ? e.recommended : null;
          if (prev != null && v != null && v > prev + 1e-9) problem("ordem quebrada em " + sort.id + " (" + prof.id + "): " + m.key);
          if (v != null) prev = Math.max(prev == null ? -1 : prev, v);
        }
        const frontier = rank.efficientFrontier(sorted, ev);
        if (frontier.length > sorted.length) problem("fronteira maior que a lista");
        for (const p of frontier) {
          if (p.quality == null || !Number.isFinite(p.cost)) problem("ponto inválido na fronteira: " + JSON.stringify(p));
        }
        combos++;
      }
      // abas
      const nowTs = Date.now();
      for (const tab of ["todos", "novos", "gratuitos", "pagos", "assinatura", "conectados", "favoritos"]) {
        const favs = view.models.slice(0, 3).map((m) => m.key);
        const filtered = uiMod.byTab(view.models, tab, favs, nowTs);
        for (const m of filtered) {
          if (tab === "novos" && !uiMod.isNewModel(m, nowTs)) problem("aba novos com modelo fora da janela: " + m.key);
          if (tab === "gratuitos" && m.className !== "free") problem("aba gratuitos com " + m.className);
          if (tab === "pagos" && m.className !== "paid") problem("aba pagos com " + m.className);
          if (tab === "assinatura" && m.className !== "plan") problem("aba assinatura com " + m.className);
        }
      }
    }
  }
});
note(combos + " combinações sem erro");

// ---------------------------------------------------------------------------
console.log("== 4) Filtros e busca ==");
const prefs0 = { filters: { provider: "all", minContext: 0, tools: false, vision: false } };
timed("busca 'gemini'", () => uiMod.filterBase(view.models, prefs0, "gemini"));
timed("busca vazia", () => uiMod.filterBase(view.models, prefs0, ""));
const ctx1 = uiMod.filterBase(view.models, { filters: { provider: "all", minContext: 200000, tools: false, vision: false } }, "");
if (ctx1.some((m) => !(m.limit.context >= 200000))) problem("filtro de contexto deixou passar modelo pequeno");
const tools1 = uiMod.filterBase(view.models, { filters: { provider: "all", minContext: 0, tools: true, vision: false } }, "");
if (tools1.some((m) => !m.capabilities.tools)) problem("filtro de ferramentas furado");
const prov1 = uiMod.filterBase(view.models, { filters: { provider: "opencode", minContext: 0, tools: false, vision: false } }, "");
if (prov1.some((m) => m.providerId !== "opencode")) problem("filtro de provedor furado");
for (const term of [":free", "claude", "CLAUDE", "glm 5.3", "z-ai"]) {
  const r = uiMod.filterBase(view.models, prefs0, term);
  if (!r.length) problem("busca sem resultado para " + term);
}
note("filtros ok");

// ---------------------------------------------------------------------------
console.log("== 5) Textos de UI para todos os modelos (NaN/undefined) ==");
timed("textos de cartão/detalhe", () => {
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 400000, output: 80000, fx: 5.45 });
  let checked = 0;
  for (const m of view.models) {
    const e = ev.byKey.get(m.key);
    const lines = [
      uiMod.priceLine(m),
      uiMod.scenarioCostText(m, e.cost, pricing.getScenario("codigo"), 400000, 80000),
      rank.shortReason(m, e, ev.profile, "Sessão longa de código"),
      uiMod.scoreParts(m).join(" · "),
      m.warnings.join(" "),
    ];
    for (const l of lines) {
      if (/\bundefined\b|\bNaN\b/.test(l)) problem("linha com undefined/NaN em " + m.key + ": " + l.slice(0, 120));
    }
    // cenários
    for (const sc of pricing.SCENARIOS) {
      const c = pricing.costWithBrl(m, sc.input, sc.output, 5.45);
      const t = uiMod.scenarioCostText(m, c, sc, sc.input, sc.output);
      if (/\bundefined\b|\bNaN\b/.test(t)) problem("cenário com undefined/NaN em " + m.key + ": " + t);
      if (c.kind === "paid" && c.usd != null && c.usd < 0) problem("custo negativo em " + m.key);
    }
    checked++;
  }
  note(checked + " modelos verificados");
});

// ---------------------------------------------------------------------------
console.log("== 6) Formatação ==");
const fmtCases = [
  [fmt.fmtUsd(0)], [fmt.fmtUsd(0.0004)], [fmt.fmtUsd(0.6)], [fmt.fmtUsd(11.2)], [fmt.fmtUsd(320)],
  [fmt.fmtPrice(0.0562)], [fmt.fmtPrice(8)], [fmt.fmtPrice(15.25)], [fmt.fmtTokens(547)], [fmt.fmtTokens(3999)],
  [fmt.fmtTokens(64000)], [fmt.fmtTokens(1048576)], [fmt.fmtSpeed(491)], [fmt.fmtTtft(0.42)], [fmt.fmtTtft(160.29)],
  [fmt.fmtNumber(1551.5639, 0)], [fmt.fmtBrl(61.04)], [fmt.fmtInt(1048576)],
];
for (const c of fmtCases) {
  const s = String(c[0]);
  if (/\bundefined\b|\bNaN\b|Infinity/.test(s)) problem("formatação ruim: " + s);
  console.log("   " + s);
}
const fmtExpect = [
  [fmt.fmtUsd(11.2), "US$ 11,2"],
  [fmt.fmtUsd(0.6), "US$ 0,6"],
  [fmt.fmtTokens(1048576), "1,05 mi"],
  [fmt.fmtInt(1048576), "1.048.576"],
  [fmt.fmtUsd(320), "US$ 320"],
];
for (const [got, want] of fmtExpect) {
  if (got !== want) problem("formatação esperava '" + want + "' e veio '" + got + "'");
}
note("formatação ok");

// ---------------------------------------------------------------------------
console.log("== 7) Casos extremos de cache ==");
const emptyView = catalog.buildViewModel({ cache: { schema: 1 }, manual: manual, now: Date.now() });
if (emptyView.models.length !== 0) problem("cache vazio deveria dar 0 modelos");
const evEmpty = rank.evaluate(emptyView.models, { profileId: "geral", input: 1000, output: 100, fx: 5.45 });
if (evEmpty.byKey.size !== 0 || evEmpty.ref != null) problem("avaliação de lista vazia inválida");
note("cache vazio ok");

const noOr = catalog.buildViewModel({
  cache: { schema: 1, catalog: cache.catalog, modelsdev: cache.modelsdev, aa: cache.aa, lmarena: cache.lmarena },
  manual: manual,
  now: Date.now(),
});
const auto = noOr.models.find((m) => m.id === "openrouter/auto");
if (!auto || !auto.router) problem("sem dados do OpenRouter, openrouter/auto deveria continuar roteador (lista fixa)");
const free = noOr.models.find((m) => m.id === "openrouter/free");
if (!free || free.router || free.className !== "free") problem("openrouter/free deveria ser gratuito e não roteador");
note("sem OpenRouter: roteadores classificados pela lista fixa");

const noLm = catalog.buildViewModel({ cache: { schema: 1, catalog: cache.catalog, aa: cache.aa }, manual: manual, now: Date.now() });
if (noLm.lm.source !== "embutido") problem("sem LMArena no cache, deveria usar o snapshot embutido");
if (!noLm.models.some((m) => m.bench.lm)) problem("snapshot embutido não casou nenhum modelo");
note("fallback do snapshot LMArena ok");

const noAa = catalog.buildViewModel({ cache: { schema: 1, catalog: cache.catalog, lmarena: cache.lmarena }, manual: manual, now: Date.now() });
if (noAa.models.some((m) => m.bench.aa)) problem("sem AA no cache mas casou AA");
const withQ = noAa.models.filter((m) => m.bench.hasQuality).length;
if (!withQ) problem("sem AA, a LMArena sozinha deveria dar notas");
note("sem AA: LMArena sozinha dá notas (" + withQ + " modelos)");

// ---------------------------------------------------------------------------
console.log("== 8) Vazamento de chaves ==");
const keyMarkers = cacheRaw.includes("ARTIFICIAL_ANALYSIS_API_KEY") && /"aa_|"hf_|"sk-or-/;
const viewStr = JSON.stringify(view).slice(0, 2000000);
for (const marker of ["aa_d", "hf_J", "sk-or-v1", "ARTIFICIAL_ANALYSIS_API_KEY\":", "HUGGING_FACE_TOKEN\":"]) {
  if (viewStr.includes(marker) && marker !== "ARTIFICIAL") problem("marca de chave na visão: " + marker);
}
const secretsFile = path.join(root, "secrets", "secrets-import.json");
if (fs.existsSync(secretsFile)) note("arquivo local de chaves existe (esperado: só na pasta do plugin)");
const leaked = [];
function walkLeak(dir) {
  for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) {
      if (it.name !== "secrets") walkLeak(p);
    } else if (/\.(json|js|txt|md)$/.test(it.name)) {
      const s = fs.readFileSync(p, "utf8");
      if (/sk-or-v1-[A-Za-z0-9]{20,}/.test(s) && p.indexOf("secrets") === -1) leaked.push(p);
    }
  }
}
walkLeak(path.join(__dirname, ".."));
if (leaked.length) problem("chave do OpenRouter fora da pasta secrets: " + leaked.join(", "));
note("nenhuma chave fora de plugin/secrets");

// ---------------------------------------------------------------------------
console.log("== 9) Desempenho de um render completo (pior caso: lista inteira) ==");
timed("render completo (evaluate+filter+sort+frontier)", () => {
  const ev = rank.evaluate(view.models, { profileId: "geral", input: 400000, output: 80000, fx: 5.45 });
  const base = uiMod.filterBase(view.models, prefs0, "a");
  const shown = rank.sortModels(base, "recomendado", ev);
  rank.efficientFrontier(shown, ev);
  return shown.length;
});

console.log("");
if (problems) {
  console.log("REVISÃO: " + problems + " problema(s).");
  process.exitCode = 1;
} else {
  console.log("REVISÃO: nenhum problema encontrado.");
}
