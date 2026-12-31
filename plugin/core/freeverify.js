"use strict";

// Verificação automática das regras de free tier (Google AI Studio e NVIDIA NIM)
// contra duas listas públicas de modelos gratuitos, ambas MIT:
//   • nejib1/Free-LLM — data/providers.json (atualizado diariamente);
//   • mvalentsev/awesome-free-ai-coding — registry.yaml.
//
// Fluxo (roda DENTRO da atualização normal, em paralelo, e guarda cache de 24 h):
//   1. baixa as duas fontes em paralelo, com timeout curto;
//   2. compara as listas com a regra VIGENTE (freeConfig.js + ajustes locais já salvos);
//   3. só os modelos do CATÁLOGO UTILIZÁVEL (selecionáveis no OpenCode da pessoa)
//      que ENTRARAM, ficaram DIVERGENTES ou SAÍRAM viram candidatos — os iguais
//      nunca são testados de novo e um id citado só por lista externa, fora do
//      catálogo, é ignorado. "Saiu" SÓ VALE se a fonte listava o modelo na
//      conferência ANTERIOR (as listas são curadas, subconjuntos do free tier:
//      mera ausência não é evidência de saída), e um candidato já confirmado
//      uma vez por sonda não volta a ser sondado nem gera pendência enquanto a
//      situação não mudar (mapa "resolved" no cache);
//      inconclusivo repetido 3 conferências seguidas (reason "net"/"http"/"auth",
//      ex.: 504 ou travamento da NIM) vira PRESUNÇÃO rotulada em "resolved", sem
//      ajuste local, para não virar aviso eterno (contador em "attempts" no cache);
//   4. confirmação pela chave do usuário (GOOGLE_AI_STUDIO_API_KEY / NVIDIA_API_KEY):
//      Google = uma chamada mínima de 1 token por candidato (200/503 = gratuito,
//      404/410 = fora do ar, 429 = inconclusivo); NVIDIA = duas etapas, só para os
//      candidatos: 1 consulta à lista (/v1/models) descarta os que já saíram da
//      API e, para os que continuam listados, UMA chamada real de 1 token PROVA a
//      gratuidade — a lista mantém ids antigos sem endpoint gratuito, então
//      presença nela, sozinha, não prova nada. Candidato que não aceita chat
//      (embedding/imagem) tenta uma chamada de embedding; sem prova, é PRESUMIDO
//      gratuito: a regra fica, mas a presunção nunca vira ajuste nem afirma prova;
//   5. mudança confirmada vira AJUSTE LOCAL gravado no cache (freeVerify.overrides)
//      e passa a valer na classificação; o freeConfig.js instalado NUNCA é reescrito;
//      inconclusivo ou sem chave mantém a regra atual e deixa a divergência PENDENTE
//      (ponto piscando no botão "Atualizar dados" + aviso no cabeçalho).
//
// Nada pesado: 2 requisições de fonte em paralelo, sondas só do delta, concorrência
// limitada, timeout curto e nenhuma tentativa repetida.

const { DAY_MS } = require("./util.js");
const { buildFreeMatcher } = require("./classify.js");
const { SECRET_NAMES, isDue: sourcesIsDue, statusText, safeMessage } = require("./sources.js");
const { PT, fill } = require("./i18n.js");

// Fontes externas (formato e licença verificados antes de codificar: MIT/JSON e MIT/YAML).
const SOURCE_DEFS = [
  { id: "freellm", label: "Free-LLM", url: "https://raw.githubusercontent.com/nejib1/Free-LLM/main/data/providers.json" },
  { id: "afac", label: "awesome-free-ai-coding", url: "https://raw.githubusercontent.com/mvalentsev/awesome-free-ai-coding/main/registry.yaml" },
];

// Slug da fonte -> id do provedor no catálogo do OpenCode.
const SLUG_TO_PROVIDER = { "google-ai-studio": "google", "nvidia-nim": "nvidia" };
const PROVIDER_IDS = ["google", "nvidia"];

const SOURCE_TIMEOUT = 15; // segundos por fonte
const PROBE_TIMEOUT = 12; // segundos por sonda
const PROBE_CONCURRENCY = 2; // sondas simultâneas no máximo
const MAX_INCONCLUSIVE = 3; // tentativas inconclusivas antes de presumir gratuito (sem ajuste)

const REASON_TEXT = {
  "no-key": "sem chave",
  "rate-limit": "limite de requisições (429)",
  auth: "chave recusada",
  net: "sem resposta do provedor",
  http: "erro HTTP do provedor",
  unknown: "resultado inconclusivo",
};

// --------------------------------------------------------------------------- parsers

