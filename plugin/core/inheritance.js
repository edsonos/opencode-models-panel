"use strict";

// Cobertura por herança de qualidade/velocidade, derivada de regra — sem lista de modelos.
//
// Duas situações, nesta ordem:
//   1) ALIAS: oferta "-latest" / "~...-latest" (ou equivalente) cujo alvo concreto é
//      seguro: alvo publicado no catálogo do provedor/OpenRouter ou correspondência
//      inequívoca de nome. Herda só os campos que a oferta não tem.
//   2) FAMÍLIA: oferta sem dado (ou dado parcial) herda os campos faltantes do irmão
//      mais próximo pela regra de família/versão, com confiança baixa declarada.
//
// Regras invioláveis:
//   • dado real sempre vence herdado — a herança nunca sobrescreve um valor medido;
//   • herança é de UM nível: só fontes com dado real participam (sem cascata);
//   • roteadores e especializados não-chat ficam fora;
//   • sem alvo seguro e sem irmão coberto, a oferta continua sem dado e a justificativa
//     fica registrada na própria oferta (exibida no detalhe).

const { normText } = require("./util.js");
const health = require("./health.js");

// Classe geral de modificadores de estado/variante — não é lista de modelos.
// Serve para separar a linha do modelo do sufixo de variante (pro, prime, flashx,
// ultraspeed, flash, max, ...): a divergência entra como DISTÂNCIA no score.
const MODIFIER_TOKENS = new Set([
  "latest", "free", "tee", "preview", "exp", "experimental", "beta", "alpha",
  "high", "xhigh", "medium", "low", "max", "non", "reasoning", "thinking",
  "instruct", "default", "base", "stable", "batch",
  "pro", "prime", "flash", "flashx", "lite", "mini", "micro", "nano",
  "ultra", "ultraspeed", "turbo", "speed", "plus", "air",
  "small", "large", "xl", "xs", "heavy", "light", "fast", "quick",
  "standard", "coder", "codex", "vision", "vl", "omni", "chat", "agent", "agentic",
]);

// Subclasse de porte/papel: quando OS DOIS lados divergem nessa classe, é outro modelo
// (Small × Large, Flash × Pro, Coder × Chat), não variante próxima. Derivada de regra,
// não de nomes de modelos.
const ROLE_SIZE_TOKENS = new Set([
  // porte
  "small", "large", "mini", "micro", "nano", "xl", "xs", "heavy", "light",
  // faixa
  "flash", "flashx", "pro", "lite", "prime", "ultra", "max", "plus", "air",
  // papel
  "coder", "codex", "chat", "vision", "vl", "omni", "agent", "agentic", "instruct",
]);

// Teto de tokens divergentes após o prefixo comum de linha (sufixos/rotulações extras).
const MAX_VARIANT_DISTANCE = 2;
const VARIANT_PENALTY = 12;
const MINOR_PENALTY = 4;

// Roteadores: identificados por função, nunca por lista de ids de modelos.
const ROUTER_TOKENS = new Set(["auto", "fusion", "pareto", "router"]);

// Especializados não-chat: papéis que não medem conversa geral.
const SPECIALIZED_PATTERNS = [
  /\bembed(ding|dings)?\b/, /\bre-?rank\b/, /\bmoderat(ion|e)\b/, /\bsafety\b/, /\bguard\b/, /\bsafe-?guard\b/,
  /\btranslat(e|ion|or)\b/, /\btranscri(be|ption)\b/, /\btts\b/, /\bspeech\b/,
  /\bsummar(ize|y|ization)\b/, /\bextract(ion|or)?\b/, /\btool-?call\b/,
  /\bcalibration\b/, /\brobotics\b/, /\bdeep[\s-]+research\b/, /\blegal\b/,
  /\bvision[\s-]+exp\b/, /\bclassif(y|ication|ier)\b/, /\bjudge\b/, /\breward\b/,
  /\bocr\b/, /\bimage[\s-]+gen(eration)?\b/, /\bdiffusion\b/,
];

