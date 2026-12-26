"use strict";

// Captura embutida do catálogo conectado — reserva usada apenas quando o servidor local
// do OpenCode não responde e ainda não existe cache. Vai vazia de fábrica: cada usuário
// tem seu próprio catálogo, e a captura de outra pessoa não faria sentido aqui.
// O painel mostra "nenhum modelo conectado" com o botão Atualizar dados nesse caso.
module.exports = { capturedAt: null, directory: null, note: "Vazio de fábrica: o catálogo real vem do seu próprio OpenCode.", models: [] };