function uniq(list) {
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const k = String(x);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

/** Free-LLM: { providers: [ { slug, models: [ { id, ... } ] } ] } — só os slugs que interessam. */
function parseFreeLLM(data) {
  const out = { google: [], nvidia: [] };
  if (!data || typeof data !== "object") return out;
  const providers = Array.isArray(data.providers) ? data.providers : [];
  for (const p of providers) {
    const prov = SLUG_TO_PROVIDER[String((p && p.slug) || "").toLowerCase()];
    if (!prov) continue;
    const models = p && Array.isArray(p.models) ? p.models : [];
    for (const m of models) {
      const id = m && typeof m === "object" ? m.id : m;
      if (id) out[prov].push(String(id));
    }
  }
  return out;
}

/**
 * awesome-free-ai-coding: lista YAML de entradas (`- id: <slug>` na raiz) com
 * `api.model_ids:` como lista em bloco (âncoras YAML `&nome` são removidas do valor).
 * Só é lido o essencial — nenhum YAML completo é interpretado.
 */
function parseRegistry(text) {
  const out = { google: [], nvidia: [] };
  const lines = String(text == null ? "" : text).split(/\r?\n/);
  let slug = null; // entrada atual (null = fora de uma entrada conhecida)
  let listIndent = -1; // indentação da lista model_ids em coleta, -1 = fora
  for (const raw of lines) {
    if (!raw.trim || !raw.trim() || /^\s*#/.test(raw)) continue;
    const indent = raw.length - raw.replace(/^\s*/, "").length;
    const t = raw.trim();
    // Nova entrada da lista raiz (indentação 0 ou 2, com ou sem wrapper "entries:").
    const entry = indent <= 2 ? t.match(/^-\s+id:\s*("([^"]+)"|'([^']+)'|(\S+))/) : null;
    if (entry) {
      slug = SLUG_TO_PROVIDER[String(entry[2] || entry[3] || entry[4] || "").toLowerCase()] || null;
      listIndent = -1;
      continue;
    }
    if (!slug) continue;
    if (listIndent >= 0) {
      const item = indent === listIndent ? t.match(/^-\s+(.+)$/) : null;
      if (item) {
        // Valor pode trazer âncora YAML no início: "- &ancora modelo-id".
        out[slug].push(String(item[1]).replace(/^&\S+\s+/, "").replace(/^["']|["']$/g, ""));
        continue;
      }
      listIndent = -1; // qualquer outra linha encerra a lista model_ids
    }
    if (/^model_ids:\s*$/.test(t)) {
      listIndent = indent;
      continue;
    }
    const inline = t.match(/^model_ids:\s*\[(.*)\]\s*$/); // forma fluída: model_ids: [a, b]
    if (inline && inline[1].trim()) {
      for (const part of inline[1].split(",")) {
        const v = part.trim().replace(/^["']|["']$/g, "");
        if (v) out[slug].push(v);
      }
    }
  }
  return out;
}

// --------------------------------------------------------------------------- config efetiva

function sameId(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

function hasId(list, id) {
  for (const x of list) if (sameId(x, id)) return true;
  return false;
}

function addId(list, id) {
  if (!hasId(list, id)) list.push(id);
}

function removeId(list, id) {
  for (let i = list.length - 1; i >= 0; i--) if (sameId(list[i], id)) list.splice(i, 1);
}

function blankOverrides() {
  const ov = {};
  for (const p of PROVIDER_IDS) ov[p] = { addFree: [], removeFree: [], addUnavailable: [] };
  return ov;
}

function cloneOverrides(ov) {
  const out = {};
  const src = ov && typeof ov === "object" ? ov : {};
  for (const p of PROVIDER_IDS) {
    const r = src[p] || {};
    out[p] = {
      addFree: Array.isArray(r.addFree) ? r.addFree.slice() : [],
      removeFree: Array.isArray(r.removeFree) ? r.removeFree.slice() : [],
      addUnavailable: Array.isArray(r.addUnavailable) ? r.addUnavailable.slice() : [],
    };
  }
  return out;
}

/**
 * Junta o freeConfig.js instalado com os ajustes locais salvos no cache.
 * Nunca modifica nem o freeConfig nem os ajustes de origem (tudo é copiado).
 * Formo da saída: mesma forma do freeConfig, com os extras:
 *   all + excludeIds (tira da regra geral) · freeIds ± ajustes · unavailableIds + ajustes.
 */
function effectiveFreeConfig(base, overrides) {
  const out = { providers: {} };
  const bp = (base && base.providers) || {};
  const ov = overrides || {};
  for (const key of Object.keys(bp)) {
    const rule = bp[key] || {};
    const o = ov[key] || {};
    const addFree = Array.isArray(o.addFree) ? o.addFree : [];
    const removeFree = Array.isArray(o.removeFree) ? o.removeFree : [];
    const addUnavailable = Array.isArray(o.addUnavailable) ? o.addUnavailable : [];
    const next = {};
    if (rule.all) {
      next.all = true;
      if (removeFree.length) next.excludeIds = removeFree.slice();
    } else {
      const free = Array.isArray(rule.freeIds) ? rule.freeIds.slice() : [];
      for (const id of addFree) addId(free, id);
      for (const id of removeFree) removeId(free, id);
      next.freeIds = free;
    }
    const un = Array.isArray(rule.unavailableIds) ? rule.unavailableIds.slice() : [];
    for (const id of addFree) removeId(un, id); // confirmado no ar deixa de ser "indisponível"
    for (const id of addUnavailable) addId(un, id);
    if (un.length) next.unavailableIds = un;
    out.providers[key] = next;
  }
  return out;
}

// --------------------------------------------------------------------------- diff

/** Monta os conjuntos de ids por provedor e por fonte; null = fonte sem dado utilizável. */
function sourceSetsFrom(results) {
  const out = {};
  for (const prov of PROVIDER_IDS) {
    out[prov] = {};
    for (const def of SOURCE_DEFS) {
      const r = results[def.id];
      out[prov][def.id] = r && r.ok && r.byProvider[prov] && r.byProvider[prov].length ? new Set(r.byProvider[prov]) : null;
    }
  }
  return out;
}

/**
 * Ids do catálogo UTILIZÁVEL (selecionáveis no OpenCode da pessoa) por provedor;
 * null quando não há catálogo para cruzar. Ids citados apenas por listas externas
 * e modelos desabilitados não viram candidato.
 */
function catalogIdsFrom(cache) {
  const models = cache && cache.catalog && Array.isArray(cache.catalog.models) ? cache.catalog.models : null;
  if (!models) return null;
  const out = {};
  for (const p of PROVIDER_IDS) out[p] = new Set();
  for (const m of models) {
    if (!m || m.enabled === false) continue;
    const prov = String(m.providerID || "").toLowerCase();
    if (!out[prov]) continue;
    const id = String(m.id || m.modelID || m.name || "");
    if (id) out[prov].add(id);
  }
  return out;
}

/** Chave do mapa de candidatos já confirmados por sonda. */
function resolvedKey(provider, id) {
  return provider + "|" + id;
}

/** Motivo legível de uma pendência/intervalo, para o relatório (idioma do painel). */
function reasonText(reason, map) {
  const dict = map && typeof map === "object" ? map : REASON_TEXT;
  return dict[reason] || dict.unknown || REASON_TEXT.unknown;
}

/**
 * Ids que as fontes listavam na conferência ANTERIOR (por provedor).
 * As listas externas são curadas (subconjuntos do free tier), então um modelo
 * só pode contar como "saiu" se a fonte o listava antes e parou de listar.
 */
function prevListedFrom(prev) {
  const out = { google: new Set(), nvidia: new Set() };
  if (!prev || !prev.sources) return out;
  for (const def of SOURCE_DEFS) {
    const s = prev.sources[def.id];
    const ids = s && s.ids ? s.ids : null;
    if (!ids) continue;
    for (const prov of PROVIDER_IDS) {
      const list = ids[prov];
      if (Array.isArray(list)) for (const id of list) out[prov].add(id);
    }
  }
  return out;
}

/**
 * Candidatos = modelos do catálogo cujo status nas fontes diverge da regra vigente,
 * ou em que as fontes discordam entre si.
 * status por modelo: "free" (todas as fontes utilizáveis listam), "not" (nenhuma
 * lista) ou "amb" (discordam). Fonte caída/sem dado não conta — só fontes
 * utilizáveis participam, para não inventar "saiu" quando a fonte está fora.
 *
 * Contra alarme falso (e pendência eterna):
 *   • "left" ("saiu") só vale se a fonte listava o modelo na conferência
 *     ANTERIOR — ausência de lista curada não é evidência de saída;
 *   • candidato já confirmado antes por sonda (mesma situação: tipo + regra
 *     vigente) não entra de novo: não gera sonda nem pendência;
 *   • candidato presumido após MAX_INCONCLUSIVE tentativas seguidas também
 *     sai do delta enquanto a situação (kind + regra) não mudar.
 */
function diffCandidates(opts) {
  const sets = opts.sets;
  const config = opts.config;
  const catalogIds = opts.catalogIds;
  const prevListed = opts.prevListed || { google: new Set(), nvidia: new Set() };
  const resolved = opts.resolved || {};
  const isFree = buildFreeMatcher(config);
  const out = [];
  for (const prov of PROVIDER_IDS) {
    const usable = SOURCE_DEFS.filter((d) => sets[prov] && sets[prov][d.id]).map((d) => d.id);
    if (!usable.length) continue; // sem fonte utilizável: não há comparação para este provedor
    const cats = catalogIds[prov];
    if (!cats || !cats.size) continue;
    for (const id of cats) {
      let listed = 0;
      for (const s of usable) if (sets[prov][s].has(id)) listed++;
      const ruleFree = isFree(prov, id);
      let status;
      if (usable.length === 1) status = listed ? "free" : "not";
      else status = listed === usable.length ? "free" : listed === 0 ? "not" : "amb";
      let kind = null;
      if (status === "amb") kind = "ambiguous";
      else if (status === "free" && !ruleFree) kind = "entered";
      else if (status === "not" && ruleFree && prevListed[prov].has(id)) kind = "left";
      if (!kind) continue; // fontes e regra concordam: não é candidato, não é sonda
      const r = resolved[resolvedKey(prov, id)];
      // Confirmado ou presumido (api "inconclusive" = ainda dentro das 3 tentativas)
      // não reentra enquanto a situação não mudar.
      if (r && r.kind === kind && r.ruleFree === ruleFree && r.api !== "inconclusive") continue;
      out.push({ provider: prov, id: id, kind: kind, ruleFree: ruleFree });
    }
  }
  return out;
}

// --------------------------------------------------------------------------- sondas

/** 200 = confirmado gratuito; 503 = provável (sobrecarga do provedor, acessível); 404/410 = fora. */
function interpretStatus(status) {
  if (status === 200 || status === 503) return "free";
  if (status === 404 || status === 410) return "unavailable";
  return "unknown";
}

function unknownReason(status) {
  if (status === 429) return "rate-limit";
  if (status === 401 || status === 403) return "auth";
  return "http";
}

/** Sonda do Google: UMA chamada mínima (1 token) por candidato; a chave vai no cabeçalho, nunca na URL. */
function googleProbeRequest(id, key) {
  return {
    url: "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(id) + ":generateContent",
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: "oi" }] }], generationConfig: { maxOutputTokens: 1 } }),
    timeout: PROBE_TIMEOUT,
  };
}

/**
 * Sonda da NVIDIA, etapa 1: UMA consulta à lista de modelos (/v1/models) por
 * conferência serve todos os candidatos de uma vez. Serve só para descartar quem
 * JÁ SAIU da API (ausente = fora do ar, decisivo) — presença na lista NÃO prova
 * gratuidade: a própria fonte comunitária alerta que ids antigos continuam
 * listados sem endpoint gratuito. Quem continua listado vai para a etapa 2.
 */
async function nvidiaModelList(http, key) {
  let resp = null;
  try {
    resp = await http.FetchAsync({
      url: "https://integrate.api.nvidia.com/v1/models",
      method: "GET",
      headers: { authorization: "Bearer " + key },
      timeout: PROBE_TIMEOUT,
    });
  } catch (e) {
    return { ids: null, status: 0 };
  }
  const status = resp && resp.status ? resp.status : 0;
  if (status !== 200) return { ids: null, status: status };
  let ids = null;
  try {
    let data = resp.json;
    if (data == null && resp.text) data = JSON.parse(resp.text);
    if (data && Array.isArray(data.data)) {
      ids = new Set();
      for (const m of data.data) {
        const id = m && m.id ? String(m.id) : "";
        if (id) ids.add(id);
      }
    }
  } catch (e) {
    ids = null;
  }
  return { ids: ids, status: ids ? 200 : 0 };
}

/** Sonda da NVIDIA, etapa 2: a chamada real de 1 token — é ela que PROVA a gratuidade. */
function nvidiaChatRequest(id, key) {
  return {
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    method: "POST",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ model: id, messages: [{ role: "user", content: "oi" }], max_tokens: 1 }),
    timeout: PROBE_TIMEOUT,
  };
}