const DIM_KEYS = ["general", "writing", "coding", "agentic", "documents"];
const JUSTIFICATION_CODES = new Set([
  "no-published-target", "target-not-concrete", "ambiguous-name", "no-covered-sibling", "excluded",
]);

// Memoização de tokenização/normalização por nome: a herança compara cada oferta
// contra centenas de irmãos, então sem cache o mesmo nome é retokenizado milhares
// de vezes (O(N²) de regex/NFD). O limite mantém a memória contida em catálogos grandes.
const MAX_NAME_CACHE = 4096;
const tokensCache = new Map();
const descriptorCache = new Map();
const versionCache = new Map();
const sizeCache = new Map();
const normCache = new Map();

function nameKey(name) {
  return String(name == null ? "" : name);
}

function normCached(value) {
  const key = nameKey(value);
  let out = normCache.get(key);
  if (out === undefined) {
    out = normText(key);
    if (normCache.size < MAX_NAME_CACHE) normCache.set(key, out);
  }
  return out;
}

/** Tokens do nome: preserva números com ponto ("3.8") e remove tags entre parênteses. */
function tokensOfRaw(name) {
  const key = nameKey(name);
  const cached = tokensCache.get(key);
  if (cached) return cached;
  let s = key.trim();
  s = s.replace(/\s*\([^()]*\)/g, " ");
  const colon = s.indexOf(":");
  if (colon > 0 && colon <= 40) s = s.slice(colon + 1);
  const parts = s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9.]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  // Separa marca com versão embutida ("qwen3.8" -> "qwen", "3.8") para que
  // "Qwen 3.8 Max Prime" e "Qwen3.8 Max 0902" compartilhem a mesma linha.
  const out = [];
  for (const t of parts) {
    const m = /^([a-z]{2,8})(\d+(?:\.\d+)?)$/.exec(t);
    if (m) out.push(m[1], m[2]);
    else out.push(t);
  }
  if (tokensCache.size < MAX_NAME_CACHE) tokensCache.set(key, out);
  return out;
}

function tokensOf(name) {
  return tokensOfRaw(name).slice();
}

/** Tokens de linha/variante do nome, sem versão, data nem tamanho (mantém marca com versão embutida: qwen3.8). */
function descriptorTokensRaw(name) {
  const key = nameKey(name);
  const cached = descriptorCache.get(key);
  if (cached) return cached;
  const out = tokensOfRaw(key).filter((t) => {
    if (/^v?\d+(\.\d+)?$/.test(t)) return false; // 3.8, v4, 0813, 2507, 1214
    if (/^[a-z]?\d+(\.\d+)?b$/.test(t)) return false; // 27b, a22b, 0.6b
    return true;
  });
  if (descriptorCache.size < MAX_NAME_CACHE) descriptorCache.set(key, out);
  return out;
}

function descriptorTokens(name) {
  return descriptorTokensRaw(name).slice();
}

/** Linha-base do modelo (sem modificadores de variante/estado). */
function familyStem(name) {
  return descriptorTokensRaw(name).filter((t) => !MODIFIER_TOKENS.has(t)).join(" ");
}

/** Modificadores de variante/estado presentes no nome. */
function variantTokens(name) {
  return descriptorTokensRaw(name).filter((t) => MODIFIER_TOKENS.has(t));
}

/** Prefixo comum de linha, tokens divergentes e distância de sufixo entre duas ofertas. */
function lineDistance(a, b) {
  const A = descriptorTokensRaw(a);
  const B = descriptorTokensRaw(b);
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  if (!p) return null;
  const divergentA = A.slice(p);
  const divergentB = B.slice(p);
  return {
    prefix: p,
    distance: divergentA.length + divergentB.length,
    divergent: divergentA.concat(divergentB),
    divergentA: divergentA,
    divergentB: divergentB,
  };
}

