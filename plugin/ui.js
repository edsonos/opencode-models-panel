"use strict";

// Interface do painel "Modelos" — bilíngue (pt/en).
// Recebe o objeto `env` criado em init.js:
// { ui, state, prefs, changed, searchEditor, getView, actions, strings, lang, prefsVersion, now, popover }.

const fmt = require("./core/format.js");
const pricing = require("./core/pricing.js");
const limits = require("./core/limits.js");
const rank = require("./core/rank.js");
const { LM_CATEGORIES } = require("./core/lmarena.js");
const health = require("./core/health.js");
const { normText } = require("./core/util.js");
const { PT, fill } = require("./core/i18n.js");

const TAB_IDS = ["todos", "novos", "gratuitos", "pagos", "assinatura", "favoritos", "locais"];
// Faixa de preço que cada aba impõe aos cartões: "Pagos por uso" só mostra oferta paga,
// "Gratuitos" só gratuita e "Assinatura" só de plano. Abas sem faixa definida ficam null.
const TAB_CLASS = { gratuitos: "free", pagos: "paid", assinatura: "plan" };
// Janela da aba "Novos" e do selo "NOVO": lançamentos dos últimos 15 dias (data do catálogo).
const NEW_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
// Seções da Ajuda abertas logo que a tela é aberta; as demais continuam recolhíveis.
const DEFAULT_HELP_OPEN = ["escopo", "uso", "freetier", "faq"];

/** Modelo lançado dentro da janela de novidade; sem data de lançamento nunca é novo. */
function isNewModel(m, now) {
  if (!m || m.released == null) return false;
  return m.released >= (now != null ? now : Date.now()) - NEW_WINDOW_MS;
}

function shortDate(value) {
  if (value == null) return "—";
  if (typeof value === "string") {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + "/" + m[2] : value;
  }
  const s = fmt.fmtDate(value);
  return s.length === 10 ? s.slice(0, 5) : s;
}

function round0(v) {
  return v == null ? "—" : String(Math.round(v));
}

function joinBullets(lines) {
  return lines.filter(Boolean).join(" · ");
}

/** Cor da nota 0–100: verde (≥80), destaque (≥60), neutro (≥40), amarelo (<40). */
function scoreTone(v) {
  if (v == null) return "neutral";
  if (v >= 80) return "success";
  if (v >= 60) return "accent";
  if (v >= 40) return "neutral";
  return "warning";
}

/** Selo da nota com cor ("92/100" ou "Sem benchmark"). */
function scoreBadgeNode(ui, S, v, key) {
  if (v == null) return ui.badge({ key: key, text: S.card.semBenchmark, variant: "subtle" });
  return ui.badge({ key: key, text: round0(v) + "/100", variant: scoreTone(v), mono: true });
}

// ---------------------------------------------------------------------------
// Encaixe do cenário (limites do modelo) e confiança da evidência
// ---------------------------------------------------------------------------

/** Texto curto do selo de encaixe: VIÁVEL / LIMITADO / INVIÁVEL / LIMITES ? */
function fitBadgeText(S, fit) {
  const F = S.fit;
  if (!F || !fit) return "";
  return F[fit.status] || fit.status;
}

function fitVariant(status) {
  if (status === "ok") return "success";
  if (status === "limited") return "warning";
  if (status === "infeasible") return "danger";
  return "neutral";
}

/** Texto longo do encaixe ("viável no cenário", "inviável no cenário"…). */
function fitLong(S, status) {
  const F = S.fit;
  return (F && F[status + "Long"]) || status;
}

/** Frase explicando o encaixe (motivos em português/inglês). */
function fitWhy(S, fit) {
  if (!fit) return "";
  const F = S.fit;
  const parts = [];
  for (const r of fit.reasons) {
    if (r === "context") parts.push(fill(F.ctxOver, { total: fmt.fmtTokens(fit.need.total), ctx: fmt.fmtTokens(fit.context) }));
    else if (r === "output") parts.push(fill(F.outOver, { out: fmt.fmtTokens(fit.need.output), max: fmt.fmtTokens(fit.output) }));
    else if (r === "tightContext" || r === "tightOutput") parts.push(F.tight);
    else if (r === "unknownContext") parts.push(F.unknownCtx);
    else if (r === "unknownOutput") parts.push(F.unknownOut);
  }
  return parts.join("; ");
}

/** Frase do encaixe; sem o travessão sobrando quando não há motivo a mostrar. */
function fitPhrase(S, tpl, params) {
  const text = fill(tpl, params);
  return params.why ? text : text.replace(/\s*—\s*$/, "");
}

function evidenceLevelLabel(S, level) {
  const E = S.evidence;
  return (E && E[level]) || level;
}

/** Evidência compacta (rodapé do quadro lateral), sem ocupar o topo do cartão. */
function evidenceCompact(S, ev) {
  if (!ev || !ev.overall) return null;
  const level = evidenceLevelLabel(S, ev.overall);
  return { text: fill(S.evidence.compact, { level: level }), color: ev.overall === "low" ? "text-weak" : "text-weaker" };
}

/** Selo visível de dado herdado (alias ou família), com a fonte no texto e no hover. */
function inheritanceBadgeNode(ui, S, inh, key) {
  if (!inh || (inh.kind !== "alias" && inh.kind !== "family")) return null;
  const I = S.inherit || PT.inherit;
  const sources = (inh.sources && inh.sources.length ? inh.sources : ["LMArena/AA"]).join(" · ");
  const name = inh.sourceName || inh.sourceKey || "—";
  const via = (I.via && I.via[inh.via]) || inh.via || "";
  const tpl = inh.kind === "alias" ? I.badgeAlias : I.badgeFamily;
  const hoverTpl = inh.kind === "alias" ? I.hoverAlias : I.hoverFamily;
  return ui.badge({
    key: key || "b-inherit",
    text: fill(tpl, { name: name, sources: sources }),
    variant: "warning",
    help: fill(hoverTpl, { name: name, id: inh.sourceId || inh.sourceKey || "", sources: sources, via: via }),
  });
}

/** Justificativa visível quando um alias não tem alvo seguro e nada foi herdado. */
function aliasJustificationText(S, inh) {
  if (!inh || inh.kind !== "none" || !inh.code) return "";
  const I = S.inherit || PT.inherit;
  const reason = (I.reason && I.reason[inh.code]) || inh.code;
  return fill(I.detailNoTarget, { reason: reason });
}

/** Linhas visuais das dimensões de desempenho dentro do subcard à direita. */
function dimsBlock(ui, S, m) {
  const d = m.dims || {};
  const specs = [
    ["general", S.dims.general],
    ["writing", S.dims.writing],
    ["coding", S.dims.coding],
    ["agentic", S.dims.agentic],
    ["documents", S.dims.documents],
  ];
  const rows = [];
  for (const [key, label] of specs) {
    const v = d[key];
    if (v == null) continue;
    rows.push(
      ui.col({ key: "dim-" + key, w: "full", gap: 2 }, [
        ui.row({ key: "lbl", w: "full", align: "center", gap: 4 }, [
          ui.text(label, { size: 10, color: "text-weak", grow: 1, noWrap: true }),
          ui.text(round0(v) + "/100", { size: 10, weight: "semibold", color: "text-strong", mono: true, noWrap: true }),
        ]),
        ui.progressBar({ key: "bar", value: v, max: 100, height: 3, tone: scoreTone(v), w: "full" }),
      ])
    );
  }
  if (!rows.length) return ui.text(S.card.semBenchmark, { key: "dim-none", size: 10, color: "text-weaker" });
  return ui.col({ key: "dims", w: "full", pad: 7, gap: 5, fill: "surface-1", radius: 6 }, rows);
}

/** Bloco compacto de capacidades: rótulo à esquerda e tags na mesma linha. */
function capabilitiesBlock(ui, S, m) {
  const caps = m.capabilities || {};
  const bits = [];
  if (caps.tools) bits.push(ui.badge({ key: "cap-tools", text: S.card.tools, variant: "success" }));
  if (caps.vision) bits.push(ui.badge({ key: "cap-vision", text: S.card.vision, variant: "accent" }));
  if (caps.reasoning) bits.push(ui.badge({ key: "cap-reason", text: S.card.reasoning, variant: "accent" }));
  const nVars = (m.variants || []).length;
  if (nVars) {
    bits.push(
      ui.badge({
        key: "cap-vars",
        text: nVars === 1 ? fill(S.card.variantsOne, { n: nVars }) : fill(S.card.variants, { n: nVars }),
        variant: "subtle",
      })
    );
  }
  if (!bits.length) bits.push(ui.text(S.card.noCaps, { key: "cap-none", size: 10, color: "text-weaker" }));
  return ui.row({ key: "caps", w: "full", pad: 7, gap: 6, align: "center", wrap: true, fill: "surface-2", radius: 8 }, [
    ui.text(S.card.capsTitle, { key: "cap-title", size: 10, weight: "semibold", color: "text-weak" }),
    ...bits,
  ]);
}

/** Resumo de evidência de uma fonte para a linha de detalhe. */
function evidenceSourceText(S, e) {
  const E = S.evidence;
  if (!e) return E.noBench;
  const level = evidenceLevelLabel(S, e.level);
  if (e.n == null) return fill(E.lmValueNoN, { level: level });
  const kindLabel = e.metric === "score" ? S.detail.sessions : S.detail.votes;
  return fill(E.lmValue, { level: level, n: fmt.fmtInt(e.n), kind: kindLabel }) + (e.aged ? E.aged : "");
}

/** Traduz o nome de uma fonte de preço/contexto ("catálogo do OpenCode", "OpenRouter", "models.dev"). */
function srcName(S, name) {
  if (name == null) return "";
  return (S.srcNames && S.srcNames[name]) || name;
}

/** Traduz o rótulo de correspondência devolvido pelo catálogo ("nome", "alias manual (confiança alta)"…). */
function viaName(S, via) {
  const V = S.via;
  if (!V || via == null) return via == null ? "" : String(via);
  let s = String(via);
  if (s === "nome") return V.name;
  if (s === "nome (sem 'Free')") return V.nameNoFree;
  if (s === "nome sem o tamanho") return V.nameNoSize;
  s = s.replace(/^alias do OpenRouter/, V.orAlias).replace(/^alias manual/, V.manual);
  s = s.replace(/confiança (alta|média|media|baixa)/g, function (m, g) {
    return g === "alta" ? V.high : g === "baixa" ? V.low : V.medium;
  });
  return s;
}

/** LMArena category name in the active language. */
function lmCatLabel(S, id, fallback) {
  return (S.lmCats && S.lmCats[id]) || fallback;
}

