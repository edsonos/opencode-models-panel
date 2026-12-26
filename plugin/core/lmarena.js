"use strict";

// LMArena — leaderboard público (dataset Hugging Face lmarena-ai/leaderboard-dataset)
// lido pelo servidor de datasets (datasets-server.huggingface.co). Não usa scraping nem login.
// 6 categorias: geral, escrita criativa, código, webdev, agente e documentos.

const { sourceKeys } = require("./normalize.js");
const { numOrNull, round } = require("./util.js");

const DATASET = "lmarena-ai/leaderboard-dataset";

const LM_CATEGORIES = [
  { id: "overall", label: "Geral", config: "text_style_control", where: "\"category\"='overall'", metric: "elo" },
  { id: "writing", label: "Escrita criativa", config: "text_style_control", where: "\"category\"='creative_writing'", metric: "elo" },
  { id: "coding", label: "Código", config: "text_style_control", where: "\"category\"='coding'", metric: "elo" },
  { id: "webdev", label: "Webdev", config: "webdev", where: "\"category\"='overall'", metric: "elo" },
  { id: "agent", label: "Agente", config: "agent", where: "\"category\"='overall'", metric: "score" },
  { id: "document", label: "Documentos", config: "document", where: "\"category\"='overall'", metric: "elo" },
];

const LM_CATEGORY_LABELS = LM_CATEGORIES.reduce((acc, c) => {
  acc[c.id] = c.label;
  return acc;
}, {});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Busca os dados de uma categoria (paginando de 100 em 100 pelo endpoint /filter).
 * Retorna { date, metric, rows: [[nome, organizacao, valor, posicao, votos]] }.
 */
async function fetchCategory(http, token, spec, deps) {
  const clock = (deps && deps.now) || Date.now;
  const wait = (deps && deps.delay) || delay;
  const rows = [];
  let offset = 0;
  let total = null;
  let date = null;
  const length = 100;
  for (let page = 0; page < 40; page++) {
    const url =
      "https://datasets-server.huggingface.co/filter?dataset=" +
      encodeURIComponent(DATASET) +
      "&config=" +
      encodeURIComponent(spec.config) +
      "&split=latest&where=" +
      encodeURIComponent(spec.where) +
      "&offset=" +
      offset +
      "&length=" +
      length;
    const json = await fetchWithRetry(http, url, token, wait);
    const pageRows = Array.isArray(json.rows) ? json.rows : [];
    if (total == null) total = numOrNull(json.num_rows_total);
    for (const r of pageRows) {
      const o = r && r.row ? r.row : r;
      if (!o || !o.model_name) continue;
      const value = spec.metric === "score" ? numOrNull(o.score) : numOrNull(o.rating);
      const n = spec.metric === "score" ? numOrNull(o.session_count) : numOrNull(o.vote_count);
      rows.push([
        String(o.model_name),
        String(o.organization || ""),
        value != null ? round(value, spec.metric === "score" ? 4 : 2) : null,
        numOrNull(o.rank),
        n,
      ]);
      if (!date && o.leaderboard_publish_date) date = String(o.leaderboard_publish_date);
    }
    offset += pageRows.length;
    if (!pageRows.length || (total != null && offset >= total)) break;
  }
  if (!rows.length) throw new Error("categoria vazia");
  return { date: date, metric: spec.metric, rows: rows };
}

