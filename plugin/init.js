"use strict";

// Plugin "Modelos" para o OpenCode Desktop.
// Entrada na barra lateral -> painel com os modelos realmente disponíveis no OpenCode do usuário,
// cruzados com preço, contexto, capacidades e benchmarks de fontes públicas.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const panelView = require("./ui.js");
const { buildViewModel } = require("./core/catalog.js");
const { needsAutoUpdate, runRefresh, trimCatalogModel, SECRET_NAMES } = require("./core/sources.js");
const { ollamaStale, OLLAMA_RECHECK_MS } = require("./core/ollama.js");
const freeverify = require("./core/freeverify.js");
const health = require("./core/health.js");
const { SCENARIOS } = require("./core/pricing.js");
const { PROFILES } = require("./core/rank.js");
const { getStrings, detectLocale, fill } = require("./core/i18n.js");
const fmtCore = require("./core/format.js");

const manual = {
  aliases: require("./manual/aliases.js"),
  planConfig: require("./manual/planConfig.js"),
  freeConfig: require("./manual/freeConfig.js"),
  lmSnapshot: require("./manual/lmSnapshot.js"),
  seed: require("./manual/seed.js"),
  localFallback: require("./manual/local-fallback.js"),
};

// Pasta local de segredos do projeto: plugin/secrets/secrets-import.json.
// É o único jeito de ler um arquivo fora dos dados do plugin: o sandbox só permite require dentro da pasta do plugin.
// O arquivo NÃO é apagado nem copiado para lugar nenhum pelo plugin; os valores vão para o cofre do sistema.
let localSecrets = null;
try {
  const loaded = require("./secrets/secrets-import.json");
  if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) localSecrets = loaded;
} catch (e) {
  localSecrets = null;
}

const DEFAULT_PREFS = {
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
};

const TAB_IDS = ["todos", "novos", "gratuitos", "pagos", "assinatura", "favoritos", "locais"];
const SORT_IDS = ["recomendado", "desempenho", "custo-beneficio", "custo", "recente", "contexto", "velocidade", "tempo-resposta"];

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizePrefs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const p = Object.assign({}, DEFAULT_PREFS, src);
  p.filters = Object.assign({}, DEFAULT_PREFS.filters, src.filters && typeof src.filters === "object" ? src.filters : {});
  p.fav = Array.isArray(src.fav) ? src.fav.filter((x) => typeof x === "string") : [];
  p.cmp = Array.isArray(src.cmp) ? src.cmp.filter((x) => typeof x === "string").slice(0, 3) : [];
  // Perfis antigos removidos (revisão literária pesada, artigo/Substack) continuam
  // válidos apontando para o perfil de redação mais próximo; o resto cai no geral.
  const PROFILE_ALIAS = { revisao: "escrita", artigo: "escrita" };
  if (PROFILE_ALIAS[p.profile]) p.profile = PROFILE_ALIAS[p.profile];
  if (!PROFILES.some((x) => x.id === p.profile)) p.profile = "geral";
  if (!SCENARIOS.some((x) => x.id === p.scenario)) p.scenario = "codigo";
  if (!TAB_IDS.includes(p.tab)) p.tab = "todos";
  if (!SORT_IDS.includes(p.sort)) p.sort = "recomendado";
  if (!["auto", "pt", "en"].includes(p.lang)) p.lang = "auto";
  // Provedor tri-estado: aceita qualquer id não-vazio vindo do catálogo (google,
  // nvidia, groq…) e o prefixo "!" de EXCLUSÃO ("!nvidia" = todos menos NVIDIA).
  // "all" é o neutro. O filtro é normalizado para minúsculas.
  const prov = typeof p.filters.provider === "string" ? p.filters.provider.trim().toLowerCase() : "";
  p.filters.provider = prov || "all";
  p.filters.minContext = Math.max(0, Number(p.filters.minContext) || 0);
  p.filters.tools = !!p.filters.tools;
  p.filters.vision = !!p.filters.vision;
  p.tokensIn = clampNum(p.tokensIn, 500, 1000000, 400000);
  p.tokensOut = clampNum(p.tokensOut, 100, 200000, 80000);
  p.fx = clampNum(p.fx, 4, 8, 5.45);
  return p;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function plog(message) {
  try {
    if (typeof console !== "undefined" && console && typeof console.log === "function") console.log("[modelos] " + message);
  } catch (e) {}
}