/** Idade dos dados com textos do idioma ativo. */
function ageOf(fromMs, nowMs, S) {
  if (!fromMs) return S.age.never;
  const diff = Math.max(0, nowMs - fromMs);
  const min = Math.floor(diff / 60000);
  if (min < 1) return S.age.now;
  if (min < 60) return fill(S.age.min, { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return fill(S.age.h, { n: h });
  const d = Math.floor(h / 24);
  return d === 1 ? S.age.day : fill(S.age.days, { n: d });
}

function scenarioLabelOf(S, scenario) {
  return S.scenarios[scenario.id] || scenario.label;
}

function profileLabelOf(S, profileId) {
  return (S.profiles[profileId] && S.profiles[profileId].label) || profileId;
}

// ---------------------------------------------------------------------------
// Entrada do painel
// ---------------------------------------------------------------------------

function renderPanel(view, env) {
  const version =
    String(env.changed.Version()) + ":" + env.searchEditor.Version() + ":" + String(env.prefsVersion()) + ":" + String(env.state.screen);
  return view.Memo("modelos-panel", version, () => {
    try {
      const s = env.state.screen;
      if (s === "detalhe") return renderDetail(env.ui, env);
      if (s === "comparar") return renderCompare(env.ui, env);
      if (s === "atualizacao") return renderUpdate(env.ui, env);
      if (s === "ajuda") return renderHelp(env.ui, env);
      return renderList(env.ui, env);
    } catch (err) {
      const ui = env.ui;
      const S = env.strings;
      return ui.col({ w: "full", h: "full", pad: 18, gap: 8 }, [
        ui.text(S.errors.panel, { size: 14, weight: "semibold", color: "status-danger" }),
        ui.text(String((err && err.message) || err), { size: 12, selectable: true, wrap: true }),
        ui.button({ text: S.errors.back, size: "small", onPress: () => env.actions.back() }),
      ]);
    }
  });
}

// ---------------------------------------------------------------------------
// Lista principal
// ---------------------------------------------------------------------------

function filterBase(models, prefs, searchText) {
  const q = normText(searchText);
  const terms = q ? q.split(" ") : [];
  const f = prefs.filters || {};
  const tags = parseProviderFilter(f.provider);
  const inc = tags.filter((t) => t.mode === "include").map((t) => t.id);
  const exc = tags.filter((t) => t.mode === "exclude").map((t) => t.id);
  return models.filter((m) => {
    // Filtro de provedor em TAGS: com inclusões, só elas valem; exclusões sempre
    // subtraem. Corta a lista atual, combinado com busca, contexto, ferramentas e visão.
    if (inc.length || exc.length) {
      const mp = String(m.providerId || "").toLowerCase();
      if (inc.length && inc.indexOf(mp) === -1) return false;
      if (exc.indexOf(mp) !== -1) return false;
    }
    if (f.minContext && !(m.limit.context != null && m.limit.context >= f.minContext)) return false;
    if (f.tools && !m.capabilities.tools) return false;
    if (f.vision && !m.capabilities.vision) return false;
    if (terms.length) {
      const hay = normText(m.name + " " + m.fullId + " " + m.providerLabel);
      for (const t of terms) if (!hay.includes(t)) return false;
    }
    return true;
  });
}

/**
 * Filtro de provedor persistido como string de TAGS: "all" é o neutro; os tokens
 * são "x" (inclui) e "!x" (exclui), separados por vírgula, na ordem em que o
 * usuário os criou. O formato antigo ("x" / "!x" sozinho) continua válido.
 */
function parseProviderFilter(value) {
  const raw = String(value == null ? "" : value).trim().toLowerCase();
  if (!raw || raw === "all") return [];
  const out = [];
  for (const part of raw.split(",")) {
    const t = part.trim();
    if (!t || t === "all") continue;
    const excl = t.charAt(0) === "!";
    const id = (excl ? t.slice(1) : t).trim();
    if (!id || id === "all" || out.some((x) => x.id === id)) continue;
    out.push({ id: id, mode: excl ? "exclude" : "include" });
  }
  return out;
}

/** Volta as tags para a string persistida ("all" quando não há nenhuma). */
function serializeProviderFilter(tags) {
  if (!tags || !tags.length) return "all";
  return tags.map((t) => (t.mode === "exclude" ? "!" + t.id : t.id)).join(",");
}

/** Estado de UM provedor no filtro: "include" | "exclude" | "none". */
function providerTagState(value, providerId) {
  const id = String(providerId == null ? "" : providerId).trim().toLowerCase();
  const hit = parseProviderFilter(value).find((t) => t.id === id);
  return hit ? hit.mode : "none";
}

/** Ciclo do MENU: ausente → incluir → excluir → ausente (um provedor por vez).
 *  "Todos os provedores" (ou id vazio) LIMPA todas as tags. */
function cycleProviderFilter(current, providerId) {
  const id = String(providerId == null ? "" : providerId).trim().toLowerCase();
  if (!id || id === "all") return "all";
  const tags = parseProviderFilter(current);
  const i = tags.findIndex((t) => t.id === id);
  if (i === -1) tags.push({ id: id, mode: "include" });
  else if (tags[i].mode === "include") tags[i].mode = "exclude";
  else tags.splice(i, 1);
  return serializeProviderFilter(tags);
}

/** Clique na TAG: incluir ↔ excluir. Nunca remove (o ✕ da tag é que remove). */
function toggleProviderTag(current, providerId) {
  const id = String(providerId == null ? "" : providerId).trim().toLowerCase();
  const tags = parseProviderFilter(current);
  const i = tags.findIndex((t) => t.id === id);
  if (i === -1) tags.push({ id: id, mode: "include" });
  else tags[i].mode = tags[i].mode === "include" ? "exclude" : "include";
  return serializeProviderFilter(tags);
}

/** ✕ da tag: remove a tag e o filtro que ela aplicava. */
function removeProviderTag(current, providerId) {
  const id = String(providerId == null ? "" : providerId).trim().toLowerCase();
  return serializeProviderFilter(parseProviderFilter(current).filter((t) => t.id !== id));
}

function byTab(models, tab, favs, now) {
  switch (tab) {
    case "novos":
      return models.filter((m) => isNewModel(m, now));
    case "gratuitos":
      return models.filter((m) => m.className === "free");
    case "pagos":
      return models.filter((m) => m.className === "paid");
    case "assinatura":
      return models.filter((m) => m.className === "plan");
    case "conectados":
      return models.filter((m) => m.connected);
    case "favoritos":
      return models.filter((m) => favs.includes(m.key));
    case "locais":
      return []; // a aba Locais não é um corte do catálogo: o corpo dela é outro
    default:
      return models;
  }
}

function renderList(ui, env) {
  const S = env.strings;
  const data = env.getView();
  const prefs = env.prefs;
  const state = env.state;
  const actions = env.actions;

  if (!data) {
    return ui.col({ w: "full", h: "full", pad: 24, gap: 8, align: "center", justify: "center" }, [
      ui.text(S.list.loading, { size: 13, color: "text-weak" }),
    ]);
  }

  // Modelos locais do Ollama: vivem À PARTE (aba "Locais"); nunca em data.models.
  const localView = data.local || { present: false, fetchedAt: null, count: 0, chat: [], embeddings: [] };
  const localAll = (localView.chat || []).concat(localView.embeddings || []);

  // Enquanto o cache inicial ainda está sendo lido, mostra carregando em vez da
  // tela "nenhum modelo" (que só aparece se realmente não houver dados).
  if (state.loading && !data.models.length && !localAll.length) {
    return ui.col({ w: "full", h: "full", pad: 24, gap: 8, align: "center", justify: "center" }, [
      ui.text(S.list.loading, { size: 13, color: "text-weak" }),
    ]);
  }

  // "Ao abrir": reconferir o Ollama local se a última consulta passou da janela
  // (a ação tem guarda própria — no máximo uma consulta a cada 15 min).
  try {
    if (actions && typeof actions.pollOllama === "function") actions.pollOllama();
  } catch (e) {}

  const localFiltered = filterLocalFamilies(localAll, prefs, env.searchEditor.Text());

  if (!data.models.length && !localAll.length) {
    return ui.col({ w: "full", h: "full", pad: 24, gap: 10, align: "center", justify: "center" }, [
      ui.icon("models", { size: 28, color: "text-weaker" }),
      ui.text(S.list.emptyTitle, { size: 15, weight: "semibold" }),
      ui.text(S.list.emptyBody, { size: 12, color: "text-weak", wrap: true, textAlign: "center" }),
      ui.button({ text: state.refreshing ? S.header.updating : S.header.update, icon: "refresh", variant: "primary", loading: state.refreshing, onPress: () => actions.refresh() }),
      ui.text(
        state.progress ? fill(S.status.updating, { detail: state.progress.label + (state.progress.detail ? " — " + state.progress.detail : "") }) : state.report ? lastReportSummary(state.report) : "",
        { size: 11, color: "text-weaker", wrap: true, textAlign: "center" }
      ),
    ]);
  }

  const scenario = pricing.getScenario(prefs.scenario);
  const now = env.now();
  // A avaliação (recomendação, fronteira eficiente, custo-benefício) continua SOMENTE
  // sobre o catálogo conectado: locais aparecem na aba "Todos" como exibição, sem
  // entrar no ranking principal nem herdar recomendação de nota de fallback.
  const evaluation = rank.evaluate(data.models, {
    profileId: prefs.profile,
    input: prefs.tokensIn,
    output: prefs.tokensOut,
    fx: prefs.fx,
  });
  const profile = evaluation.profile;
  const base = filterBase(data.models, prefs, env.searchEditor.Text());
  const localForTodos = filterBase(localFiltered, prefs, env.searchEditor.Text());

  // ---- famílias: UM cartão por modelo, reunindo as ofertas do mesmo modelo em todos os
  // provedores e variantes de preço (ex.: GLM 5.3 grátis e pago no OpenRouter, grátis no
  // OpenCode). O índice é montado com o catálogo inteiro: os pills do cartão listam todas
  // as ofertas da família, mesmo as fora do filtro/aba atual.
  const famKeyOf = (m) => m.familyKey || m.key;
  const familyIndex = new Map();
  for (const m of data.models) {
    const fk = famKeyOf(m);
    let fam = familyIndex.get(fk);
    if (!fam) {
      fam = { key: fk, primary: m, offers: [] };
      familyIndex.set(fk, fam);
    }
    fam.offers.push(m);
  }

  // Famílias visíveis: ordena as ofertas da aba/filtro e agrupa preservando a ordem.
  // A primeira oferta ordenada vira a primária da família nesta renderização.
  const sortedTab = rank.sortModels(byTab(prefs.tab === "todos" ? base.concat(localForTodos) : base, prefs.tab, prefs.fav, now), prefs.sort, evaluation);
  const shown = [];
  const shownFams = new Map();
  for (const m of sortedTab) {
    const fk = famKeyOf(m);
    let fam = shownFams.get(fk);
    if (!fam) {
      fam = { key: fk, primary: m, offers: [] };
      shownFams.set(fk, fam);
      shown.push(fam);
    }
    fam.offers.push(m);
  }

  // Contagens das abas também por família (uma família com oferta grátis e paga conta uma vez em cada aba).
  const counts = {};
  for (const id of TAB_IDS) {
    counts[id] =
      id === "locais"
        ? localFiltered.length
        : id === "todos"
          ? new Set(byTab(base.concat(localForTodos), "todos", prefs.fav, now).map(famKeyOf)).size
          : new Set(byTab(base, id, prefs.fav, now).map(famKeyOf)).size;
  }

  // Fronteira sobre as ofertas filtradas (não só as visíveis na aba): o selo não pisca
  // quando o usuário troca a oferta ativa do cartão.
  const frontier = rank.efficientFrontier(base, evaluation);

  // Rastreio geral explícito: ao escolher "Tempo de resposta" ou abrir Favoritos,
  // a ordenação/lista curta exige dado de TODA a lista filtrada (uma vez por janela de 15 min).
  if (actions && typeof actions.ensureHealthSweep === "function" && (prefs.sort === "tempo-resposta" || prefs.tab === "favoritos")) {
    const sweepKeys = [];
    const seen = new Set();
    for (const m of sortedTab) {
      if (!seen.has(m.key)) {
        seen.add(m.key);
        sweepKeys.push(m.key);
      }
    }
    for (const fam of shown) {
      const indexed = familyIndex.get(fam.key);
      for (const o of (indexed ? indexed.offers : fam.offers)) {
        if (!seen.has(o.key)) {
          seen.add(o.key);
          sweepKeys.push(o.key);
        }
      }
    }
    actions.ensureHealthSweep(sweepKeys);
  }

  const ctx = {
    scenario: scenario,
    profile: profile,
    sort: prefs.sort,
    tokensIn: prefs.tokensIn,
    tokensOut: prefs.tokensOut,
    fx: prefs.fx,
    families: familyIndex,
  };

  // ---------------- Cabeçalho fixo ----------------
  const header = [];
  const lang = env.lang();
  // Alerta do free tier: pendência de divergência OU conferência com mais de 24 h.
  const fvView = data ? data.freeVerify : null;
  const freeAlert = !!(fvView && (fvView.pending.length > 0 || fvView.stale));

  header.push(
    ui.row({ w: "full", align: "center", gap: 8 }, [
      ui.box({ w: 26, h: 26, fill: "accent-subtle", radius: 7, center: true }, [ui.icon("models", { size: 15, color: "accent" })]),
      ui.text(S.reg.panelTitle, { size: 16, weight: "semibold", color: "text-strong" }),
      ui.text(S.header.subtitle, { size: 11, color: "text-weaker", grow: 1, truncate: true, noWrap: true }),
      ui.pill({ key: "lang-pt", text: "PT", pressed: lang === "pt", onPress: () => actions.setLang("pt") }),
      ui.pill({ key: "lang-en", text: "EN", pressed: lang === "en", onPress: () => actions.setLang("en") }),
      prefs.cmp.length
        ? ui.button({
            text: fill(S.header.compare, { n: prefs.cmp.length }),
            icon: "review-split",
            size: "small",
            variant: prefs.cmp.length >= 2 ? "primary" : "ghost",
            onPress: () => actions.openCompare(),
          })
        : null,
      // Ponto de alerta do free tier: pisca quando há divergência pendente ou a
      // conferência está vencida; some quando a regra está em dia com as fontes.
      ui.row({ key: "upd", gap: 5, align: "center" }, [
        freeAlert ? ui.box({ key: "fv-dot", w: 7, h: 7, radius: 4, fill: "status-warning", loop: "blink:1.2:0.4" }) : null,
        ui.button({
          text: state.refreshing ? S.header.updating : S.header.update,
          icon: "refresh",
          size: "small",
          variant: freeAlert ? "contrast" : "outline",
          loading: state.refreshing,
          help: freeAlert ? S.header.updateHelpFree : undefined,
          onPress: () => actions.refresh(),
        }),
      ]),
      ui.iconButton({ icon: "help", size: "small", variant: "ghost", help: S.header.help, onPress: () => actions.openHelp() }),
    ])
  );

  header.push(statusBlock(ui, env, data));

  // Painel de Critérios abrem logo abaixo do botão, que mora na linha de cima.
  if (state.ui.criteriaOpen) header.push(criteriaPanel(ui, env, data, evaluation, frontier, scenario, profile));

  // Busca: ocupa a linha inteira — os demais controles moram na linha de baixo,
  // junto de Perfil e Ordenar.
  header.push(
    ui.field({
      w: "full",
      minW: 200,
      editor: env.searchEditor,
      placeholder: S.list.searchPlaceholder,
      size: "small",
      icon: "magnifying-glass",
      clearable: true,
      onSubmit: () => actions.rebuild(),
    })
  );

  // Abas: esconde as zeradas (sem modelos na contagem), menos "Todos" — a base — e a aba
  // ativa, que precisa continuar visível para o usuário saber onde está e poder sair.
  header.push(
    ui.tabs({
      items: TAB_IDS.filter((id) => id === "todos" || id === prefs.tab || counts[id] > 0).map((id) => ({ id: id, label: S.tabs[id], badge: String(counts[id]) })),
      value: prefs.tab,
      variant: "pill",
      size: "small",
      onChange: (ev) => actions.setTab(ev.value),
    })
  );

  // Perfil · Ordenar · Cenário de custo · Filtro · Critérios · Provedor + tags:
  // tudo numa linha só, com quebra automática quando não cabe na largura do painel.
  const isLocalTab = prefs.tab === "locais";
  const provValue = (prefs.filters && prefs.filters.provider) || "all";
  const provTags = parseProviderFilter(provValue);
  const provOpts = providerOptions(S, data);
  header.push(
    ui.row({ w: "full", align: "center", gap: 8, wrap: true }, [
      ui.row({ align: "center", gap: 4 }, [
        ui.text(S.list.profileLabel, { size: 11, color: "text-weak" }),
        pickerTrigger(ui, env, {
          key: "sel-profile",
          kind: "profile",
          label: S.list.profileLabel,
          value: prefs.profile,
          options: rank.PROFILES.map((p) => ({ value: p.id, label: profileLabelOf(S, p.id) })),
        }),
      ]),
      ui.row({ align: "center", gap: 4 }, [
        ui.text(S.list.sortLabel, { size: 11, color: "text-weak" }),
        pickerTrigger(ui, env, {
          key: "sel-sort",
          kind: "sort",
          label: S.list.sortLabel,
          value: prefs.sort,
          options: rank.SORTS.map((so) => ({ value: so.id, label: (S.sorts[so.id] && S.sorts[so.id].label) || so.id })),
        }),
      ]),
      ui.row({ align: "center", gap: 4 }, [
        ui.text(S.list.scenario, { size: 11, color: "text-weak" }),
        pickerTrigger(ui, env, {
          key: "sel-scenario",
          kind: "scenario",
          label: S.list.scenario,
          value: prefs.scenario,
          options: pricing.SCENARIOS.map((s) => ({
            value: s.id,
            label: fill(S.list.scenarioTokens, { label: scenarioLabelOf(S, s), in: fmt.fmtTokens(s.input), out: fmt.fmtTokens(s.output) }),
          })),
        }),
      ]),
      ui.button({
        text: activeFilterCount(prefs) ? fill(S.list.filtersCount, { n: activeFilterCount(prefs) }) : S.list.filters,
        icon: "sliders",
        size: "small",
        variant: state.ui.filtersOpen ? "contrast" : "ghost",
        pressed: !!state.ui.filtersOpen,
        onPress: () => actions.toggleUi("filtersOpen"),
      }),
      // Provedor: dropdown que adiciona TAGS visuais ao lado (uma por seleção).
      ui.row({ key: "prov-group", align: "center", gap: 6, wrap: true }, [
        ui.row({ align: "center", gap: 4 }, [
          ui.text(S.filters.provider, { size: 11, color: "text-weak" }),
          pickerTrigger(ui, env, {
            key: "sel-provider",
            kind: "provider",
            label: S.filters.provider,
            value: provValue,
            text: provTags.length ? provTags.map((t) => providerLabelOf(provOpts, t.id)).join(", ") : S.filters.providerAll,
            options: provOpts,
          }),
        ]),
        ...providerTagNodes(ui, env, S, provValue, provOpts, provTags),
      ]),
    ])
  );

  // O painel de Filtros abre logo abaixo da linha de baixo, onde fica o botão
  // (o de Critérios abre na linha de cima, junto do seu botão).
  if (state.ui.filtersOpen) header.push(filtersPanel(ui, env, data));

  const headerBox = ui.col({ w: "full", px: 12, pt: 10, pb: 8, gap: 7, border: "border-weak", borderWidth: 0 }, header);

  // ---------------- Aba "Locais": corpo próprio (modelos do Ollama) ----------------
  if (isLocalTab) {
    const localEval = rank.evaluate(
      localFiltered.filter((m) => !m.embedding),
      { profileId: prefs.profile, input: prefs.tokensIn, output: prefs.tokensOut, fx: prefs.fx }
    );
    const sortedLocal = rank.sortModels(localFiltered, prefs.sort, localEval);
    return ui.col({ w: "full", h: "full", gap: 0 }, [headerBox, renderLocalBody(ui, env, localView, sortedLocal, localEval)]);
  }

  // ---------------- Lista ----------------
  if (!shown.length) {
    return ui.col({ w: "full", h: "full", gap: 0 }, [headerBox, emptyTab(ui, env, prefs)]);
  }

  // Identidade dos FILTROS dentro da chave do nó: mudar aba, ordenação, perfil, cenário,
  // tokens, filtros ou busca — OU concluir uma atualização completa das fontes (updateSeq) —
  // troca a chave e o host RECREIA a lista: a rolagem volta ao topo sozinha, sem precisar
  // de API de scroll, mantendo aba e filtros. Favoritos, comparação, oferta ativa,
  // cotação e painéis ficam FORA da chave: interagir com um cartão não pode jogar a
  // lista para cima (a prova empírica: o version abaixo muda a cada ação e a rolagem
  // sobrevive — mesmo nó, mesma chave; chave nova, nó novo, topo).
  const f = prefs.filters || {};
  const resetTag = [
    String(state.updateSeq || 0),
    String(prefs.tab),
    String(prefs.sort),
    String(prefs.profile),
    String(prefs.scenario),
    String(prefs.tokensIn),
    String(prefs.tokensOut),
    String(f.provider),
    String(f.minContext),
    f.tools ? "1" : "0",
    f.vision ? "1" : "0",
    normText(env.searchEditor.Text()),
  ].join("|");

  // Só os cartões visíveis (com pequena margem de rolagem) entram na busca comum;
  // o restante permanece com o selo do cache ou "Sem dados" até aparecer na tela.
  const requestVisible = (firstRaw, lastRaw) => {
    try {
      if (typeof actions.ensureHealthVisible !== "function") return;
      const first = Math.max(0, firstRaw - health.VISIBLE_MARGIN);
      const last = Math.min(shown.length - 1, lastRaw + health.VISIBLE_MARGIN);
      const keys = [];
      for (let i = first; i <= last; i++) {
        const fam = shown[i];
        if (!fam) continue;
        const indexed = familyIndex.get(fam.key);
        for (const o of (indexed ? indexed.offers : fam.offers)) keys.push(o.key);
      }
      actions.ensureHealthVisible(keys);
    } catch (e) {}
  };
  if (state.ui["health-init-tag"] !== resetTag) {
    state.ui["health-init-tag"] = resetTag;
    requestVisible(0, 4);
  }
  const onVisibleRows = (ev) => {
    try {
      actions.noteInteraction();
      requestVisible(ev && ev.first != null ? ev.first : 0, ev && ev.last != null ? ev.last : 0);
    } catch (e) {}
  };

  const list = ui.virtualList({
    key: "modelos-list|" + resetTag,
    count: shown.length,
    estimatedRowHeight: 196,
    version: "models:" + env.changed.Version() + ":" + String(prefs.tab) + ":" + String(prefs.sort) + ":" + String(prefs.profile) + ":" + String(prefs.tokensIn) + ":" + String(prefs.tokensOut) + ":" + String(prefs.fx),
    rowKey: (i) => shown[i].key,
    gap: 8,
    grow: 1,
    w: "full",
    px: 12,
    pb: 12,
    label: S.reg.panelTitle,
    onVisibleRows: onVisibleRows,
    onScroll: () => {
      try {
        actions.noteInteraction();
      } catch (e) {}
    },
    renderRow: (i) => renderCard(ui, env, shown[i], evaluation, ctx, frontier),
  });

  return ui.col({ w: "full", h: "full", gap: 0 }, [headerBox, list]);
}

function lastReportSummary(report) {
  const bad = report.filter((r) => r.status === "falhou" || r.status === "sem-chave" || r.status === "reserva");
  if (!bad.length) return "";
  return bad.map((r) => r.label + " — " + r.detail).join("; ").slice(0, 240);
}

function activeFilterCount(prefs) {
  const f = prefs.filters || {};
  let n = 0;
  if (f.provider && f.provider !== "all") n++;
  if (f.minContext) n++;
  if (f.tools) n++;
  if (f.vision) n++;
  return n;
}

/** Opções do filtro de provedor (rótulo do provedor + "todos"), montadas do catálogo. */
function providerOptions(S, data) {
  const options = [{ value: "all", label: S.filters.providerAll }];
  const seen = new Set();
  for (const m of data.models) {
    if (!seen.has(m.providerId)) {
      seen.add(m.providerId);
      options.push({ value: m.providerId, label: m.providerLabel });
    }
  }
  return options;
}

/** Rótulo legível de um provedor a partir das opções do menu. */
function providerLabelOf(options, id) {
  const hit = (options || []).find((o) => String(o.value).toLowerCase() === String(id));
  return hit ? hit.label : String(id);
}

/**
 * Tags visuais do filtro de provedor, ao lado do dropdown: uma por seleção.
 * Clique na tag alterna incluir ↔ excluir (excluída fica vermelha = ocultando);
 * o ✕ remove a tag e o filtro que ela aplicava.
 */
function providerTagNodes(ui, env, S, current, options, tags) {
  if (!tags.length) return [];
  return tags.map((t) => {
    const label = providerLabelOf(options, t.id);
    const excluded = t.mode === "exclude";
    return ui.row(
      {
        key: "ptag-" + t.id,
        gap: 2,
        align: "center",
        pl: 7,
        pr: 2,
        py: 2,
        radius: 5,
        fill: excluded ? "status-danger-bg" : "accent-subtle",
      },
      [
        ui.row(
          {
            key: "ptag-body-" + t.id,
            role: "button",
            label: excluded ? label + " (" + S.filters.providerExcluded + ")" : label,
            gap: 4,
            align: "center",
            py: 1,
            hover: "surface-hover",
            press: "surface-press",
            hoverTransition: "instant",
            onPress: () => env.actions.setFilter({ provider: toggleProviderTag(current, t.id) }),
          },
          [ui.text(label, { size: 11, weight: "medium", color: excluded ? "status-danger" : "text-base" })]
        ),
        ui.iconButton({ key: "ptag-x-" + t.id, icon: "close", size: "small", variant: "ghost", help: S.filters.tagRemove, onPress: () => env.actions.setFilter({ provider: removeProviderTag(current, t.id) }) }),
      ]
    );
  });
}

// ---------------------------------------------------------------------------
// Seletores (dropdowns): gatilho + popover com o menu inteiro visível
// ---------------------------------------------------------------------------

// Cada campo tem seu popover (id e título próprios) e a ação de escolher uma opção.
// O menu é conteúdo do plugin dentro do popover do host: a altura nasce do conteúdo,
// então todas as opções aparecem de uma vez, sem rolagem (o ui.select nativo rola).
const PICKERS = {
  provider: {
    width: 260,
    title: (S) => S.filters.provider,
    // Tri-estado: cada clique no MESMO provedor alterna incluir → excluir → neutro.
    pick: (env, v) => {
      const cur = env.prefs && env.prefs.filters ? env.prefs.filters.provider : "all";
      env.actions.setFilter({ provider: cycleProviderFilter(cur, v) });
    },
  },
  profile: { width: 240, title: (S) => S.list.profileLabel, pick: (env, v) => env.actions.setProfile(v) },
  sort: { width: 230, title: (S) => S.list.sortLabel, pick: (env, v) => env.actions.setSort(v) },
  scenario: { width: 300, title: (S) => S.list.scenario, pick: (env, v) => env.actions.setScenario(v) },
  ctx: { width: 300, title: (S) => S.filters.minContext, pick: (env, v) => env.actions.setFilter({ minContext: Number(v) || 0 }) },
};
const PICKER_KINDS = Object.keys(PICKERS);

function pickerId(kind) {
  return "modelos-pick-" + kind;
}

/** Título acessível do popover: o rótulo do campo, sem os dois-pontos finais. */
function pickerTitle(S, kind) {
  const def = PICKERS[kind];
  const label = def && def.title ? def.title(S) : kind;
  return String(label || kind).replace(/:$/, "");
}

// Valor no gatilho, no estilo do select-v2 inline do app (24 de altura, 8 antes e
// 4 depois, chevron de 16, o texto em 13/médio) e nas linhas do menu (28 no mínimo).
const PICKED_TEXT = Object.freeze({ size: 13, weight: "medium", lineHeight: 16, tracking: -0.04, color: "text-chrome", truncate: true });
const PICK_ROW_TEXT = Object.freeze({ size: 13, weight: "regular", lineHeight: 16, tracking: -0.04, color: "text-base", truncate: true, grow: 1, shrink: true, minW: 0 });
// Só uma lista maior que isto ganha rolagem (para caber na tela); as demais crescem à vontade.
const PICK_SCROLL_OVER = 14;

/** Gatilho do seletor: abre e fecha o popover do campo, com as opções no `data`. */
function pickerTrigger(ui, env, spec) {
  const def = PICKERS[spec.kind];
  const open = !!(env.popover && typeof env.popover.IsOpen === "function" && env.popover.IsOpen(pickerId(spec.kind)));
  const options = Array.isArray(spec.options) ? spec.options : [];
  const current = options.find((o) => String(o.value) === String(spec.value));
  const text = spec.text || (current ? current.label : String(spec.value == null ? "" : spec.value));
  return ui.row(
    {
      key: spec.key,
      role: "button",
      label: spec.label,
      w: spec.w,
      h: 24,
      pl: 8,
      pr: 4,
      gap: 4,
      radius: 4,
      shrink: true,
      minW: 0,
      align: "center",
      fill: open ? "surface-press" : undefined,
      hover: open ? undefined : "surface-hover",
      press: "surface-press",
      hoverTransition: "instant",
      onPress: () => {
        if (!def || !env.popover || typeof env.popover.Toggle !== "function") return;
        env.popover.Toggle({
          id: pickerId(spec.kind),
          anchorKey: spec.key,
          side: "bottom",
          align: "start",
          gap: 6,
          data: { kind: spec.kind, value: spec.value, options: options },
        });
      },
    },
    [
      ui.text(text, PICKED_TEXT, { shrink: true, minW: 0, grow: 1, maxW: 260 }),
      ui.icon("chevron-down", { size: 16, color: "icon-weak", shrink: false }),
    ]
  );
}

/** Conteúdo do popover: uma linha por opção, com o visto no valor escolhido.
 *  No provedor, cada linha mostra o estado do tri-estado: ✓ (só ele) ou
 *  ✕ laranja + selo "excluído" (todos menos ele). */
function renderPicker(ui, data, env) {
  const S = env.strings;
  const kind = data ? data.kind : null;
  const def = PICKERS[kind];
  const options = data && Array.isArray(data.options) ? data.options : [];
  const value = data ? data.value : undefined;
  const isProvider = kind === "provider";
  const providerTags = isProvider ? parseProviderFilter(value) : [];
  const rows = options.map((o, i) => {
    // Provedor: estado POR TAG (✓ incluído, ✕ + selo excluído, nada = fora);
    // nos demais seletores, o valor atual é o marcado.
    const mode = isProvider ? providerTagState(value, o.value) : String(o.value) === String(value) ? "include" : "none";
    // "all" só fica marcado quando não há nenhuma tag ativa.
    const active = isProvider ? (String(o.value) === "all" ? providerTags.length === 0 : mode === "include") : mode === "include";
    const excluded = mode === "exclude";
    const children = [ui.text(o.label, PICK_ROW_TEXT)];
    if (active) children.push(ui.icon("check", { size: 14, color: "icon-base" }));
    if (excluded) {
      children.push(ui.badge({ key: "opt-ex", text: S.filters.providerExcluded, variant: "warning" }));
      children.push(ui.icon("close", { size: 14, color: "status-warning" }));
    }
    return ui.row(
      {
        key: "opt-" + i,
        role: "button",
        label: excluded ? o.label + " (" + S.filters.providerExcluded + ")" : o.label,
        w: "full",
        minH: 28,
        px: 10,
        py: 4,
        gap: 8,
        radius: 4,
        align: "center",
        selected: active,
        hover: "surface-hover",
        press: "surface-press",
        hoverTransition: "instant",
        onPress: () => {
          try {
            if (env.popover && typeof env.popover.Close === "function") env.popover.Close();
          } catch (e) {}
          if (def) def.pick(env, o.value);
        },
      },
      children
    );
  });
  // Dica do filtro em tags no topo do menu do provedor (descobrir o ciclo pelo rótulo é caro).
  if (isProvider && rows.length) {
    rows.unshift(
      ui.row({ key: "hint", w: "full", px: 10, py: 4, align: "center" }, [
        ui.text(S.filters.providerCycleHint, { size: 10, color: "text-weaker", wrap: true }),
      ])
    );
  }
  const props = {
    key: "modelos-picker",
    role: "list",
    label: pickerTitle(S, kind),
    w: def ? def.width : 240,
    pad: 4,
    gap: 2,
    radius: 6,
    fill: "surface-1",
    shadow: "floating",
  };
  // Listas compridas (provedores) só aí ganham altura limitada; as curtas mostram tudo.
  if (rows.length > PICK_SCROLL_OVER) {
    props.maxH = 460;
    props.scrollY = true;
  }
  return ui.col(props, rows);
}

/** Resumo curto das pendências do free tier: "2 modelos novos no Google, 1 modelo saiu da NVIDIA". */
function freePendingSummary(pending, S) {
  const KIND_KEY = { entered: "new", left: "left", ambiguous: "amb" };
  const counts = {};
  for (const p of pending || []) {
    const k = String(p.kind || "entered") + "|" + String(p.provider || "");
    counts[k] = (counts[k] || 0) + 1;
  }
  const parts = [];
  for (const k of Object.keys(counts)) {
    const i = k.indexOf("|");
    const kind = k.slice(0, i);
    const prov = k.slice(i + 1);
    const n = counts[k];
    const P = S.status.freePart;
    const tpl = kind === "left" ? (n === 1 ? P.left1 : P.leftN) : kind === "ambiguous" ? (n === 1 ? P.amb1 : P.ambN) : n === 1 ? P.new1 : P.newN;
    // A frase do provedor já traz a preposição certa do idioma ("no Google" / "da NVIDIA").
    const phrase = (S.status.freeProv && S.status.freeProv[prov] && S.status.freeProv[prov][KIND_KEY[kind] || "new"]) || prov;
    parts.push(fill(tpl, { n: n, p: phrase }));
  }
  return parts.join(", ");
}

/** Motivo legível das pendências (ex.: "sem resposta do provedor (1/3 tentativas)"). */
function freePendingWhy(pending, S) {
  const seen = new Set();
  const bits = [];
  for (const p of pending || []) {
    if (!p || !p.reason) continue;
    const key = p.reason + "|" + (p.tries || 0);
    if (seen.has(key)) continue;
    seen.add(key);
    const why = (S.status.freeReason && S.status.freeReason[p.reason]) || p.why || p.reason;
    bits.push(p.tries ? fill(S.status.freeWhyTry, { why: why, n: p.tries }) : why);
  }
  return bits.length ? fill(S.status.freeWhy, { why: bits.join("; ") }) : "";
}

/** Tags de estado de cada fonte (catálogo, AA, LMArena, models.dev, OpenRouter,
 *  Ollama) com a data dos dados. Vivem na tela "Atualização de dados". */
function sourceChips(ui, S, data) {
  const chips = [];
  const chip = (text, variant) => chips.push(ui.badge({ key: "chip-" + chips.length, text: text, variant: variant || "subtle" }));
  const cat = data.catalog;
  const catDate = fmt.fmtDate(cat.fetchedAt);
  if (cat.source === "server") chip(fill(S.status.chips.catalog, { n: data.models.length, date: catDate }));
  else if (cat.source === "models.list") chip(fill(S.status.chips.catalogList, { n: data.models.length, date: catDate }));
  else if (cat.source === "seed") chip(fill(S.status.chips.catalogSeed, { date: catDate }), "warning");
  else chip(S.status.chips.catalogNone, "warning");
  if (data.aa.fetchedAt) {
    chip(
      fill(data.aa.stale ? S.status.chips.aaStale : S.status.chips.aa, { n: data.aa.count || 0, date: fmt.fmtDate(data.aa.fetchedAt) }),
      data.aa.stale ? "warning" : "subtle"
    );
  } else chip(S.status.chips.aaNone, "warning");
  if (data.lm.date) chip(fill(data.lm.source === "embutido" ? S.status.chips.lmEmb : S.status.chips.lm, { date: fmt.fmtIsoDate(data.lm.date) }));
  else chip(S.status.chips.lmNone, "warning");
  if (data.md.fetchedAt) chip(fill(S.status.chips.md, { date: fmt.fmtDate(data.md.fetchedAt) }));
  if (data.or.fetchedAt) chip(fill(S.status.chips.or, { date: fmt.fmtDate(data.or.fetchedAt) }));
  if (data.local && data.local.present && data.local.fetchedAt) {
    chip(fill(S.status.chips.ollama, { n: data.local.count || 0, date: fmt.fmtDate(data.local.fetchedAt) }));
  }
  return chips;
}

function statusBlock(ui, env, data) {
  const S = env.strings;
  const state = env.state;
  const saved = data.savedAt;
  const children = [];

  if (state.refreshing) {
    children.push(ui.text(fill(S.status.updating, { detail: state.progress ? state.progress.label + (state.progress.detail ? " — " + state.progress.detail : "") : "" }), { size: 11, color: "text-interactive" }));
    children.push(ui.progressBar({ value: state.progress ? state.progress.step : 0, max: state.progress ? state.progress.total : 5, height: 3, tone: "accent" }));
  } else {
    // A linha da data + os botões de ação: as tags por fonte moram na tela
    // "Atualização de dados" (link "Mais detalhes"); Critérios fica ao lado.
    children.push(
      ui.row({ key: "upd-line", align: "center", gap: 6, wrap: true }, [
        ui.text(fill(S.status.updated, { date: fmt.fmtDateTime(saved), age: ageOf(saved, env.now(), S) }), { size: 11, color: "text-weak" }),
        ui.button({ key: "more-details", text: S.status.moreDetails, size: "small", variant: "ghost", onPress: () => env.actions.openUpdate() }),
        ui.button({
          key: "criteria-btn",
          text: S.list.criteria,
          icon: "info",
          size: "small",
          variant: state.ui.criteriaOpen ? "contrast" : "ghost",
          pressed: !!state.ui.criteriaOpen,
          onPress: () => env.actions.toggleUi("criteriaOpen"),
        }),
      ])
    );
  }

  const warn = [];
  // Free tier: pendência de divergência (lista externa ≠ regra vigente) e/ou falta de chave.
  const fv = data.freeVerify;
  if (fv) {
    if (fv.pending.length) {
      warn.push(fill(S.status.warnFree, { list: freePendingSummary(fv.pending, S), why: freePendingWhy(fv.pending, S) }));
    }
    if (fv.noKey) warn.push(S.status.warnFreeNoKey);
    if (fv.pending.some((p) => p && p.reason === "auth")) warn.push(S.status.warnFreeAuth);
  }
  if (data.catalog.source === "seed") warn.push(fill(S.status.warnSeed, { date: fmt.fmtDate(data.catalog.fetchedAt) }));
  if (data.lm.source === "embutido") warn.push(fill(S.status.warnLmEmb, { date: fmt.fmtIsoDate(data.lm.date) }));
  if (state.report) {
    const bad = state.report.filter((r) => r.status === "falhou" || r.status === "sem-chave");
    if (bad.length) warn.push(fill(S.status.warnLast, { list: bad.map((r) => r.label.split(" (")[0] + " — " + r.detail).join("; ") }));
  }
  for (let i = 0; i < warn.length; i++) {
    children.push(
      ui.row({ key: "warn-" + i, gap: 4, align: "center" }, [
        ui.icon("warning", { size: 12, color: "status-warning" }),
        ui.text(warn[i], { size: 11, color: "text-weak", wrap: true, grow: 1 }),
      ])
    );
  }
  return ui.col({ w: "full", gap: 3 }, children);
}

function filtersPanel(ui, env, data) {
  const S = env.strings;
  const prefs = env.prefs;
  const actions = env.actions;
  const f = prefs.filters || {};
  // O filtro de provedor mora na linha de baixo (com Perfil e Ordenar); aqui ficam os demais.
  const ctxOptions = [{ value: "0", label: S.filters.ctxAny }].concat(
    [32000, 128000, 200000, 400000, 1000000].map((n) => ({ value: String(n), label: fill(S.filters.ctx, { n: fmt.fmtTokens(n) }) }))
  );
  return ui.col({ w: "full", gap: 8, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [
    ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
      ui.col({ gap: 2, minW: 150, grow: 1 }, [
        ui.text(S.filters.minContext, { size: 11, color: "text-weak" }),
        pickerTrigger(ui, env, {
          key: "sel-ctx",
          kind: "ctx",
          label: S.filters.minContext,
          w: "full",
          value: String(f.minContext || 0),
          options: ctxOptions,
        }),
      ]),
    ]),
    ui.row({ w: "full", gap: 12, align: "center", wrap: true }, [
      ui.checkbox({ text: S.filters.tools, checked: !!f.tools, onChange: (ev) => actions.setFilter({ tools: !!ev.checked }) }),
      ui.checkbox({ text: S.filters.vision, checked: !!f.vision, onChange: (ev) => actions.setFilter({ vision: !!ev.checked }) }),
      ui.button({
        text: S.filters.clear,
        size: "small",
        variant: "ghost",
        disabled: !activeFilterCount(prefs) && !env.searchEditor.Text(),
        onPress: () => actions.clearFilters(),
      }),
    ]),
    ui.divider({}),
    ui.text(S.filters.premissas, { size: 11, color: "text-weak" }),
    ui.col({ gap: 2 }, [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(S.filters.input, { size: 11, color: "text-weak", w: 60 }),
        ui.slider({ value: prefs.tokensIn, min: 500, max: 1000000, step: 500, grow: 1, size: "small", onChange: (ev) => actions.setTokens("tokensIn", Math.round(ev.numberValue), !!ev.committed) }),
        ui.text(fmt.fmtTokens(prefs.tokensIn), { size: 11, mono: true, tabular: true, w: 66, textAlign: "end" }),
      ]),
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(S.filters.output, { size: 11, color: "text-weak", w: 60 }),
        ui.slider({ value: prefs.tokensOut, min: 100, max: 200000, step: 100, grow: 1, size: "small", onChange: (ev) => actions.setTokens("tokensOut", Math.round(ev.numberValue), !!ev.committed) }),
        ui.text(fmt.fmtTokens(prefs.tokensOut), { size: 11, mono: true, tabular: true, w: 66, textAlign: "end" }),
      ]),
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(S.filters.fx, { size: 11, color: "text-weak", w: 60 }),
        ui.slider({ value: prefs.fx, min: 4, max: 8, step: 0.05, grow: 1, size: "small", onChange: (ev) => actions.setFx(Number(ev.numberValue), !!ev.committed) }),
        ui.text("R$ " + fmt.fmtNumber(prefs.fx, 2), { size: 11, mono: true, tabular: true, w: 66, textAlign: "end" }),
      ]),
      ui.text(S.filters.fxNote, { size: 11, color: "text-weaker", wrap: true }),
    ]),
  ]);
}

