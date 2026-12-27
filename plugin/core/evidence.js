"use strict";

// Confiança da evidência por trás de cada benchmark (heurística transparente).
// Regras (documentadas em docs/formula.md e na tela Ajuda — NÃO é estatística formal):
//   1) Amostra = número de votos/sessões publicado pela fonte (LMArena: vote_count/session_count).
//      Sem amostra publicada => "none" (não informada). O painel nunca inventa amostra,
//      intervalo de confiança ou precisão.
//   2) Tamanho: n >= 5000 => alta; 1000 <= n < 5000 => moderada; 1 <= n < 1000 => baixa.
//   3) Atualidade: medição com mais de 365 dias cai UM nível (nunca sobe).
//   4) Artificial Analysis não publica amostra por modelo: nível "none", com a data da
//      coleta e a versão do índice mostradas como contexto.
//   5) Confiança geral do modelo = melhor nível entre as fontes que publicam amostra.

const LEVELS = ["none", "low", "medium", "high"];
const DAY_MS = 86400000;
const AGE_LIMIT_DAYS = 365;
const N_HIGH = 5000;
const N_MEDIUM = 1000;

/** Nível a partir do tamanho da amostra (null/0 => none). */
function levelFromN(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "none";
  if (v >= N_HIGH) return "high";
  if (v >= N_MEDIUM) return "medium";
  return "low";
}

function downgrade(level) {
  const i = LEVELS.indexOf(level);
  return i <= 0 ? level : LEVELS[i - 1];
}

/** Idade em dias de uma data ISO (yyyy-mm-dd ou ISO completo); null quando não dá para saber. */
function ageDays(dateIso, nowMs) {
  if (!dateIso) return null;
  const s = String(dateIso);
  const t = Date.parse(s.length === 10 ? s + "T00:00:00Z" : s);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((nowMs - t) / DAY_MS));
}

/**
 * Confiança de uma linha de benchmark com amostra publicada (LMArena).
 * @param {number|null} n votos ou sessões
 * @param {string|null} dateIso data de publicação da medição
 */
function fromSample(n, dateIso, nowMs) {
  const num = n != null && Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null;
  let level = levelFromN(num);
  const age = ageDays(dateIso, nowMs);
  let aged = false;
  if (level !== "none" && age != null && age > AGE_LIMIT_DAYS) {
    level = downgrade(level);
    aged = true;
  }
  return { level: level, n: num, ageDays: age, aged: aged, heuristic: true };
}

/** Fonte que não publica amostra por modelo (Artificial Analysis). */
function withoutSample(nowMs) {
  return { level: "none", n: null, ageDays: null, aged: false, heuristic: true, reason: "no-sample", asOf: nowMs || null };
}

const RANK = { none: 0, low: 1, medium: 2, high: 3 };

/** Melhor nível entre várias evidências (null = nenhuma fonte com benchmark). */
function best(levels) {
  let bestLevel = null;
  for (const l of levels) {
    if (l == null) continue;
    if (bestLevel == null || RANK[l] > RANK[bestLevel]) bestLevel = l;
  }
  return bestLevel;
}

module.exports = { LEVELS, N_HIGH, N_MEDIUM, AGE_LIMIT_DAYS, levelFromN, ageDays, fromSample, withoutSample, best, downgrade };