/**
 * Leitura da resposta da chamada real na NIM:
 *   200/503 = gratuito comprovado (sua chave trial serviu / modelo acessível);
 *   404/410 = fora do ar — o caso do id antigo que continua na lista /v1/models;
 *   403     = bloqueado para a sua chave (a lista na etapa 1 provou que a chave é
 *             válida, então o bloqueio é do modelo) = não é gratuito para você;
 *   429/401 = inconclusivo (rate limit / chave), tenta de novo na próxima.
 * O 400 não entra aqui: mostra que o modelo existe e responde, mas NÃO que o trial
 * o cobre — é tratado no probeOne (tenta embedding; sem prova, vira presunção).
 */
function nvidiaChatOutcome(status) {
  if (status === 200 || status === 503) return { api: "free" };
  if (status === 404 || status === 410 || status === 403) return { api: "unavailable" };
  return { api: "unknown", reason: status === 429 ? "rate-limit" : status === 401 ? "auth" : "http" };
}

/** Prova real para candidato que não é de chat: um embedding de 1 texto (NIM: /v1/embeddings). */
function nvidiaEmbeddingsRequest(id, key) {
  return {
    url: "https://integrate.api.nvidia.com/v1/embeddings",
    method: "POST",
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ model: id, input: "oi", input_type: "query" }),
    timeout: PROBE_TIMEOUT,
  };
}