function criteriaPanel(ui, env, data, evaluation, frontier, scenario, profile) {
  const S = env.strings;
  const prefs = env.prefs;
  const sortId = prefs.sort;
  const sortLabel = (S.sorts[sortId] && S.sorts[sortId].label) || sortId;
  const sortHelp = (S.sorts[sortId] && S.sorts[sortId].help) || "";
  const frontierList = frontier.length
    ? frontier.map((p) => fill(S.criteria.frontierItem, { name: p.name, q: Math.round(p.quality), cost: p.cost === 0 ? S.criteria.frontierFree : fmt.fmtUsd(p.cost) })).join(", ")
    : S.criteria.frontierNone;
  const infeasible = data.models.filter((m) => {
    const e = evaluation.byKey.get(m.key);
    return e && e.fit && e.fit.status === "infeasible";
  }).length;
  const fitLine = infeasible
    ? fill(S.criteria.fit, { n: infeasible, t: data.models.length })
    : fill(S.criteria.fitNone, { t: data.models.length });
  const lines = [
    fill(S.criteria.profile, { name: profileLabelOf(S, profile.id), text: (S.profiles[profile.id] && S.profiles[profile.id].text) || "" }),
    fill(S.criteria.sort, { name: sortLabel, help: sortHelp }),
    fill(S.criteria.formula, { ref: evaluation.ref != null ? fmt.fmtUsd(evaluation.ref) : "—" }),
    fitLine,
    S.criteria.cb,
    S.criteria.dims,
    S.criteria.tiers,
    S.criteria.evidence,
    fill(S.criteria.frontier, { list: frontierList }),
  ];
  return ui.col({ w: "full", gap: 4, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [
    ...lines.map((l, i) => ui.text(l, { key: "crit-" + i, size: 11, color: "text-weak", wrap: true })),
    ui.button({ text: S.criteria.seeHelp, size: "small", variant: "ghost", icon: "help", onPress: () => env.actions.openHelp() }),
  ]);
}

function emptyTab(ui, env, prefs) {
  const S = env.strings;
  const actions = env.actions;
  let msg = S.list.emptyFiltered;
  if (prefs.tab === "assinatura") msg = S.list.emptyPlan;
  else if (prefs.tab === "favoritos") msg = S.list.emptyFavs;
  return ui.col({ w: "full", pad: 24, gap: 8, align: "center", justify: "center" }, [
    ui.icon("magnifying-glass", { size: 22, color: "text-weaker" }),
    ui.text(msg, { size: 12, color: "text-weak", wrap: true, textAlign: "center" }),
    ui.button({ text: S.list.emptyClear, size: "small", variant: "ghost", onPress: () => actions.clearFilters() }),
  ]);
}

// ---------------------------------------------------------------------------
// Modelos locais do Ollama (aba "Locais")
// ---------------------------------------------------------------------------

/** Filtros aplicáveis às famílias locais: busca, contexto mínimo, ferramentas e
 *  visão. O filtro de provedor NÃO se aplica (todos os locais são do Ollama) —
 *  ele governa os provedores do catálogo. Uma família passa no contexto mínimo
 *  quando QUALQUER variante atende (basta escolher essa variante no pill). */
function filterLocalFamilies(models, prefs, searchText) {
  const q = normText(searchText);
  const terms = q ? q.split(" ") : [];
  const f = prefs.filters || {};
  return (models || []).filter((m) => {
    if (f.minContext && !(m.localVariants && m.localVariants.some((v) => v.ctx != null && v.ctx >= f.minContext))) return false;
    if (f.tools && !m.capabilities.tools) return false;
    if (f.vision && !m.capabilities.vision) return false;
    if (terms.length) {
      const hay = normText(m.name + " " + m.fullId + " " + m.providerLabel + " " + (m.localVariants || []).map((v) => v.id).join(" "));
      for (const t of terms) if (!hay.includes(t)) return false;
    }
    return true;
  });
}

/** Tamanho em disco legível: "17,1 GB". */
function fmtBytes(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1000 * 1000 * 1000) return fmt.fmtNumber(n / (1000 * 1000 * 1000), 1) + " GB";
  if (n >= 1000 * 1000) return fmt.fmtNumber(n / (1000 * 1000), 1) + " MB";
  return fmt.fmtInt(n) + " B";
}