/** Versão principal/menor do nome, quando declarada (null para aliases sem versão). */
function versionOf(name) {
  const key = nameKey(name);
  if (versionCache.has(key)) return versionCache.get(key);
  let res = null;
  for (const t of tokensOfRaw(key)) {
    if (/^[a-z]?\d+(\.\d+)?b$/.test(t)) continue; // tamanho (27b, a22b), não versão
    let m = t.match(/^v(\d+)(?:\.(\d+))?[a-z]?$/);
    if (m) { res = { major: Number(m[1]), minor: m[2] != null ? Number(m[2]) : null }; break; }
    m = t.match(/^(\d+)\.(\d+)[a-z]{0,3}$/); // 3.8, 4.6v
    if (m) { res = { major: Number(m[1]), minor: Number(m[2]) }; break; }
    m = t.match(/^\d{1,2}$/);
    if (m) { res = { major: Number(m[0]), minor: null }; break; }
    m = t.match(/^\d+[a-z]{1,3}$/); // 5v, 4v
    if (m) { res = { major: Number(m[0].match(/\d+/)[0]), minor: null }; break; }
  }
  if (versionCache.size < MAX_NAME_CACHE) versionCache.set(key, res);
  return res;
}

/** Tokens de tamanho declarados no nome ("235b", "a22b"); usados para não cruzar escalas. */
function sizeTokens(name) {
  const key = nameKey(name);
  const cached = sizeCache.get(key);
  if (cached) return cached;
  const out = [];
  for (const t of tokensOfRaw(key)) {
    if (/^[a-z]?\d+(\.\d+)?b$/.test(t)) out.push(t);
  }
  if (sizeCache.size < MAX_NAME_CACHE) sizeCache.set(key, out);
  return out;
}

function idTail(id) {
  const s = String(id || "");
  return s.split(":")[0].split("/").pop() || s;
}

function isRouterOffer(m) {
  if (!m) return false;
  if (m.router) return true;
  const tail = idTail(m.id).toLowerCase();
  const nameTokens = tokensOfRaw(m.name);
  if (ROUTER_TOKENS.has(tail) || nameTokens.some((t) => ROUTER_TOKENS.has(t))) return true;
  // "openrouter/free" é o roteador gratuito (não é modelo concreto).
  if (tail === "free" && String(m.providerId || "") === "openrouter") return true;
  return false;
}

function isSpecializedNonChat(m) {
  if (!m) return false;
  if (m.embedding || m.local) return true;
  const text = String(m.id || "") + " " + String(m.name || "");
  const norm = " " + normCached(text) + " ";
  return SPECIALIZED_PATTERNS.some((re) => re.test(norm));
}

function isEligible(m) {
  return !!(m && !m.local && !isRouterOffer(m) && !isSpecializedNonChat(m));
}

function isAliasOffer(m, orRec) {
  if (!m) return false;
  if (orRec && orRec.alias && orRec.alias.slug) return true;
  const id = String(m.id || "");
  if (id.startsWith("~")) return true;
  const tail = idTail(id);
  if (/(^|[-_])latest$/i.test(tail)) return true;
  if (/\blatest$/i.test(String(m.name || ""))) return true;
  return false;
}

/** Nome-base de um alias, sem marcadores (~, -latest, sufixo ":tee"). */
function aliasBaseName(m) {
  let s = String(m.name || idTail(m.id));
  s = s.replace(/^\s*~+/, "").trim();
  s = s.replace(/\s*\([^()]*\)/g, " ").trim();
  s = s.replace(/(?:^|[\s-_])latest$/i, "").trim();
  const tail = idTail(String(m.id || "").replace(/^\s*~+/, ""));
  const idBase = tail.replace(/(?:^|[-_])latest$/i, "").replace(/[-_]+$/, "");
  const byName = normCached(s);
  const byId = normCached(idBase);
  return byName || byId;
}

