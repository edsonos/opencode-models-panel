"use strict";

// Formatação de números, dinheiro, tokens e datas.
// Padrão em português do Brasil; `setLocale("en")` troca separadores (1,234.56) e sufixos (k/M).

let locale = "pt";
const SEP = {
  pt: { dec: ",", grp: ".", strip: /,?0+$/, k: " mil", m: " mi" },
  en: { dec: ".", grp: ",", strip: /\.?0+$/, k: "k", m: "M" },
};

function setLocale(l) {
  locale = l === "en" ? "en" : "pt";
}

function sep() {
  return SEP[locale];
}

function fmtNumber(value, decimals) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  const d = decimals == null ? 2 : decimals;
  const s = sep();
  const fixed = Math.abs(n).toFixed(d);
  const parts = fixed.split(".");
  const esc = s.dec.replace(".", "\\.");
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, s.grp);
  let out = d > 0 ? intPart + s.dec + parts[1] : intPart;
  if (d > 0) out = out.replace(new RegExp(esc + "?0+$"), "");
  return (n < 0 ? "-" : "") + out;
}

function fmtInt(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return String(Math.round(Number(value))).replace(/\B(?=(\d{3})+(?!\d))/g, sep().grp);
}

/** Preço unitário em dólar por 1 milhão de tokens. */
function fmtPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "US$ 0";
  const d = Math.abs(n) < 0.01 ? 4 : Math.abs(n) < 1 ? 3 : 2;
  return "US$ " + fmtNumber(n, d);
}

/** Custo total em dólar (valores pequenos ganham mais casas). */
function fmtUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "US$ 0";
  if (n < 0.001) return "< US$ 0,001";
  const d = n < 0.01 ? 4 : n < 1 ? 3 : 2;
  return "US$ " + fmtNumber(n, d);
}

function fmtBrl(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return "R$ " + fmtNumber(n, 2);
}

function fmtTokens(value) {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return "—";
  const s = sep();
  if (v >= 1000000) return fmtNumber(v / 1000000, 2) + s.m;
  if (v >= 1000) return fmtNumber(v / 1000, v >= 100000 ? 0 : 1) + s.k;
  return String(Math.round(v));
}

function fmtSpeed(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return "—";
  return fmtNumber(v, v >= 10 ? 0 : 1) + " tok/s";
}

function fmtTtft(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return "—";
  if (v >= 1) return fmtNumber(v, v >= 10 ? 0 : 2) + " s";
  return fmtInt(v * 1000) + " ms";
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function fmtDate(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "—";
  return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear();
}

function fmtTime(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

function fmtDateTime(ms) {
  if (!ms) return "—";
  return fmtDate(ms) + " " + fmtTime(ms);
}

/** Converte "2026-12-24" (data ISO) em "24/12/2026". */
function fmtIsoDate(iso) {
  if (!iso) return "—";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return m[3] + "/" + m[2] + "/" + m[1];
}

function ageText(fromMs, nowMs) {
  if (!fromMs) return "nunca";
  const diff = Math.max(0, nowMs - fromMs);
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora há pouco";
  if (min < 60) return "há " + min + " min";
  const h = Math.floor(min / 60);
  if (h < 24) return "há " + h + " h";
  const d = Math.floor(h / 24);
  return d === 1 ? "há 1 dia" : "há " + d + " dias";
}

module.exports = {
  setLocale,
  fmtNumber,
  fmtInt,
  fmtPrice,
  fmtUsd,
  fmtBrl,
  fmtTokens,
  fmtSpeed,
  fmtTtft,
  fmtDate,
  fmtTime,
  fmtDateTime,
  fmtIsoDate,
  ageText,
};