/** Corpo da aba "Locais": cabeçalho da fonte + cartões por família (chats primeiro,
 *  embeddings em seção própria, nunca misturados como conversa). */
function renderLocalBody(ui, env, localView, families, evaluation) {
  const S = env.strings;

  if (!families || !families.length) {
    const kids = [];
    if (!localView.present) {
      kids.push(ui.icon("models", { size: 22, color: "text-weaker" }));
      kids.push(ui.text(S.local.offlineNote, { size: 12, color: "text-weak", wrap: true, textAlign: "center" }));
      kids.push(ui.text(S.local.offline, { size: 11, color: "text-weaker", wrap: true, textAlign: "center", mono: true }));
    } else if (!localView.count) {
      kids.push(ui.icon("models", { size: 22, color: "text-weaker" }));
      kids.push(ui.text(S.local.empty, { size: 12, color: "text-weak", wrap: true, textAlign: "center" }));
    } else {
      kids.push(ui.icon("magnifying-glass", { size: 22, color: "text-weaker" }));
      kids.push(ui.text(S.list.emptyFiltered, { size: 12, color: "text-weak", wrap: true, textAlign: "center" }));
      kids.push(
        ui.button({ text: S.list.emptyClear, size: "small", variant: "ghost", onPress: () => env.actions.clearFilters() })
      );
    }
    if (env.prefs.tab !== "todos") {
      kids.push(ui.button({ text: S.local.backToList, size: "small", variant: "ghost", onPress: () => env.actions.setTab("todos") }));
    }
    return ui.col({ w: "full", grow: 1, pad: 24, gap: 8, align: "center", justify: "center" }, kids);
  }

  const out = [];
  out.push(ui.text(S.local.title, { key: "lt", size: 14, weight: "semibold", color: "text-strong" }));
  out.push(ui.text(S.local.subtitle, { key: "ls", size: 11, color: "text-weak" }));
  if (localView.fetchedAt) {
    out.push(
      ui.text(
        fill(S.local.updated, { date: fmt.fmtDateTime(localView.fetchedAt), age: ageOf(localView.fetchedAt, env.now(), S) }),
        { key: "lu", size: 10, color: "text-weaker" }
      )
    );
  }

  const chats = families.filter((m) => !m.embedding);
  const embeddings = families.filter((m) => m.embedding);
  for (const m of chats) out.push(renderLocalCard(ui, env, m, evaluation));
  if (embeddings.length) {
    out.push(ui.divider({ key: "emb-div" }));
    out.push(ui.text(S.local.embeddingsTitle, { key: "emb-t", size: 12, weight: "semibold", color: "text-strong" }));
    for (const m of embeddings) out.push(renderLocalCard(ui, env, m, evaluation));
  }

  return ui.col({ key: "local-list|" + String(env.state.updateSeq || 0), w: "full", grow: 1, scrollY: true, px: 12, py: 10, gap: 8, fill: "bg-base" }, out);
}

/** Cartão de uma família local (modelos do Ollama): selo LOCAL, custo zero, nota de
 *  privacidade, variantes com contexto próprio e nota de ranking quando há casamento
 *  exato — sem correspondência, "sem dados de ranking" e nenhuma nota inventada.
 *  Com fallback manual: mostra selo "ranking herdado de X" + alerta se não mapeado. */