function sourceLabels(bench) {
  const out = [];
  if (bench && bench.lm) out.push("LMArena");
  if (bench && bench.aa) out.push("AA");
  return out;
}

function hasRealData(bench) {
  if (!bench) return false;
  return !!(bench.hasQuality || bench.speed != null);
}

function missingUsefulFields(bench) {
  if (!bench) return ["dims", "speed"];
  const out = [];
  const dims = bench.dims || {};
  if (!DIM_KEYS.some((k) => dims[k] != null)) out.push("dims");
  if (bench.speed == null) out.push("speed");
  return out;
}

/**
 * Resolve o alvo concreto de um alias. Nunca chuta:
 *   1) alvo publicado no catálogo (OpenRouter alias_target), validado como concreto;
 *   2) correspondência inequívoca de nome entre as ofertas concretas do catálogo.
 * Devolve { safe:true, targetKey, targetName, targetId, via } ou { safe:false, code }.
 */
function resolveAliasTarget(m, ctx) {
  const orById = ctx.orById || {};
  const byKey = ctx.byKey || new Map();
  const realBench = ctx.realBench || new Map();
  const eligibleOf = ctx.eligibleOf || isEligible;
  const orRec = orById[m.id] || null;

  // 1) Alvo publicado (mesma regra da saúde: concreto, presente no catálogo, sem alias encadeado).
  const published = health.resolveOpenRouterTarget({ id: m.id }, orById);
  if (published) {
    const target =
      (ctx.models || []).find((x) => x.providerId === "openrouter" && x.id === published) || byKey.get(published) || null;
    if (target && eligibleOf(target)) {
      const b = realBench.get(target.key) || (ctx.computeBenchForTarget && ctx.computeBenchForTarget(published));
      return {
        safe: true,
        targetKey: target.key,
        targetName: target.name,
        targetId: published,
        via: "published-target",
        externalBench: b && !realBench.has(target.key) ? b : null,
      };
    }
    const direct = ctx.computeBenchForTarget && ctx.computeBenchForTarget(published);
    if (direct && eligibleOf(direct.model) && hasRealData(direct.bench)) {
      return {
        safe: true,
        targetKey: direct.model.key,
        targetName: direct.model.name,
        targetId: published,
        via: "published-target",
        externalBench: direct.bench,
      };
    }
    return { safe: false, code: "target-not-concrete", targetId: published };
  }

  if (!isAliasOffer(m, orRec)) return { safe: false, code: "no-published-target" };

  // 2) Correspondência inequívoca de nome: exatamente UMA linha concreta com o nome-base.
  const base = aliasBaseName(m);
  if (!base) return { safe: false, code: "no-published-target" };
  const matches = [];
  for (const cand of ctx.models || []) {
    if (cand.key === m.key || !eligibleOf(cand) || isAliasOffer(cand, orById[cand.id])) continue;
    const b = realBench.get(cand.key);
    if (!hasRealData(b)) continue;
    const names = [normCached(cand.name)];
    const rec = orById[cand.id];
    if (rec && rec.name) {
      const stripped = normCached(rec.name.split(":").slice(1).join(":"));
      if (stripped) names.push(stripped);
    }
    if (names.includes(base)) matches.push(cand);
  }
  if (matches.length === 1) {
    const target = matches[0];
    return { safe: true, targetKey: target.key, targetName: target.name, targetId: target.key, via: "name-match" };
  }
  if (matches.length > 1) {
    // Vários provedores para o MESMO nome concreto ainda são um único alvo por nome.
    const unique = new Set(matches.map((x) => normCached(x.name)));
    if (unique.size === 1) {
      const sameProv = matches.find((x) => x.providerId === m.providerId);
      const target = sameProv || matches[0];
      return { safe: true, targetKey: target.key, targetName: target.name, targetId: target.key, via: "name-match" };
    }
    return { safe: false, code: "ambiguous-name" };
  }
  return { safe: false, code: "no-published-target" };
}

