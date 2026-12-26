"use strict";

// Artificial Analysis — API v2 gratuita (tier "free").
// 5 páginas de 200 modelos (~828). Limite de 100 requisições por dia por chave.
// Guardamos só o necessário: índices, velocidade, TTFT e preço de referência.

const { sourceKeys, parseName } = require("./normalize.js");
const { numOrNull } = require("./util.js");

// Ordem das colunas nas linhas guardadas no cache (arrays para ocupar menos espaço).
const AA_COLS = [
  "name",
  "creator",
  "intelligence",
  "coding",
  "agentic",
  "speed",
  "ttft",
  "inputPrice",
  "outputPrice",
  "releaseDate",
];

// Catálogo de avaliações que a API pode trazer; hoje só o índice de inteligência está preenchido.
const AA_EVAL_FIELDS = {
  intelligence: "artificial_analysis_intelligence_index",
  coding: "artificial_analysis_coding_index",
  agentic: "artificial_analysis_agentic_index",
};

function rowFromApi(m) {
  const ev = m.evaluations || {};
  const perf = m.performance_v3 || {};
  const price = m.pricing || {};
  const speed = numOrNull(perf.mean_output_tokens_per_second);
  const ttft = numOrNull(perf.mean_time_to_first_token_seconds);
  return [
    String(m.name || ""),
    String((m.model_creator && m.model_creator.name) || ""),
    numOrNull(ev[AA_EVAL_FIELDS.intelligence]),
    numOrNull(ev[AA_EVAL_FIELDS.coding]),
    numOrNull(ev[AA_EVAL_FIELDS.agentic]),
    speed,
    ttft,
    numOrNull(price.price_1m_input_tokens),
    numOrNull(price.price_1m_output_tokens),
    m.release_date || null,
  ];
}

function rowToObject(row) {
  if (!Array.isArray(row)) return row;
  return {
    name: row[0],
    creator: row[1],
    intelligence: row[2],
    coding: row[3],
    agentic: row[4],
    speed: row[5],
    ttft: row[6],
    inputPrice: row[7],
    outputPrice: row[8],
    releaseDate: row[9],
  };
}

/**
 * Índice: chave normalizada -> lista de variantes ordenada pela "melhor" primeiro
 * (maior índice de inteligência; sem inteligência, maior velocidade).
 */
function buildAaIndex(rows) {
  const map = new Map();
  for (const raw of rows || []) {
    const r = rowToObject(raw);
    if (!r || !r.name) continue;
    const keys = sourceKeys(r.name, r.creator);
    for (const k of keys) {
      let arr = map.get(k);
      if (!arr) {
        arr = [];
        map.set(k, arr);
      }
      if (!arr.some((x) => x.name === r.name)) arr.push(r);
    }
  }
  for (const arr of map.values()) {
    arr.sort(compareVariants);
  }
  return map;
}

function compareVariants(a, b) {
  const ai = a.intelligence != null ? 1 : 0;
  const bi = b.intelligence != null ? 1 : 0;
  if (ai !== bi) return bi - ai;
  if (ai && a.intelligence !== b.intelligence) return b.intelligence - a.intelligence;
  const as = a.speed != null ? a.speed : -1;
  const bs = b.speed != null ? b.speed : -1;
  if (as !== bs) return bs - as;
  return String(a.name).localeCompare(String(b.name));
}

/**
 * Procura o primeiro candidato que existe no índice.
 * Retorna { row, via, matchedKey, matchedName, variants } ou null.
 */
function matchAa(index, candidates) {
  if (!index || !candidates) return null;
  for (const c of candidates) {
    const arr = index.get(c.key);
    if (arr && arr.length) {
      const best = arr[0];
      return {
        row: best,
        via: c.via,
        matchedKey: c.key,
        matchedName: best.name,
        variantCount: arr.length,
      };
    }
  }
  return null;
}

/** Distribuições usadas para transformar notas brutas em percentis (0 a 100). */
function buildAaDistributions(rows) {
  const intel = [];
  const coding = [];
  const agentic = [];
  const speed = [];
  for (const raw of rows || []) {
    const r = rowToObject(raw);
    if (!r) continue;
    if (r.intelligence != null) intel.push(r.intelligence);
    if (r.coding != null) coding.push(r.coding);
    if (r.agentic != null) agentic.push(r.agentic);
    if (r.speed != null) speed.push(r.speed);
  }
  intel.sort((a, b) => a - b);
  coding.sort((a, b) => a - b);
  agentic.sort((a, b) => a - b);
  speed.sort((a, b) => a - b);
  return { intelligence: intel, coding: coding, agentic: agentic, speed: speed };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function statusMessage(status) {
  if (status === 401 || status === 403) return "chave recusada (HTTP " + status + ")";
  if (status === 429) return "limite de requisições (HTTP 429)";
  if (status === 0) return "sem conexão";
  if (status >= 500) return "serviço indisponível (HTTP " + status + ")";
  return "HTTP " + status;
}

/**
 * Busca todas as páginas do tier gratuito da API v2 (5 páginas de 200).
 * Lança Error com mensagem legível em caso de falha (o cache anterior é mantido pelo chamador).
 */
async function fetchAa(http, apiKey, deps) {
  const wait = (deps && deps.wait) || delay;
  const clock = (deps && deps.now) || Date.now;
  const rows = [];
  let page = 1;
  let totalPages = 1;
  let indexVersion = null;
  for (; page <= totalPages && page <= 8; page++) {
    const url = "https://artificialanalysis.ai/api/v2/language/models/free?page=" + page;
    let resp = null;
    let message = "sem conexão";
    let ok = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        resp = await http.FetchAsync({ url: url, headers: { accept: "application/json", "x-api-key": apiKey }, timeout: 25 });
      } catch (e) {
        resp = null;
      }
      if (resp && resp.ok && resp.json) {
        ok = true;
        break;
      }
      const status = resp ? resp.status : 0;
      message = statusMessage(status);
      if (status === 429 || status === 0 || status >= 500) {
        await wait(1000 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
    if (!ok) throw new Error(message);
    const body = resp.json;
    if (indexVersion == null && body.intelligence_index_version != null) indexVersion = String(body.intelligence_index_version);
    const data = Array.isArray(body.data) ? body.data : [];
    for (const m of data) rows.push(rowFromApi(m));
    if (body.pagination && body.pagination.total_pages != null) totalPages = Number(body.pagination.total_pages) || 1;
    if (!data.length) break;
  }
  if (!rows.length) throw new Error("resposta vazia");
  return { rows: rows, indexVersion: indexVersion, fetchedAt: clock() };
}

module.exports = {
  AA_COLS,
  rowFromApi,
  rowToObject,
  buildAaIndex,
  matchAa,
  buildAaDistributions,
  fetchAa,
  parseName,
};
