"use strict";

// Coleta das fontes externas e orquestração da atualização (uma vez por dia, ou quando o usuário pede).
// Regra de ouro: se uma fonte falhar, o cache bom anterior é mantido e o erro é apenas registrado.
// Nenhuma chave de API é gravada, registrada em log ou incluída em mensagens de erro.

const { fetchAa } = require("./aa.js");
const { fetchLmarena } = require("./lmarena.js");
const ollama = require("./ollama.js");
const { DAY_MS, deepClone, numOrNull } = require("./util.js");
const { fmtIsoDate, fmtDate, fmtDateTime } = require("./format.js");
const { PT, fill } = require("./i18n.js");

const SECRET_NAMES = {
  aa: "ARTIFICIAL_ANALYSIS_API_KEY",
  hf: "HUGGING_FACE_TOKEN",
  openrouter: "OPENROUTER_API_KEY",
  google: "GOOGLE_AI_STUDIO_API_KEY",
  nvidia: "NVIDIA_API_KEY",
};

const SOURCE_IDS = ["catalog", "openrouter", "modelsdev", "aa", "lmarena", "ollama"];

const SOURCE_LABELS = {
  catalog: "Catálogo do OpenCode",
  openrouter: "OpenRouter (modelos e preços públicos)",
  modelsdev: "models.dev (capacidades)",
  aa: "Artificial Analysis (benchmarks e velocidade)",
  lmarena: "LMArena (preferência humana)",
  ollama: "Ollama local",
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Limita o tempo total de uma fonte (a promessa original continua em segundo plano e é ignorada). */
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

const DEFAULT_TIMEOUTS = { openrouter: 25000, modelsdev: 60000, aa: 65000, lmarena: 60000 };

function emptyCache() {
  return {
    schema: 1,
    savedAt: null,
    catalog: null,
    openrouter: null,
    modelsdev: null,
    aa: null,
    lmarena: null,
    ollama: null,
    health: null,
    meta: {},
  };
}

function statusText(resp) {
  if (!resp) return "sem conexão";
  const s = resp.status;
  if (!s) return "sem conexão";
  if (s === 401 || s === 403) return "chave recusada (HTTP " + s + ")";
  if (s === 429) return "limite de requisições (HTTP 429)";
  if (s >= 500) return "serviço indisponível (HTTP " + s + ")";
  return "HTTP " + s;
}

function safeMessage(e) {
  return String(e && e.message ? e.message : e || "falhou").slice(0, 200);
}

function trimCatalogModel(m) {
  const caps = m.capabilities || {};
  const out = {
    id: String(m.id || m.modelID || m.name || ""),
    providerID: String(m.providerID || ""),
    name: String(m.name || m.id || m.modelID || ""),
    family: m.family || null,
    capabilities: {
      tools: caps.tools != null ? !!caps.tools : null,
      input: Array.isArray(caps.input) ? caps.input.slice() : [],
      output: Array.isArray(caps.output) ? caps.output.slice() : [],
    },
    variants: (Array.isArray(m.variants) ? m.variants : []).map((v) => String(v && v.id != null ? v.id : v)),
    released: m.released != null ? m.released : m.time && m.time.released ? m.time.released : null,
    cost: Array.isArray(m.cost) ? m.cost : m.cost ? [m.cost] : null,
    limit: m.limit || null,
    enabled: m.enabled !== false,
    status: m.status || null,
  };
  return out;
}

/** Converte a lista de ModelEntry do serviço Models.List() em modelos de catálogo simplificados. */
function catalogFromList(list) {
  const out = [];
  for (const e of list || []) {
    if (!e) continue;
    const modelId = String(e.modelId || e.id || "");
    const providerId = String(e.providerId || e.providerID || "");
    if (!modelId || !providerId) continue;
    out.push({
      id: modelId,
      providerID: providerId,
      name: String(e.name || modelId),
      family: null,
      capabilities: { tools: null, input: [], output: [] },
      variants: [],
      released: null,
      cost: null,
      limit: null,
      enabled: true,
      status: "active",
    });
  }
  return out;
}

function trimOpenRouter(m) {
  const p = m.pricing || {};
  const overrides = Array.isArray(p.overrides)
    ? p.overrides
        .map((o) => [numOrNull(o && o.min_prompt_tokens) || 0, numOrNull(o && o.prompt), numOrNull(o && o.completion)])
        .filter((x) => x[1] != null && x[2] != null)
    : [];
  const alias = m.alias_target || m.alias || null;
  const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
  const arch = m.architecture || {};
  const inputs = Array.isArray(arch.input_modalities) ? arch.input_modalities : [];
  return {
    name: String(m.name || m.id),
    ctx: numOrNull(m.context_length),
    maxOut: numOrNull(m.top_provider && m.top_provider.max_completion_tokens),
    prompt: numOrNull(p.prompt),
    completion: numOrNull(p.completion),
    cacheRead: numOrNull(p.input_cache_read),
    cacheWrite: numOrNull(p.input_cache_write),
    overrides: overrides,
    alias: alias && alias.slug ? { slug: String(alias.slug), name: alias.name ? String(alias.name) : null } : null,
    tools: params.includes("tools"),
    vision: inputs.includes("image") || inputs.includes("video"),
    reasoning: !!m.reasoning || params.includes("reasoning") || params.includes("reasoning_effort"),
    created: numOrNull(m.created),
  };
}

async function fetchOpenRouter(http, apiKey, nowMs) {
  const headers = { accept: "application/json" };
  if (apiKey) headers.Authorization = "Bearer " + apiKey;
  const resp = await http.FetchAsync({ url: "https://openrouter.ai/api/v1/models", headers: headers, timeout: 30 });
  if (!resp || !resp.ok) throw new Error(statusText(resp));
  const data = resp.json && resp.json.data;
  if (!Array.isArray(data)) throw new Error("resposta inesperada");
  const byId = {};
  for (const m of data) {
    if (m && m.id) byId[String(m.id)] = trimOpenRouter(m);
  }
  return { fetchedAt: nowMs, byId: byId };
}

function trimMdModel(m) {
  return {
    tools: m.tool_call === true,
    reasoning: m.reasoning === true,
    attachment: m.attachment === true,
    structured: m.structured_output === true,
    ctx: numOrNull(m.limit && m.limit.context),
    out: numOrNull(m.limit && m.limit.output),
    costIn: numOrNull(m.cost && m.cost.input),
    costOut: numOrNull(m.cost && m.cost.output),
    cacheRead: numOrNull(m.cost && m.cost.cache_read),
    cacheWrite: numOrNull(m.cost && m.cost.cache_write),
    input: m.modalities && Array.isArray(m.modalities.input) ? m.modalities.input.slice() : [],
    output: m.modalities && Array.isArray(m.modalities.output) ? m.modalities.output.slice() : [],
    releaseDate: m.release_date || null,
  };
}

/** Baixa o catálogo do models.dev (grande) e guarda só as chaves necessárias: "provedor/id". */
async function fetchModelsDev(http, neededKeys, nowMs) {
  const resp = await http.FetchAsync({ url: "https://models.dev/api.json", headers: { accept: "application/json" }, timeout: 45 });
  if (!resp || !resp.ok) throw new Error(statusText(resp));
  const all = resp.json;
  if (!all || typeof all !== "object") throw new Error("resposta inesperada");
  const byProvider = new Map();
  for (const k of neededKeys || []) {
    const i = k.indexOf("/");
    if (i < 0) continue;
    const prov = k.slice(0, i);
    const mid = k.slice(i + 1);
    let arr = byProvider.get(prov);
    if (!arr) {
      arr = [];
      byProvider.set(prov, arr);
    }
    arr.push([k, mid]);
  }
  const byKey = {};
  for (const entry of byProvider.entries()) {
    const prov = entry[0];
    const p = all[prov];
    if (!p || !p.models) continue;
    for (const pair of entry[1]) {
      const m = p.models[pair[1]];
      if (m) byKey[pair[0]] = trimMdModel(m);
    }
  }
  return { fetchedAt: nowMs, byKey: byKey };
}

/** Quanto tempo falta (ms) para uma fonte em 429 poder ser tentada de novo. */
function rateLimitWait(meta, nowMs) {
  const until = meta && meta.rateLimitUntil;
  return until && until > nowMs ? until - nowMs : 0;
}

/** Uma fonte está "vencida"? Respeita Retry-After mesmo no botão "Atualizar dados". */
function isDue(meta, nowMs, force, auto) {
  if (rateLimitWait(meta, nowMs) > 0) return false;
  if (force) return true;
  if (!meta) return true;
  // Cota baixa (X-RateLimit-Remaining): espaça as atualizações automáticas sem bloquear o botão manual.
  if (auto && meta.autoDeferUntil && nowMs < meta.autoDeferUntil) return false;
  const lastSuccess = meta.lastSuccess || 0;
  if (lastSuccess && nowMs - lastSuccess <= DAY_MS) return false;
  // nunca deu certo (ou passou de 24 h): na atualização automática, evita insistir logo após uma falha
  if (auto && meta.lastAttempt && nowMs - meta.lastAttempt < 30 * 60 * 1000 && meta.lastAttempt > lastSuccess) return false;
  return true;
}

/** Existe alguma fonte para atualizar automaticamente agora? */
function needsAutoUpdate(cache, nowMs) {
  const meta = (cache && cache.meta) || {};
  for (const id of SOURCE_IDS) {
    // Ollama: janela curta e própria (é local e barato — nunca tem cota nem chave).
    if (id === "ollama") {
      if (ollama.ollamaStale(meta.ollama, nowMs)) return true;
      continue;
    }
    if (isDue(meta[id], nowMs, false, true)) return true;
  }
  return false;
}

/**
 * Executa a atualização. Nunca lança exceção por falha de fonte: devolve o cache novo e o relatório.
 * @param {object} opts
 * @param {object|null} opts.cache cache anterior
 * @param {boolean} opts.force true = botão "Atualizar dados" (ignora o prazo de 24 h)
 * @param {boolean} opts.auto true = atualização automática da abertura
 * @param {string[]} [opts.only] restringe a algumas fontes (ex.: ["catalog"])
 */
async function runRefresh(opts) {
  const now = opts.now || Date.now;
  const wait = opts.wait || delay;
  const S = opts.strings || PT.refresh;
  const LBL = (id) => (S.labels && S.labels[id]) || SOURCE_LABELS[id];
  const work = opts.cache && opts.cache.schema === 1 ? deepClone(opts.cache) : emptyCache();
  work.meta = work.meta || {};
  const report = [];
  const force = !!opts.force;
  const auto = !!opts.auto;
  const only = Array.isArray(opts.only) ? opts.only : null;
  const wanted = (id) => !only || only.includes(id);
  const to = Object.assign({}, DEFAULT_TIMEOUTS, opts.timeouts || {});
  let stepIndex = 0;

  const progress = (id, detail) => {
    if (!opts.onProgress) return;
    try {
      opts.onProgress({ id: id, label: LBL(id), step: stepIndex, total: SOURCE_IDS.length, detail: detail || "" });
    } catch (e) {
      /* o progresso é só visual */
    }
  };

  // ---------------- 1) Catálogo conectado do OpenCode ----------------
  if (wanted("catalog")) {
    if (isDue(work.meta.catalog, now(), force, auto) || opts.forceCatalog) {
      progress("catalog", S.progress.catalog);
      const t = now();
      let res = null;
      let err = null;
      try {
        res = opts.catalogFromServer ? await opts.catalogFromServer() : null;
      } catch (e) {
        res = null;
        err = S.errServer;
      }
      if (!res) {
        let list = [];
        try {
          list = opts.catalogFromList ? opts.catalogFromList() || [] : [];
        } catch (e) {
          list = [];
        }
        if (list.length >= 10) res = { models: list, source: "models.list", directory: null };
      }
      if (!res && opts.seed && Array.isArray(opts.seed.models) && opts.seed.models.length) {
        res = {
          models: opts.seed.models.map((m) => trimCatalogModel(m)),
          source: "seed",
          directory: opts.seed.directory || null,
          capturedAt: opts.seed.capturedAt || null,
        };
      }
      const prev = work.meta.catalog || {};
      if (res) {
        work.catalog = {
          fetchedAt: t,
          source: res.source,
          directory: res.directory || null,
          capturedAt: res.capturedAt || null,
          models: res.models,
        };
        if (res.source === "seed") {
          work.meta.catalog = {
            lastAttempt: t,
            lastSuccess: prev.lastSuccess || null,
            status: "seed",
            error: err || S.errSeed,
            count: res.models.length,
          };
          report.push({
            id: "catalog",
            label: LBL("catalog"),
            status: "reserva",
            detail: fill(S.seedDetail, { date: fmtIsoDate(res.capturedAt), n: res.models.length }),
          });
        } else {
          work.meta.catalog = { lastAttempt: t, lastSuccess: t, status: "ok", error: null, count: res.models.length };
          const n = res.models.length;
          report.push({
            id: "catalog",
            label: LBL("catalog"),
            status: "ok",
            detail: fill(res.source === "server" ? S.catalogOk : S.catalogList, { n: n }),
          });
        }
      } else {
        work.meta.catalog = Object.assign({}, prev, { lastAttempt: t, status: "error", error: err || S.errNoResp });
        report.push({ id: "catalog", label: LBL("catalog"), status: "falhou", detail: (err || S.errNoResp) + (work.catalog ? S.keptPrevCatalog : "") });
      }
    } else {
      report.push({ id: "catalog", label: LBL("catalog"), status: "ignorado", detail: S.inDate });
    }
  }
  stepIndex++;

  // ---------------- 2) OpenRouter (modelos, preços públicos, aliases) ----------------
  if (wanted("openrouter")) {
    if (isDue(work.meta.openrouter, now(), force, auto)) {
      progress("openrouter", S.progress.openrouter);
      let key = null;
      try {
        key = await opts.getSecret(SECRET_NAMES.openrouter);
      } catch (e) {
        key = null;
      }
      try {
        const r = await withTimeout(fetchOpenRouter(opts.http, key, now()), to.openrouter, "OpenRouter");
        const n = Object.keys(r.byId).length;
        work.openrouter = { fetchedAt: r.fetchedAt, byId: r.byId };
        work.meta.openrouter = { lastAttempt: now(), lastSuccess: now(), status: "ok", error: null, count: n };
        report.push({ id: "openrouter", label: LBL("openrouter"), status: "ok", detail: fill(S.orOk, { n: n }) });
      } catch (e) {
        const msg = safeMessage(e);
        work.meta.openrouter = Object.assign({}, work.meta.openrouter || {}, { lastAttempt: now(), status: "error", error: msg });
        report.push({ id: "openrouter", label: LBL("openrouter"), status: "falhou", detail: msg + (work.openrouter ? S.keptPrev : "") });
      }
    } else {
      report.push({ id: "openrouter", label: LBL("openrouter"), status: "ignorado", detail: S.inDate });
    }
  }
  stepIndex++;

  // ---------------- 3) models.dev (só as chaves do catálogo conectado) ----------------
  if (wanted("modelsdev")) {
    const needed = (work.catalog && Array.isArray(work.catalog.models) ? work.catalog.models : []).map((m) => String(m.providerID) + "/" + String(m.id));
    if (!needed.length) {
      report.push({ id: "modelsdev", label: LBL("modelsdev"), status: "ignorado", detail: S.mdSkip });
    } else if (isDue(work.meta.modelsdev, now(), force, auto)) {
      progress("modelsdev", S.progress.modelsdev);
      try {
        const r = await withTimeout(fetchModelsDev(opts.http, needed, now()), to.modelsdev, "models.dev");
        const n = Object.keys(r.byKey).length;
        work.modelsdev = { fetchedAt: r.fetchedAt, byKey: r.byKey };
        work.meta.modelsdev = { lastAttempt: now(), lastSuccess: now(), status: "ok", error: null, count: n };
        report.push({ id: "modelsdev", label: LBL("modelsdev"), status: "ok", detail: fill(S.mdOk, { n: n, total: needed.length }) });
      } catch (e) {
        const msg = safeMessage(e);
        work.meta.modelsdev = Object.assign({}, work.meta.modelsdev || {}, { lastAttempt: now(), status: "error", error: msg });
        report.push({ id: "modelsdev", label: LBL("modelsdev"), status: "falhou", detail: msg + (work.modelsdev ? S.keptPrev : "") });
      }
    } else {
      report.push({ id: "modelsdev", label: LBL("modelsdev"), status: "ignorado", detail: S.inDate });
    }
  }
  stepIndex++;

  // ---------------- 4) Artificial Analysis ----------------
  if (wanted("aa")) {
    const waitMs = rateLimitWait(work.meta.aa, now());
    if (waitMs > 0) {
      // 429 com Retry-After (ou janela fixa de 24 h): não tenta nem abrindo nem no botão.
      report.push({
        id: "aa",
        label: LBL("aa"),
        status: "aguardando",
        detail: fill(S.aaWaiting, { time: fmtDateTime(work.meta.aa.rateLimitUntil) }),
      });
    } else if (isDue(work.meta.aa, now(), force, auto)) {
      progress("aa", S.progress.aa);
      let key = null;
      try {
        key = await opts.getSecret(SECRET_NAMES.aa);
      } catch (e) {
        key = null;
      }
      if (!key) {
        work.meta.aa = Object.assign({}, work.meta.aa || {}, {
          lastAttempt: now(),
          status: "no-key",
          error: S.aaNoKey,
          count: work.aa && Array.isArray(work.aa.rows) ? work.aa.rows.length : 0,
        });
        report.push({
          id: "aa",
          label: SOURCE_LABELS.aa,
          status: "sem-chave",
          detail: S.aaNoKey + (work.aa ? S.keptPrev : ""),
        });
      } else {
        try {
          const r = await withTimeout(fetchAa(opts.http, key, { now: now, wait: opts.netWait || wait }), to.aa, "Artificial Analysis");
          const rate = r.rate || {};
          work.aa = { fetchedAt: r.fetchedAt, indexVersion: r.indexVersion, rows: r.rows, stale: false };
          work.meta.aa = {
            lastAttempt: now(),
            lastSuccess: now(),
            status: "ok",
            error: null,
            count: r.rows.length,
            rateLimitRemaining: rate.remaining != null ? rate.remaining : null,
            rateLimitResetAt: rate.resetAt || null,
            rateLimitUntil: null,
            autoDeferUntil: r.autoDeferUntil || null,
          };
          report.push({ id: "aa", label: LBL("aa"), status: "ok", detail: fill(S.aaOk, { n: r.rows.length, v: r.indexVersion || "?" }) });
        } catch (e) {
          const msg = safeMessage(e);
          const rate = e && e.rate ? e.rate : null;
          const until = rate && rate.retryAfterUntil ? rate.retryAfterUntil : e && e.status === 429 ? now() + DAY_MS : null;
          const prev = work.meta.aa || {};
          work.meta.aa = Object.assign({}, prev, {
            lastAttempt: now(),
            lastSuccess: prev.lastSuccess || (work.aa && work.aa.fetchedAt) || null,
            status: "error",
            error: msg,
            rateLimitUntil: until || null,
            rateLimitRemaining: rate && rate.remaining != null ? rate.remaining : prev.rateLimitRemaining != null ? prev.rateLimitRemaining : null,
            rateLimitResetAt: (rate && rate.resetAt) || prev.rateLimitResetAt || null,
          });
          // Último cache bom é mantido e marcado como antigo, com a data do último sucesso.
          if (work.aa) work.aa.stale = true;
          const kept = work.aa ? fill(S.keptPrevStale, { date: fmtDate(work.aa.fetchedAt) }) : "";
          const waiting = until ? " · " + fill(S.aaWaitUntil, { time: fmtDateTime(until) }) : "";
          report.push({ id: "aa", label: LBL("aa"), status: "falhou", detail: msg + kept + waiting });
        }
      }
    } else {
      const defer = auto && work.meta.aa && work.meta.aa.autoDeferUntil && now() < work.meta.aa.autoDeferUntil;
      report.push({ id: "aa", label: LBL("aa"), status: "ignorado", detail: defer ? fill(S.aaSpacing, { time: fmtDateTime(work.meta.aa.autoDeferUntil) }) : S.inDate });
    }
  }
  stepIndex++;

  // ---------------- 5) LMArena (dataset público no Hugging Face) ----------------
  if (wanted("lmarena")) {
    if (isDue(work.meta.lmarena, now(), force, auto)) {
      progress("lmarena", S.progress.lmarena);
      let token = null;
      try {
        token = await opts.getSecret(SECRET_NAMES.hf);
      } catch (e) {
        token = null;
      }
      try {
        const r = await withTimeout(fetchLmarena(opts.http, token, { now: now, wait: opts.netWait || wait }), to.lmarena, "LMArena");
        const total = Object.keys(r.categories).reduce((s, k) => s + r.categories[k].rows.length, 0);
        work.lmarena = { fetchedAt: r.fetchedAt, categories: r.categories };
        work.meta.lmarena = { lastAttempt: now(), lastSuccess: now(), status: "ok", error: null, count: total };
        report.push({ id: "lmarena", label: LBL("lmarena"), status: "ok", detail: fill(S.lmOk, { n: total }) });
      } catch (e) {
        const msg = safeMessage(e);
        work.meta.lmarena = Object.assign({}, work.meta.lmarena || {}, { lastAttempt: now(), status: "error", error: msg });
        report.push({ id: "lmarena", label: LBL("lmarena"), status: "falhou", detail: msg + (work.lmarena ? S.keptPrev : "") });
      }
    } else {
      report.push({ id: "lmarena", label: LBL("lmarena"), status: "ignorado", detail: S.inDate });
    }
  }
  stepIndex++;

  // ---------------- 6) Ollama local (opcional: sem resposta NÃO é erro) ----------------
  // Sempre confere quando a atualização roda (é local, barato e não tem cota):
  // a janela de 15 min vale só para decidir se VALE ABRIR um ciclo automático
  // (needsAutoUpdate / abertura do painel). Sem Ollama: status "offline" no
  // relatório, cache anterior mantido e NENHUM erro na tela.
  if (wanted("ollama")) {
    progress("ollama", S.progress.ollama);
    const t = now();
    let res = null;
    try {
      res = await ollama.fetchOllama(opts.http, t, { now: now });
    } catch (e) {
      res = null;
    }
    if (res) {
      work.ollama = res;
      work.meta.ollama = { lastAttempt: t, lastSuccess: t, status: "ok", error: null, count: res.models.length };
      report.push({ id: "ollama", label: LBL("ollama"), status: "ok", detail: fill(S.ollamaOk, { n: res.models.length }) });
    } else {
      work.meta.ollama = Object.assign({}, work.meta.ollama || {}, {
        lastAttempt: t,
        lastSuccess: (work.meta.ollama && work.meta.ollama.lastSuccess) || null,
        status: "offline",
        error: null,
        count: work.ollama && Array.isArray(work.ollama.models) ? work.ollama.models.length : 0,
      });
      report.push({ id: "ollama", label: LBL("ollama"), status: "offline", detail: S.ollamaOffline });
    }
  }

  work.savedAt = now();
  return { cache: work, report: report };
}

module.exports = {
  SECRET_NAMES,
  SOURCE_IDS,
  SOURCE_LABELS,
  emptyCache,
  statusText,
  safeMessage,
  trimCatalogModel,
  catalogFromList,
  trimOpenRouter,
  fetchOpenRouter,
  trimMdModel,
  fetchModelsDev,
  rateLimitWait,
  isDue,
  needsAutoUpdate,
  runRefresh,
};