/**
 * Proximidade entre uma oferta sem dado e um irmão coberto (maior = mais próximo).
 * Regra: prefixo comum de linha, sufixo de variante como distância penalizada,
 * minor como penalidade (não veto). Vetos: major diferente ou escala declarada divergente.
 * Um irmão idêntico a menos de versão sempre vence uma variante com sufixo diferente.
 */
/** Mesmo cálculo de lineDistance, sobre descritores já prontos (evita retokenizar). */
function lineDistanceFromDesc(A, B) {
  if (!A.length || !B.length || A[0] !== B[0]) return null;
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  const divergentA = A.slice(p);
  const divergentB = B.slice(p);
  return {
    prefix: p,
    distance: divergentA.length + divergentB.length,
    divergent: divergentA.concat(divergentB),
    divergentA: divergentA,
    divergentB: divergentB,
  };
}

/**
 * Pré-computa, uma vez por montagem, os dados derivados das ofertas elegíveis com
 * dado real e um índice pelo primeiro token descritivo. Como proximityScore exige
 * prefixo comum >= 1, só o balde do mesmo primeiro token pode produzir herança —
 * o resultado é idêntico ao scan completo, sem O(N²) de regex/comparações.
 */
function prepareCandidates(models, realBench) {
  const eligible = new Map();
  const real = [];
  const byFirst = new Map();
  for (const m of models) {
    const ok = isEligible(m);
    eligible.set(m.key, ok);
    if (!ok) continue;
    const b = realBench.get(m.key);
    if (!hasRealData(b)) continue;
    const entry = {
      model: m,
      bench: b,
      desc: descriptorTokensRaw(m.name),
      version: versionOf(m.name),
      sizes: sizeTokens(m.name),
    };
    real.push(entry);
    const first = entry.desc[0] || "";
    let bucket = byFirst.get(first);
    if (!bucket) { bucket = []; byFirst.set(first, bucket); }
    bucket.push(entry);
  }
  return { eligible: eligible, real: real, byFirst: byFirst };
}

function proximityScore(target, cand, opts) {
  const dist = lineDistanceFromDesc(descriptorTokensRaw(target.name), cand.desc || descriptorTokensRaw(cand.name));
  if (!dist || dist.distance > MAX_VARIANT_DISTANCE) return -1;
  // Falha fechada: divergência só é sufixo quando TODOS os tokens divergentes
  // pertencem à classe de modificadores de variante. Token de linha desconhecido veta.
  if (!dist.divergent.every((t) => MODIFIER_TOKENS.has(t))) return -1;
  // Porte/papel divergente nos DOIS lados (Small × Large, Flash × Pro, Coder × Chat)
  // é outro modelo, não variante próxima.
  const roleA = dist.divergentA.filter((t) => ROLE_SIZE_TOKENS.has(t));
  const roleB = dist.divergentB.filter((t) => ROLE_SIZE_TOKENS.has(t));
  if (roleA.length && roleB.length && roleA.some((t) => !roleB.includes(t))) return -1;
  const va = versionOf(target.name);
  const vb = cand.version !== undefined ? cand.version : versionOf(cand.name);
  if (va && vb && va.major !== vb.major) return -1;
  // Alvo com geração declarada não herda de fonte sem versão, salvo quando o
  // alvo concreto publicado confirma a geração (opts.allowVersionless).
  if (va && !vb && !(opts && opts.allowVersionless)) return -1;
  // Não cruza escalas declaradas (ex.: 8B não herda de 235B).
  const sa = sizeTokens(target.name);
  const sb = cand.sizes || sizeTokens(cand.name);
  if (sa.length && sb.length && sa.join(" ") !== sb.join(" ")) return -1;

  let score = 200 - dist.distance * VARIANT_PENALTY;
  if (!va && vb) {
    // Alias "latest" sem versão: a versão mais alta da família é a mais próxima.
    score += vb.major * 10 + (vb.minor || 0);
  } else if (va && vb) {
    if (va.minor != null && vb.minor != null) {
      score -= Math.abs(va.minor - vb.minor) * MINOR_PENALTY;
    } else if (va.minor == null && vb.minor != null) {
      score -= 2;
    } else if (va.minor != null && vb.minor == null) {
      score -= 3;
    }
  } else if (va && !vb) {
    score -= 4;
  }
  const cm = cand.model || cand;
  if (target.providerId === cm.providerId) score += 2;
  const cb = cand.bench || cm.bench;
  if (cb && cb.lm && cb.aa) score += 1;
  return score;
}

