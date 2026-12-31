"use strict";

// Saúde/resposta observada em tempo curto (só dado público já publicado pelo provedor).
// Nenhuma sonda ativa: apenas GETs de status/uptime/latência. Nenhuma chave é gravada
// no cache, em logs ou em mensagens de erro. O selo é informação: não entra na nota,
// na recomendação nem na fronteira eficiente.

const { median, numOrNull } = require("./util.js");
const { SECRET_NAMES, statusText } = require("./sources.js");

const FRESH_MS = 15 * 60 * 1000;
const IDLE_PAUSE_MS = 30 * 60 * 1000;
const VISIBLE_MARGIN = 2;
const MAX_CONCURRENCY = 6;
const REQUEST_TIMEOUT_S = 6;
const SWEEP_BUDGET_MS = 20000;

const ZDR_URL = "https://openrouter.ai/api/v1/endpoints/zdr";
const OPENCODE_STATUS_URL = "https://status.opencode.ai/api/status";

const FAST_TTFT_MS = 1500;
const REASONING_FACTOR = 2;
const DEGRADED_UPTIME = 95;
const GOOD_UPTIME = 99;

const SOURCE_PROVIDERS = ["openrouter", "opencode"];

function hasSource(providerId) {
  return SOURCE_PROVIDERS.indexOf(String(providerId || "")) >= 0;
}

function emptyHealth() {
  return {
    schema: 1,
    fetchedAt: null,
    sweepFetchedAt: null,
    sweepSignature: null,
    byKey: {},
    meta: { status: null, lastSuccess: null, lastAttempt: null, error: null, hasKey: null },
  };
}

function normalizeHealth(raw) {
  const h = raw && typeof raw === "object" ? raw : {};
  const byKey = {};
  if (h.byKey && typeof h.byKey === "object") {
    for (const k of Object.keys(h.byKey)) {
      const e = h.byKey[k];
      if (!e || typeof e !== "object") continue;
      byKey[k] = {
        level: typeof e.level === "string" ? e.level : "nodata",
        ttftMs: numOrNull(e.ttftMs),
        uptime: numOrNull(e.uptime),
        hasKey: !!e.hasKey,
        noTtftReason: e.noTtftReason || null,
        fetchedAt: numOrNull(e.fetchedAt) || 0,
        failed: !!e.failed,
      };
    }
  }
  const m = h.meta && typeof h.meta === "object" ? h.meta : {};
  return {
    schema: 1,
    fetchedAt: numOrNull(h.fetchedAt),
    sweepFetchedAt: numOrNull(h.sweepFetchedAt),
    sweepSignature: typeof h.sweepSignature === "string" ? h.sweepSignature : null,
    byKey: byKey,
    meta: {
      status: m.status || null,
      lastSuccess: numOrNull(m.lastSuccess),
      lastAttempt: numOrNull(m.lastAttempt),
      error: m.error ? String(m.error).slice(0, 160) : null,
      hasKey: m.hasKey == null ? null : !!m.hasKey,
    },
  };
}

function medianOf(nums) {
  const clean = (nums || []).filter((n) => n != null && Number.isFinite(n));
  return clean.length ? median(clean) : null;
}

function fastLimit(reasoning) {
  return FAST_TTFT_MS * (reasoning ? REASONING_FACTOR : 1);
}

function endpointUptime(ep) {
  if (!ep) return null;
  return numOrNull(ep.uptime_last_5m) != null ? numOrNull(ep.uptime_last_5m) : numOrNull(ep.uptime_last_30m);
}

function endpointTtftMs(ep) {
  const p = ep && ep.latency_last_30m;
  return p && typeof p === "object" ? numOrNull(p.p50) : null;
}

/**
 * Agrega os endpoints de um modelo do OpenRouter.
 * Classifica pela MEDIANA dos endpoints operacionais (robusta a um único endpoint
 * lento ou sobrecarregado, refletindo o que o roteamento costuma escolher).
 * Vermelho só se TODOS os endpoints estiverem degradados ou o uptime geral < 95%.
 * Sem chave não há latência medida: o selo verde é "Operacional", nunca "Resposta rápida".
 */