/** Uma confirmação por candidato, sem tentativa repetida: qualquer erro vira "inconclusivo". */
async function probeOne(http, provider, id, key, nvList) {
  if (!key) return { api: "unknown", reason: "no-key" };
  if (provider === "nvidia") {
    // Etapa 1: lista — descarta quem já saiu da API (decisivo, sem gastar chamada).
    if (!nvList || !nvList.ids) {
      const st = nvList ? nvList.status : 0;
      return { api: "unknown", reason: st ? unknownReason(st) : "net" };
    }
    if (!nvList.ids.has(id)) return { api: "unavailable", status: 404 };
    // Etapa 2: continua listado — a prova de gratuidade é uma chamada real.
    let resp = null;
    try {
      resp = await http.FetchAsync(nvidiaChatRequest(id, key));
    } catch (e) {
      return { api: "unknown", reason: "net" };
    }
    let status = resp && resp.status ? resp.status : 0;
    if (!status) return { api: "unknown", reason: "net" };
    if (status === 400) {
      // Existe e responde, mas não aceita chat (embedding/imagem/…). Tenta UMA
      // prova real pelo endpoint de embeddings; sem ela, PRESUME gratuito (o trial
      // da NIM cobre o modelo) — presunção marcada como tal, nunca como prova.
      let emb = null;
      try {
        emb = await http.FetchAsync(nvidiaEmbeddingsRequest(id, key));
      } catch (e) {
        emb = null;
      }
      if (emb && emb.status === 200) return { api: "free", status: 200, via: "embeddings" };
      return { api: "assumed-free", soft: true, status: 400 };
    }
    return Object.assign({ status: status }, nvidiaChatOutcome(status));
  }
  let resp = null;
  try {
    resp = await http.FetchAsync(googleProbeRequest(id, key));
  } catch (e) {
    return { api: "unknown", reason: "net" };
  }
  const status = resp && resp.status ? resp.status : 0;
  if (!status) return { api: "unknown", reason: "net" };
  const api = interpretStatus(status);
  return { api: api, reason: api === "unknown" ? unknownReason(status) : null, status: status };
}