/** Escolhe o irmão real mais próximo que realmente preenche um campo faltante (sem cascata). */
function chooseFamilySibling(target, models, realBench, need, opts, prepared) {
  const needed = need || missingUsefulFields(target.bench);
  let best = null;
  let bestScore = -1;
  const pool = prepared ? (prepared.byFirst.get(descriptorTokensRaw(target.name)[0] || "") || []) : models;
  for (const item of pool) {
    const cand = prepared ? item.model : item;
    if (cand.key === target.key || !(prepared ? prepared.eligible.get(cand.key) : isEligible(cand))) continue;
    const b = prepared ? item.bench : realBench.get(cand.key);
    if (!hasRealData(b)) continue;
    const supplies =
      (needed.includes("dims") && DIM_KEYS.some((k) => b.dims && b.dims[k] != null)) ||
      (needed.includes("speed") && b.speed != null);
    if (!supplies) continue;
    const score = proximityScore(target, prepared ? item : cand, opts);
    if (score < 0) continue;
    if (!best || score > bestScore || (score === bestScore && cand.key < best.model.key)) {
      best = { model: cand, bench: b, score: score };
      bestScore = score;
    }
  }
  return best;
}

/** Campos realmente herdados (nunca sobrescreve valor medido). */
function mergeInherited(m, sourceModel, sourceBench, info) {
  const bench = m.bench;
  const fields = [];
  const dims = bench.dims || {};
  const percentiles = bench.percentiles || {};
  const srcDims = sourceBench.dims || {};
  const srcPct = sourceBench.percentiles || {};

  for (const k of DIM_KEYS) {
    if (dims[k] == null && srcDims[k] != null) {
      dims[k] = srcDims[k];
      fields.push(k);
    }
  }
  for (const k of Object.keys(srcPct)) {
    if (percentiles[k] == null && srcPct[k] != null) percentiles[k] = srcPct[k];
  }
  if (bench.speed == null && sourceBench.speed != null) {
    bench.speed = sourceBench.speed;
    fields.push("speed");
  }
  if (bench.ttft == null && sourceBench.ttft != null) {
    bench.ttft = sourceBench.ttft;
    fields.push("ttft");
  }
  if (!fields.length) return false;

  bench.dims = dims;
  bench.percentiles = percentiles;
  bench.hasQuality = DIM_KEYS.some((k) => dims[k] != null);
  const ownEvidence = bench.evidence;
  const hasOwn = ownEvidence && ownEvidence.overall;
  bench.evidence = {
    lm: hasOwn ? ownEvidence.lm : null,
    aa: hasOwn ? ownEvidence.aa : null,
    overall: hasOwn
      ? ownEvidence.overall
      : info.kind === "family"
        ? "low"
        : sourceBench.evidence && sourceBench.evidence.overall
          ? sourceBench.evidence.overall
          : null,
    heuristic: true,
    inherited: true,
    declaredConfidence: info.confidence,
  };
  info.fields = fields;
  info.sources = sourceLabels(sourceBench);
  bench.inheritanceChain = (bench.inheritanceChain || []).concat([info]);
  bench.inheritance = info;
  m.inheritance = info;
  return true;
}

/**
 * Aplica herança a todas as ofertas elegíveis do catálogo, em um único passo.
 * `ctx` = { models, byKey, realBench, orById, computeBenchForTarget }.
 * `realBench` é um Map<key, bench> capturado ANTES de qualquer herança.
 */
