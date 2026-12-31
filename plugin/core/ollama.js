"use strict";

// Fonte local opcional: Ollama em http://localhost:11434.
// Regras:
//   - Sem resposta = "sem Ollama": a fonte devolve null e o painel segue normalmente,
//     SEM erro na tela (o usuário pode simplesmente não ter Ollama instalado).
//   - Modelos locais NÃO entram na lista principal: a lista principal continua sendo
//     só o catálogo conectado do OpenCode (modelos que o compositor consegue usar).
//     Os modelos locais aparecem na aba "Locais".
//   - O /api/show complementa o /api/tags com contexto e capacidades quando existe;
//     se falhar para um modelo, só esse modelo fica sem os detalhes.

const { numOrNull } = require("./util.js");

const OLLAMA_BASE = "http://localhost:11434";
// Reconsulta o Ollama no máximo a cada 15 min ao abrir o painel: é local e barato,
// mas não pode piscar o indicador de atualização a cada renderização.
const OLLAMA_RECHECK_MS = 15 * 60 * 1000;

/** Sufixo de janela de contexto no nome local: "bonsai-2.5:27b-32k" -> tag "32k".
 *  É o ÚNICO critério que une variantes (mesmo modelo, contextos diferentes);
 *  tamanhos (27b vs 14b) e quantizações continuam itens separados. */
const CTX_SUFFIX_RE = /[-_](\d+(?:\.\d+)?[km])$/i;

/** Limita o tempo de uma promessa (a original continua em segundo plano e é ignorada). */
function withTimeout(promise, ms, label) {
  let timer = null;
  const guard = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("tempo esgotado (" + Math.round(ms / 1000) + " s) em " + label)), ms);
  });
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

/** Separa o nome local em base e sufixo de contexto ("...:27b-32k" -> { base, tag }). */
function localBaseName(name) {
  const raw = String(name == null ? "" : name);
  const m = raw.match(CTX_SUFFIX_RE);
  const base = m ? raw.slice(0, raw.length - m[0].length) : raw;
  // ":latest" é o apelido implícito do Ollama ("bonsai-2.5" === "bonsai-2.5:latest"):
  // sai da base para as duas tags caírem na mesma família.
  return { base: base.replace(/:latest$/i, ""), tag: m ? m[1].toLowerCase() : "" };
}

/**
 * Modelo de embedding (não é modelo de conversa)? A resposta do /api/show manda
 * (capabilities "embedding" sem "completion"); nome e família são o plano B para
 * versões antigas do Ollama, que não publicam capabilities — e também quebram o
 * empate quando as caps são ambíguas (o Ollama novo publica "tools" junto do
 * "embedding" em qwen3-embedding: as duas aparecem e o nome decide).
 */
function isEmbeddingModel(entry) {
  const caps = ((entry && entry.caps) || []).map((c) => String(c).toLowerCase());
  const hasEmbed = caps.includes("embedding");
  const hasChat = caps.includes("completion") || caps.includes("chat") || caps.includes("tools");
  if (hasEmbed && !hasChat) return true;
  const name = String((entry && entry.name) || "").toLowerCase();
  const fam = String((entry && entry.family) || "").toLowerCase();
  const byName = name.includes("embed") || fam === "bert" || fam.endsWith("-bert") || fam.endsWith("-embed");
  // Caps ambíguas (embedding JUNTO com chat-caps): nome/família decidem.
  if (hasEmbed && byName) return true;
  // Chat-caps sozinhos nunca viram embedding — mesmo com "embed" no nome
  // (ex.: variante ":chat" de um modelo de embedding).
  if (hasChat) return false;
  return byName;
}

/**
 * Extrai contexto e capacidades da resposta do /api/show, tolerante a versões:
 *   - parameters pode ser objeto ({ num_ctx: 32768 }) ou array de strings ("num_ctx 32768");
 *   - model_info traz "general.context_length" (contexto de fábrica do modelo);
 *   - capabilities ("completion", "tools", "embedding") é o formato recente.
 * O num_ctx (parâmetro de execução) vence o context_length de fábrica.
 */
function parseShow(show) {
  const out = { ctx: null, caps: [], tools: false, embedding: false };
  if (!show || typeof show !== "object") return out;
  if (Array.isArray(show.capabilities)) {
    out.caps = show.capabilities.map((c) => String(c).toLowerCase());
    out.tools = out.caps.includes("tools");
    out.embedding = out.caps.includes("embedding");
  }
  let numCtx = null;
  const params = show.parameters;
  if (params && typeof params === "object" && !Array.isArray(params)) {
    const v = params.num_ctx != null ? params.num_ctx : params.NUM_CTX;
    numCtx = numOrNull(Array.isArray(v) ? v[0] : v);
  } else if (Array.isArray(params)) {
    for (const line of params) {
      const m = String(line || "").match(/num_ctx\s+(\d+)/i);
      if (m) {
        numCtx = numOrNull(m[1]);
        break;
      }
    }
  }
  let infoCtx = null;
  const info = show.model_info && typeof show.model_info === "object" ? show.model_info : null;
  if (info) {
    infoCtx = numOrNull(info["general.context_length"]);
    if (infoCtx == null) {
      for (const k of Object.keys(info)) {
        if (/\.context_length$/.test(k)) {
          const v = numOrNull(info[k]);
          if (v != null) {
            infoCtx = v;
            break;
          }
        }
      }
    }
  }
  out.ctx = numCtx != null ? numCtx : infoCtx;
  return out;
}

