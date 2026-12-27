"use strict";

// Regras de gratuidade por provedor, revisadas manualmente.
// Fontes: documentação oficial dos provedores + verificação empírica com as chaves do
// usuário (27/12/2026). Vale só para provedores que aparecem no catálogo conectado do
// OpenCode; um provedor fora desta lista continua sendo classificado só pelo preço.
//
// Formato:
//   providers.<provedor> = { all: true }                    -> TODOS os modelos são gratuitos
//   providers.<provedor> = { freeIds: ["id", ...] }         -> somente os ids listados são gratuitos
//   providers.<provedor> = { unavailableIds: ["id", ...] }  -> ids que a API do provedor recusa
//                                                             (geram aviso de indisponibilidade)
//
// - nvidia: todos os modelos do NIM em integrate.api.nvidia.com são free (trial com rate
//   limit de ~40 req/min por modelo, sem cota de tokens, sem prazo; uso para prototipagem,
//   não produção). O catálogo do OpenCode já traz preço zero, mas a regra garante a
//   classificação mesmo se o preço de referência mudar.
// - google: free tier do Google AI Studio (chave sem faturamento anexado). Verificado
//   modelo a modelo em 27/12/2026 com um chat/completions real:
//     * gratuitos (HTTP 200, ou 503 de sobrecarga = acessível): ids em freeIds;
//     * pagos/não gratuitos (HTTP 429 persistente em 3 tentativas com 65 s de intervalo,
//       enquanto outros modelos respondiam 200): Gemini 4 Carbon/Neon, Gemini 3.1 Pro
//       (e customtools), Gemini Pro latest, Deep Research (2);
//     * indisponível (HTTP 404 "no longer available to new users"): gemini-2.5-flash-lite,
//       em unavailableIds.
//   O preço pago listado no catálogo é apenas a referência da API com billing.
module.exports = {
  version: 1,
  updated: "2026-12-27",
  note: "Gratuidade por regra manual (free tier dos provedores), verificada empíricamente em 2026-12-27. NVIDIA = todos os modelos; Google = lista explícita dos modelos gratuitos no AI Studio free tier + ids indisponíveis.",
  providers: {
    nvidia: { all: true },
    google: {
      freeIds: [
        "gemini-helium",
        "gemini-4-hydrogen",
        "gemini-flash-latest",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3-flash-preview",
        "gemini-3.5-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.1-flash-lite",
        "gemini-robotics-er-2-preview",
        "gemma-4-26b-a4b-it",
        "gemma-4-31b-it"
      ],
      unavailableIds: ["gemini-2.5-flash-lite"]
    }
  }
};