function applyInheritance(models, ctx) {
  const orById = ctx.orById || {};
  const byKey = ctx.byKey || new Map(models.map((m) => [m.key, m]));
  const realBench = ctx.realBench || new Map(models.map((m) => [m.key, m.bench]));
  const prepared = prepareCandidates(models, realBench);
  const eligibleOf = (x) => (prepared.eligible.has(x.key) ? prepared.eligible.get(x.key) : isEligible(x));
  let aliasCount = 0;
  let familyCount = 0;

  for (const m of models) {
    if (!eligibleOf(m)) {
      if (!m.router && isSpecializedNonChat(m)) {
        m.inheritance = { kind: "excluded", code: "excluded" };
      }
      continue;
    }
    const own = m.bench;
    if (!missingUsefulFields(own).length) continue;

    const alias = isAliasOffer(m, orById[m.id]) ? resolveAliasTarget(m, Object.assign({}, ctx, { byKey, realBench, eligibleOf })) : null;
    // Falha fechada: alias sem alvo seguro NUNCA herda via família — a justificativa fica.
    if (alias && !alias.safe) {
      m.inheritance = { kind: "none", code: alias.code, alias: true };
      continue;
    }
    let aliasInherited = false;
    if (alias && alias.safe) {
      const sourceModel = byKey.get(alias.targetKey) || null;
      const sourceBench = alias.externalBench || realBench.get(alias.targetKey);
      if (sourceBench && sourceModel && mergeInherited(m, sourceModel, sourceBench, {
        kind: "alias",
        via: alias.via,
        sourceKey: sourceModel.key,
        sourceName: sourceModel.name,
        sourceId: alias.targetId,
        confidence: alias.via === "published-target" ? "high" : "medium",
      })) {
        aliasCount++;
        aliasInherited = true;
      }
    }

    // Ainda faltam qualidade ou velocidade: tenta irmão de família com dado real.
    if (missingUsefulFields(m.bench).length) {
      // O irmão é procurado pela família da oferta (ou do alvo concreto, quando resolvido).
      const probe = alias && alias.safe && byKey.get(alias.targetKey) ? byKey.get(alias.targetKey) : m;
      // Só um alvo concreto publicado com geração confirmada autoriza fonte sem versão.
      const allowVersionless = !!(alias && alias.via === "published-target" && versionOf(probe.name));
      const sibling = chooseFamilySibling(probe, models, realBench, missingUsefulFields(m.bench), { allowVersionless: allowVersionless }, prepared);
      if (sibling && mergeInherited(m, sibling.model, sibling.bench, {
        kind: "family",
        via: "closest-sibling",
        sourceKey: sibling.model.key,
        sourceName: sibling.model.name,
        sourceId: sibling.model.key,
        confidence: "low",
        proximity: sibling.score,
      })) {
        familyCount++;
        if (alias) m.inheritance.aliasTarget = alias.targetId;
      } else if (alias && !aliasInherited) {
        m.inheritance = { kind: "none", code: "no-covered-sibling", alias: true, aliasTarget: alias.targetId };
      }
    }
  }
  return { alias: aliasCount, family: familyCount };
}

module.exports = {
  MODIFIER_TOKENS,
  ROLE_SIZE_TOKENS,
  ROUTER_TOKENS,
  SPECIALIZED_PATTERNS,
  JUSTIFICATION_CODES,
  tokensOf,
  descriptorTokens,
  familyStem,
  variantTokens,
  lineDistance,
  versionOf,
  isRouterOffer,
  isSpecializedNonChat,
  isEligible,
  isAliasOffer,
  aliasBaseName,
  sourceLabels,
  hasRealData,
  resolveAliasTarget,
  prepareCandidates,
  proximityScore,
  chooseFamilySibling,
  applyInheritance,
};
