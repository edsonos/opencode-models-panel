# Fontes de dados, atualização e privacidade

## Universo do painel

A lista tem **somente** os modelos do catálogo conectado e habilitado do OpenCode do usuário (o mesmo que o seletor de modelos do app usa; entradas `enabled: false` ficam fora, por isso o selo "CONECTADO" foi removido por redundância). As demais fontes só enriquecem esses modelos — nenhuma delas adiciona linhas ao painel. Os modelos instalados no **Ollama local** aparecem tanto na aba **Todos** (selo `LOCAL`, sem `GRATUITO` e sem linha de custo) quanto numa aba própria, **Locais** (nota de privacidade e contexto/capacidades vindos do próprio Ollama), sem entrar na recomendação nem na fronteira eficiente.

## Fontes

| Fonte | Para que serve | Endpoint | Frequência / limite |
| --- | --- | --- | --- |
| Catálogo do OpenCode | Lista real de modelos conectados, preço em faixas, contexto, saída, capacidades, variantes | Serviço `Server.RequestAsync("GET", "/api/model")` (servidor local); se indisponível, `Models.List()`; se ainda vazio, captura embutida de 26/12/2026 | 1 requisição local por atualização |
| OpenRouter API | Preços públicos (entrada, saída, cache e faixas de `min_prompt_tokens`), contexto anunciado, capacidade de ferramentas/visão, aliases de modelos `~...-latest`; preço complementar quando o catálogo não informa (sempre pelo mesmo id) e conferência de divergências | `https://openrouter.ai/api/v1/models` | 1 requisição; funciona sem chave (a chave melhora o limite) |
| models.dev | Terceira fonte de preço, contexto e capacidades dos mesmos IDs do catálogo — só entra quando catálogo e OpenRouter não têm informação confiável (entrada **e** saída) | `https://models.dev/api.json` (baixado e filtrado para os IDs necessários antes de guardar) | 1 requisição (~7,5 MB) |
| Artificial Analysis | Índice de inteligência, índices de código/agente (hoje nulos), velocidade média de saída e TTFT | `https://artificialanalysis.ai/api/v2/language/models/free?page=N` (5 páginas de 200), cabeçalho `x-api-key` | 5 requisições; limite gratuito de 100/dia por chave. Crédito obrigatório: Artificial Analysis (https://artificialanalysis.ai) |
| LMArena | Preferência humana por categoria (geral, escrita criativa, código, webdev, agente, documentos) | `https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=...&split=latest&where=...` (19 páginas de 100) | 19 requisições; token do Hugging Face é opcional; retry com espera em HTTP 429 |
| Ollama local | Modelos instalados na sua máquina (aba **Locais**): contexto real, capacidades (ex.: suporte a ferramentas), parâmetros, quantização, tamanho em disco e data de modificação | `http://localhost:11434/api/tags` (lista) e `POST http://localhost:11434/api/show` (detalhe por modelo) | 1 + N requisições locais (sem cota e sem chave); reconferido ao abrir o painel no máximo a cada 15 min e sempre em **Atualizar dados**; sem resposta = “sem Ollama”, **nunca** um erro |
| Free-LLM + awesome-free-ai-coding | Listas públicas de modelos gratuitos do Google AI Studio e da NVIDIA NIM, usadas pela verificação automática das regras de free tier | `https://raw.githubusercontent.com/nejib1/Free-LLM/main/data/providers.json` e `https://raw.githubusercontent.com/mvalentsev/awesome-free-ai-coding/main/registry.yaml` | 2 requisições em paralelo por conferência (timeout de 15 s), no máximo 1 por dia; ambas MIT |

## Como as fontes são combinadas

- **Precedência de preço** (sempre para o **mesmo id**, nunca por semelhança de nome): catálogo do OpenCode → OpenRouter → models.dev. O models.dev só entra quando os dois anteriores não têm preço confiável, e só se tiver **entrada e saída** — preço ausente continua “não informado”, nunca vira US$ 0. O detalhe mostra a origem e o painel avisa quando as fontes divergem.
- **Preço zero real** (todas as faixas em 0), **preço desconhecido** e **preço variável de roteador** são coisas distintas na classificação e nos selos.
- **Limites (contexto/saída)**: vale o catálogo do OpenCode; se ele não informar, valem OpenRouter e models.dev, com a fonte indicada. Quando nenhuma fonte informa, o painel marca “limites desconhecidos” em vez de presumir compatibilidade.
- **Benchmarks e confiança**: a LMArena publica amostra (votos/sessões) por linha e é a única fonte que sustenta um nível de confiança; a Artificial Analysis não publica amostra por modelo, por isso aparece como “não informada”. As regras estão em [`formula.md`](formula.md) (seções 5 e 6) e são heurística declarada, não estatística formal.
- Nenhuma fonte externa adiciona modelos ao painel: a lista é sempre a do catálogo conectado.
- **Layout dos cartões**: o topo traz só `NOVO`, `GRATUITO` (quando aplicável), `LOCAL`/`EMBEDDING` e contagem/tipo de ofertas. O subcard à direita (mais largo) reúne valor/contexto, o detalhamento visual de `Geral / Escrita / Código / Agente / Docs` com mini barras, e no rodapé a nota do perfil, `tok/s`/TTFT e a evidência compacta (`evid. alta`, sem `n=`). O selo `VIÁVEL` e o botão `Copiar ID` foram removidos; só alertas úteis de encaixe (`LIMITADO / INVIÁVEL / LIMITES ?`) aparecem. `Capacidades` fica numa linha compacta à esquerda das tags `Ferramentas / Visão / Raciocínio / variantes`. Avisos redundantes de limites/quotas de free tier (Google/NVIDIA), "CONECTADO", custo de modelos locais, roteador, plano e preço não informado foram removidos; permanecem apenas avisos de informação não duplicada (indisponibilidade, divergências de contexto/preço, privacidade local, nota de embedding e fallback herdado).
- **Modelos locais (Ollama)**: aparecem na aba **Todos** (selo `LOCAL`, sem `GRATUITO`, sem linha de custo) e na aba **Locais**, com benchmarks casados pelo nome-base com as mesmas bases do catálogo (chaves exatas; ver seção 10 da [`formula.md`](formula.md)). 
  - **Fallback via mapa manual**: se o nome exato não casar, um pequeno mapa editável (`plugin/manual/local-fallback.json`) pode declarar um modelo-base de benchmark (ex.: `bonsai-2.5:27b` → `Qwen3.8-27B`). A nota do modelo-base é exibida como **referência** com selo explicativo ("ranking herdado de…", confiança baixa declarada) e **não entra** na recomendação nem na fronteira eficiente — é só exibição nos cartões locais.
  - Sem entrada no mapa, o cartão mostra “sem dados de ranking” e um alerta convida a editar o mapa.
  - Variantes agrupadas (ex.: `bonsai-2.5:27b` e `:27b-32k`) herdam pelo mesmo item, sem duplicar o selo.
  Velocidade e TTFT ficam de fora de propósito (a AA mede no hardware dos provedores, não na sua GPU) e o filtro de provedor não se aplica a eles (todos são do Ollama).
- **Free tier**: as duas listas externas são comparadas com a regra vigente (`freeConfig.js` + ajustes locais já salvos), restringindo-se ao **catálogo utilizável** do painel (modelos selecionáveis no OpenCode da pessoa, `enabled !== false`) — um id citado só por lista externa nunca vira candidato nem exclui modelo não-chat para todo mundo. Só os modelos do catálogo que **entraram, ficaram divergentes ou saíram** viram candidatos — os iguais nunca são testados de novo. Um modelo só conta como **saiu** se a fonte o listava na conferência **anterior** (as listas são curadas, subconjuntos do free tier: mera ausência não é evidência de saída), e um candidato já confirmado uma vez por sonda não volta a ser sondado nem gera pendência enquanto a situação não mudar. Na confirmação, o Google recebe **uma** chamada mínima (1 token) por candidato; na NVIDIA, **duas etapas**, só para os candidatos: uma consulta à lista de modelos (`/v1/models`) descarta os que já saíram da API e, para os que continuam listados, **uma chamada real de 1 token prova a gratuidade** — a lista da NIM mantém ids antigos, então presença nela, sozinha, não prova nada. Candidato que não aceita chat (modelo de embedding/imagem) tenta uma chamada de embedding — uso real que prova a gratuidade; sem essa prova, é **presumido** gratuito: a regra fica, a presunção é rotulada como tal (nunca como prova), nunca vira ajuste local e o relatório da atualização diz quantos foram presumidos. Confirmado vira ajuste local no cache; inconclusivo mantém a regra atual e fica pendente (ponto piscando em **Atualizar dados** e motivo visível no aviso/relatório, com contagem de tentativas salva no cache) até a conferência seguinte. Após **3 conferências inconclusivas seguidas** para a mesma situação, o modelo passa a ser **presumido gratuito** (presunção rotulada em `freeVerify.resolved`, sem ajuste local e sem excluir o modelo): aviso e bolinha somem e, se a fonte ou a regra mudar, ele volta a ser sondado.

## Atualização e cache

- Tudo fica em um cache local (`plugin-data/modelos/cache.json`), no máximo 100% local ao plugin.
- Na abertura, o painel herda o cache da última atualização (com a data exibida) e só atualiza automaticamente uma fonte se o último **sucesso** dela tiver mais de 24 h. A leitura do cache tem retentativas curtas para não abrir vazio enquanto o diretório de dados é montado. Uma falha recente (menos de 30 min) não é repetida automaticamente para não insistir em fonte fora do ar.
- O prazo é avaliado **somente na abertura**: se o OpenCode permanecer aberto e virar o dia, nada é atualizado nem aparece aviso de "vencido" até a próxima abertura. O usuário pode forçar quando quiser pelo botão **Atualizar dados**.
- O botão **Atualizar dados** força todas as fontes agora, mostra o progresso e um relatório por fonte (também visível na Ajuda) e leva a rolagem da lista ao topo sem alterar aba, busca nem filtros.
- Se uma fonte falhar (fora do ar, HTTP 429, tempo esgotado, sem chave), **o cache bom anterior é mantido** e o painel avisa a idade dos dados e o motivo. Sem internet, o painel continua útil com o último cache.
- Tempos máximos por fonte na atualização: OpenRouter 25 s, models.dev 60 s, AA 65 s, LMArena 60 s, listas de free tier 15 s (sondas de confirmação: 12 s), Ollama local 4 s para a lista + orçamento de 10 s para os detalhes.
- O **Ollama local** segue janela própria e curta (15 min): é reconferido ao abrir o painel e sempre em **Atualizar dados**, sem esperar as 24 h das fontes remotas. Sem resposta, o cache bom anterior é mantido, o relatório mostra **SEM OLLAMA** (nunca “falhou”) e a aba **Locais** simplesmente não existe.
- A LMArena também tem um snapshot embutido de 24/12/2026 usado apenas como reserva quando ainda não há cache coletado.
- A **conferência do free tier** roda em paralelo à atualização normal (não atrasa a abertura), segue o mesmo prazo de 24 h, baixa as duas listas em paralelo e só sonda o que mudou (concorrência de 2 sondas, timeout de 12 s, sem tentativas repetidas). Se as duas listas caírem, o estado anterior (ajustes, pendências e confirmações) é mantido.

## Chaves de API

- `ARTIFICIAL_ANALYSIS_API_KEY` — necessária para a Artificial Analysis.
- `HUGGING_FACE_TOKEN` — opcional; enviada como `Authorization: Bearer` ao servidor de datasets do Hugging Face.
- `OPENROUTER_API_KEY` — opcional; enviada como `Authorization: Bearer` à API pública do OpenRouter.
- `GOOGLE_AI_STUDIO_API_KEY` — opcional; usada só para confirmar mudanças detectadas no free tier do Google AI Studio (sem ela, a conferência compara as listas e avisa que a confirmação ficou pendente).
- `NVIDIA_API_KEY` — opcional; usada só para confirmar mudanças detectadas no free tier da NVIDIA NIM.

As chaves ficam na pasta local de segredos do projeto: `plugin/secrets/secrets-import.json` (o sandbox do OpenCode só permite ao plugin ler arquivos dentro da própria pasta do plugin). Ao abrir, o plugin copia os valores para o cofre seguro do sistema operacional (Windows Credential Manager), pelo serviço `Secrets` do OpenCode, no namespace do plugin. O arquivo local não é apagado. Se o cofre não estiver disponível, o plugin usa o próprio arquivo local. O painel mostra apenas “configurada / não configurada”.

Nenhuma chave é gravada no cache, em relatórios, em logs do plugin ou em mensagens de erro. Erros de rede são reduzidos a códigos como “HTTP 429” ou “chave recusada”.

O arquivo legado `plugin-data/modelos/secrets-import.json` continua sendo aceito e é apagado depois de importado com sucesso. Também existe suporte de leitura a `secrets-fallback.json` (mesmo formato) em `plugin-data/modelos/`.

> Se você colou suas chaves em uma conversa de chat, considere rotacioná-las nos sites dos provedores depois. Não compartilhe a pasta `plugin/secrets`.

## Dados manuais (revisáveis)

- `plugin/manual/aliases.js` — correspondências de nomes revisadas à mão (com nota e confiança). Gerado a partir de `aliases.json`.
- `plugin/manual/planConfig.js` — provedores de assinatura/plano; só tem efeito se aparecerem no catálogo conectado.
- `plugin/manual/freeConfig.js` — regras manuais de gratuidade por free tier (Google AI Studio e NVIDIA); faz o modelo aparecer como GRATUITO mesmo quando o catálogo lista o preço de referência da API paga. **Nunca é reescrito**: mudanças confirmadas pela verificação automática ficam como ajustes locais em `cache.json` (`freeVerify.overrides`) e são somadas à regra na hora de classificar.
- `plugin/manual/lmSnapshot.js` — snapshot embutido da LMArena (reserva).
- `plugin/manual/seed.js` — captura embutida do catálogo conectado (reserva quando o servidor local não responde).
- Cotação US$→R$ e premissas de tokens: ajustadas no painel.

## Privacidade

- Não há login, scraping ou uso de fontes com senha.
- Só os endpoints públicos listados acima são chamados; nenhum dado do usuário é enviado para fora (as requisições GET descritas e, apenas quando a verificação de free tier detecta uma mudança e há chave, uma consulta GET à lista de modelos da NVIDIA e uma chamada POST mínima por candidato — 1 token, ou 1 texto de embedding — sem conteúdo de conversas). A chave do Google vai no cabeçalho `x-goog-api-key`, nunca na URL; a da NVIDIA no cabeçalho `Authorization`.
- A consulta ao **Ollama local** fica em `http://localhost:11434` (na sua própria máquina): `GET /api/tags` e `POST /api/show` com o nome do modelo. Nada é enviado para fora do computador e nenhum dado de conversa é lido — só metadados dos modelos instalados.
