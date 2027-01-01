"use strict";

// Funções básicas compartilhadas. Este arquivo não depende do OpenCode nem de rede.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Espera assíncrona simples (ms), compartilhada por retries e polling. */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Limita o tempo total de uma promessa (a original continua em segundo plano e é ignorada). */
function withTimeout(promise, ms, label) {
  let timer = null;
  const guard = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("tempo esgotado (" + Math.round(ms / 1000) + " s) em " + label)), ms);
  });
  // Evita "unhandled rejection" quando a fonte perde a corrida para o tempo limite.
  Promise.resolve(promise).catch(() => {});
  return Promise.race([promise, guard]).then(
    (v) => {
      if (timer) clearTimeout(timer);
      return v;
    },
    (e) => {
      if (timer) clearTimeout(timer);
      throw e;
    }
  );
}

/** Texto normalizado para comparação de nomes: minúsculas, sem acentos/pontuação. */
function normText(value) {
  return String(value == null ? "" : value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Separa um nome de modelo em nome-base e "tags" entre parênteses.
 * Ex.: "Claude Opus 5.6 (Max, Default Fallback)" -> { rawBase: "Claude Opus 5.6", base: "claude opus 5 6", tags: ["Max, Default Fallback"] }
 */
function parseName(value) {
  let str = String(value == null ? "" : value).trim();
  const tags = [];
  let guard = 0;
  while (guard < 6) {
    const m = str.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (!m) break;
    tags.unshift(m[2].trim());
    str = m[1].trim();
    guard++;
  }
  return { rawBase: str, base: normText(str), tags };
}

/** Remove prefixo de fabricante de nomes do OpenRouter: "Google: Gemini Helium" -> "Gemini Helium". */
function stripVendorPrefix(name) {
  const s = String(name == null ? "" : name);
  const idx = s.indexOf(":");
  if (idx > 0 && idx <= 40) return s.slice(idx + 1).trim();
  return s;
}

function numOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value, decimals) {
  const f = Math.pow(10, decimals == null ? 2 : decimals);
  return Math.round(Number(value) * f) / f;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function median(values) {
  if (!values || !values.length) return null;
  const arr = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/**
 * Percentil (0 a 100) de um valor dentro de uma lista de valores (todos os valores, não só os casados).
 * Empates recebem o ponto médio do grupo. Menor valor = 0, maior valor = 100.
 */
function percentileOf(value, sortedAsc) {
  const n = sortedAsc.length;
  if (!n || value == null) return null;
  if (n === 1) return 100;
  let lo = 0;
  while (lo < n && sortedAsc[lo] < value) lo++;
  let hi = lo;
  while (hi < n && sortedAsc[hi] <= value) hi++;
  if (hi === lo) return 0;
  return (100 * (lo + (hi - lo - 1) / 2)) / (n - 1);
}

/** Percentil a partir da posição (rank 1 = melhor) em uma lista de N itens ordenada do melhor para o pior. */
function percentileFromRank(rank, n) {
  if (!n || n <= 1 || rank == null || !Number.isFinite(Number(rank))) return null;
  const r = clamp(Number(rank), 1, n);
  return (100 * (n - r)) / (n - 1);
}

function deepClone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

module.exports = {
  DAY_MS,
  delay,
  withTimeout,
  normText,
  parseName,
  stripVendorPrefix,
  numOrNull,
  round,
  clamp,
  median,
  percentileOf,
  percentileFromRank,
  deepClone,
};