function renderLocalCard(ui, env, m, evaluation) {
  const S = env.strings;
  const state = env.state;
  const actions = env.actions;

  // Variante ativa: a mesma mecânica das ofertas do catálogo (state.ui["offer:<família>"]).
  const variants = m.localVariants || [];
  const savedKey = state && state.ui ? state.ui["offer:" + m.key] : null;
  let v = savedKey ? variants.find((x) => x.id === savedKey) : null;
  if (!v) v = variants[0];

  const e = evaluation ? evaluation.byKey.get(m.key) : null;
  const fit = e && e.fit ? e.fit : null;
  const isEmbedding = !!m.embedding;
  const evCompact = evidenceCompact(S, m.bench && m.bench.evidence ? m.bench.evidence : null);

  // Fallback info
  const fallbackUsed = !!m.fallbackUsed;
  const fallbackInfo = m.fallbackInfo || null;

  // ---- coluna esquerda ----
  const left = [];
  left.push(
    ui.row({ key: "badges", w: "full", align: "center", gap: 5, wrap: true }, [
      ...m.badges.map((b, i) => ui.badge({ key: "b-" + i, text: b.text, variant: b.variant })),
    ])
  );
  left.push(ui.text(m.name, { key: "name", size: 15, weight: "semibold", color: "text-strong", noWrap: true, truncate: true }));
  left.push(ui.text("ollama/" + (v ? v.id : m.id) + "  ·  " + m.providerLabel, { key: "id", size: 11, mono: true, color: "text-weaker", noWrap: true, truncate: true, selectable: true }));

  // Variantes da mesma família (contextos diferentes): pills trocam a ativa.
  if (variants.length > 1) {
    left.push(
      ui.row({ key: "vars", w: "full", align: "center", gap: 4, wrap: true }, [
        ui.text(S.local.variantsLabel, { key: "vlabel", size: 11, color: "text-weak" }),
        ...variants.map((x) =>
          ui.pill({
            key: "lv-" + x.id,
            text: x.tag ? fill(S.local.variantTag, { tag: x.tag, ctx: fmt.fmtTokens(x.ctx) }) : fmt.fmtTokens(x.ctx),
            pressed: v && x.id === v.id,
            onPress: () => actions.setOffer(m.key, x.id),
          })
        ),
      ])
    );
  }

  // Meta: parâmetros, quantização, tamanho em disco, data de modificação.
  const metaBits = [];
  if (v && v.params) metaBits.push(v.params);
  if (v && v.quant) metaBits.push(v.quant);
  if (v && v.sizeBytes != null && fmtBytes(v.sizeBytes)) metaBits.push(fill(S.local.sizeOnDisk, { size: fmtBytes(v.sizeBytes) }));
  if (v && v.modifiedAt) metaBits.push(fill(S.local.modified, { date: fmt.fmtDate(v.modifiedAt) }));
  if (metaBits.length) left.push(ui.text(metaBits.join(" · "), { key: "meta", size: 11, color: "text-weak", noWrap: true, truncate: true }));

  // Capacidades em destaque (Ferramentas vem do /api/show; locais não declaram visão/raciocínio).
  left.push(capabilitiesBlock(ui, S, { capabilities: { tools: !!(v && v.tools), vision: false, reasoning: false }, variants: [] }));

  // Fallback badge (ranking herdado) — aparece ANTES das notas de ranking normais
  if (fallbackUsed && fallbackInfo) {
    const quant = v && v.quant ? v.quant : null;
    let badgeText;
    if (quant) {
      badgeText = fill(S.local.fallbackBadge, { base: fallbackInfo.base, quant: quant });
    } else {
      badgeText = fill(S.local.fallbackBadgeNoQuant, { base: fallbackInfo.base });
    }
    left.push(
      ui.row({ key: "fallback-badge", w: "full", align: "center", gap: 4 }, [
        ui.icon("info", { size: 12, color: "status-warning" }),
        ui.text(badgeText, { size: 11, color: "text-base", grow: 1, wrap: true }),
      ])
    );
    // Confidence note
    left.push(
      ui.text(S.local.fallbackConfidence, { key: "fallback-conf", size: 10, color: "text-weaker", noWrap: true, truncate: true })
    );
  }

  // Dimensões ficam no subcard à direita; aqui só a origem dos benchmarks (ou "sem dados").
  const parts = scoreParts(m, S, { noSpeed: true });
  left.push(
    ui.text(
      parts.length ? sourceSuffix(m, env.getView()) : S.local.noRank,
      { key: "notes", size: 10, color: "text-weaker", noWrap: true, truncate: true }
    )
  );
  if (!parts.length && !isEmbedding) {
    left.push(ui.text(S.local.noRankHint, { key: "norank", size: 10, color: "text-weaker", noWrap: true, truncate: true }));
  }

  // Alerta para modelo não mapeado (sem ranking, sem fallback)
  if (!parts.length && !fallbackUsed && !isEmbedding) {
    left.push(
      ui.row({ key: "unmapped-alert", w: "full", align: "center", gap: 4 }, [
        ui.icon("warning", { size: 12, color: "status-warning" }),
        ui.text(S.local.unmappedAlert, { size: 11, color: "text-base", grow: 1, wrap: true }),
      ])
    );
  }

  // Privacidade (e, no embedding, a nota de "não é conversa").
  for (let i = 0; i < m.warnings.length; i++) {
    left.push(
      ui.row({ key: "w-" + i, w: "full", align: "center", gap: 4 }, [
        ui.icon("warning", { size: 12, color: i === 0 ? "status-success" : "status-warning" }),
        ui.text(m.warnings[i], { size: 11, color: "text-weak", grow: 1, wrap: true }),
      ])
    );
  }

  // ---- subcard à direita: contexto, dimensões em destaque e nota ----
  const fitAlert = fit && fit.status !== "ok" ? fit : null;
  const boxTop = [
    ui.text(v && v.ctx != null ? fill(S.card.boxCtx, { v: fmt.fmtTokens(v.ctx) }) : S.card.contextNone, {
      key: "cv",
      size: 15,
      weight: "semibold",
      color: "text-strong",
      noWrap: true,
      truncate: true,
    }),
    ui.text(S.card.boxNoOut, { key: "cs", size: 10, color: "text-weaker", noWrap: true, truncate: true }),
    !isEmbedding && fitAlert ? ui.badge({ key: "b-fit", text: fitBadgeText(S, fitAlert), variant: fitVariant(fitAlert.status) }) : null,
  ];
  const boxMid = isEmbedding ? [] : [dimsBlock(ui, S, m)];
  const boxBot = isEmbedding
    ? null
    : [
        ui.divider({ key: "cd" }),
        ui.row({ key: "cr", w: "full", align: "center", gap: 4 }, [
          ui.text(S.card.note, { key: "crl", size: 10, color: "text-weaker", grow: 1, noWrap: true }),
          e && e.quality != null
            ? ui.badge({ key: "crb", text: round0(e.quality) + "/100", variant: scoreTone(e.quality), mono: true })
            : ui.badge({ key: "crb", text: S.local.noRank, variant: "subtle" }),
        ]),
        evCompact ? ui.text(evCompact.text, { key: "ev-compact", size: 9, color: evCompact.color, noWrap: true, truncate: true }) : null,
      ];
  const rightBox = ui.col(
    { key: "costbox", w: 212, pad: 9, gap: 4, fill: "surface-2", radius: 8, justify: "between" },
    [
      ui.col({ key: "top", w: "full", gap: 3 }, boxTop),
      boxMid.length ? ui.col({ key: "mid", w: "full", gap: 3 }, boxMid) : null,
      boxBot ? ui.col({ key: "bot", w: "full", gap: 3 }, boxBot) : null,
    ]
  );

  return ui.col(
    { key: m.key, w: "full", pad: 11, gap: 6, fill: "surface-1", border: "border-weak", radius: 10, hover: "surface-hover" },
    [ui.row({ key: "cols", w: "full", gap: 10, align: "stretch" }, [ui.col({ key: "left", grow: 1, minW: 0, gap: 4 }, left), rightBox])]
  );
}

// ---------------------------------------------------------------------------
// Cartão de modelo
// ---------------------------------------------------------------------------

function sourceSuffix(m, data) {
  const bits = [];
  if (m.bench.lm) bits.push("LMArena " + shortDate(data.lm.date));
  if (m.bench.aa) bits.push("AA " + shortDate(data.aa.fetchedAt));
  return bits.length ? " (" + bits.join(" · ") + ")" : "";
}

function scenarioCostText(m, cost, scenario, tokensIn, tokensOut, Sx) {
  const S = Sx || PT;
  const label = scenarioLabelOf(S, scenario);
  const toks = fmt.fmtTokens(tokensIn) + " / " + fmt.fmtTokens(tokensOut);
  if (cost.kind === "free") return fill(S.scenario.free, { label: label, toks: toks });
  if (cost.kind === "plan") return fill(S.scenario.plan, { label: label, toks: toks });
  if (cost.kind === "router") return fill(S.scenario.router, { label: label, toks: toks });
  if (cost.kind === "paid" && cost.usd != null) {
    return fill(S.scenario.paid, {
      label: label,
      toks: toks,
      usd: fmt.fmtUsd(cost.usd),
      brl: fmt.fmtBrl(cost.brl),
      tier: cost.tier && cost.tier.from > 0 ? fill(S.scenario.tierApplied, { from: fmt.fmtTokens(cost.tier.from) }) : "",
    });
  }
  return fill(S.scenario.none, { label: label });
}

function priceLine(m, Sx) {
  const S = Sx || PT;
  if (m.className === "free") return S.price.free;
  if (m.className === "plan") return S.price.plan;
  if (m.router) return S.price.router;
  if (m.basePrice) {
    return (
      fill(S.price.per1m, { in: fmt.fmtPrice(m.basePrice.input), out: fmt.fmtPrice(m.basePrice.output) }) +
      (m.basePrice.multiTier ? fill(S.price.tiers, { n: m.tiers.length }) : "")
    );
  }
  return S.price.none;
}

function scoreParts(m, Sx, opts) {
  const S = Sx || PT;
  const d = m.dims || {};
  const parts = [];
  if (d.general != null) parts.push(S.dims.general + " " + round0(d.general));
  if (d.writing != null) parts.push(S.dims.writing + " " + round0(d.writing));
  if (d.coding != null) parts.push(S.dims.coding + " " + round0(d.coding));
  if (d.agentic != null) parts.push(S.dims.agentic + " " + round0(d.agentic));
  if (d.documents != null) parts.push(S.dims.documents + " " + round0(d.documents));
  // No cartão a velocidade mora no quadro da direita (com o TTFT), então a linha de
  // notas a omite para não duplicar; o detalhe e a comparação continuam completos.
  if ((!opts || !opts.noSpeed) && m.bench.speed != null) parts.push(S.dims.speed + " " + fmt.fmtSpeed(m.bench.speed));
  return parts;
}

/** Rótulo de uma oferta no seletor do cartão: "OpenRouter · grátis". */
function offerLabel(S, o) {
  const cls = o.className === "free" ? S.card.offerFree : o.className === "plan" ? S.card.offerPlan : S.card.offerPaid;
  return o.providerLabel + " · " + cls;
}

/**
 * Cartão de UM modelo (família): reúne as ofertas do mesmo modelo em todos os provedores
 * e variantes de preço. A oferta ativa é escolhida pelos pills "Ofertas" e fica guardada
 * em state.ui["offer:<família>"]; sem escolha válida, vale a primeira da lista ordenada.
 */
/** Selo de resposta: só o rótulo no cartão; detalhe (TTFT + uptime, sem fonte) fica no hover. */
function healthBadgeNode(ui, S, h) {
  const H = S.health;
  const level = h && h.level ? h.level : "nodata";
  const label = level === "fast" ? H.fast : level === "operational" ? H.operational : level === "slow" ? H.slow : level === "degraded" ? H.degraded : H.noData;
  const variant = level === "fast" || level === "operational" ? "success" : level === "slow" ? "warning" : level === "degraded" ? "danger" : "neutral";
  let hover = H.noDataDetail;
  if (level !== "nodata") {
    const ttft = h.ttftMs != null ? fmt.fmtTtft(h.ttftMs / 1000) : h.noTtftReason === "no-key" ? H.noTtftKey : H.noTtftData;
    const uptime = h.uptime != null ? String(Math.round(h.uptime * 10) / 10) + "%" : H.noUptime;
    hover = fill(H.hover, { ttft: ttft, uptime: uptime });
  }
  return ui.badge({ key: "b-health", text: label, variant: variant, help: hover });
}

