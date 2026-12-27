"use strict";

// Compatibilidade entre o cenário de uso (tokens de entrada/saída) e os limites do modelo.
// Premissas documentadas em docs/formula.md e na tela Ajuda:
//   - a janela de contexto precisa comportar entrada + saída do cenário;
//   - o limite de saída máxima é comparado com os tokens de saída do cenário;
//   - "limitado" = cabe, mas sobra menos de 20% da janela ou da saída máxima (folga curta);
//   - limite desconhecido NUNCA é presumido como compatível: o status vira "unknown"
//     e o painel avisa, sem excluir o modelo das recomendações (só "infeasible" exclui).
// Nada aqui inventa limites: se o catálogo/fornecedores não informam, fica desconhecido.

const HEADROOM = 0.8;

/**
 * Status do modelo para uma quantidade de tokens.
 * @param {object} model modelo da visão (precisa de model.limit.context/output)
 * @param {number} inputTokens tokens de entrada do cenário
 * @param {number} outputTokens tokens de saída do cenário
 * @returns {{status:"ok"|"limited"|"infeasible"|"unknown", context:number|null, output:number|null, reasons:string[], need:{input:number,output:number,total:number}}}
 */
function fitStatus(model, inputTokens, outputTokens) {
  const inp = Number(inputTokens);
  const out = Number(outputTokens);
  const i = Number.isFinite(inp) && inp > 0 ? inp : 0;
  const o = Number.isFinite(out) && out > 0 ? out : 0;
  const limit = (model && model.limit) || {};
  const ctx = Number.isFinite(limit.context) && limit.context > 0 ? limit.context : null;
  const maxOut = Number.isFinite(limit.output) && limit.output > 0 ? limit.output : null;
  const reasons = [];
  let status;

  const overCtx = ctx != null && i + o > ctx;
  const overOut = maxOut != null && o > maxOut;

  if (overCtx || overOut) {
    status = "infeasible";
    if (overCtx) reasons.push("context");
    if (overOut) reasons.push("output");
  } else if (ctx == null && maxOut == null) {
    status = "unknown";
    reasons.push("unknownContext", "unknownOutput");
  } else if (ctx == null) {
    status = "unknown";
    reasons.push("unknownContext");
  } else if (maxOut == null) {
    status = "unknown";
    reasons.push("unknownOutput");
  } else if (i + o > HEADROOM * ctx || o > HEADROOM * maxOut) {
    status = "limited";
    if (i + o > HEADROOM * ctx) reasons.push("tightContext");
    if (o > HEADROOM * maxOut) reasons.push("tightOutput");
  } else {
    status = "ok";
  }

  return { status: status, context: ctx, output: maxOut, reasons: reasons, need: { input: i, output: o, total: i + o } };
}

/** Um status exclui o modelo das recomendações e da fronteira eficiente? */
function excludesFromRanking(fit) {
  return !!fit && fit.status === "infeasible";
}

module.exports = { HEADROOM, fitStatus, excludesFromRanking };