/** Fila com concorrência limitada (sem repetição e sem espera entre chamadas). */
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  const lanes = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) lanes.push(lane());
  await Promise.all(lanes);
  return results;
}

// --------------------------------------------------------------------------- decisão

/**
 * O que fazer com um candidato depois da sonda:
 *   add-free    -> a fonte diz de graça e a API confirmou: vira ajuste local;
 *   remove-free -> a regra diz de graça e a API confirmou que saiu: vira ajuste local;
 *   keep        -> a API confirmou a regra atual (a fonte é que está errada/incompleta);
 *   pending     -> inconclusivo: mantém tudo e fica no alerta.
 */
function decide(cand, probe) {
  if (probe.api === "assumed-free") {
    // Presunção (não é de chat e o embedding também não serviu): mantém a regra
    // atual e NUNCA cria ajuste com base em presunção — só uso real confirma.
    return { action: "keep", soft: true, warning: { code: "assumed-free", provider: cand.provider, id: cand.id } };
  }
  if (probe.api === "free") {
    if (!cand.ruleFree) return { action: "add-free" };
    if (cand.kind === "left") return { action: "keep", warning: { code: "source-missing", provider: cand.provider, id: cand.id } };
    if (cand.kind === "ambiguous") return { action: "keep", warning: { code: "sources-disagree", provider: cand.provider, id: cand.id } };
    return { action: "keep" };
  }
  if (probe.api === "unavailable") {
    if (cand.ruleFree) return { action: "remove-free" };
    return { action: "keep", warning: { code: "source-wrong", provider: cand.provider, id: cand.id } };
  }
  return { action: "pending", reason: probe.reason || "unknown" };
}

/** Aplica as decisões confirmadas aos ajustes locais (cópia nova, nunca o freeConfig). */
function applyDecisions(overrides, decisions) {
  const ov = cloneOverrides(overrides);
  for (const item of decisions) {
    const prov = item.cand.provider;
    const id = item.cand.id;
    const slot = ov[prov] || (ov[prov] = { addFree: [], removeFree: [], addUnavailable: [] });
    if (item.d.action === "add-free") {
      addId(slot.addFree, id);
      removeId(slot.removeFree, id);
      removeId(slot.addUnavailable, id);
    } else if (item.d.action === "remove-free") {
      addId(slot.removeFree, id);
      removeId(slot.addFree, id);
      addId(slot.addUnavailable, id);
    }
  }
  return ov;
}

// --------------------------------------------------------------------------- fontes

