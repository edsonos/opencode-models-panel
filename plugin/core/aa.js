"use strict";

// Artificial Analysis — API v2 gratuita (tier "free").
// 5 páginas de 200 modelos (~828). Limite de 100 requisições por dia por chave.
// Guardamos só o necessário: índices, velocidade, TTFT e preço de referência.
// Em 429 não há retry: preservar cota e respeitar Retry-After / X-RateLimit-* é mais
// importante do que insistir dentro da mesma janela fixa de 24 h.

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

const DAY_MS = 24 * 60 * 60 * 1000;
const LOW_REMAINING = 15; // ~3 atualizações completas de 5 GETs
const SPACING_MS = 6 * 60 * 60 * 1000;

function headerValue(resp, name) {
  const h = resp && resp.headers;
  if (!h) return null;
  if (typeof h.get === "function") {
    const v = h.get(name) || h.get(String(name).toLowerCase());
    return v == null ? null : String(v);
  }
  const lower = String(name).toLowerCase();
  for (const k of Object.keys(h)) {
    if (String(k).toLowerCase() === lower) return h[k] == null ? null : String(h[k]);
  }
  return null;
}

function parseEpochOrDelta(value, nowMs) {
  if (value == null) return null;
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n < 1e7) return nowMs + n * 1000; // segundos a partir de agora
    return n > 1e12 ? n : n * 1000; // epoch em ms ou s
  }
  const d = Date.parse(s); // HTTP-date
  return Number.isFinite(d) ? d : null;
}

/** Lê Retry-After e X-RateLimit-Remaining/Reset de uma resposta (quando o host expuser headers). */
function parseRateHeaders(resp, nowMs) {
  const rem = headerValue(resp, "X-RateLimit-Remaining");
  const remaining = rem != null && /^\d+$/.test(rem.trim()) ? Number(rem.trim()) : null;
  const resetAt = parseEpochOrDelta(headerValue(resp, "X-RateLimit-Reset"), nowMs);
  const retryAfterUntil = parseEpochOrDelta(headerValue(resp, "Retry-After"), nowMs);
  return { remaining: remaining, resetAt: resetAt, retryAfterUntil: retryAfterUntil };
}

/**
 * Busca todas as páginas do tier gratuito da API v2 (hoje 5 páginas de 200).
 * Em 429 para na hora (sem retry, sem gastar mais requisições da janela) e devolve
 * no erro `err.rate` com Retry-After / X-RateLimit-*; o cache anterior é mantido pelo chamador.
 */
async function fetchAa(http, apiKey, deps) {
  const wait = (deps && deps.wait) || delay;
  const clock = (deps && deps.now) || Date.now;
  const rows = [];
  let page = 1;
  let totalPages = 1;
  let indexVersion = null;
  let lastRate = null;
  let requests = 0;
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
      requests++;
      const rate = parseRateHeaders(resp, clock());
      lastRate = rate;
      if (resp && resp.ok && resp.json) {
        ok = true;
        break;
      }
      const status = resp ? resp.status : 0;
      message = statusMessage(status);
      if (status === 429) {
        // Janela fixa de 24 h: insistir só consome o resto da cota.
        const until = rate.retryAfterUntil || rate.resetAt || clock() + DAY_MS;
        const err = new Error(message + " — nova tentativa após " + new Date(until).toISOString());
        err.status = 429;
        err.rate = Object.assign({}, rate, { retryAfterUntil: until });
        err.requests = requests;
        throw err;
      }
      if (status === 0 || status >= 500) {
        if (attempt < 2) await wait(1000 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
    if (!ok) {
      const err = new Error(message);
      err.rate = lastRate;
      err.requests = requests;
      throw err;
    }
    const body = resp.json;
    if (indexVersion == null && body.intelligence_index_version != null) indexVersion = String(body.intelligence_index_version);
    const data = Array.isArray(body.data) ? body.data : [];
    for (const m of data) rows.push(rowFromApi(m));
    if (body.pagination && body.pagination.total_pages != null) totalPages = Number(body.pagination.total_pages) || 1;
    if (!data.length) break;
  }
  if (!rows.length) throw new Error("resposta vazia");
  const at = clock();
  const remaining = lastRate && lastRate.remaining != null ? lastRate.remaining : null;
  return {
    rows: rows,
    indexVersion: indexVersion,
    fetchedAt: at,
    requests: requests,
    rate: lastRate,
    autoDeferUntil: remaining != null && remaining <= LOW_REMAINING ? at + SPACING_MS : null,
  };
}

module.exports = {
  AA_COLS,
  AA_EVAL_FIELDS,
  DAY_MS,
  LOW_REMAINING,
  SPACING_MS,
  rowFromApi,
  rowToObject,
  buildAaIndex,
  matchAa,
  buildAaDistributions,
  headerValue,
  parseRateHeaders,
  fetchAa,
  parseName,
};