function classifyOpenRouter(endpoints, opts) {
  const o = opts || {};
  const eps = (Array.isArray(endpoints) ? endpoints : []).filter(Boolean);
  if (!eps.length) return null;
  const hasKey = !!o.hasKey;
  const operational = eps.filter((e) => Number(e.status) === 0);
  const allUptime = medianOf(eps.map(endpointUptime));
  const allDegraded = operational.length === 0;
  const lowUptime = allUptime != null && allUptime < DEGRADED_UPTIME;
  const degraded = allDegraded || lowUptime;
  const ttftMs = hasKey ? medianOf(operational.map(endpointTtftMs)) : null;
  let level;
  if (degraded) level = "degraded";
  else if (ttftMs != null) level = ttftMs <= fastLimit(o.reasoning) ? "fast" : "slow";
  else if (allUptime == null) level = "nodata";
  else level = allUptime >= GOOD_UPTIME ? "operational" : "slow";
  return {
    level: level,
    ttftMs: ttftMs,
    uptime: allUptime,
    hasKey: hasKey,
    noTtftReason: ttftMs == null ? (hasKey ? "no-data" : "no-key") : null,
    endpoints: eps.length,
    operational: operational.length,
  };
}

/** Classifica um modelo a partir do payload público de https://status.opencode.ai/api/status. */
function classifyOpenCode(payload, modelId, reasoning) {
  if (!payload || typeof payload !== "object" || payload.stale === true) return null;
  const components = Array.isArray(payload.components) ? payload.components : [];
  const order = { free: 0, go: 1, payg: 2 };
  const matches = [];
  for (const c of components) {
    const rows = c && Array.isArray(c.breakdown) ? c.breakdown : [];
    const row = rows.find((b) => b && String(b.id) === String(modelId));
    if (row) matches.push({ comp: c, row: row });
  }
  if (!matches.length) return null;
  matches.sort((a, b) => (order[a.comp.service] == null ? 9 : order[a.comp.service]) - (order[b.comp.service] == null ? 9 : order[b.comp.service]));
  const chosen = matches.find((x) => x.row.status && x.row.status !== "operational") || matches.find((x) => x.row.speed && numOrNull(x.row.speed.ttft) != null) || matches[0];
  const row = chosen.row;
  const degraded = row.status === "degraded" || (chosen.comp.status === "degraded" && !row.status);
  const ttftMs = numOrNull(row.speed && row.speed.ttft);
  let level;
  if (degraded) level = "degraded";
  else if (ttftMs != null) level = ttftMs <= fastLimit(reasoning) ? "fast" : "slow";
  else level = "operational";
  return {
    level: level,
    ttftMs: ttftMs,
    // O status do OpenCode não publica uptime percentual por modelo.
    uptime: null,
    hasKey: true,
    noTtftReason: ttftMs == null ? "no-data" : null,
    degraded: degraded,
  };
}

function healthLevelRank(h) {
  if (!h || !h.level || h.level === "nodata") return 3;
  if (h.level === "degraded") return 2;
  if (h.level === "slow") return 1;
  return 0; // "fast" e "operacional" são a faixa verde
}

function isFresh(entry, nowMs) {
  return !!(entry && entry.fetchedAt && nowMs - entry.fetchedAt <= FRESH_MS);
}

function healthHeaders(apiKey) {
  const h = { accept: "application/json" };
  if (apiKey) h.Authorization = "Bearer " + apiKey;
  return h;
}

async function fetchJson(http, url, apiKey) {
  const resp = await http.FetchAsync({ url: url, headers: healthHeaders(apiKey), timeout: REQUEST_TIMEOUT_S });
  if (!resp || !resp.ok) {
    const err = new Error(statusText(resp));
    err.httpStatus = resp ? resp.status : 0;
    throw err;
  }
  return resp.json;
}

