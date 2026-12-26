"use strict";

// Ferramenta de desenvolvimento/teste: monta um cache.json válido a partir dos arquivos de pesquisa
// (capturas reais feitas em 26/12/2026) e grava em plugin-data/modelos/cache.json.
// Uso: node tests/build-cache-from-research.js [pasta-destino]
// Não faz parte do plugin e não é executado no uso normal.

const fs = require("fs");
const path = require("path");
const os = require("os");

const root = path.join(__dirname, "..", "plugin");
const { trimCatalogModel, trimOpenRouter, trimMdModel } = require(path.join(root, "core", "sources.js"));
const { rowFromApi } = require(path.join(root, "core", "aa.js"));

const researchDir = process.env.MODELOS_RESEARCH_DIR || path.join(os.tmpdir(), "opencode", "modelos-research");
const destDir = process.argv[2] || path.join(process.env.APPDATA || "", "rune-opencode.stable", "plugin-data", "modelos");

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(researchDir, name), "utf8"));
}

const now = Date.now();
const raw = readJson("oc-models-raw.json");
const or = readJson("openrouter-models.json");
const aa = readJson("aa-free.json");
const lm = readJson("lmarena-latest.json");
const md = readJson("models-dev.json");

const catalogModels = raw.data.map(trimCatalogModel);
const byId = {};
for (const m of or.data) byId[m.id] = trimOpenRouter(m);

const needed = new Set(catalogModels.map((m) => m.providerID + "/" + m.id));
const mdByKey = {};
for (const key of needed) {
  const i = key.indexOf("/");
  const prov = key.slice(0, i);
  const mid = key.slice(i + 1);
  const p = md[prov];
  if (p && p.models && p.models[mid]) mdByKey[key] = trimMdModel(p.models[mid]);
}

const lmCategories = {};
const specs = [
  ["overall", "text_style_control::overall"],
  ["writing", "text_style_control::creative_writing"],
  ["coding", "text_style_control::coding"],
  ["webdev", "webdev::overall"],
  ["agent", "agent::overall"],
  ["document", "document::overall"],
];
for (const [id, src] of specs) {
  const rows = lm[src] || [];
  lmCategories[id] = {
    date: rows[0] ? rows[0].leaderboard_publish_date : null,
    metric: id === "agent" ? "score" : "elo",
    rows: rows.map((r) => [
      r.model_name,
      r.organization || "",
      r.rating != null ? Math.round(Number(r.rating) * 100) / 100 : r.score != null ? Math.round(Number(r.score) * 10000) / 10000 : null,
      r.rank != null ? r.rank : null,
      id === "agent" ? r.session_count : r.vote_count,
    ]),
  };
}

const meta = (count) => ({ lastAttempt: now, lastSuccess: now, status: "ok", error: null, count: count });
const cache = {
  schema: 1,
  savedAt: now,
  catalog: { fetchedAt: now, source: "server", directory: raw.location ? raw.location.directory : null, capturedAt: null, models: catalogModels },
  openrouter: { fetchedAt: now, byId: byId },
  modelsdev: { fetchedAt: now, byKey: mdByKey },
  aa: { fetchedAt: now, indexVersion: String(aa.meta && aa.meta.index_version ? aa.meta.index_version : "5.1"), rows: aa.data.map(rowFromApi) },
  lmarena: { fetchedAt: now, categories: lmCategories },
  meta: {
    catalog: meta(catalogModels.length),
    openrouter: meta(Object.keys(byId).length),
    modelsdev: meta(Object.keys(mdByKey).length),
    aa: meta(aa.data.length),
    lmarena: meta(Object.values(lmCategories).reduce((s, c) => s + c.rows.length, 0)),
  },
};

fs.mkdirSync(destDir, { recursive: true });
const out = path.join(destDir, "cache.json");
fs.writeFileSync(out, JSON.stringify(cache));
console.log("cache gravado em", out, "(" + (fs.statSync(out).size / 1024).toFixed(0) + " KB)");
console.log("catálogo", catalogModels.length, "· openrouter", Object.keys(byId).length, "· models.dev", Object.keys(mdByKey).length, "· AA", aa.data.length, "· LMArena", Object.values(lmCategories).reduce((s, c) => s + c.rows.length, 0));
