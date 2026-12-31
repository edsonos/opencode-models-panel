# Painel de Modelos para OpenCode

[English](README.md) | **[Português (Brasil)](README.pt-BR.md)**

**Versão atual: 1.14.0** — [todas as versões](https://github.com/edsonos/opencode-models-panel/releases)

Um painel para a barra lateral do **OpenCode Desktop** para consultar, comparar e escolher os modelos de IA **que você realmente pode usar** — os do seu próprio catálogo conectado do OpenCode — enriquecidos com preço público, janela de contexto, capacidades e benchmarks.

![Painel Modelos em português](docs/screenshots/pt-list.png)

![Versão](https://img.shields.io/badge/vers%C3%A3o-1.14.1-8a5cf6)
[![Licença: MIT](https://img.shields.io/badge/Licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![Plugin OpenCode](https://img.shields.io/badge/OpenCode-Desktop%20plugin-8a5cf6?labelColor=1d2233)](https://opencode.ai)
![UI](https://img.shields.io/badge/UI-EN%20%7C%20PT--BR-2ea043)
![Dependências](https://img.shields.io/badge/depend%C3%AAncias-0-2ea043)
![Testes](https://img.shields.io/badge/testes-131%20passando-brightgreen)

## Por quê

O seletor de modelos do OpenCode diz *quais* modelos você tem, mas não *qual usar*. Este painel responde, em um clique:

- Quanto este modelo **custa** para o tipo de trabalho que você faz (conversa rápida, revisão de artigo, sessão longa de código)?
- Quão **bom** ele é — e segundo **quem**, medido **quando**?
- Existe algo **mais barato que é tão bom** (ou melhor)?

E responde **só para modelos que você pode usar de verdade**: o universo do painel é o catálogo conectado do seu OpenCode. Todo o resto é enriquecimento de dados.

## Recursos

- **Entrada na barra lateral + painel** — clique em **Modelos** na lateral (também no menu `+` e na paleta de comandos). Sem comandos obrigatórios. Na tela de nova conversa (sem sessão roteada, onde os painéis não conseguem abrir), o mesmo conteúdo abre num diálogo modal.
- **Só o seu catálogo** — a lista vem do servidor do seu OpenCode (`/api/model`), igual ao seletor do app. Artificial Analysis, LMArena, OpenRouter e models.dev nunca adicionam modelos; só enriquecem os que você tem.
- **Categorias claras** — abas **Novos / Todos / Gratuitos / Pagos por uso / Assinatura-plano / Favoritos / Locais** (as que ficam sem modelos somem da barra). Só entram na lista os modelos conectados, então o selo `CONECTADO` seria redundante. O topo do card fica enxuto: apenas `NOVO` (lançamentos dos últimos 15 dias), `GRATUITO`, `LOCAL` / `EMBEDDING` e contagem de ofertas / `Também pago` / `Também grátis`. Classe de preço, encaixe no cenário, evidência compacta (`evid. alta · n=…`) e fronteira eficiente ficam no quadro lateral, nas notas ou nos Critérios — nunca amontoados no topo.
- **Filtro de provedor em tags** — cada clique no menu **Provedor** inclui ou exclui um provedor, e cada seleção vira uma **tag** visível ao lado do dropdown: inclusões restringem a lista, tags **vermelhas** ocultam; clique na tag para inverter o modo e no ✕ para removê-la — quantas quiser, do formato que quiser (ex.: só OpenRouter, ou OpenRouter menos Google). A filtragem corta a lista atual combinada com busca, contexto mínimo, ferramentas e visão; o botão **Filtros** conta o que está ativo e o estado persiste entre sessões.
- **Modelos locais do Ollama** — ao abrir o painel e em **Atualizar dados**, o plugin consulta o Ollama local (`http://localhost:11434`, via `/api/tags` e `/api/show`). Os modelos instalados aparecem tanto na aba **Todos** (com selo `LOCAL`, nunca `GRATUITO`) quanto na aba **Locais** — com nota de privacidade (rodam na sua máquina; nada sai do computador), contexto real e suporte a ferramentas do próprio Ollama. A nota herdada do fallback é só exibição e não entra na recomendação nem na fronteira eficiente da lista principal. Variantes do mesmo modelo com janelas diferentes (ex.: `bonsai-2.5:27b` e `bonsai-2.5:27b-32k`) são **um item** com as variantes listadas; modelos de embedding (ex.: `qwen3-embedding`) entram com selo `EMBEDDING`, nunca como conversa. **Fallback de ranking via mapa manual**: se o nome exato do modelo local não casa com uma fonte de benchmark, um pequeno mapa editável (`plugin/manual/local-fallback.json`) pode declarar um modelo-base (ex.: `bonsai-2.5:27b` → `Qwen3.8-27B`). A nota do modelo-base é exibida como **referência** com selo visível — "ranking herdado de Qwen3.8-27B — modelo local modificado/quantizado (IQ2_M), desempenho real abaixo desta referência" — e **confiança baixa** declarada. A nota herdada **não entra** na recomendação nem na fronteira eficiente da lista principal; é só exibição na aba Locais. Sem entrada no mapa, o cartão continua com "**sem dados de ranking**" e um alerta convida a editar o mapa. Sem Ollama rodando, nada muda e nenhum erro aparece.
- **Um cartão por família de modelo** — o mesmo modelo com oferta grátis e paga, ou em vários provedores (OpenRouter, OpenCode, NVIDIA…), vira um único cartão com seletor **Ofertas**: preço, limites, id e nota seguem sempre a oferta escolhida. No gratuito, os limites ficam no quadro lateral e o preço zero aparece discretamente no rodapé do cartão.
- **Grátis de verdade (free tier)** — além do preço zero do catálogo, uma regra manual revisada (`plugin/manual/freeConfig.js`) marca como `GRATUITO` os modelos que são gratuitos no free tier do provedor: **todos os do NVIDIA NIM** e a lista explícita do **Google AI Studio** (Flash, Flash-Lite, Helium, Hydrogen, Gemma…). O preço listado continua visível como referência da API paga; os avisos redundantes de "sujeito a limites / trial" foram removidos dos cartões. **Verificação automática**: uma vez por dia (e em **Atualizar dados**) as regras são comparadas com duas listas públicas ([Free-LLM](https://github.com/nejib1/Free-LLM) e [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding), ambas MIT); só o que mudou é confirmado com as suas chaves (`GOOGLE_AI_STUDIO_API_KEY` / `NVIDIA_API_KEY` — uma chamada real de 1 token por candidato prova o free tier; na NVIDIA a lista `/v1/models` só descarta os que já saíram da API; candidato que não é de chat prova por embedding e, sem prova, é presumido gratuito — presunção rotulada, que nunca vira ajuste) e confirmado vira ajuste local salvo no cache — o `freeConfig.js` nunca é reescrito. Um modelo só conta como "saiu" se a fonte o listava na conferência anterior (as listas são curadas), e o que já foi confirmado uma vez não é sondado de novo enquanto nada mudar. **Escopo**: só entra na conferência o modelo que está no catálogo utilizável (selecionável) do seu OpenCode — um id citado só por lista externa nunca vira candidato nem exclui modelo não-chat para todo mundo. Sem chave ou com resposta inconclusiva, a regra atual é mantida, o botão **Atualizar dados** ganha um ponto de aviso piscando e o aviso mostra o motivo; após **3 conferências inconclusivas seguidas** (contador salvo no cache entre aberturas) o modelo passa a ser presumido gratuito sem ajuste local, e aviso e bolinha somem — se a fonte ou a regra mudar, ele volta a ser sondado.
- **Custo em cenários reais** — quatro predefinições (conversa curta, artigo ou relatório, documento longo, sessão longa de código) com **tokens de entrada/saída ajustáveis**, faixas de preço por contexto aplicadas automaticamente, US$ **e** valor aproximado em reais com cotação manual.
- **Encaixe no cenário** — só os alertas úteis (`LIMITADO / INVIÁVEL / LIMITES ?`) aparecem no quadro lateral; `VIÁVEL` foi removido porque a maioria dos modelos é viável e os parâmetros do cenário são pobres. Inviáveis continuam saindo da recomendação e da fronteira eficiente **daquele cenário**, mas permanecem na listagem e nos detalhes.
- **Desempenho em destaque no subcard** — o quadro lateral, mais largo, mostra `Geral / Escrita / Código / Agente / Docs` com valores e mini barras, além da nota do perfil, tok/s e TTFT na parte de baixo.
- **Confiança da evidência** — `alta / moderada / baixa / não informada` a partir da amostra que a fonte realmente publica (votos/sessões da LMArena) e da idade da medição. É uma **heurística declarada**, exibida de forma compacta no rodapé do quadro lateral (`evid. alta`), sem a quantidade de amostras redundante: o painel nunca inventa amostra, intervalo de confiança ou precisão.
- **Capacidades em destaque** — uma linha compacta e destacada coloca `Capacidades` à esquerda e `Ferramentas / Visão / Raciocínio` + variantes na mesma linha. O botão `Copiar ID` foi removido (o ID pode ser selecionado diretamente no painel) e a linha de preço gratuito fica logo acima dos botões, dentro da coluna esquerda, deixando o card mais curto.
- **Preço com origem** — precedência *catálogo do OpenCode → OpenRouter → models.dev* (somente pelo mesmo id, nunca por nome parecido), origem visível no cartão/detalhe e aviso quando duas fontes divergem. Preço zero real, preço desconhecido e preço variável de roteador continuam três coisas diferentes.
- **Benchmarks com fonte e data** — as notas 0–100 são percentis dentro de cada fonte, nunca inventadas. Modelos sem correspondência confiável mostram "Sem benchmark".
- **6 perfis × 7 ordenações** — redação de textos, programação, agente no projeto, pesquisa e documentos longos, tarefa rápida e barata (mais o equilíbrio geral)… ordenando por Recomendado, Desempenho, Custo-benefício, Menor custo, Mais recente, Contexto ou Velocidade.
- **Menus que crescem com o conteúdo** — os cinco seletores do painel (Provedor, Perfil, Ordenar, Cenário e Contexto mínimo) abrem como menus próprios com **todas as opções visíveis de uma vez**, sem rolagem; só uma lista enorme ganha altura limitada.
- **Recomendado com motivo** — cada cartão explica em uma linha por que está ali, e a fórmula completa está a um clique (Critérios / Ajuda).
- **Fronteira eficiente** — modelos que ninguém supera em qualidade e custo aparecem na lista dos Critérios (sem selo extra no topo do card).
- **Comparação de 2–3 modelos** lado a lado, com mini barras de nota.
- **Tela de detalhes** — faixas de preço, preço de cache, contexto/saída com fontes, capacidades, variantes de raciocínio, linhas brutas de benchmark e o nome exato casado em cada fonte.
- **Usar este modelo** — com diálogo de confirmação, troca o modelo do compositor da sessão ativa (e a variante de raciocínio).
- **Interface bilíngue** — português e inglês, com seletor no cabeçalho; a formatação de números acompanha o idioma.
- **Rápido e funciona offline** — cache local abre na hora; as fontes atualizam no máximo uma vez por dia (ou sob demanda em **Atualizar dados**); se uma fonte cai, o último cache bom é mantido e o painel avisa a idade dos dados. O link **Mais detalhes** ao lado da data abre a tela **Atualização de dados**: data da gravação, estado de cada fonte (com as datas) e o relatório da última execução — as tags por fonte saíram do topo para ficar o cabeçalho enxuto (busca em toda a horizontal; Perfil, Ordenar, Cenário de custo, Filtro e Provedor com as tags numa linha só, com quebra automática; **Critérios** ao lado de **Mais detalhes**).
- **Zero dependências**, sem telemetria, sem scraping, sem contas.

## Capturas de tela

| Lista (português) | Lista (English) |
| --- | --- |
| ![Lista PT](docs/screenshots/pt-list.png) | ![Lista EN](docs/screenshots/en-list.png) |

| Detalhes do modelo | Comparação | Ajuda e fontes |
| --- | --- | --- |
| ![Detalhes](docs/screenshots/en-detail.png) | ![Comparação](docs/screenshots/en-compare.png) | ![Ajuda](docs/screenshots/en-help.png) |

## Como o ranking funciona (resumo)

1. Cada número bruto vira um **percentil (0–100) dentro da própria fonte** — posição de Elo na LMArena, índice de inteligência na Artificial Analysis.
2. Os percentis se combinam em cinco dimensões: **geral, escrita, código, agente e documentos** (pesos renormalizados sobre as fontes disponíveis para cada modelo).
3. Os perfis ponderam as dimensões (ex.: *Redação de textos* = 70% escrita + 30% geral).
4. **Recomendado** = 80% qualidade do perfil + 20% economia (50% + 50% em *Tarefa rápida e barata*). A economia favorece gratuitos e pagos baratos, usando a mediana dos custos pagos no seu cenário.
5. **Custo-benefício** = qualidade ÷ (1 + custo ÷ mediana) para pagos; gratuitos e assinatura não são penalizados.
6. A **fronteira eficiente** destaca os modelos que ninguém domina em custo + qualidade.
7. Antes de tudo, o **encaixe do cenário** é verificado contra a janela de contexto e o limite de saída máxima: modelos inviáveis não ganham recomendação nem lugar na fronteira naquele cenário (a nota de desempenho é mantida para a ordenação **Desempenho**) e limites desconhecidos aparecem como “limites desconhecidos”, sem serem presumidos compatíveis.

A fórmula completa — com todos os pesos, as regras de encaixe, a heurística de confiança da evidência e as regras de casamento de nomes — está em [`docs/formula.md`](docs/formula.md) e dentro do painel (telas **Critérios** e **Ajuda**).

## Fontes de dados

| Fonte | O que fornece | Precisa de chave? |
| --- | --- | --- |
| **Servidor do seu OpenCode** (`/api/model`) | A lista real de modelos conectados, preço em faixas, limites de contexto/saída, capacidades | Não (local) |
| [Artificial Analysis](https://artificialanalysis.ai) | Índice de inteligência, velocidade (tokens/s), TTFT | Sim — chave gratuita, 100 requisições/dia (o painel usa 5/dia) |
| [Leaderboard LMArena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) (via servidor de datasets público do Hugging Face) | Preferência humana (Elo) em geral / escrita criativa / código / webdev, score de agente, documentos | Não (token do HF é opcional) |
| [API pública do OpenRouter](https://openrouter.ai/models) | Preços públicos (entrada, saída, cache e faixas de `min_prompt_tokens`), contexto anunciado, suporte a ferramentas/visão, aliases `~latest` — preço complementar quando o catálogo não informa (só pelo mesmo id) e conferência de divergências | Não (chave opcional aumenta limites) |
| [models.dev](https://models.dev) | Terceira fonte de preço, contexto e capacidades dos mesmos IDs do catálogo — só entra quando catálogo e OpenRouter não têm informação confiável | Não |
| **Ollama local** (`http://localhost:11434`, endpoints `/api/tags` e `/api/show`) | Modelos instalados na sua máquina (aba **Locais**): contexto real, capacidades (ex.: suporte a ferramentas), parâmetros, quantização, tamanho em disco e datas — custo US$ 0 | Não (local; opcional — sem Ollama, nada muda) |
| [Free-LLM](https://github.com/nejib1/Free-LLM) (`data/providers.json`, MIT) + [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding) (`registry.yaml`, MIT) | Listas de modelos gratuitos do Google AI Studio e da NVIDIA NIM, usadas para detectar mudanças nas regras de free tier | Não (a *confirmação* de mudanças usa as chaves Google/NVIDIA abaixo) |

- **Cache**: tudo fica em cache local, na pasta de dados do próprio plugin. Cada fonte atualiza **no máximo uma vez por dia** na abertura; **Atualizar dados** força agora. Um snapshot embutido da LMArena (24/12/2026) serve de reserva até a primeira coleta. A conferência do free tier segue o mesmo prazo de 24 h, baixa as duas listas em paralelo e só sonda os modelos que mudaram (concorrência limitada, timeout curto, sem tentativas repetidas). O Ollama local usa janela curta: é reconferido ao abrir o painel (no máximo a cada 15 min) e sempre em **Atualizar dados**; sem resposta, a aba Locais simplesmente não existe.
- **Falhas nunca apagam dados bons**: se uma fonte falha, o cache anterior é mantido, e os selos de status / a Ajuda dizem exatamente o que falhou e por quê.
- **Nada é presumido**: precedência de preço, limites de contexto/saída desconhecidos e confiança da evidência são regras declaradas (ver [`docs/formula.md`](docs/formula.md)); quando a fonte não publica algo, o painel mostra “não informado” em vez de preencher a lacuna.
- **Créditos**: dados de inteligência e velocidade por [Artificial Analysis](https://artificialanalysis.ai); dados de preferência humana do leaderboard da [LMArena](https://lmarena.ai). Preços do OpenRouter/models.dev podem mudar sem aviso.

## Instalação

Requisito: [OpenCode Desktop](https://opencode.ai) (contrato de plugin GUI 1.22+).

1. Clone ou baixe este repositório em qualquer pasta, ex. `C:\IA\opencode-models-panel`.
2. Acrescente a pasta do plugin ao `opencode.jsonc` global (normalmente `~/.config/opencode/opencode.jsonc`):

```jsonc
{
  "plugins": ["C:\\IA\\opencode-models-panel\\plugin"]
}
```

3. Reinicie o OpenCode Desktop. Na primeira execução o app pede para habilitar o plugin e lista as permissões: `network` (as APIs públicas acima) e `secrets` (guardar suas chaves no cofre do sistema).
4. Clique em **Modelos** na barra lateral.

## Integrações e chaves de API (opcional, mas recomendado)

O painel funciona de fábrica com dados públicos. Estas **integrações opcionais** o deixam melhor:

| Chave | Desbloqueia | Onde conseguir |
| --- | --- | --- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | Índice de inteligência + velocidade/TTFT (única chave que adiciona *dados novos*) | [artificialanalysis.ai](https://artificialanalysis.ai) — tier gratuito, 100 requisições/dia |
| `HUGGING_FACE_TOKEN` | Limites um pouco maiores ao coletar o leaderboard LMArena | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) |
| `OPENROUTER_API_KEY` | Limites maiores na API pública do OpenRouter | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| `GOOGLE_AI_STUDIO_API_KEY` | Confirmação de mudanças no free tier do Google AI Studio (sem chave, a conferência só compara as listas e avisa) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — gratuita, sem faturamento anexado |
| `NVIDIA_API_KEY` | Confirmação de mudanças no free tier da NVIDIA NIM | [build.nvidia.com](https://build.nvidia.com) — chave gratuita do programa de desenvolvedores |

**Como configurar:**

1. Copie `plugin/secrets/secrets-import.example.json` para `plugin/secrets/secrets-import.json`.
2. Cole suas chaves entre as aspas.
3. Reabra o OpenCode. O plugin copia os valores para o **cofre seguro do sistema** (Windows Credential Manager / Keychain do macOS) pelo serviço de segredos do OpenCode; o arquivo local nunca é apagado, enviado a lugar nenhum nem commitado (está no `.gitignore`).

A tela Ajuda só mostra **configurada / não configurada** — nunca o valor. Nenhuma chave vai para cache, logs ou relatórios. Detalhes completos em [`docs/fontes.md`](docs/fontes.md).

## Privacidade

- Sem telemetria, sem scraping, sem contas. Só requisições `GET` aos endpoints públicos listados acima.
- Sua lista de modelos fica na sua máquina (cache local na pasta de dados do plugin).
- As chaves ficam no cofre do sistema (ou, como reserva, no arquivo local ignorado pelo Git).
- "Usar este modelo" só troca o modelo do compositor da sessão ativa, após confirmação explícita.

## Desinstalar

Desligue em **Configurações › Plugins**, ou remova a entrada da lista `plugins` do `opencode.jsonc`, ou apague a pasta. Os dados do plugin (cache) podem ser apagados de `plugin-data/modelos` — nada mais fica para trás.

## Desenvolvimento

```bash
node tests/run-tests.js   # 131 testes de unidade (classificação, preços, limites/encaixe, confiança da evidência, ranking, cache, fontes, verificação automática de free tier, filtro de provedor em tags, modelos locais do Ollama, render da interface)
node tests/smoke.js       # revisão completa sobre o cache local real: todos os perfis × ordenações × cenários
```

Contribuições são bem-vindas — veja [CONTRIBUTING.md](CONTRIBUTING.md). Um novo idioma é um objeto de strings em `plugin/core/i18n.js`.

## Licença

[MIT](LICENSE) — com atribuição explícita a [Artificial Analysis](https://artificialanalysis.ai), [LMArena](https://lmarena.ai)/Hugging Face, [OpenRouter](https://openrouter.ai) e [models.dev](https://models.dev) pelos dados públicos que este painel exibe.