function openRouterModelUrl(id) {
  const s = String(id || "");
  const i = s.indexOf("/");
  if (i <= 0) return null;
  return "https://openrouter.ai/api/v1/models/" + s.slice(0, i) + "/" + s.slice(i + 1) + "/endpoints";
}

const CONCRETE_ID_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?::[A-Za-z0-9_.-]+)?$/;

/**
 * Resolve um alias "~...-latest" do OpenRouter para o modelo concreto indicado pelo
 * próprio catálogo (`openrouter.byId[id].alias.slug`). Sem alvo publicado, com alvo
 * ainda alias, inválido ou ausente do catálogo, devolve null → "Sem dados" (sem chutar).
 */
function resolveOpenRouterTarget(model, orById) {
  const m = model || {};
  const id = String(m.id || "");
  const rec = orById && typeof orById === "object" ? orById[id] : null;
  if (!rec || !rec.alias || typeof rec.alias.slug !== "string") return null;
  const target = rec.alias.slug.trim();
  if (target === id || target.startsWith("~") || !CONCRETE_ID_RE.test(target)) return null;
  // Só aceita alvo concreto confirmado no próprio catálogo (não é outra cadeia de alias).
  const targetRec = orById[target];
  if (!targetRec || targetRec.alias) return null;
  return target;
}

/** Pool com concorrência limitada; interrompe tudo ao receber 429. */
async function runPool(items, worker, concurrency) {
  const limit = Math.max(1, concurrency || MAX_CONCURRENCY);
  let cursor = 0;
  let rateLimited = false;
  const results = [];
  const runners = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) {
    runners.push(
      (async () => {
        while (!rateLimited) {
          const idx = cursor++;
          if (idx >= items.length) return;
          const item = items[idx];
          try {
            results.push(await worker(item));
          } catch (e) {
            if (e && e.httpStatus === 429) {
              rateLimited = true;
              return;
            }
            results.push({ key: item.key, item: item, error: e });
          }
        }
      })()
    );
  }
  await Promise.all(runners);
  return { results: results, rateLimited: rateLimited };
}

function wrapEntry(raw, fetchedAt) {
  if (!raw) return { level: "nodata", ttftMs: null, uptime: null, hasKey: false, noTtftReason: null, fetchedAt: fetchedAt, failed: true };
  return {
    level: raw.level || "nodata",
    ttftMs: numOrNull(raw.ttftMs),
    uptime: numOrNull(raw.uptime),
    hasKey: !!raw.hasKey,
    noTtftReason: raw.noTtftReason || null,
    fetchedAt: fetchedAt,
    failed: false,
  };
}

/**
 * Busca saúde para as chaves pedidas, sem sondas e sem bloquear a abertura do painel.
 * modos:
 *  - "visible": só os cartões visíveis (com margem), via GET por modelo no OpenRouter.
 *  - "sweep": rastreio geral da lista filtrada (Ordenar = Tempo de resposta, aba Favoritos
 *    ou Atualizar dados); usa ZDR (1 GET, ids exatos) como fonte principal e o GET por
 *    modelo como reserva para os que faltam, com teto de tempo e concorrência.
 */