function renderCard(ui, env, fam, evaluation, ctx, frontier) {
  const S = env.strings;
  const prefs = env.prefs;
  const state = env.state;
  const actions = env.actions;

  // Ofertas da família vêm do índice com o catálogo inteiro: os pills mostram também as
  // ofertas fora do filtro atual, para o usuário poder trocar de oferta ali mesmo.
  const indexed = ctx.families && ctx.families.get(fam.key);
  const allOffers = indexed && indexed.offers.length ? indexed.offers : fam.offers;
  // Selo de novidade: o cartão representa a família, então basta UMA oferta estar na
  // janela (é o mesmo critério com que a aba "Novos" mostra a família).
  const isNew = allOffers.some((o) => isNewModel(o, env.now()));

  // Na aba de faixa o cartão precisa mostrar a faixa da aba: a escolha salva em
  // state.ui["offer:…"] só vale se a oferta pertencer a essa faixa — uma escolha grátis
  // feita em "Todos" não pode vencer o filtro de "Pagos por uso" (nem o contrário).
  // O pool é o que o seletor oferece na aba atual; na aba sem faixa ele é a família inteira.
  const tabClass = TAB_CLASS[prefs.tab] || null;
  const offers = tabClass ? allOffers.filter((o) => o.className === tabClass) : allOffers;
  const pool = offers.length ? offers : allOffers;

  const savedKey = state && state.ui ? state.ui["offer:" + fam.key] : null;
  let m = savedKey ? pool.find((o) => o.key === savedKey) : null;
  if (!m) m = fam.primary;
  // Rede de segurança: a família vem da lista já cortada pela aba, então o primário é da
  // faixa; se algum dia não for, ainda assim o cartão não pode mostrar outra faixa.
  if (tabClass && m.className !== tabClass) m = pool[0];

  const e = evaluation.byKey.get(m.key);
  const isLocal = !!m.local;
  const displayQuality = isLocal ? rank.profileQuality(m.dims, ctx.profile) : null;
  const isFree = m.className === "free";
  const fav = prefs.fav.includes(m.key);
  const cmp = prefs.cmp.includes(m.key);
  const onFrontier = !isLocal && !!(frontier && frontier.some((p) => p.key === m.key));
  // Só mostramos alertas de encaixe (LIMITADO / INVIÁVEL / LIMITES ?): "VIÁVEL" é
  // redundante para a maioria dos modelos e os parâmetros do cenário são pobres.
  const fit = e && e.fit && e.fit.status !== "ok" ? e.fit : null;
  const evCompact = evidenceCompact(S, m.bench && m.bench.evidence ? m.bench.evidence : null);
  const reason =
    ctx.sort === "recomendado" && e
      ? rank.shortReason(m, e, { id: ctx.profile.id, label: profileLabelOf(S, ctx.profile.id) }, scenarioLabelOf(S, ctx.scenario), S)
      : "";
  const limitText =
    (m.limit.context != null ? fill(S.card.context, { v: fmt.fmtTokens(m.limit.context) }) : S.card.contextNone) +
    (m.limit.output != null ? fill(S.card.outMax, { v: fmt.fmtTokens(m.limit.output) }) : "");
  const priceVia = m.priceFallback && m.priceSource ? fill(S.price.via, { src: srcName(S, m.priceSource) }) : "";

  // Desempenho do quadro da direita: velocidade e TTFT. O TTFT não aparecia em lugar
  // nenhum do cartão; a velocidade saiu da linha de notas para não ficar duplicada.
  let perfText = "";
  if (m.bench.speed != null && m.bench.ttft != null) {
    perfText = fill(S.card.perf, { v: fmt.fmtSpeed(m.bench.speed), t: fmt.fmtTtft(m.bench.ttft) });
  } else if (m.bench.speed != null) {
    perfText = fmt.fmtSpeed(m.bench.speed);
  } else if (m.bench.ttft != null) {
    perfText = fill(S.card.perfTtft, { t: fmt.fmtTtft(m.bench.ttft) });
  }

  // ---- coluna da esquerda: identidade, ofertas, preço e notas ----
  const familyBadges = [];
  if (allOffers.length > 1) {
    familyBadges.push(ui.badge({ key: "b-noffers", text: fill(S.card.offerCount, { n: allOffers.length }), variant: "accent" }));
    const classes = new Set(allOffers.map((o) => o.className));
    if (classes.has("free") && !isFree) familyBadges.push(ui.badge({ key: "b-also-free", text: S.card.alsoFree, variant: "subtle" }));
    if (classes.has("paid") && m.className !== "paid") familyBadges.push(ui.badge({ key: "b-also-paid", text: S.card.alsoPaid, variant: "subtle" }));
    if (classes.has("plan") && m.className !== "plan") familyBadges.push(ui.badge({ key: "b-also-plan", text: S.card.alsoPlan, variant: "subtle" }));
  }

  // Topo enxuto: só NOVO, GRATUITO, LOCAL/EMBEDDING e ofertas da família.
  // Classificação de preço, encaixe, evidência e fronteira saíram do topo (o restante
  // continua visível no quadro lateral, nas notas e nos Critérios).
  const topBadges = [];
  topBadges.push(healthBadgeNode(ui, S, m.health));
  if (isNew) topBadges.push(ui.badge({ key: "b-new", text: S.card.newBadge, variant: "accent" }));
  if (isLocal) {
    topBadges.push(ui.badge({ key: "b-local", text: S.card.localBadge, variant: "accent" }));
    if (m.embedding) topBadges.push(ui.badge({ key: "b-embedding", text: S.card.embeddingBadge, variant: "warning" }));
  } else if (isFree) {
    topBadges.push(ui.badge({ key: "b-free", text: S.classify.free, variant: "success" }));
  }
  topBadges.push(...familyBadges);

  const left = [];
  left.push(ui.row({ key: "badges", w: "full", align: "center", gap: 5, wrap: true }, topBadges));
  left.push(ui.text(m.name, { key: "name", size: 15, weight: "semibold", color: "text-strong", noWrap: true, truncate: true }));
  left.push(ui.text(m.fullId + "  ·  " + m.providerLabel, { key: "id", size: 11, mono: true, color: "text-weaker", noWrap: true, truncate: true, selectable: true }));
  // Seletor de oferta: todas as ofertas da família, mesmo as fora do filtro atual — menos
  // na aba de faixa, onde só a faixa da aba aparece (pill de outra faixa não teria efeito:
  // a aba define o que o cartão mostra).
  if (pool.length > 1) {
    left.push(
      ui.row({ key: "offers", w: "full", align: "center", gap: 4, wrap: true }, [
        ui.text(S.card.offersLabel, { key: "olabel", size: 11, color: "text-weak" }),
        ...pool.map((o) =>
          ui.pill({ key: "of-" + o.key, text: offerLabel(S, o), pressed: o.key === m.key, onPress: () => actions.setOffer(fam.key, o.key) })
        ),
      ])
    );
  }
  // Preço + limites na linha principal só para quem paga; no gratuito os limites vão para
  // o quadro da direita e o preço zero fica no rodapé, discreto.
  if (!isFree) {
    left.push(ui.text(priceLine(m, S) + priceVia + " · " + limitText, { key: "price", size: 12, color: "text-base", noWrap: true, truncate: true }));
  }
  // As dimensões de desempenho (Geral, Escrita, Código, Agente, Docs) agora vivem no
  // subcard à direita; aqui fica só o motivo da recomendação.
  if (reason) left.push(ui.text(fill(S.card.why, { reason: reason }), { key: "why", size: 11, color: "text-weak", noWrap: true, truncate: true }));

  left.push(capabilitiesBlock(ui, S, m));
  const inhNode = inheritanceBadgeNode(ui, S, m.inheritance, "b-inherit");
  if (inhNode) left.push(inhNode);
  const inhJust = aliasJustificationText(S, m.inheritance);
  if (inhJust) {
    left.push(
      ui.row({ key: "inherit-none", w: "full", align: "center", gap: 4 }, [
        ui.icon("info", { size: 12, color: "status-warning" }),
        ui.text(inhJust, { size: 10, color: "text-weak", grow: 1, wrap: true }),
      ])
    );
  }
  for (let i = 0; i < m.warnings.length; i++) {
    left.push(
      ui.row({ key: "w-" + i, w: "full", align: "center", gap: 4 }, [
        ui.icon("warning", { size: 12, color: "status-warning" }),
        ui.text(m.warnings[i], { size: 11, color: "text-weak", grow: 1, wrap: true }),
      ])
    );
  }

  // ---- quadro da direita: três zonas — valor, desempenho e nota no rodapé ----
  // O quadro é esticado pela coluna esquerda (que é mais alta), então o conteúdo é
  // distribuído com justify "between": valor no topo, nota colada no pé. O espaço que
  // sobra vira respiração entre as zonas em vez de buraco embaixo do bloco.
  const cost = e ? e.cost : null;
  let costMain = "—";
  let costMainColor = "text-strong";
  let costSub = "";
  if (isFree) {
    // Grátis: o quadro vira a caixa de limites (o preço zero fica no rodapé do cartão).
    costMain = m.limit.context != null ? fill(S.card.boxCtx, { v: fmt.fmtTokens(m.limit.context) }) : S.card.contextNone;
    costSub = m.limit.output != null ? fill(S.card.boxOut, { v: fmt.fmtTokens(m.limit.output) }) : S.card.boxNoOut;
  } else if (cost) {
    if (cost.kind === "free") {
      costMain = S.card.cost.freeMain;
      costMainColor = "status-success";
      costSub = S.card.cost.freeSub;
    } else if (cost.kind === "plan") {
      costMain = S.card.cost.planMain;
      costMainColor = "accent";
      costSub = S.card.cost.planSub;
    } else if (cost.kind === "router") {
      costMain = S.card.cost.routerMain;
      costMainColor = "status-warning";
      costSub = S.card.cost.routerSub;
    } else if (cost.usd != null) {
      costMain = fmt.fmtUsd(cost.usd);
      costSub = fill(S.card.cost.paidSub, { brl: fmt.fmtBrl(cost.brl) }) + (cost.tier && cost.tier.from > 0 ? S.card.cost.paidTier : "");
    } else {
      costMain = S.card.cost.noneMain;
      costMainColor = "text-weaker";
    }
  }

  // Zona 1 (topo): rótulo do cenário (só pago) + valor principal + sub + encaixe.
  const boxTop = [];
  // No gratuito não cabe o rótulo do cenário de custo: o quadro é de limites, não de preço.
  if (!isFree) boxTop.push(ui.text(scenarioLabelOf(S, ctx.scenario), { key: "cl", size: 10, color: "text-weaker", noWrap: true, truncate: true }));
  boxTop.push(ui.text(costMain, { key: "cv", size: 15, weight: "semibold", color: costMainColor, noWrap: true, truncate: true }));
  boxTop.push(ui.text(costSub, { key: "cs", size: 10, color: "text-weaker", noWrap: true, truncate: true }));
  if (fit) boxTop.push(ui.badge({ key: "b-fit", text: fitBadgeText(S, fit), variant: fitVariant(fit.status) }));

  // Zona 2 (meio): dimensões de desempenho em destaque (Geral, Escrita, Código, Agente, Docs).
  const shownQuality = isLocal ? displayQuality : e ? e.quality : null;
  const boxMid = [dimsBlock(ui, S, m)];

  // Zona 3 (rodapé): nota, faixa de tok/s e evidência compacta (sem n=).
  const boxBot = [
    ui.divider({ key: "cd" }),
    ui.row({ key: "cr", w: "full", align: "center", gap: 4 }, [
      ui.text(S.card.note, { key: "crl", size: 10, color: "text-weaker", grow: 1, noWrap: true }),
      scoreBadgeNode(ui, S, shownQuality, "crb"),
    ]),
  ];
  if (perfText) boxBot.push(ui.text(perfText, { key: "cp", size: 10, color: "text-weak", noWrap: true, truncate: true }));
  if (evCompact) {
    boxBot.push(ui.text(evCompact.text, { key: "ev-compact", size: 9, color: evCompact.color, noWrap: true, truncate: true }));
  }
  if (onFrontier) {
    boxBot.push(ui.text(S.card.frontier, { key: "b-front", size: 9, color: "text-weaker", noWrap: true, truncate: true }));
  }

  const rightBox = ui.col(
    { key: "costbox", w: 212, pad: 9, gap: 4, fill: "surface-2", radius: 8, justify: "between" },
    [
      ui.col({ key: "top", w: "full", gap: 3 }, boxTop),
      ui.col({ key: "mid", w: "full", gap: 3 }, boxMid),
      ui.col({ key: "bot", w: "full", gap: 3 }, boxBot),
    ]
  );

  // Rodapé da coluna esquerda: preço (quando gratuito) logo acima dos botões.
  // Tudo dentro da coluna esquerda eliminate o rodapé separado do cartão e deixa o
  // bloco mais compacto, com o subcard de desempenho alinhado à direita.
  const leftFoot = [];
  if (!isLocal && isFree) {
    leftFoot.push(ui.text(priceLine(m, S) + priceVia, { key: "pfree", size: 10, color: "text-weaker", noWrap: true, truncate: true }));
  }
  if (!isLocal) {
    leftFoot.push(
      ui.row({ key: "actions", w: "full", align: "center", gap: 6, wrap: true }, [
        ui.button({ key: "use", text: S.card.use, icon: "check", variant: "primary", size: "small", onPress: () => actions.useModel(m.key) }),
        ui.button({ key: "detail", text: S.card.details, icon: "info", variant: "neutral", size: "small", onPress: () => actions.openDetail(m.key) }),
        ui.button({
          key: "cmp",
          text: cmp ? S.card.comparing : S.card.compare,
          icon: cmp ? "check" : "plus",
          variant: cmp ? "outline" : "ghost",
          size: "small",
          pressed: cmp,
          onPress: () => actions.toggleCompare(m.key),
        }),
        ui.button({
          key: "fav",
          text: fav ? S.card.favIn : S.card.fav,
          icon: fav ? "check" : "plus",
          variant: fav ? "outline" : "ghost",
          size: "small",
          pressed: fav,
          onPress: () => actions.toggleFav(m.key),
        }),
      ])
    );
  }
  const leftKids = leftFoot.length
    ? [ui.col({ key: "left-main", w: "full", gap: 4 }, left), ui.col({ key: "left-foot", w: "full", gap: 5 }, leftFoot)]
    : left;

  return ui.col(
    {
      key: fam.key,
      w: "full",
      pad: 11,
      gap: 6,
      fill: "surface-1",
      border: "border-weak",
      radius: 10,
      hover: "surface-hover",
    },
    [
      ui.row({ key: "cols", w: "full", gap: 10, align: "stretch" }, [
        ui.col({ key: "left", grow: 1, minW: 0, gap: 4, justify: leftFoot.length ? "between" : undefined }, leftKids),
        rightBox,
      ]),
    ]
  );
}

// ---------------------------------------------------------------------------
// Tela de detalhes
// ---------------------------------------------------------------------------

function sectionTitle(ui, text, extra) {
  return ui.row({ w: "full", align: "center", gap: 6 }, [
    ui.text(text, { size: 13, weight: "semibold", color: "text-strong", grow: 1 }),
    extra || null,
  ]);
}