async function fetchSources(http, nowMs) {
  const results = {};
  await Promise.all(
    SOURCE_DEFS.map(async (def) => {
      const r = { id: def.id, label: def.label, fetchedAt: null, ok: false, error: null, byProvider: { google: [], nvidia: [] } };
      try {
        const resp = await http.FetchAsync({ url: def.url, headers: { accept: def.id === "freellm" ? "application/json" : "text/plain" }, timeout: SOURCE_TIMEOUT });
        if (!resp || !resp.ok) throw new Error(statusText(resp));
        let data = resp.json;
        if (def.id === "freellm" && data == null && resp.text) data = JSON.parse(resp.text);
        const parsed = def.id === "freellm" ? parseFreeLLM(data) : parseRegistry(resp.text);
        r.byProvider = { google: uniq(parsed.google), nvidia: uniq(parsed.nvidia) };
        r.ok = true;
        r.fetchedAt = nowMs;
      } catch (e) {
        r.error = safeMessage(e);
      }
      results[def.id] = r;
    })
  );
  return results;
}

// --------------------------------------------------------------------------- estado

function blankState() {
  return {
    schema: 1,
    meta: { lastAttempt: null, lastSuccess: null, status: null, error: null },
    sources: {},
    overrides: blankOverrides(),
    pending: [],
    warnings: [],
    resolved: {},
    attempts: {},
    noKey: false,
    counts: { checked: 0, changed: 0, probed: 0 },
    checkedAt: null,
  };
}

function normalizeState(fv) {
  if (!fv || fv.schema !== 1) return null;
  const blank = blankState();
  return {
    schema: 1,
    meta: fv.meta && typeof fv.meta === "object" ? fv.meta : blank.meta,
    sources: fv.sources && typeof fv.sources === "object" ? fv.sources : blank.sources,
    overrides: fv.overrides && typeof fv.overrides === "object" ? fv.overrides : blank.overrides,
    pending: Array.isArray(fv.pending) ? fv.pending : [],
    warnings: Array.isArray(fv.warnings) ? fv.warnings : [],
    resolved: fv.resolved && typeof fv.resolved === "object" && !Array.isArray(fv.resolved) ? fv.resolved : {},
    attempts: fv.attempts && typeof fv.attempts === "object" && !Array.isArray(fv.attempts) ? fv.attempts : {},
    noKey: !!fv.noKey,
    counts: fv.counts && typeof fv.counts === "object" ? fv.counts : blank.counts,
    checkedAt: fv.checkedAt || null,
  };
}

/** A conferência de free tier está vencida? (24 h, ou nunca rodou; falha recente espera 30 min no automático) */
function isDue(fv, nowMs, force, auto) {
  const state = normalizeState(fv);
  return sourcesIsDue(state ? state.meta : null, nowMs, !!force, !!auto);
}

/** Visão pronta para a interface (stale = mais de 24 h desde a última conferência). */
function viewState(fv, nowMs) {
  const state = normalizeState(fv);
  const lastSuccess = state && state.meta ? state.meta.lastSuccess : null;
  return {
    checkedAt: lastSuccess || null,
    stale: !lastSuccess || nowMs - lastSuccess > DAY_MS,
    pending: state ? state.pending : [],
    warnings: state ? state.warnings : [],
    noKey: state ? state.noKey : false,
    meta: state ? state.meta : null,
  };
}

// --------------------------------------------------------------------------- execução

/**
 * Roda (ou reaproveita) uma conferência. Nunca lança: devolve estado + relatório.
 * @param {object} opts
 * @param {object|null} opts.cache cache atual (lê catalog e freeVerify)
 * @param {boolean} opts.force botão "Atualizar dados"
 * @param {boolean} opts.auto atualização automática da abertura
 * @param {object} opts.http serviço Http do plugin
 * @param {Function} opts.now
 * @param {Function} opts.getSecret
 * @param {object} opts.freeConfig regras instaladas (manual/freeConfig.js)
 * @param {object} [opts.strings] strings.refresh (PT por padrão)
 */