/** Modelo local compacto a partir da entrada do /api/tags (+ /api/show opcional). */
function trimOllamaModel(m, show) {
  const entry = m || {};
  const name = String(entry.name || entry.model || "");
  const parsed = localBaseName(name);
  const details = entry.details && typeof entry.details === "object" ? entry.details : {};
  const shown = parseShow(show || null);
  return {
    name: name,
    base: parsed.base,
    ctxTag: parsed.tag,
    ctx: shown.ctx,
    caps: shown.caps,
    tools: !!shown.tools,
    embedding: isEmbeddingModel({ name: name, caps: shown.caps, family: details.family }),
    family: details.family ? String(details.family) : null,
    params: details.parameter_size ? String(details.parameter_size) : null,
    quant: details.quantization_level ? String(details.quantization_level) : null,
    sizeBytes: numOrNull(entry.size),
    modifiedAt: entry.modified_at ? Date.parse(entry.modified_at) || null : null,
  };
}

/**
 * Agrupa variantes do mesmo modelo local em UMA família: só o sufixo de contexto
 * une ("-32k", "-128k"...). A família guarda as variantes ordenadas para exibição:
 * a base (sem sufixo) primeiro, depois as demais pelo maior contexto.
 */
function groupLocalModels(models) {
  const byBase = new Map();
  const out = [];
  for (const raw of models || []) {
    if (!raw || !raw.name) continue;
    const key = raw.base || localBaseName(raw.name).base;
    let fam = byBase.get(key);
    if (!fam) {
      fam = { key: key, base: key, embedding: false, variants: [] };
      byBase.set(key, fam);
      out.push(fam);
    }
    if (!fam.variants.some((v) => v.name === raw.name)) fam.variants.push(raw);
    // Recalcula na leitura: cache gravado por uma versão anterior (embedding:false
    // quando o Ollama publicava "tools" junto do "embedding") é corrigido agora,
    // sem esperar a próxima consulta ao Ollama.
    if (raw.embedding || isEmbeddingModel({ name: raw.name, caps: raw.caps, family: raw.family })) fam.embedding = true;
  }
  for (const fam of out) {
    fam.variants.sort((a, b) => {
      const ta = a.ctxTag ? 1 : 0;
      const tb = b.ctxTag ? 1 : 0;
      if (ta !== tb) return ta - tb; // a base (sem sufixo) vem primeiro
      const ca = a.ctx != null ? a.ctx : -1;
      const cb = b.ctx != null ? b.ctx : -1;
      if (ca !== cb) return cb - ca; // maior contexto primeiro
      return String(a.name).localeCompare(String(b.name));
    });
  }
  return out;
}

/** GET /api/tags — lista de modelos instalados. null = sem Ollama / sem resposta. */
async function fetchOllamaTags(http) {
  const resp = await http.FetchAsync({ url: OLLAMA_BASE + "/api/tags", headers: { accept: "application/json" }, timeout: 30 });
  if (!resp || !resp.ok) return null;
  const data = resp.json;
  if (!data || !Array.isArray(data.models)) return null;
  return data.models;
}

/** POST /api/show — detalhes de um modelo (contexto e capacidades). null = sem detalhe. */
async function fetchOllamaShow(http, name, nowFn) {
  try {
    const resp = await http.FetchAsync({
      url: OLLAMA_BASE + "/api/show",
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ model: name }),
      timeout: 30,
    });
    if (resp && resp.ok && resp.json && typeof resp.json === "object") return resp.json;
  } catch (e) {}
  return null;
}

/**
 * Consulta o Ollama local: /api/tags + /api/show de cada modelo instalado.
 * Devolve { fetchedAt, models } ou null (sem Ollama — NÃO é erro).
 * A lista de detalhes respeita um orçamento total: um Ollama travado não pode
 * segurar a abertura do painel.
 */
async function fetchOllama(http, nowMs, opts) {
  const o = opts || {};
  const nowFn = o.now || Date.now;
  // Qualquer falha (recusa, timeout, exceção do http) = "sem Ollama": nunca lança.
  let list = null;
  try {
    list = await withTimeout(fetchOllamaTags(http), o.tagsTimeout || 4000, "Ollama (tags)");
  } catch (e) {
    list = null;
  }
  if (!list) return null;
  const models = [];
  if (o.skipShow) {
    for (const entry of list) models.push(trimOllamaModel(entry, null));
    return { fetchedAt: nowMs, models: models };
  }
  const deadline = nowFn() + (o.showBudget || 10000);
  for (const entry of list) {
    const name = String((entry && (entry.name || entry.model)) || "");
    let show = null;
    if (nowFn() < deadline) {
      // Um /api/show que demora ou falha só tira o DETALHE daquele modelo:
      // a lista inteira (já obtida no /api/tags) continua válida.
      try {
        show = await withTimeout(fetchOllamaShow(http, name), Math.min(o.showTimeout || 3000, Math.max(1, deadline - nowFn())), "Ollama (show)");
      } catch (e) {
        show = null;
      }
    }
    models.push(trimOllamaModel(entry, show));
  }
  return { fetchedAt: nowMs, models: models };
}

/** Hora de reconferir o Ollama ao abrir o painel? (janela curta: é local e barato) */
function ollamaStale(meta, nowMs) {
  const last = meta && meta.lastAttempt ? Number(meta.lastAttempt) : 0;
  return !last || nowMs - last > OLLAMA_RECHECK_MS;
}

module.exports = {
  OLLAMA_BASE,
  OLLAMA_RECHECK_MS,
  localBaseName,
  isEmbeddingModel,
  parseShow,
  trimOllamaModel,
  groupLocalModels,
  fetchOllamaTags,
  fetchOllamaShow,
  fetchOllama,
  ollamaStale,
};