async function run(opts) {
  const o = opts || {};
  const http = o.http;
  if (!http || typeof http.FetchAsync !== "function") return { state: normalizeHealth(o.cache && o.cache.health), changed: false, counts: {} };
  const now = typeof o.now === "function" ? o.now() : o.now || Date.now();
  const mode = o.mode === "sweep" ? "sweep" : "visible";
  const state = normalizeHealth(o.cache && o.cache.health);
  const modelMap = new Map();
  for (const m of o.models || []) {
    if (m && m.key) modelMap.set(m.key, m);
  }
  const allKeys = (o.keys || []).filter((k) => typeof k === "string" && modelMap.has(k) && hasSource(modelMap.get(k).providerId));
  const signature = allKeys.slice().sort().join("|");
  const counts = { openrouter: 0, opencode: 0, zdr: 0, fallback: 0, requests: 0, rateLimited: 0, cached: 0 };
  if (mode === "sweep" && state.sweepFetchedAt && state.sweepSignature === signature && now - state.sweepFetchedAt <= FRESH_MS) {
    return { state: state, changed: false, counts: counts, skipped: true };
  }
  // Entradas frescas (<= 15 min) não geram GET: o selo em cache continua visível.
  const keys = allKeys.filter((k) => !isFresh(state.byKey[k], now));
  counts.cached = allKeys.length - keys.length;
  if (!keys.length) return { state: state, changed: false, counts: counts };

  let apiKey = null;
  try {
    apiKey = o.getSecret ? await o.getSecret(SECRET_NAMES.openrouter) : null;
  } catch (e) {
    apiKey = null;
  }
  const hasKey = !!apiKey;
  state.meta.hasKey = hasKey;
  state.meta.lastAttempt = now;

  // Resolve aliases "~...-latest" pelo alvo publicado no catálogo do OpenRouter.
  // Alias sem alvo concreto e verificável é ignorado → "Sem dados", sem tentativa de chute.
  const orById = o.orById || {};
  const eff = new Map();
  for (const k of allKeys) {
    const m = modelMap.get(k);
    if (m.providerId !== "openrouter") continue;
    const target = resolveOpenRouterTarget(m, orById);
    const tRec = target ? orById[target] : null;
    eff.set(k, {
      id: target || String(m.id),
      resolved: !!target,
      isAlias: String(m.id).startsWith("~"),
      reasoning: !!(tRec && tRec.reasoning != null ? tRec.reasoning : m.capabilities && m.capabilities.reasoning),
    });
  }
  for (const k of allKeys) {
    const e = eff.get(k);
    if (e && e.isAlias && !e.resolved) delete state.byKey[k];
  }
  const orKeys = keys.filter((k) => eff.has(k) && (!eff.get(k).isAlias || eff.get(k).resolved));
  const ocKeys = keys.filter((k) => modelMap.get(k).providerId === "opencode");
  const touched = new Set();
  let error = null;
  let rateLimited = false;
  const startedAt = Date.now();

  const notify = () => {
    if (typeof o.onUpdate === "function") o.onUpdate(state);
  };

  // OpenCode: uma única chamada pública cobre todos os modelos do plano.
  if (ocKeys.length) {
    try {
      const payload = await fetchJson(http, OPENCODE_STATUS_URL, null);
      counts.requests++;
      counts.opencode++;
      for (const k of ocKeys) {
        const m = modelMap.get(k);
        const raw = classifyOpenCode(payload, m.id, !!(m.capabilities && m.capabilities.reasoning));
        state.byKey[k] = wrapEntry(raw, now);
        touched.add(k);
      }
      notify();
    } catch (e) {
      error = e && e.message ? String(e.message).slice(0, 160) : "falhou";
      if (e && e.httpStatus === 429) rateLimited = true;
      for (const k of ocKeys) {
        delete state.byKey[k];
        touched.add(k);
      }
    }
  }

  // OpenRouter: no rastreio geral, uma chamada ao ZDR cobre os ids exatos do catálogo.
  let zdrEndpoints = null;
  if (mode === "sweep" && orKeys.length && !rateLimited) {
    try {
      const payload = await fetchJson(http, ZDR_URL, apiKey);
      counts.requests++;
      counts.zdr++;
      const rows = payload && Array.isArray(payload.data) ? payload.data : [];
      zdrEndpoints = new Map();
      for (const ep of rows) {
        if (!ep || !ep.model_id) continue;
        let arr = zdrEndpoints.get(String(ep.model_id));
        if (!arr) {
          arr = [];
          zdrEndpoints.set(String(ep.model_id), arr);
        }
        arr.push(ep);
      }
      for (const k of orKeys) {
        const eps = zdrEndpoints.get(eff.get(k).id);
        if (!eps) continue;
        const raw = classifyOpenRouter(eps, { hasKey: hasKey, reasoning: eff.get(k).reasoning });
        if (raw) {
          state.byKey[k] = wrapEntry(raw, now);
          touched.add(k);
          counts.openrouter++;
        }
      }
      notify();
    } catch (e) {
      error = e && e.message ? String(e.message).slice(0, 160) : "falhou";
      if (e && e.httpStatus === 429) rateLimited = true;
      zdrEndpoints = null;
    }
  }

  // Reserva (ou modo visível): GET por modelo concreto, sem repetir o mesmo alvo
  // quando vários aliases apontam para ele; limitado e dentro do teto de tempo.
  const remaining = orKeys.filter((k) => !touched.has(k) && !rateLimited && Date.now() - startedAt < SWEEP_BUDGET_MS);
  const byTarget = new Map();
  for (const k of remaining) {
    const id = eff.get(k).id;
    let group = byTarget.get(id);
    if (!group) {
      group = { id: id, keys: [], reasoning: eff.get(k).reasoning };
      byTarget.set(id, group);
    }
    group.keys.push(k);
  }
  if (byTarget.size) {
    const pool = await runPool(
      Array.from(byTarget.values()),
      async (group) => {
        if (rateLimited || Date.now() - startedAt >= SWEEP_BUDGET_MS) return { key: group.id, skipped: true };
        const url = openRouterModelUrl(group.id);
        if (!url) return { key: group.id, error: new Error("id inválido") };
        const payload = await fetchJson(http, url, apiKey);
        counts.requests++;
        const eps = payload && payload.data && Array.isArray(payload.data.endpoints) ? payload.data.endpoints : [];
        const raw = classifyOpenRouter(eps, { hasKey: hasKey, reasoning: group.reasoning });
        const entry = wrapEntry(raw, now);
        for (const k of group.keys) {
          state.byKey[k] = entry;
          touched.add(k);
          counts.openrouter++;
        }
        counts.fallback++;
        return { key: group.id, ok: true };
      },
      MAX_CONCURRENCY
    );
    if (pool.rateLimited) rateLimited = true;
    for (const r of pool.results) {
      if (r && r.error) {
        error = error || (r.error && r.error.message ? String(r.error.message).slice(0, 160) : "falhou");
        const affected = r.item && Array.isArray(r.item.keys) ? r.item.keys : [r.key];
        for (const k of affected) {
          delete state.byKey[k];
          touched.add(k);
        }
      }
    }
    notify();
  }

  // 429: para e os não buscados ficam "Sem dados" (não mantém selo antigo como se fosse atual).
  if (rateLimited) {
    counts.rateLimited++;
    error = error || "limite de requisições (HTTP 429)";
    for (const k of keys) {
      if (!touched.has(k)) {
        delete state.byKey[k];
        touched.add(k);
      }
    }
  }

  state.fetchedAt = now;
  if (mode === "sweep" && !rateLimited) {
    state.sweepFetchedAt = now;
    state.sweepSignature = signature;
  }
  state.meta.status = rateLimited ? "rate-limited" : error ? "error" : "ok";
  state.meta.error = error;
  if (!error) state.meta.lastSuccess = now;

  return { state: state, changed: true, counts: counts, error: error, rateLimited: rateLimited };
}

module.exports = {
  FRESH_MS,
  IDLE_PAUSE_MS,
  VISIBLE_MARGIN,
  MAX_CONCURRENCY,
  SWEEP_BUDGET_MS,
  FAST_TTFT_MS,
  REASONING_FACTOR,
  DEGRADED_UPTIME,
  GOOD_UPTIME,
  ZDR_URL,
  OPENCODE_STATUS_URL,
  SOURCE_PROVIDERS,
  hasSource,
  emptyHealth,
  normalizeHealth,
  classifyOpenRouter,
  classifyOpenCode,
  fastLimit,
  healthLevelRank,
  healthHeaders,
  openRouterModelUrl,
  resolveOpenRouterTarget,
  isFresh,
  run,
};