async function run(opts) {
  const now = opts.now || Date.now;
  const S = opts.strings || PT.refresh;
  const LBL = (S.labels && S.labels.freeverify) || "Free tier (Google AI Studio e NVIDIA)";
  const prev = normalizeState(opts.cache && opts.cache.freeVerify);
  const force = !!opts.force;
  const auto = !!opts.auto;

  // Fora do prazo: não baixa nada, não sonda nada, mantém o estado anterior.
  if (!isDue(prev, now(), force, auto)) return { state: prev, report: [], skipped: true };

  const results = await fetchSources(opts.http, now());
  const okCount = SOURCE_DEFS.filter((d) => results[d.id].ok).length;
  const prevMeta = (prev && prev.meta) || {};

  // As duas fontes caíram: guarda o estado anterior (overrides, pendências e datas) e avisa.
  if (okCount === 0) {
    const err = SOURCE_DEFS.map((d) => results[d.id].error).filter(Boolean).join(" · ").slice(0, 160) || "sem resposta";
    const state = blankState();
    state.meta = { lastAttempt: now(), lastSuccess: prevMeta.lastSuccess || null, status: "error", error: err };
    if (prev) {
      state.sources = prev.sources;
      state.overrides = prev.overrides;
      state.pending = prev.pending;
      state.warnings = prev.warnings;
      state.resolved = prev.resolved;
      state.attempts = prev.attempts;
      state.noKey = prev.noKey;
      state.counts = prev.counts;
      state.checkedAt = prev.checkedAt;
    }
    return { state: state, report: [{ id: "freeverify", label: LBL, status: "falhou", detail: (S.fv && S.fv.failed ? S.fv.failed + " — " : "") + err }] };
  }

  const sets = sourceSetsFrom(results);
  const overridesPrev = (prev && prev.overrides) || blankOverrides();
  const config = effectiveFreeConfig(opts.freeConfig, overridesPrev);
  const catalogIds = catalogIdsFrom(opts.cache);
  const prevListed = prevListedFrom(prev);
  const resolved = prev ? Object.assign({}, prev.resolved) : {};
  const attempts = prev ? Object.assign({}, prev.attempts) : {};
  const warnings = [];
  for (const def of SOURCE_DEFS) {
    if (!results[def.id].ok) warnings.push({ code: "source-down", src: def.id });
  }

  let candidates = [];
  if (catalogIds) {
    candidates = diffCandidates({ sets: sets, config: config, catalogIds: catalogIds, prevListed: prevListed, resolved: resolved });
    for (const prov of PROVIDER_IDS) {
      const usable = SOURCE_DEFS.filter((d) => sets[prov][d.id]).length;
      if (!usable && catalogIds[prov].size) warnings.push({ code: "source-empty", provider: prov });
    }
  } else {
    warnings.push({ code: "no-catalog" });
  }

  // Chaves: só são lidas se existe candidato para confirmar.
  const keyFor = { google: null, nvidia: null };
  if (candidates.length) {
    await Promise.all(
      PROVIDER_IDS.map(async (p) => {
        try {
          keyFor[p] = await opts.getSecret(SECRET_NAMES[p]);
        } catch (e) {
          keyFor[p] = null;
        }
      })
    );
  }

  const withKey = candidates.filter((c) => keyFor[c.provider]);
  const noKeyCands = candidates.filter((c) => !keyFor[c.provider]);
  // NVIDIA: uma consulta à lista descarta os que já saíram; quem continua listado
  // prova a gratuidade na chamada real de 1 token (dentro do pool, abaixo).
  let nvList = null;
  if (withKey.some((c) => c.provider === "nvidia")) nvList = await nvidiaModelList(opts.http, keyFor.nvidia);
  const probeResults = await runPool(withKey, PROBE_CONCURRENCY, (c) => probeOne(opts.http, c.provider, c.id, keyFor[c.provider], c.provider === "nvidia" ? nvList : null));

  const RTEXT = (S.fv && S.fv.reason) || null;
  const pending = [];
  const decisions = [];
  let assumedSoft = 0;
  let assumedInconclusive = 0;
  let lastInconclusiveReason = null;
  let unresolvedReason = null; // motivo legível para o relatório da pendência
  const seenNoKey = new Set();
  for (const cand of noKeyCands) {
    pending.push({ provider: cand.provider, id: cand.id, kind: cand.kind, reason: "no-key", why: reasonText("no-key", RTEXT) });
    if (!seenNoKey.has(cand.provider)) {
      seenNoKey.add(cand.provider);
      warnings.push({ code: "no-key", provider: cand.provider });
    }
  }
  for (let i = 0; i < withKey.length; i++) {
    const cand = withKey[i];
    const d = decide(cand, probeResults[i]);
    const rk = resolvedKey(cand.provider, cand.id);
    const why = reasonText(d.reason, RTEXT);
    if (d.action === "pending") {
      const prevAttempt = attempts[rk];
      const same = prevAttempt && prevAttempt.kind === cand.kind && prevAttempt.ruleFree === cand.ruleFree;
      const count = (same ? prevAttempt.count : 0) + 1;
      attempts[rk] = { kind: cand.kind, ruleFree: cand.ruleFree, count: count, reason: d.reason, at: now() };
      if (count >= MAX_INCONCLUSIVE) {
        // 3 conferências sem resposta conclusiva: presume gratuito SEM criar ajuste
        // local e SEM excluir o modelo (pode ser relevante para quem usa tradução).
        // A situação fica registrada em "resolved" como presunção rotulada; se o
        // caderno de fontes ou a regra mudar, o modelo volta a ser sondado.
        resolved[rk] = { kind: cand.kind, ruleFree: cand.ruleFree, api: "assumed-inconclusive", reason: d.reason, at: now() };
        delete attempts[rk];
        warnings.push({ code: "assumed-free", provider: cand.provider, id: cand.id, reason: d.reason });
        assumedInconclusive++;
        lastInconclusiveReason = why;
      } else {
        pending.push({ provider: cand.provider, id: cand.id, kind: cand.kind, reason: d.reason, why: why, tries: count });
        resolved[rk] = { kind: cand.kind, ruleFree: cand.ruleFree, api: "inconclusive", reason: d.reason, at: now() };
        if (!unresolvedReason) unresolvedReason = why;
      }
    } else {
      delete attempts[rk]; // conferência conclusiva zera a contagem de tentativas
      if (d.warning) warnings.push(Object.assign({ kind: cand.kind }, d.warning));
      if (d.action === "keep") {
        // Sonda confirmou que a regra atual está certa: guarda para não repetir a
        // sonda (nem virar pendência) enquanto a situação não mudar.
        resolved[rk] = { kind: cand.kind, ruleFree: cand.ruleFree, api: probeResults[i].api, at: now() };
        if (d.soft) assumedSoft++;
      } else {
        decisions.push({ cand: cand, d: d });
        delete resolved[rk]; // virou ajuste local: a situação agora é outra
      }
    }
  }

  const overrides = decisions.length ? applyDecisions(overridesPrev, decisions) : overridesPrev;
  const missingKeys = uniq(noKeyCands.map((c) => SECRET_NAMES[c.provider]));

  const state = blankState();
  state.meta = {
    lastAttempt: now(),
    lastSuccess: now(),
    status: okCount === SOURCE_DEFS.length ? "ok" : "partial",
    error: null,
  };
  state.sources = {};
  for (const def of SOURCE_DEFS) {
    const r = results[def.id];
    state.sources[def.id] = {
      fetchedAt: r.fetchedAt,
      ok: r.ok,
      google: r.byProvider.google.length,
      nvidia: r.byProvider.nvidia.length,
      // Lista de ids da última captura: é ela que permite dizer "saiu" na próxima.
      ids: r.ok ? { google: r.byProvider.google.slice(), nvidia: r.byProvider.nvidia.slice() } : null,
      error: r.error,
    };
  }
  // Limite de segurança do mapa de confirmados (por natureza é pequeno).
  const rkeys = Object.keys(resolved);
  for (let i = 0; i < rkeys.length - 500; i++) delete resolved[rkeys[i]];
  state.overrides = overrides;
  state.pending = pending;
  state.warnings = warnings;
  state.resolved = resolved;
  state.attempts = attempts;
  state.noKey = noKeyCands.length > 0;
  state.counts = { checked: candidates.length, changed: decisions.length, probed: withKey.length };
  state.checkedAt = now();

  // Relatório da atualização: o que mudou, o que ficou pendente, ou "em dia".
  const fv = S.fv || {};
  const parts = [];
  if (decisions.length) parts.push(fill(fv.changed || "", { n: decisions.length }));
  if (pending.length) {
    parts.push(fill(fv.pending || "", { n: pending.length }) + (unresolvedReason ? " (" + unresolvedReason + ")" : ""));
  }
  if (assumedSoft) parts.push(fill(fv.assumed || "", { n: assumedSoft }));
  if (assumedInconclusive) {
    parts.push(fill(fv.assumedInconclusive || fv.assumed || "", { n: assumedInconclusive, tries: MAX_INCONCLUSIVE, why: lastInconclusiveReason || "" }));
  }
  let detail = parts.join(" · ");
  if (!detail) detail = !catalogIds ? fv.noCatalog || "" : candidates.length ? fill(fv.ok || "", { n: candidates.length }) : fv.okPlain || "";
  let status = "ok";
  if (!catalogIds) status = "ok";
  if (missingKeys.length) {
    status = "sem-chave";
    detail = fill(fv.noKey || "", { list: missingKeys.join(" / "), n: noKeyCands.length });
  }
  return { state: state, report: [{ id: "freeverify", label: LBL, status: status, detail: detail }] };
}

module.exports = {
  SOURCE_DEFS,
  PROVIDER_IDS,
  parseFreeLLM,
  parseRegistry,
  effectiveFreeConfig,
  blankOverrides,
  diffCandidates,
  interpretStatus,
  googleProbeRequest,
  nvidiaChatRequest,
  nvidiaEmbeddingsRequest,
  nvidiaChatOutcome,
  nvidiaModelList,
  probeOne,
  decide,
  applyDecisions,
  catalogIdsFrom,
  sourceSetsFrom,
  isDue,
  viewState,
  normalizeState,
  reasonText,
  run,
};