async function fetchWithRetry(http, url, token, wait) {
  const headers = { accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  let lastMessage = "sem conexão";
  for (let attempt = 0; attempt < 4; attempt++) {
    let resp = null;
    try {
      resp = await http.FetchAsync({ url: url, headers: headers, timeout: 12 });
    } catch (e) {
      resp = null;
    }
    if (resp && resp.ok && resp.json) return resp.json;
    const status = resp ? resp.status : 0;
    lastMessage = status === 429 ? "HTTP 429 (limite de requisições)" : status ? "HTTP " + status : "sem conexão";
    if (status === 429 || status === 0 || status >= 500) {
      await wait(800 * Math.pow(2, attempt));
      continue;
    }
    break;
  }
  throw new Error(lastMessage);
}

/**
 * Busca as 6 categorias (2 trabalhadores em paralelo, cada um paginando uma categoria por vez).
 * Se qualquer categoria falhar, lança erro para que o cache anterior seja mantido.
 */
async function fetchLmarena(http, token, deps) {
  const clock = (deps && deps.now) || Date.now;
  const wait = (deps && deps.wait) || delay;
  const onProgress = deps && deps.onProgress;
  const categories = {};
  const errors = {};
  const queue = LM_CATEGORIES.slice();
  let done = 0;
  async function worker() {
    while (queue.length) {
      const spec = queue.shift();
      try {
        categories[spec.id] = await fetchCategory(http, token, spec, { now: clock, delay: wait });
      } catch (e) {
        // Registra a falha e tenta as categorias que faltam; no fim, se algo faltar,
        // a atualização inteira falha e o cache anterior é mantido.
        errors[spec.id] = (e && e.message) || "falhou";
      }
      done++;
      if (onProgress) onProgress(done, LM_CATEGORIES.length);
    }
  }
  await Promise.all([worker(), worker()]);
  const missing = LM_CATEGORIES.filter((c) => !categories[c.id]);
  if (missing.length) {
    const detail = missing.map((c) => c.label + ": " + (errors[c.id] || "falhou")).join("; ");
    const err = new Error(detail);
    err.categoryErrors = errors;
    throw err;
  }
  return { fetchedAt: clock(), categories: categories };
}

function rowToObject(row) {
  if (Array.isArray(row)) return { name: row[0], org: row[1], value: row[2], rank: row[3], n: row[4] };
  return row;
}

/**
 * Índices por categoria: chave normalizada -> melhor linha (maior valor).
 * Também guarda a distribuição de todos os valores para o cálculo de percentis.
 */
function buildLmStore(lm) {
  const store = { hasData: false, categories: {} };
  if (!lm || !lm.categories) return store;
  for (const spec of LM_CATEGORIES) {
    const cat = lm.categories[spec.id];
    if (!cat || !Array.isArray(cat.rows) || !cat.rows.length) continue;
    const index = new Map();
    const values = [];
    let date = cat.date || null;
    for (const raw of cat.rows) {
      const r = rowToObject(raw);
      if (!r || !r.name) continue;
      if (r.value != null) values.push(r.value);
      for (const k of sourceKeys(r.name, r.org)) {
        const cur = index.get(k);
        if (!cur || (r.value != null && (cur.value == null || r.value > cur.value))) index.set(k, r);
      }
    }
    values.sort((a, b) => a - b);
    store.categories[spec.id] = {
      index: index,
      values: values,
      count: cat.rows.length,
      date: date,
      metric: cat.metric || spec.metric,
      label: spec.label,
    };
    store.hasData = true;
  }
  return store;
}

function matchCategory(catStore, candidates) {
  if (!catStore) return null;
  for (const c of candidates) {
    const row = catStore.index.get(c.key);
    if (row) return { row: row, name: row.name, value: row.value, rank: row.rank, via: c.via, matchedKey: c.key, matchedName: row.name };
  }
  return null;
}

/** Casa os candidatos nas 6 categorias. Retorna null se não casar em nenhuma. */
function matchLm(store, candidates) {
  if (!store || !store.hasData || !candidates) return null;
  const hits = {};
  const vias = [];
  let any = false;
  for (const spec of LM_CATEGORIES) {
    const hit = matchCategory(store.categories[spec.id], candidates);
    if (hit) {
      hits[spec.id] = hit;
      any = true;
      if (hit.via && !vias.includes(hit.via)) vias.push(hit.via);
    }
  }
  if (!any) return null;
  return { hits: hits, via: vias.join(", ") };
}

/** Data mais recente de publicação entre as categorias. */
function lmLatestDate(lm) {
  if (!lm || !lm.categories) return null;
  let best = null;
  for (const spec of LM_CATEGORIES) {
    const cat = lm.categories[spec.id];
    if (cat && cat.date && (!best || cat.date > best)) best = cat.date;
  }
  return best;
}

module.exports = {
  LM_CATEGORIES,
  LM_CATEGORY_LABELS,
  fetchLmarena,
  fetchCategory,
  buildLmStore,
  matchLm,
  lmLatestDate,
};