module.exports = plugin.defineWindow((ctx) => {
  function svc(name) {
    try {
      return ctx.GetService(name);
    } catch (e) {
      return null;
    }
  }

  const Layout = svc("Layout");
  const Server = svc("Server");
  const Models = svc("Models");
  const App = svc("App");
  const System = svc("System");
  const Secrets = svc("Secrets");
  const Http = svc("Http");
  const Dialog = svc("Dialog");
  const Popover = svc("Popover");
  const Composer = svc("Composer");
  const Sessions = svc("Sessions");
  const Toast = svc("Toast");
  const Store = svc("Store");

  function toastInfo(title, desc) {
    try {
      if (Toast && Toast.Info) Toast.Info(title, desc);
    } catch (e) {}
  }
  function toastSuccess(title, desc) {
    try {
      if (Toast && Toast.Success) Toast.Success(title, desc);
    } catch (e) {}
  }
  function toastError(title, desc) {
    try {
      if (Toast && Toast.Error) Toast.Error(title, desc);
    } catch (e) {}
  }

  // ------------------------------------------------------------------ preferências
  let prefsStore = null;
  try {
    if (Store) prefsStore = Store.Value("prefs", DEFAULT_PREFS);
  } catch (e) {
    prefsStore = null;
  }
  let prefs = normalizePrefs(null);
  try {
    if (prefsStore) prefs = normalizePrefs(prefsStore.Get());
  } catch (e) {}
  function savePrefs() {
    try {
      if (prefsStore) prefsStore.Set(JSON.parse(JSON.stringify(prefs)));
    } catch (e) {}
  }

  // ------------------------------------------------------------------ idioma (PT/EN)
  function appLocale() {
    try {
      return App && typeof App.Locale === "function" ? App.Locale() : "";
    } catch (e) {
      return "";
    }
  }
  function resolveLang() {
    return prefs.lang === "auto" ? detectLocale(appLocale()) : prefs.lang;
  }
  let strings = getStrings(resolveLang());
  try {
    fmtCore.setLocale(resolveLang());
  } catch (e) {}
  function applyLang(lang) {
    prefs.lang = lang;
    savePrefs();
    strings = getStrings(resolveLang());
    try {
      fmtCore.setLocale(resolveLang());
    } catch (e) {}
    rebuild();
    changed.Fire();
  }

  // ------------------------------------------------------------------ estado
  const changed = ctx.CreateSignal();
  const searchEditor = ctx.CreateEditor("");

  const helpOpenDefault = {};
  for (const id of panelView.DEFAULT_HELP_OPEN) helpOpenDefault["help:" + id] = true;

  const state = {
    screen: "lista",
    detailKey: null,
    detailVariant: null,
    loading: true,
    refreshing: false,
    progress: null,
    report: null,
    updateSeq: 0,
    hasKey: { aa: null, hf: null, or: null, gs: null, nv: null },
    ui: Object.assign({ filtersOpen: false, criteriaOpen: false }, helpOpenDefault),
  };

  let cache = null;
  // Instante em que o painel foi aberto: a conferência diária (e o aviso de "vencido")
  // é avaliada só na abertura, nunca por relógio enquanto o OpenCode permanece aberto.
  const openedAt = Date.now();
  let viewData = buildViewModel({ cache: {}, manual: manual, now: openedAt });
  let updating = null;
  // Última tentativa (bem-sucedida ou não) de reconferir o Ollama na abertura:
  // no máximo uma por janela, independentemente do estado do cache.
  let lastOllamaPoll = 0;
  // Saúde/resposta: busca em background só enquanto alguém está olhando o painel.
  // 30 min sem interação (clique, rolagem, troca de aba) pausam novas requisições.
  let lastInteraction = openedAt;
  let healthBusy = false;
  let healthQueued = null;
  let lastVisibleKeys = [];

  function healthActive() {
    return Date.now() - lastInteraction <= health.IDLE_PAUSE_MS;
  }

  function noteInteraction() {
    const wasPaused = !healthActive();
    lastInteraction = Date.now();
    if (wasPaused && lastVisibleKeys.length) ensureHealth("visible", lastVisibleKeys);
  }

  async function persistHealth() {
    try {
      if (updating) await updating;
      await App.WriteDataFileAsync("cache.json", JSON.stringify(cache));
    } catch (e) {
      plog("aviso: não consegui gravar o cache de saúde.");
    }
  }

  async function ensureHealth(mode, keys) {
    if (!cache || !Array.isArray(keys) || !keys.length || !healthActive()) return;
    if (healthBusy) {
      healthQueued = { mode: mode, keys: keys };
      return;
    }
    healthBusy = true;
    try {
      const res = await health.run({
        http: Http,
        getSecret: getSecretValue,
        cache: cache,
        mode: mode,
        keys: keys,
        models: viewData.models,
        orById: (cache.openrouter && cache.openrouter.byId) || {},
        now: () => Date.now(),
        onUpdate: (st) => applyHealth(st),
      });
      if (res && res.state) {
        applyHealth(res.state);
        if (res.changed) persistHealth();
      }
    } catch (e) {
      plog("saúde/resposta falhou: " + String((e && e.message) || e).slice(0, 120));
    } finally {
      healthBusy = false;
      if (healthQueued) {
        const next = healthQueued;
        healthQueued = null;
        if (healthActive()) ensureHealth(next.mode, next.keys);
      }
    }
  }

  function ensureHealthVisible(keys) {
    lastVisibleKeys = (keys || []).slice();
    // Em modo comum não varrer o catálogo: só os cartões visíveis (+ margem).
    if (prefs.sort === "tempo-resposta" || prefs.tab === "favoritos") return;
    ensureHealth("visible", lastVisibleKeys);
  }

  function ensureHealthSweep(keys) {
    lastVisibleKeys = (keys || []).slice();
    ensureHealth("sweep", lastVisibleKeys);
  }

  function rebuild() {
    viewData = buildViewModel({ cache: cache || {}, manual: manual, now: openedAt, strings: strings });
  }

  // Só o selo de saúde mudou: atualiza os campos na visão já montada, sem
  // reconstruir catálogo, índices nem herança (o host derruba o plugin se um
  // único trecho síncrono passar de 250ms sem await).
  function applyHealth(st) {
    if (!cache) return;
    cache.health = st;
    const norm = health.normalizeHealth(st);
    viewData.health = norm;
    const byKey = norm.byKey || {};
    for (const m of viewData.models) m.health = byKey[m.key] || null;
    changed.Fire();
  }

  function isLive() {
    try {
      return !!(Server && typeof Server.IsLive === "function" && Server.IsLive());
    } catch (e) {
      return false;
    }
  }

  // ------------------------------------------------------------------ segredos (nunca vão para log, cache ou estado do painel)
  async function importSecrets() {
    const names = [SECRET_NAMES.aa, SECRET_NAMES.hf, SECRET_NAMES.openrouter, SECRET_NAMES.google, SECRET_NAMES.nvidia];
    // 1) plugin/secrets/secrets-import.json (pasta local do projeto; nunca é apagado)
    // 2) plugin-data/modelos/secrets-import.json (arquivo legado; apagado depois de importar)
    let legacy = null;
    let legacyRaw = null;
    try {
      legacyRaw = await App.ReadDataFileAsync("secrets-import.json");
      if (legacyRaw) {
        const j = JSON.parse(legacyRaw);
        if (j && typeof j === "object") legacy = j;
      }
    } catch (e) {
      legacy = null;
    }
    const pick = (src, name) => {
      if (!src) return "";
      let v = src[name];
      if (v == null) v = src[name.toLowerCase()];
      return typeof v === "string" ? v.trim() : "";
    };
    const plan = [];
    for (const name of names) {
      const value = pick(localSecrets, name) || pick(legacy, name);
      if (value) plan.push({ name: name, value: value });
    }
    const legacyHasValues = names.some((n) => pick(legacy, n));
    let imported = 0;
    let already = 0;
    let failed = 0;
    if (Secrets && typeof Secrets.SetAsync === "function") {
      let available = false;
      try {
        available = !!Secrets.Available();
      } catch (e) {
        available = false;
      }
      if (available) {
        for (const item of plan) {
          try {
            const current = await Secrets.GetAsync(item.name);
            if (typeof current === "string" && current === item.value) {
              already++;
              continue;
            }
            const ok = await Secrets.SetAsync(item.name, item.value);
            if (ok) {
              imported++;
              plog("chave " + item.name + ": gravada no cofre do sistema");
            } else {
              failed++;
              plog("chave " + item.name + ": não foi possível gravar no cofre do sistema");
            }
          } catch (e) {
            failed++;
            plog("chave " + item.name + ": não foi possível gravar no cofre do sistema");
          }
        }
      } else {
        failed = plan.length;
      }
    } else {
      failed = plan.length;
    }
    if (legacyRaw != null && failed === 0 && (!legacyHasValues || imported + already > 0)) {
      try {
        await App.DeleteDataFileAsync("secrets-import.json");
        plog("arquivo legado de importação apagado.");
      } catch (e) {}
    }
    if (plan.length) {
      plog("chaves (arquivo local): " + imported + " gravada(s) no cofre, " + already + " já estavam iguais" + (failed ? ", " + failed + " falharam" : ""));
    }
  }

  let fallbackSecrets = null;
  async function readFallbackSecrets() {
    try {
      const raw = await App.ReadDataFileAsync("secrets-fallback.json");
      if (raw) {
        const j = JSON.parse(raw);
        if (j && typeof j === "object") return j;
      }
    } catch (e) {}
    return {};
  }

  async function getSecretValue(name) {
    try {
      if (Secrets && typeof Secrets.Available === "function" && Secrets.Available()) {
        const v = await Secrets.GetAsync(name);
        if (typeof v === "string" && v) return v;
      }
    } catch (e) {
      /* cofre indisponível: usa o arquivo local do projeto */
    }
    const local = localSecrets && typeof localSecrets[name] === "string" ? localSecrets[name].trim() : "";
    if (local) return local;
    if (fallbackSecrets == null) fallbackSecrets = await readFallbackSecrets();
    const v = fallbackSecrets[name];
    return typeof v === "string" && v ? v : null;
  }

  async function refreshSecretStatus() {
    try {
      const aa = await getSecretValue(SECRET_NAMES.aa);
      const hf = await getSecretValue(SECRET_NAMES.hf);
      const or = await getSecretValue(SECRET_NAMES.openrouter);
      const gs = await getSecretValue(SECRET_NAMES.google);
      const nv = await getSecretValue(SECRET_NAMES.nvidia);
      state.hasKey = { aa: !!aa, hf: !!hf, or: !!or, gs: !!gs, nv: !!nv };
    } catch (e) {
      state.hasKey = { aa: false, hf: false, or: false, gs: false, nv: false };
    }
  }

  // ------------------------------------------------------------------ catálogo conectado
  async function catalogFromServer() {
    if (!isLive()) return null;
    try {
      const r = await Server.RequestAsync("GET", "/api/model");
      if (r && r.ok && r.json && Array.isArray(r.json.data) && r.json.data.length) {
        return {
          models: r.json.data.map(trimCatalogModel),
          source: "server",
          directory: (r.json.location && r.json.location.directory) || null,
        };
      }
    } catch (e) {}
    return null;
  }

  function catalogFromListSafe() {
    try {
      return Models && typeof Models.List === "function" ? Models.List() || [] : [];
    } catch (e) {
      return [];
    }
  }

  async function waitBrieflyForServer() {
    for (let i = 0; i < 5; i++) {
      if (isLive()) return true;
      await sleep(300);
    }
    return isLive();
  }

  // ------------------------------------------------------------------ atualização (cache + fontes)
  function summarizeAndToast(report) {
    if (!report) return;
    const T = strings.toasts;
    const failed = report.filter((r) => r.status === "falhou" || r.status === "sem-chave");
    const okCount = report.filter((r) => r.status === "ok").length;
    const list = failed.map((r) => r.label.split(" (")[0] + ": " + r.detail).join(" · ").slice(0, 220);
    if (!failed.length) {
      toastSuccess(T.updated.title, fill(T.updated.body, { n: okCount }));
    } else if (okCount === 0) {
      toastError(T.updateFailed.title, fill(T.updateFailed.body, { list: list }));
    } else {
      toastInfo(T.updateWarn.title, fill(T.updateWarn.body, { list: list }));
    }
  }

  async function runUpdate(opts) {
    const options = opts || {};
    if (updating) {
      if (!options.silent) toastInfo(strings.toasts.updateIn.title, strings.toasts.updateIn.body);
      return updating;
    }
    updating = (async () => {
      state.refreshing = true;
      state.progress = { id: "start", label: "Preparando atualização", step: 0, total: 5, detail: "" };
      changed.Fire();
      // Conferência das regras de free tier: baixa as duas listas externas e sonda só
      // o que mudou, em PARALELO com a atualização normal (mesma janela, mesmo cache).
      // "only" é atualização pontual de uma fonte (ex.: catálogo) — não mexe no free tier.
      const fvPromise = options.only
        ? Promise.resolve(null)
        : freeverify
            .run({
              cache: cache,
              force: !!options.force,
              auto: !!options.auto,
              freeConfig: manual.freeConfig,
              http: Http,
              now: () => Date.now(),
              getSecret: getSecretValue,
              strings: strings.refresh,
            })
            .catch((e) => {
              plog("conferência de free tier falhou: " + String((e && e.message) || e).slice(0, 160));
              return null;
            });
      let result = null;
      try {
        result = await runRefresh({
          cache: cache,
          force: !!options.force,
          auto: !!options.auto,
          only: options.only,
          forceCatalog: !!options.forceCatalog,
          strings: strings.refresh,
          http: Http,
          now: () => Date.now(),
          getSecret: getSecretValue,
          catalogFromServer: catalogFromServer,
          catalogFromList: catalogFromListSafe,
          seed: manual.seed,
          onProgress: (p) => {
            state.progress = p;
            changed.Fire();
          },
        });
      } catch (e) {
        result = {
          cache: cache,
          report: [{ id: "geral", label: strings.refresh.labels.general, status: "falhou", detail: String((e && e.message) || e).slice(0, 160) }],
        };
      }
      let fv = null;
      try {
        fv = await fvPromise;
      } catch (e) {
        fv = null;
      }
      if (fv && fv.state && result && result.cache) {
        // O resultado da conferência entra no mesmo cache (gravado logo abaixo) e no relatório.
        result.cache.freeVerify = fv.state;
        if (fv.report && fv.report.length) result.report = result.report.concat(fv.report);
      }
      if (result && result.cache) {
        // Preserva a saúde coletada em background enquanto a atualização diária corria.
        result.cache.health = cache && cache.health ? cache.health : result.cache.health;
        cache = result.cache;
        try {
          await App.WriteDataFileAsync("cache.json", JSON.stringify(cache));
        } catch (e) {
          plog("aviso: não consegui gravar o cache local.");
        }
        // Atualização completa das fontes: troca a chave da lista e leva a rolagem
        // ao topo sem mexer em aba, busca nem filtros (não vale para sondas pontuais).
        if (!options.only) state.updateSeq = (state.updateSeq || 0) + 1;
        rebuild();
      }
      state.refreshing = false;
      state.progress = null;
      if (result && result.report) state.report = result.report;
      refreshSecretStatus();
      changed.Fire();
      if (!options.only && healthActive() && lastVisibleKeys.length) {
        ensureHealth(prefs.sort === "tempo-resposta" || prefs.tab === "favoritos" ? "sweep" : "visible", lastVisibleKeys);
      }
      if (!options.silent) summarizeAndToast(result ? result.report : null);
      return result;
    })();
    try {
      return await updating;
    } finally {
      updating = null;
    }
  }

  // ------------------------------------------------------------------ ações da interface
  function useModel(key, variant) {
    const m = viewData && viewData.byKey.get(key);
    if (!m) return;
    const T = strings.toasts;
    const D = strings.dialog;
    let active = false;
    try {
      active = !!(Composer && typeof Composer.Active === "function" && Composer.Active());
    } catch (e) {
      active = false;
    }
    if (!active) {
      toastError(T.needSession.title, T.needSession.body);
      return;
    }
    const run = async () => {
      let ok = false;
      try {
        ok = await Dialog.ConfirmAsync({
          title: D.useTitle,
          body: fill(D.useBody, { name: m.name, id: m.fullId, variant: variant ? fill(D.useVariant, { v: variant }) : "" }),
          confirmLabel: D.useConfirm,
          cancelLabel: D.useCancel,
        });
      } catch (e) {
        ok = false;
      }
      if (!ok) return;
      try {
        Composer.SetModel(m.providerId, m.id, variant || undefined);
        toastSuccess(T.modelSet.title, fill(T.modelSet.body, { name: m.name }));
      } catch (e) {
        toastError(T.modelSetFail.title, fill(T.modelSetFail.body, { err: String((e && e.message) || e).slice(0, 120) }));
      }
    };
    run();
  }

  const actions = {
    refresh: () => {
      runUpdate({ force: true });
    },
    retry: () => {
      runUpdate({ force: false, auto: false });
    },
    // "Ao abrir o painel": reconferir o Ollama local quando a última consulta passou
    // da janela de 15 min. Silencioso e pontual (só a fonte "ollama"), para não
    // mexer nas outras fontes nem piscar toasts. Guardas: já atualizando = sai;
    // e um relógio próprio garante UMA tentativa por janela mesmo se a atualização
    // falhar antes de gravar o meta (não pode virar loop de re-render).
    pollOllama: () => {
      if (state.refreshing || updating) return;
      const t = Date.now();
      if (t - lastOllamaPoll < OLLAMA_RECHECK_MS) return;
      let stale = true;
      try {
        stale = ollamaStale(cache && cache.meta ? cache.meta.ollama : null, t);
      } catch (e) {
        stale = true;
      }
      if (!stale) return;
      lastOllamaPoll = t;
      runUpdate({ force: false, auto: true, silent: true, only: ["ollama"] });
    },
    rebuild: () => changed.Fire(),
    setLang: (lang) => {
      if (lang === "pt" || lang === "en") applyLang(lang);
    },
    toggleUi: (key) => {
      state.ui[key] = !state.ui[key];
      changed.Fire();
    },
    setTab: (v) => {
      prefs.tab = TAB_IDS.includes(v) ? v : "todos";
      savePrefs();
      changed.Fire();
    },
    setProfile: (id) => {
      if (PROFILES.some((p) => p.id === id)) {
        prefs.profile = id;
        savePrefs();
        changed.Fire();
      }
    },
    setSort: (id) => {
      if (SORT_IDS.includes(id)) {
        prefs.sort = id;
        savePrefs();
        changed.Fire();
      }
    },
    setScenario: (id) => {
      const sc = SCENARIOS.find((s) => s.id === id);
      if (!sc) return;
      prefs.scenario = sc.id;
      prefs.tokensIn = sc.input;
      prefs.tokensOut = sc.output;
      savePrefs();
      changed.Fire();
    },
    setTokens: (which, value, committed) => {
      const v = Number(value);
      if (!Number.isFinite(v)) return;
      if (which === "tokensIn") prefs.tokensIn = Math.max(500, Math.min(1000000, Math.round(v)));
      else prefs.tokensOut = Math.max(100, Math.min(200000, Math.round(v)));
      if (committed) savePrefs();
      changed.Fire();
    },
    setFx: (value, committed) => {
      const v = Math.round(Number(value) * 100) / 100;
      if (Number.isFinite(v)) prefs.fx = Math.max(4, Math.min(8, v));
      if (committed) savePrefs();
      changed.Fire();
    },
    setFilter: (patch) => {
      Object.assign(prefs.filters, patch || {});
      savePrefs();
      changed.Fire();
    },
    setOffer: (familyKey, modelKey) => {
      if (typeof familyKey !== "string" || !familyKey) return;
      state.ui["offer:" + familyKey] = modelKey || null;
      changed.Fire();
    },
    clearFilters: () => {
      prefs.filters = { provider: "all", minContext: 0, tools: false, vision: false };
      try {
        searchEditor.SetText("");
      } catch (e) {}
      savePrefs();
      changed.Fire();
    },
    toggleFav: (key) => {
      const i = prefs.fav.indexOf(key);
      if (i >= 0) prefs.fav.splice(i, 1);
      else prefs.fav.push(key);
      savePrefs();
      changed.Fire();
    },
    toggleCompare: (key) => {
      const i = prefs.cmp.indexOf(key);
      if (i >= 0) {
        prefs.cmp.splice(i, 1);
        savePrefs();
        changed.Fire();
        return;
      }
      if (prefs.cmp.length >= 3) {
        toastInfo(strings.toasts.maxCompare.title, strings.toasts.maxCompare.body);
        return;
      }
      prefs.cmp.push(key);
      savePrefs();
      changed.Fire();
    },
    removeCompare: (key) => {
      prefs.cmp = prefs.cmp.filter((k) => k !== key);
      savePrefs();
      changed.Fire();
    },
    clearCompare: () => {
      prefs.cmp = [];
      savePrefs();
      changed.Fire();
    },
    openCompare: () => {
      if (prefs.cmp.length < 2) {
        toastInfo(strings.toasts.needCompare.title, strings.toasts.needCompare.body);
        return;
      }
      state.screen = "comparar";
      changed.Fire();
    },
    openDetail: (key) => {
      state.detailKey = key;
      state.detailVariant = null;
      state.screen = "detalhe";
      changed.Fire();
    },
    setDetailVariant: (v) => {
      state.detailVariant = v || null;
      changed.Fire();
    },
    openHelp: () => {
      state.screen = "ajuda";
      refreshSecretStatus().then(() => changed.Fire());
      changed.Fire();
    },
    openUpdate: () => {
      state.screen = "atualizacao";
      changed.Fire();
    },
    back: () => {
      state.screen = "lista";
      changed.Fire();
    },
    copyId: (text) => {
      try {
        System.CopyText(String(text));
        toastSuccess(strings.toasts.copied.title, fill(strings.toasts.copied.body, { id: String(text) }));
      } catch (e) {
        toastError(strings.toasts.copyFail.title, fill(strings.toasts.copyFail.body, { id: String(text) }));
      }
    },
    useModel: (key, variant) => useModel(key, variant),
    noteInteraction: () => noteInteraction(),
    ensureHealthVisible: (keys) => ensureHealthVisible(keys),
    ensureHealthSweep: (keys) => ensureHealthSweep(keys),
  };

  // Qualquer ação do usuário reativa a busca em background após a pausa por ociosidade.
  for (const name of Object.keys(actions)) {
    if (name === "noteInteraction") continue;
    const fn = actions[name];
    if (typeof fn !== "function") continue;
    actions[name] = function () {
      noteInteraction();
      return fn.apply(this, arguments);
    };
  }

  const env = {
    ui: ui,
    state: state,
    prefs: prefs,
    changed: changed,
    searchEditor: searchEditor,
    getView: () => viewData,
    actions: actions,
    get strings() {
      return strings;
    },
    lang: () => resolveLang(),
    prefsVersion: () => {
      try {
        return prefsStore ? prefsStore.Version() : 0;
      } catch (e) {
        return 0;
      }
    },
    now: () => Date.now(),
    popover: Popover,
  };

  try {
    searchEditor.Changed.Connect(() => {
      changed.Fire();
    });
  } catch (e) {}

  // ------------------------------------------------------------------ inicialização
  // Painéis do OpenCode Desktop são abas da região lateral de uma sessão
  // (PanelProps.sessionId = sessão roteada). Na tela de nova conversa / Home não
  // há sessão roteada e Layout.OpenPanel não faz nada — o clique parecia morto.
  // Sem sessão, o mesmo conteúdo é aberto num diálogo modal, que não depende de sessão.
  function hasRoutedSession() {
    if (!Sessions || typeof Sessions.Routed !== "function") return true; // não dá para saber: tenta o painel
    try {
      return !!Sessions.Routed();
    } catch (e) {
      return true;
    }
  }

  function openPanelDialog() {
    try {
      if (Dialog && typeof Dialog.Open === "function") {
        Dialog.Open("modelos-dialog");
        return true;
      }
    } catch (e) {
      plog("não consegui abrir o diálogo do painel: " + String((e && e.message) || e));
    }
    return false;
  }

  function openPanel() {
    if (!hasRoutedSession()) {
      if (openPanelDialog()) return;
      plog("sem sessão ativa e sem diálogo disponível para abrir o painel.");
      return;
    }
    try {
      Layout.OpenPanel("modelos");
    } catch (e) {
      plog("não consegui abrir o painel: " + String((e && e.message) || e));
    }
  }

  ctx.AddSlot({
    id: "modelos-side",
    at: "sidebar.section",
    render: (v) =>
      v.Memo("modelos-side-slot", String(changed.Version()), () =>
        ui.frame(
          {
            direction: "row",
            h: 34,
            px: 10,
            align: "center",
            gap: 8,
            fill: "surface-1",
            radius: 6,
            hover: "surface-hover",
            onPress: () => openPanel(),
          },
          [
            ui.icon("models", { size: 16 }),
            ui.text(strings.reg.slot, { size: 13, weight: "medium", grow: 1 }),
            cache && viewData && viewData.models.length ? ui.text(String(viewData.models.length), { size: 11, color: "text-weaker" }) : null,
          ]
        )
      ),
  });

  const regStrings = strings;
  ctx.AddPanel({
    id: "modelos",
    title: regStrings.reg.panelTitle,
    description: regStrings.reg.panelDesc,
    icon: "models",
    order: 50,
    width: 760,
    wide: true,
    launcher: true,
    render: (v) => panelView.renderPanel(v, env),
  });

  // Mesmo conteúdo do painel em diálogo modal: é o que abre na tela de nova
  // conversa (Home), onde não existe sessão roteada para a região lateral.
  ctx.AddDialog({
    id: "modelos-dialog",
    title: regStrings.reg.panelTitle,
    size: "x-large",
    render: (v) => panelView.renderPanel(v, env),
  });

  // Um popover por seletor (Provedor, Perfil, Ordenar, Cenário e Contexto mínimo):
  // o conteúdo vem do gatilho no `data` e a altura nasce do próprio conteúdo, então
  // o menu abre com todas as opções visíveis, sem a rolagem do select nativo.
  try {
    if (Popover && typeof ctx.AddPopover === "function") {
      for (const kind of panelView.PICKER_KINDS) {
        ctx.AddPopover({
          id: panelView.pickerId(kind),
          title: panelView.pickerTitle(regStrings, kind),
          render: (v, props) => panelView.renderPicker(ui, props && props.data, env),
        });
      }
    }
  } catch (e) {
    plog("não consegui registrar os menus dos seletores: " + String((e && e.message) || e));
  }

  ctx.AddCommand({
    id: "abrir",
    title: regStrings.reg.cmdTitle,
    description: regStrings.reg.cmdDesc,
    keywords: regStrings.reg.cmdKeywords,
    group: "Modelos",
    run: () => {
      openPanel();
    },
  });

  /** Lê o cache local na abertura, com retentativas curtas (o diretório de dados
   *  pode ainda estar sendo montado quando o plugin inicia). Nunca apaga dados bons. */
  async function readInitialCache() {
    for (let i = 0; i < 10 && !cache; i++) {
      try {
        const raw = await App.ReadDataFileAsync("cache.json");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schema === 1) {
            cache = parsed;
            break;
          }
        }
      } catch (e) {}
      if (i < 9) await sleep(300);
    }
  }

  task.spawn(async () => {
    // 1) Herda IMEDIATAMENTE os dados da última atualização — o painel nunca abre
    //    vazio só porque a leitura do cache ou do cofre ainda não terminou.
    await readInitialCache();
    rebuild();
    state.loading = false;
    noteInteraction();
    changed.Fire();
    // A busca de saúde começa quando o painel renderiza (cartões visíveis) ou quando
    // o usuário escolhe "Tempo de resposta" / aba Favoritos. Com o painel fechado,
    // nenhuma requisição é feita.

    try {
      await importSecrets();
    } catch (e) {}
    try {
      await refreshSecretStatus();
      changed.Fire();
    } catch (e) {}

    // 2) Avalia o prazo SÓ na abertura: se o OpenCode ficar aberto e virar o dia,
    //    nada é disparado nem aparece aviso até a próxima abertura.
    let due = false;
    try {
      // Vence qualquer fonte normal OU a conferência de free tier (24 h desde a última).
      due = !cache || needsAutoUpdate(cache, Date.now()) || freeverify.isDue(cache.freeVerify, Date.now(), false, true);
    } catch (e) {
      due = true;
    }
    if (due) {
      try {
        await waitBrieflyForServer();
      } catch (e) {}
      runUpdate({ force: false, auto: true, silent: true });
    } else if (isLive() && cache && cache.catalog && cache.catalog.source !== "server") {
      // Há cache, mas o catálogo veio de reserva (captura embutida) ou da lista simples:
      // com o servidor vivo, busca o catálogo real do OpenCode agora.
      runUpdate({ force: false, auto: false, only: ["catalog", "ollama"], forceCatalog: true, silent: true });
    }
  });

  // Quando o servidor local do OpenCode conectar depois da abertura, busca o catálogo real.
  try {
    if (Server && Server.Connected && typeof Server.Connected.Connect === "function") {
      Server.Connected.Connect(() => {
        if (isLive() && (!cache || !cache.catalog || cache.catalog.source !== "server")) {
          runUpdate({ force: false, auto: false, only: ["catalog", "ollama"], forceCatalog: true, silent: true });
        }
      });
    }
  } catch (e) {}
});