function renderDetail(ui, env) {
  const S = env.strings;
  const data = env.getView();
  const prefs = env.prefs;
  const actions = env.actions;
  const m = data && data.byKey.get(env.state.detailKey);
  if (!m) {
    return ui.col({ w: "full", h: "full", pad: 16, gap: 8 }, [
      ui.text(S.detail.notFound, { size: 13 }),
      ui.button({ text: S.detail.back, icon: "arrow-left", size: "small", onPress: () => actions.back() }),
    ]);
  }
  const evaluation = rank.evaluate(data.models, { profileId: prefs.profile, input: prefs.tokensIn, output: prefs.tokensOut, fx: prefs.fx });
  const e = evaluation.byKey.get(m.key);
  const fav = prefs.fav.includes(m.key);
  const cmp = prefs.cmp.includes(m.key);
  const variant = env.state.detailVariant || "";
  const scenario = pricing.getScenario(prefs.scenario);

  const children = [];

  children.push(
    ui.row({ w: "full", align: "center", gap: 6, wrap: true }, [
      ui.button({ text: S.detail.back, icon: "arrow-left", size: "small", variant: "ghost", onPress: () => actions.back() }),
      ui.text(m.name, { size: 16, weight: "semibold", color: "text-strong", grow: 1, wrap: true }),
      ...m.badges.map((b, i) => ui.badge({ key: "b-" + i, text: b.text, variant: b.variant })),
    ])
  );
  children.push(
    ui.row({ w: "full", align: "center", gap: 6, wrap: true }, [
      ui.button({ text: S.card.use, icon: "check", variant: "primary", size: "small", onPress: () => actions.useModel(m.key, variant || null) }),
      ui.button({ text: S.card.copyId, icon: "copy", size: "small", variant: "neutral", onPress: () => actions.copyId(m.fullId) }),
      ui.button({
        text: cmp ? S.card.comparing : S.card.compare,
        icon: cmp ? "check" : "plus",
        size: "small",
        variant: cmp ? "outline" : "ghost",
        pressed: cmp,
        onPress: () => actions.toggleCompare(m.key),
      }),
      ui.button({
        text: fav ? S.card.favIn : S.card.fav,
        icon: fav ? "check" : "plus",
        size: "small",
        variant: fav ? "outline" : "ghost",
        pressed: fav,
        onPress: () => actions.toggleFav(m.key),
      }),
      ui.button({ text: S.detail.seeList, icon: "models", size: "small", variant: "ghost", onPress: () => actions.back() }),
    ])
  );
  children.push(
    ui.col({ w: "full", pad: 8, gap: 2, fill: "surface-1", radius: 8, border: "border-weak" }, [
      ui.text(m.fullId, { size: 12, mono: true, selectable: true, wrap: true }),
      ui.text(fill(S.detail.provider, { p: m.providerLabel, id: m.id }) + (m.released ? fill(S.detail.released, { date: fmt.fmtDate(m.released) }) : ""), {
        size: 11,
        color: "text-weak",
        wrap: true,
      }),
    ])
  );

  // Preço
  const priceBits = [];
  if (m.className === "free") priceBits.push(S.detail.free);
  if (m.className === "plan") priceBits.push(S.detail.plan);
  if (m.router) priceBits.push(S.detail.router);
  if (m.tiers.length) {
    m.tiers.forEach((t, i) => {
      const next = m.tiers[i + 1] ? m.tiers[i + 1].from : null;
      let range;
      if (t.from === 0) range = next ? fill(S.detail.tierUpTo, { to: fmt.fmtTokens(next) }) : S.detail.tierAny;
      else if (next) range = fill(S.detail.tierFromTo, { from: fmt.fmtTokens(t.from), to: fmt.fmtTokens(next) });
      else range = fill(S.detail.tierAbove, { from: fmt.fmtTokens(t.from) });
      priceBits.push(
        fill(S.detail.tierLine, { range: range, in: fmt.fmtPrice(t.input), out: fmt.fmtPrice(t.output) }) + (t.cacheRead != null ? fill(S.detail.cacheRead, { v: fmt.fmtPrice(t.cacheRead) }) : "")
      );
    });
  } else if (m.className === "paid" && !m.router) {
    priceBits.push(S.detail.priceNone);
  }
  const priceDate =
    m.priceSource === "models.dev" ? data.md.fetchedAt : m.priceSource === "OpenRouter" ? data.or.fetchedAt : data.catalog.fetchedAt;
  priceBits.push(fill(S.detail.priceSource, { src: m.priceSource ? srcName(S, m.priceSource) : S.detail.notInformed }) + (priceDate ? fill(S.detail.obtained, { date: fmt.fmtDate(priceDate) }) : ""));
  const cacheUsd = pricing.costWithFullCache(m, prefs.tokensIn, prefs.tokensOut);
  if (cacheUsd != null) priceBits.push(fill(S.scenario.cacheLine, { usd: fmt.fmtUsd(cacheUsd) }));

  children.push(ui.col({ w: "full", gap: 3, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [sectionTitle(ui, S.detail.priceTitle), ...priceBits.map((l, i) => ui.text(l, { key: "p-" + i, size: 12, wrap: true }))]));

  // Cenários
  const scenRows = [];
  pricing.SCENARIOS.forEach((s) => {
    const c = pricing.costWithBrl(m, s.input, s.output, prefs.fx);
    const sFit = limits.fitStatus(m, s.input, s.output);
    const prefix = scenarioLabelOf(S, s) + " (" + fmt.fmtTokens(s.input) + " / " + fmt.fmtTokens(s.output) + "): ";
    scenRows.push(
      ui.row({ key: s.id, w: "full", gap: 8, align: "center" }, [
        ui.text(scenarioLabelOf(S, s), { size: 12, w: 170 }),
        ui.text(fill(S.detail.tokens, { in: fmt.fmtTokens(s.input), out: fmt.fmtTokens(s.output) }), { size: 11, color: "text-weak", w: 130 }),
        ui.badge({ key: "fit-" + s.id, text: fitBadgeText(S, sFit), variant: fitVariant(sFit.status) }),
        ui.text(scenarioCostText(m, c, s, s.input, s.output, S).replace(prefix, ""), { size: 12, grow: 1, wrap: true }),
      ])
    );
  });
  if (e) {
    scenRows.push(
      ui.text(
        fill(S.detail.customLine, { toks: fmt.fmtTokens(prefs.tokensIn) + " / " + fmt.fmtTokens(prefs.tokensOut), cost: scenarioCostText(m, e.cost, scenario, prefs.tokensIn, prefs.tokensOut, S), fx: fmt.fmtNumber(prefs.fx, 2) }),
        { size: 11, color: "text-weak", wrap: true }
      )
    );
    if (e.fit) {
      scenRows.push(
        ui.text(
          fitPhrase(S, S.fit.line, {
            sc: scenarioLabelOf(S, scenario),
            toks: fmt.fmtTokens(prefs.tokensIn) + " / " + fmt.fmtTokens(prefs.tokensOut),
            status: fitLong(S, e.fit.status),
            why: fitWhy(S, e.fit),
          }),
          { size: 11, color: e.fit.status === "infeasible" ? "status-danger" : e.fit.status === "limited" ? "status-warning" : "text-weak", wrap: true }
        )
      );
    }
  }
  children.push(ui.col({ w: "full", gap: 4, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [sectionTitle(ui, S.detail.scenTitle), ...scenRows]));

  // Contexto e capacidades
  const capBits = [];
  capBits.push(m.capabilities.tools ? S.detail.toolsYes : S.detail.toolsNo);
  capBits.push(m.capabilities.vision ? S.detail.visionYes : S.detail.visionNo);
  capBits.push(m.capabilities.reasoning ? S.detail.reasoningYes : S.detail.reasoningNo);
  if (m.capabilities.structured) capBits.push(S.detail.structured);
  if (m.capabilities.input.length) capBits.push(fill(S.detail.inputs, { list: m.capabilities.input.join(", ") }));
  const limBits = [
    { text: fill(S.detail.contextLine, { v: fmt.fmtTokens(m.limit.context), n: fmt.fmtInt(m.limit.context), src: m.limit.contextSource ? S.detail.srcSep + srcName(S, m.limit.contextSource) : "" }) },
    { text: fill(S.detail.outLine, { v: fmt.fmtTokens(m.limit.output), n: fmt.fmtInt(m.limit.output), src: m.limit.outputSource ? S.detail.srcSep + srcName(S, m.limit.outputSource) : "" }) },
  ];
  if (e && e.fit) {
    limBits.push({
      text: fitPhrase(S, S.detail.fitLine, {
        sc: scenarioLabelOf(S, scenario),
        toks: fmt.fmtTokens(prefs.tokensIn) + " / " + fmt.fmtTokens(prefs.tokensOut),
        status: fitLong(S, e.fit.status),
        why: fitWhy(S, e.fit),
      }),
      color: e.fit.status === "infeasible" ? "status-danger" : e.fit.status === "limited" ? "status-warning" : "text-base",
    });
  }
  const varPills = [ui.pill({ key: "v-default", text: S.detail.variantDefault, pressed: variant === "", onPress: () => actions.setDetailVariant("") })];
  m.variants.forEach((v) => varPills.push(ui.pill({ key: "v-" + v, text: String(v), pressed: variant === v, onPress: () => actions.setDetailVariant(v) })));
  children.push(
    ui.col({ w: "full", gap: 4, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [
      sectionTitle(ui, S.detail.capsTitle),
      ...limBits.map((l, i) => {
        const opts = { key: "l-" + i, size: 12, wrap: true };
        if (l.color) opts.color = l.color;
        return ui.text(l.text, opts);
      }),
      ui.text(capBits.join(" · "), { size: 12, wrap: true }),
      ui.text(S.detail.variantHint, { size: 11, color: "text-weak" }),
      ui.row({ w: "full", gap: 5, wrap: true, align: "center" }, varPills),
    ])
  );

  // Benchmarks
  const benchCols = [];
  const I = S.inherit || PT.inherit;
  const inhChain = (m.bench && m.bench.inheritanceChain) || (m.inheritance ? [m.inheritance] : []);
  for (const inh of inhChain) {
    if (inh.kind !== "alias" && inh.kind !== "family") continue;
    const sources = (inh.sources && inh.sources.length ? inh.sources : ["LMArena/AA"]).join(" · ");
    const name = inh.sourceName || inh.sourceKey || "—";
    const via = (I.via && I.via[inh.via]) || inh.via || "";
    const tpl = inh.kind === "alias" ? I.detailAlias : I.detailFamily;
    benchCols.push(
      ui.row({ key: "inh-badge-" + inh.kind, w: "full", align: "center", gap: 6, wrap: true }, [
        ui.text(I.detailTitle, { size: 12, weight: "medium", grow: 1 }),
        inheritanceBadgeNode(ui, S, inh, "b-inh-detail"),
      ])
    );
    benchCols.push(ui.text(fill(tpl, { name: name, id: inh.sourceId || inh.sourceKey || "", sources: sources, via: via }), { size: 11, wrap: true, color: "text-base" }));
    benchCols.push(ui.text(fill(I.detailConfidence, { level: evidenceLevelLabel(S, inh.confidence) || inh.confidence }), { size: 11, color: "text-weak", wrap: true }));
  }
  const inhJust = aliasJustificationText(S, m.inheritance);
  if (inhJust) benchCols.push(ui.text(inhJust, { size: 11, color: "text-weak", wrap: true }));
  if (m.bench.lm) {
    benchCols.push(ui.text(fill(S.detail.lmTitle, { mode: data.lm.source === "embutido" ? S.detail.lmEmb : S.detail.lmCollected }), { size: 12, weight: "medium" }));
    LM_CATEGORIES.forEach((spec) => {
      const h = m.bench.lm.hits[spec.id];
      if (!h) return;
      const catLabel = lmCatLabel(S, spec.id, spec.label);
      benchCols.push(
        ui.text(
          fill(S.detail.lmRow, {
            cat: catLabel,
            v: h.metric === "score" ? fmt.fmtNumber(h.value, 3) : fmt.fmtInt(h.value),
            rank: h.rank != null ? fill(S.detail.rank, { r: h.rank }) : "",
            p: round0(h.percentile),
            kind: h.metric === "score" ? S.detail.sessions : S.detail.votes,
            n: fmt.fmtInt(h.n),
            conf: h.evidence ? evidenceLevelLabel(S, h.evidence.level) : S.evidence.none,
            name: h.name,
            date: fmt.fmtIsoDate(h.date),
          }),
          { size: 11, wrap: true, color: "text-base" }
        )
      );
    });
    benchCols.push(ui.text(fill(S.detail.via, { via: viaName(S, m.bench.lm.via) }), { size: 11, color: "text-weak", wrap: true }));
  } else {
    benchCols.push(ui.text(S.detail.lmNone, { size: 12, color: "text-weak" }));
  }
  if (m.bench.aa) {
    const a = m.bench.aa;
    benchCols.push(ui.text(fill(S.detail.aaTitle, { v: data.aa.indexVersion || "?", date: fmt.fmtDate(data.aa.fetchedAt) }), { size: 12, weight: "medium", wrap: true }));
    benchCols.push(
      ui.text(fill(S.detail.aaVariant, { name: a.name, among: a.variantCount > 1 ? fill(S.detail.aaAmong, { n: a.variantCount }) : "", maker: a.creator || "—" }), { size: 11, wrap: true })
    );
    if (a.intelligence != null) benchCols.push(ui.text(fill(S.detail.aaIntel, { v: a.intelligence, p: round0(m.bench.percentiles.aaIntelligence) }), { size: 11, wrap: true }));
    else benchCols.push(ui.text(S.detail.aaIntelNone, { size: 11, wrap: true, color: "text-weak" }));
    benchCols.push(
      ui.text(
        fill(S.detail.aaIndexes, {
          v:
            a.coding == null && a.agentic == null
              ? S.detail.aaIndexesNone
              : fill(S.detail.aaIndexesVals, { c: a.coding == null ? "—" : a.coding, a: a.agentic == null ? "—" : a.agentic }),
        }),
        { size: 11, wrap: true }
      )
    );
    if (a.speed != null) benchCols.push(ui.text(fill(S.detail.aaSpeed, { v: fmt.fmtSpeed(a.speed) }), { size: 11, wrap: true }));
    if (a.ttft != null) benchCols.push(ui.text(fill(S.detail.aaTtft, { v: fmt.fmtTtft(a.ttft) }), { size: 11, wrap: true }));
    if (a.inputPrice != null || a.outputPrice != null)
      benchCols.push(ui.text(fill(S.detail.aaPrice, { in: fmt.fmtPrice(a.inputPrice), out: fmt.fmtPrice(a.outputPrice) }), { size: 11, wrap: true }));
    benchCols.push(ui.text(fill(S.detail.via, { via: viaName(S, a.via) }), { size: 11, color: "text-weak", wrap: true }));
  } else {
    benchCols.push(ui.text(S.detail.aaNone, { size: 12, color: "text-weak" }));
  }
  const benchEv = m.bench.evidence || {};
  benchCols.push(
    ui.text(fill(S.evidence.summary, { lm: evidenceSourceText(S, benchEv.lm), aa: benchEv.aa ? S.evidence.noSample : S.evidence.noBench }), {
      size: 11,
      wrap: true,
      color: "text-base",
      key: "ev-sum",
    })
  );
  benchCols.push(ui.text(S.evidence.heuristic, { size: 11, color: "text-weaker", wrap: true, key: "ev-heu" }));
  benchCols.push(ui.text(S.evidence.metrics, { size: 11, color: "text-weaker", wrap: true, key: "ev-met" }));
  const dimLine = scoreParts(m, S);
  benchCols.push(ui.text(dimLine.length ? fill(S.detail.dimsLine, { parts: dimLine.join(" · ") }) : S.detail.dimsNone, { size: 11, color: "text-weak", wrap: true }));
  children.push(ui.col({ w: "full", gap: 4, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [sectionTitle(ui, S.detail.benchTitle), ...benchCols]));

  // Avisos
  if (m.warnings.length) {
    children.push(
      ui.col({ w: "full", gap: 3, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [
        sectionTitle(ui, S.detail.warnTitle),
        ...m.warnings.map((w, i) =>
          ui.row({ key: "w-" + i, w: "full", align: "center", gap: 4 }, [ui.icon("warning", { size: 12, color: "status-warning" }), ui.text(w, { size: 12, color: "text-weak", grow: 1, wrap: true })])
        ),
      ])
    );
  }

  return ui.col({ w: "full", h: "full", scrollY: true, pad: 14, gap: 10, fill: "bg-base" }, children);
}

// ---------------------------------------------------------------------------
// Comparação (2 a 3 modelos)
// ---------------------------------------------------------------------------

/** Célula de nota para a comparação: número + barra fina colorida. */
function scoreBarCell(ui, S, v) {
  if (v == null) return ui.text("—", { size: 12 });
  return ui.col({ gap: 2, grow: 1 }, [
    ui.text(round0(v) + "/100", { size: 12, mono: true, tabular: true }),
    ui.progressBar({ value: v, max: 100, height: 4, tone: scoreTone(v), w: "full" }),
  ]);
}

function compareRow(ui, label, cells) {
  return ui.row({ w: "full", gap: 8, align: "start" }, [
    ui.text(label, { size: 11, color: "text-weak", w: 136, wrap: true }),
    ...cells.map((c, i) =>
      c !== null && typeof c === "object" ? c : ui.text(c == null ? "—" : String(c), { key: "c-" + i, size: 12, grow: 1, wrap: true, selectable: true })
    ),
  ]);
}

function renderCompare(ui, env) {
  const S = env.strings;
  const data = env.getView();
  const prefs = env.prefs;
  const actions = env.actions;
  const keys = prefs.cmp.filter((k) => data && data.byKey.has(k));
  if (keys.length < 2) {
    return ui.col({ w: "full", h: "full", pad: 18, gap: 10 }, [
      ui.button({ text: S.detail.back, icon: "arrow-left", size: "small", variant: "ghost", onPress: () => actions.back() }),
      ui.text(S.compare.needTitle, { size: 15, weight: "semibold" }),
      ui.text(S.compare.needBody, { size: 12, color: "text-weak", wrap: true }),
    ]);
  }
  const models = keys.map((k) => data.byKey.get(k));
  const evaluation = rank.evaluate(data.models, { profileId: prefs.profile, input: prefs.tokensIn, output: prefs.tokensOut, fx: prefs.fx });
  const scenario = pricing.getScenario(prefs.scenario);
  const R = S.compare.rows;

  const headCells = models.map((m) =>
    ui.col({ key: "h-" + m.key, grow: 1, gap: 4, minW: 0 }, [
      ui.text(m.name, { size: 13, weight: "semibold", color: "text-strong", wrap: true }),
      ui.row({ gap: 4, wrap: true }, m.badges.map((b, i) => ui.badge({ key: "b-" + i, text: b.text, variant: b.variant }))),
      ui.row({ gap: 4, wrap: true }, [
        ui.button({ text: S.compare.use, icon: "check", size: "small", variant: "primary", onPress: () => actions.useModel(m.key) }),
        ui.button({ text: S.compare.details, size: "small", variant: "ghost", onPress: () => actions.openDetail(m.key) }),
        ui.iconButton({ icon: "close", size: "small", variant: "ghost", help: S.compare.remove, onPress: () => actions.removeCompare(m.key) }),
      ]),
    ])
  );

  const rows = [];
  rows.push(ui.row({ w: "full", gap: 8, align: "start" }, [ui.text(R.model, { size: 11, color: "text-weak", w: 136 }), ...headCells]));

  const priceCell = (m) => {
    if (m.className === "free") return R.free;
    if (m.className === "plan") return R.plan;
    if (m.router) return R.router;
    if (!m.basePrice) return R.priceNone;
    return fmt.fmtPrice(m.basePrice.input) + " / " + fmt.fmtPrice(m.basePrice.output) + (m.basePrice.multiTier ? fill(R.firstTier, { n: m.tiers.length }) : "");
  };
  const costCell = (m) => {
    const e = evaluation.byKey.get(m.key);
    if (!e) return "—";
    const c = e.cost;
    if (c.kind === "free") return R.costFree;
    if (c.kind === "plan") return R.costPlan;
    if (c.kind === "router") return R.costRouter;
    if (c.usd == null) return R.costNone;
    return fmt.fmtUsd(c.usd) + " ≈ " + fmt.fmtBrl(c.brl);
  };

  rows.push(compareRow(ui, R.id, models.map((m) => m.fullId)));
  rows.push(compareRow(ui, R.provider, models.map((m) => m.providerLabel)));
  rows.push(compareRow(ui, R.price, models.map(priceCell)));
  rows.push(compareRow(ui, fill(R.cost, { sc: scenarioLabelOf(S, scenario) }), models.map(costCell)));
  rows.push(compareRow(ui, R.ctx, models.map((m) => (m.limit.context != null ? fmt.fmtTokens(m.limit.context) : "—"))));
  rows.push(compareRow(ui, R.out, models.map((m) => (m.limit.output != null ? fmt.fmtTokens(m.limit.output) : "—"))));
  rows.push(
    compareRow(
      ui,
      R.fit,
      models.map((m) => {
        const e = evaluation.byKey.get(m.key);
        if (!e || !e.fit) return "—";
        return ui.badge({ key: "fit-" + m.key, text: fitBadgeText(S, e.fit), variant: fitVariant(e.fit.status) });
      })
    )
  );
  rows.push(
    compareRow(
      ui,
      R.evidence,
      models.map((m) => {
        const ev = m.bench && m.bench.evidence;
        if (!ev || !ev.overall) return R.sem;
        return evidenceLevelLabel(S, ev.overall) + (ev.lm && ev.lm.n != null ? " · n=" + fmt.fmtInt(ev.lm.n) : "");
      })
    )
  );
  rows.push(compareRow(ui, R.general, models.map((m) => scoreBarCell(ui, S, m.dims ? m.dims.general : null))));
  rows.push(compareRow(ui, R.writing, models.map((m) => scoreBarCell(ui, S, m.dims ? m.dims.writing : null))));
  rows.push(compareRow(ui, R.coding, models.map((m) => scoreBarCell(ui, S, m.dims ? m.dims.coding : null))));
  rows.push(compareRow(ui, R.agentic, models.map((m) => scoreBarCell(ui, S, m.dims ? m.dims.agentic : null))));
  rows.push(compareRow(ui, R.documents, models.map((m) => scoreBarCell(ui, S, m.dims ? m.dims.documents : null))));
  rows.push(compareRow(ui, R.speed, models.map((m) => (m.bench.speed != null ? fill(R.speedCell, { v: fmt.fmtSpeed(m.bench.speed), t: fmt.fmtTtft(m.bench.ttft) }) : R.speedNone))));
  rows.push(compareRow(ui, fill(R.profile, { p: profileLabelOf(S, evaluation.profile.id) }), models.map((m) => scoreBarCell(ui, S, (evaluation.byKey.get(m.key) || {}).quality || null))));
  rows.push(
    compareRow(
      ui,
      R.bench,
      models.map((m) =>
        joinBullets([
          m.bench.lm ? fill(R.benchLm, { names: Object.keys(m.bench.lm.hits).map((k) => m.bench.lm.hits[k].name).filter((v, i, a) => a.indexOf(v) === i).join(" / ") }) : "",
          m.bench.aa ? fill(R.benchAa, { name: m.bench.aa.name }) : "",
        ]) || R.sem
      )
    )
  );
  rows.push(
    compareRow(
      ui,
      R.caps,
      models.map((m) =>
        joinBullets([
          m.capabilities.tools ? R.capsTools : R.capsNoTools,
          m.capabilities.vision ? R.capsVision : R.capsNoVision,
          m.capabilities.reasoning ? R.capsReason : "",
          m.variants.length ? fill(R.capsVars, { n: m.variants.length }) : "",
        ]) || "—"
      )
    )
  );
  rows.push(compareRow(ui, R.warns, models.map((m) => m.warnings.join(" ") || R.noneWarn)));

  return ui.col({ w: "full", h: "full", scrollY: true, pad: 14, gap: 10, fill: "bg-base" }, [
    ui.row({ w: "full", align: "center", gap: 6, wrap: true }, [
      ui.button({ text: S.detail.back, icon: "arrow-left", size: "small", variant: "ghost", onPress: () => actions.back() }),
      ui.text(S.compare.title, { size: 15, weight: "semibold", color: "text-strong", grow: 1 }),
      ui.button({ text: S.compare.clear, icon: "trash", size: "small", variant: "ghost", onPress: () => actions.clearCompare() }),
    ]),
    ui.text(
      fill(S.compare.note, { sc: scenarioLabelOf(S, scenario), toks: fmt.fmtTokens(prefs.tokensIn) + " / " + fmt.fmtTokens(prefs.tokensOut), fx: fmt.fmtNumber(prefs.fx, 2) }),
      { size: 11, color: "text-weak", wrap: true }
    ),
    ui.col({ w: "full", gap: 8, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, rows),
  ]);
}

// ---------------------------------------------------------------------------
// Atualização de dados: a última atualização em detalhe (fontes + relatório)
// ---------------------------------------------------------------------------

function renderUpdate(ui, env) {
  const S = env.strings;
  const U = S.upd;
  const H = S.help;
  const data = env.getView();
  const state = env.state;
  const children = [];

  children.push(
    ui.row({ w: "full", align: "center", gap: 6 }, [
      ui.button({ text: U.back, icon: "arrow-left", size: "small", variant: "ghost", onPress: () => env.actions.back() }),
      ui.text(U.title, { size: 16, weight: "semibold", color: "text-strong" }),
    ])
  );
  children.push(ui.text(U.intro, { size: 12, color: "text-weak", wrap: true }));

  if (!state.refreshing) {
    children.push(ui.text(fill(S.status.updated, { date: fmt.fmtDateTime(data.savedAt), age: ageOf(data.savedAt, env.now(), S) }), { size: 12, color: "text-base" }));
  }

  // Estado de cada fonte: quando os dados dela foram gravados.
  children.push(ui.text(U.sourcesTitle, { size: 13, weight: "semibold", color: "text-strong" }));
  children.push(ui.row({ w: "full", gap: 4, wrap: true, align: "center" }, sourceChips(ui, S, data)));

  const fv = data.freeVerify;
  children.push(ui.text(fv && fv.checkedAt ? fill(U.freeVerify, { date: fmt.fmtDateTime(fv.checkedAt) }) : U.freeVerifyNone, { size: 11, color: "text-weak" }));

  // Relatório da última execução: o que cada fonte retornou na última atualização.
  children.push(ui.text(U.reportTitle, { size: 13, weight: "semibold", color: "text-strong" }));
  const rep = [];
  if (state.report && state.report.length) {
    state.report.forEach((r, i) => {
      const statusText =
        r.status === "ok"
          ? H.rep.ok
          : r.status === "falhou"
            ? H.rep.failed
            : r.status === "sem-chave"
              ? H.rep.nokey
              : r.status === "reserva"
                ? H.rep.fallback
                : r.status === "offline"
                  ? H.rep.offline
                  : H.rep.skip;
      rep.push(
        ui.row({ key: "rep-" + i, w: "full", gap: 6, align: "start" }, [
          ui.text(statusText, { size: 10, weight: "semibold", w: 70, color: r.status === "ok" ? "status-success" : r.status === "falhou" ? "status-danger" : "text-weak" }),
          ui.text(r.label + ": " + r.detail, { size: 11, color: "text-weak", grow: 1, wrap: true }),
        ])
      );
    });
  } else if (data.meta && Object.keys(data.meta).length) {
    Object.keys(data.meta).forEach((k, i) => {
      const m = data.meta[k];
      rep.push(
        ui.text(fill(H.sections.relatorio.metaLine, { k: k, a: fmt.fmtDateTime(m.lastAttempt), s: fmt.fmtDateTime(m.lastSuccess), err: m.error ? " · " + m.error : "" }), {
          key: "meta-" + i,
          size: 11,
          color: "text-weak",
          wrap: true,
        })
      );
    });
  } else {
    rep.push(ui.text(U.noReport, { key: "rep-none", size: 11, color: "text-weak", wrap: true }));
  }
  children.push(ui.col({ w: "full", gap: 4 }, rep));

  return ui.col({ w: "full", h: "full", scrollY: true, pad: 14, gap: 8, fill: "bg-base" }, children);
}

// ---------------------------------------------------------------------------
// Ajuda
// ---------------------------------------------------------------------------

/**
 * Bloco da Ajuda: cartão próprio com cabeçalho clicável (seta para baixo +
 * "Abrir"/"Recolher") e corpo exibido abaixo quando aberto.
 */
function helpSection(ui, env, id, title, children) {
  const S = env.strings;
  const open = !!env.state.ui["help:" + id];
  return ui.col({ key: "help-" + id, w: "full", gap: 4, pad: 10, fill: "surface-1", radius: 8, border: "border-weak" }, [
    ui.row(
      {
        key: "help-head-" + id,
        role: "button",
        label: title,
        help: S.help.toggleHint,
        w: "full",
        gap: 8,
        align: "center",
        hover: "surface-hover",
        radius: 5,
        onPress: () => env.actions.toggleUi("help:" + id),
      },
      [
        ui.icon("chevron-down", { size: 14, color: open ? "accent" : "icon-weak", shrink: false }),
        ui.text(title, { size: 13, weight: "semibold", color: "text-strong", grow: 1 }),
        ui.text(open ? S.help.collapse : S.help.expand, { size: 10, color: "text-weaker" }),
      ]
    ),
    open ? ui.col({ key: "help-body-" + id, w: "full", gap: 5, pt: 2 }, children.filter(Boolean)) : null,
  ]);
}

function para(ui, key, text) {
  return ui.text(text, { key: key, size: 12, color: "text-base", wrap: true });
}

function renderHelp(ui, env) {
  const S = env.strings;
  const H = S.help;
  const data = env.getView();
  const state = env.state;
  const children = [];

  children.push(
    ui.row({ w: "full", align: "center", gap: 6 }, [
      ui.button({ text: H.back, icon: "arrow-left", size: "small", variant: "ghost", onPress: () => env.actions.back() }),
      ui.text(H.title, { size: 16, weight: "semibold", color: "text-strong", grow: 1 }),
    ])
  );
  children.push(para(ui, "h-intro", H.intro));

  // 1) O que o painel mostra
  const esc = H.sections.escopo;
  children.push(
    helpSection(
      ui,
      env,
      "escopo",
      esc.title,
      // Todos os parágrafos do bloco são renderizados (o primeiro recebe as contagens).
      esc.lines.map((l, i) =>
        i === 0
          ? para(ui, "e1", fill(l, { n: data ? data.models.length : 0, or: data ? data.models.filter((m) => m.providerId === "openrouter").length : 0, oc: data ? data.models.filter((m) => m.providerId === "opencode").length : 0 }))
          : para(ui, "e" + (i + 1), l)
      )
    )
  );

  // 2) Guia rápido de uso
  const uso = H.sections.uso;
  children.push(helpSection(ui, env, "uso", uso.title, uso.lines.map((l, i) => para(ui, "u" + (i + 1), l))));

  // 3) Fontes e datas
  const src = [];
  if (data) {
    const origin = data.catalog.source === "server" ? H.src.originServer : data.catalog.source === "models.list" ? H.src.originList : H.src.originSeed;
    src.push(fill(H.src.catalog, { n: data.models.length, origin: origin, date: fmt.fmtDateTime(data.catalog.fetchedAt) }));
    src.push(fill(H.src.or, { date: data.or.fetchedAt ? fmt.fmtDateTime(data.or.fetchedAt) : H.src.noData }));
    src.push(fill(H.src.md, { date: data.md.fetchedAt ? fmt.fmtDateTime(data.md.fetchedAt) : H.src.noData }));
    src.push(fill(H.src.aa, { v: data.aa.indexVersion || "?", date: data.aa.fetchedAt ? fmt.fmtDateTime(data.aa.fetchedAt) : H.src.noData, n: data.aa.count || 0 }));
    src.push(
      fill(H.src.lm, {
        date: data.lm.date ? fmt.fmtIsoDate(data.lm.date) : H.src.noData,
        origin: data.lm.source === "embutido" ? H.src.lmEmb : H.src.lmCollected,
        cats: LM_CATEGORIES.map((c) => lmCatLabel(S, c.id, c.label) + " " + (data.lm.categories[c.id] ? data.lm.categories[c.id].count : 0)).join(", "),
      })
    );
    src.push(fill(H.src.fv, { date: data.freeVerify && data.freeVerify.checkedAt ? fmt.fmtDateTime(data.freeVerify.checkedAt) : H.src.noData }));
    src.push(fill(H.src.ollama, { date: data.local && data.local.fetchedAt ? fmt.fmtDateTime(data.local.fetchedAt) : H.src.noData }));
    if (H.src.health) src.push(fill(H.src.health, { date: data.health && data.health.fetchedAt ? fmt.fmtDateTime(data.health.fetchedAt) : H.src.noData }));
    src.push(fill(H.src.cache, { date: fmt.fmtDateTime(data.savedAt), age: ageOf(data.savedAt, env.now(), S) }));
  }
  children.push(helpSection(ui, env, "fontes", H.sections.fontes.title, src.map((l, i) => para(ui, "f" + i, l))));

  // 4) Automático x manual
  const man = H.sections.manual;
  children.push(helpSection(ui, env, "manual", man.title, man.lines.map((l, i) => para(ui, "m" + (i + 1), l))));

  // 5) Fórmula
  const formula = H.sections.formula;
  children.push(helpSection(ui, env, "formula", formula.title, formula.lines.map((l, i) => para(ui, "q" + i, l))));

  // 6) Classificação
  const cls = H.sections.classificacao;
  children.push(helpSection(ui, env, "classificacao", cls.title, cls.lines.map((l, i) => para(ui, "c" + (i + 1), l))));

  // 7) Free tier e verificação automática
  const ft = H.sections.freetier;
  children.push(helpSection(ui, env, "freetier", ft.title, ft.lines.map((l, i) => para(ui, "ft" + (i + 1), l))));

  // 8) Chaves
  const hk = state.hasKey || {};
  const keyLine = (name, ok) => fill(H.keyLine, { name: name, status: ok === true ? H.keyConfigured : ok === false ? H.keyMissing : H.keyChecking });
  const keysSec = H.sections.chaves;
  const keyChildren = [
    para(ui, "k0", keysSec.intro[0]),
    para(ui, "k1", keysSec.intro[1]),
    para(ui, "k2", keyLine(H.keys.aa, hk.aa)),
    para(ui, "k3", keyLine(H.keys.hf, hk.hf)),
    para(ui, "k4", keyLine(H.keys.or, hk.or)),
    para(ui, "k5", keyLine(H.keys.gs, hk.gs)),
    para(ui, "k6", keyLine(H.keys.nv, hk.nv)),
    para(ui, "k7", keysSec.outro[0]),
  ];
  children.push(helpSection(ui, env, "chaves", keysSec.title, keyChildren));

  // 9) Relatório
  const rep = [];
  if (state.report && state.report.length) {
    state.report.forEach((r, i) => {
      const statusText =
        r.status === "ok"
          ? H.rep.ok
          : r.status === "falhou"
            ? H.rep.failed
            : r.status === "sem-chave"
              ? H.rep.nokey
              : r.status === "reserva"
                ? H.rep.fallback
                : r.status === "offline"
                  ? H.rep.offline
                  : H.rep.skip;
      rep.push(
        ui.row({ key: "rep-" + i, w: "full", gap: 6, align: "start" }, [
          ui.text(statusText, { size: 10, weight: "semibold", w: 70, color: r.status === "ok" ? "status-success" : r.status === "falhou" ? "status-danger" : "text-weak" }),
          ui.text(r.label + ": " + r.detail, { size: 11, color: "text-weak", grow: 1, wrap: true }),
        ])
      );
    });
  } else if (data && data.meta && Object.keys(data.meta).length) {
    Object.keys(data.meta).forEach((k, i) => {
      const m = data.meta[k];
      rep.push(para(ui, "meta-" + i, fill(H.sections.relatorio.metaLine, { k: k, a: fmt.fmtDateTime(m.lastAttempt), s: fmt.fmtDateTime(m.lastSuccess), err: m.error ? " · " + m.error : "" })));
    });
  } else rep.push(para(ui, "rep-0", H.sections.relatorio.none));
  children.push(helpSection(ui, env, "relatorio", H.sections.relatorio.title, rep));

  // 10) Perguntas frequentes / solução de problemas
  const faq = H.sections.faq;
  children.push(helpSection(ui, env, "faq", faq.title, faq.lines.map((l, i) => para(ui, "faq" + (i + 1), l))));

  // 11) Limitações
  const lim = H.sections.limitacoes;
  children.push(helpSection(ui, env, "limitacoes", lim.title, lim.lines.map((l, i) => para(ui, "l" + i, l))));

  return ui.col({ w: "full", h: "full", scrollY: true, pad: 14, gap: 8, fill: "bg-base" }, children);
}

module.exports = {
  renderPanel,
  filterBase,
  byTab,
  isNewModel,
  scoreParts,
  sourceSuffix,
  scenarioCostText,
  priceLine,
  scoreTone,
  pickerId,
  pickerTitle,
  pickerTrigger,
  renderPicker,
  DEFAULT_HELP_OPEN,
  parseProviderFilter,
  serializeProviderFilter,
  providerTagState,
  cycleProviderFilter,
  toggleProviderTag,
  removeProviderTag,
  providerLabelOf,
  providerTagNodes,
  sourceChips,
  renderUpdate,
  filterLocalFamilies,
  renderLocalBody,
  PICKER_KINDS,
};
