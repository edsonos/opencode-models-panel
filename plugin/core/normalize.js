"use strict";

// Normalização de nomes e montagem de candidatos para cruzar o catálogo conectado
// com as bases de benchmark (Artificial Analysis e LMArena).
// Regra: nunca unir gerações, snapshots ou modos diferentes por "parecido".

const { normText, parseName, stripVendorPrefix } = require("./util.js");

const FREE_SUFFIX = " free";

/** Remove o sufixo " free" (das variantes gratuitas) do nome-base já normalizado. */
function stripFreeSuffix(base) {
  let b = String(base || "");
  let changed = false;
  while (b.endsWith(FREE_SUFFIX)) {
    b = b.slice(0, -FREE_SUFFIX.length).trim();
    changed = true;
  }
  return { base: b, changed };
}

/**
 * Chaves pelas quais um nome de fonte (AA ou LMArena) fica indexado.
 * Inclui o nome-base, o nome sem o prefixo da organização e o nome com o prefixo da organização.
 */
function sourceKeys(name, org) {
  const keys = [];
  const base = parseName(name).base;
  if (!base) return keys;
  const add = (k) => {
    if (k && !keys.includes(k)) keys.push(k);
  };
  add(base);
  const o = normText(org);
  if (o) {
    if (base.startsWith(o + " ")) add(base.slice(o.length + 1));
    else add(o + " " + base);
    const first = o.split(" ")[0];
    if (first && first !== o) {
      if (base.startsWith(first + " ")) add(base.slice(first.length + 1));
    }
  }
  return keys;
}

/**
 * Candidatos (em ordem de prioridade) para casar um modelo do catálogo com uma fonte.
 * 1) nome do catálogo (sem "Free" final)
 * 2) nome do catálogo como está
 * 3) alias do OpenRouter (modelos "latest" / "~...")
 * 4) alias manual revisado (manual/aliases.json)
 */
function buildCandidates(model, orRecord, aliasEntries) {
  const out = [];
  const add = (key, via) => {
    if (!key) return;
    if (!out.some((c) => c.key === key)) out.push({ key: key, via: via });
  };
  const parsed = parseName(model.name || model.id);
  const stripped = stripFreeSuffix(parsed.base);
  add(stripped.base, stripped.changed ? "nome (sem 'Free')" : "nome");
  if (stripped.changed) add(parsed.base, "nome");

  if (orRecord) {
    const alias = orRecord.alias;
    if (alias) {
      const label = "alias do OpenRouter" + (alias.slug ? " (" + alias.slug + ")" : "");
      if (alias.name) {
        const t = stripFreeSuffix(parseName(stripVendorPrefix(alias.name)).base);
        add(t.base, label);
      }
      if (alias.slug) {
        const tail = String(alias.slug).split("/").pop();
        add(stripFreeSuffix(normText(tail)).base, label);
      }
    }
  }

  const manual = aliasEntries && aliasEntries[stripped.base];
  if (manual) {
    const label = "alias manual" + (manual.confidence ? " (confiança " + manual.confidence + ")" : "");
    add(manual.aa, label);
    add(manual.lm, label);
  }
  return out;
}

module.exports = {
  stripFreeSuffix,
  sourceKeys,
  buildCandidates,
};
