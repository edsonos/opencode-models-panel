# Fórmula do ranking do painel Modelos

A mesma explicação aparece no painel, no botão **Critérios** e na tela **Ajuda**.
Nenhuma nota é inventada: quando um modelo não tem correspondência confiável nas bases de benchmark, o painel tenta a herança de cobertura por regra (seção 10.1); só se não houver origem segura ele fica **Sem benchmark** e vai para o fim das ordenações por qualidade.

## 1. Percentis (notas de 0 a 100)

Cada número bruto vira um percentil dentro da própria base:

- **Artificial Analysis (AA)**: índice de inteligência (`artificial_analysis_intelligence_index`), velocidade média de saída (`performance_v3.mean_output_tokens_per_second`) e, quando existirem, índices de código e agente. O percentil é calculado entre todos os modelos da base que têm aquele número.
- **LMArena**: posição (rank) publicada em cada categoria do leaderboard: geral, escrita criativa, código, webdev, agente e documentos. Percentil = `100 × (N − posição) ÷ (N − 1)`, em que N é o total de modelos da categoria.
- Para modelos que aparecem com várias variantes (ex.: "GPT-6.3 Astra (Low)", "(Max)", "(Xhigh)"), o painel escolhe a variante de **maior índice de inteligência** (ou, se não houver, a de maior velocidade) e mostra qual foi usada na tela de detalhes.

## 2. Dimensões

| Dimensão | Composição (pesos renormalizados só sobre as fontes disponíveis para o modelo) |
| --- | --- |
| Geral | 70% LMArena geral + 30% AA inteligência |
| Escrita | LMArena escrita criativa |
| Código | LMArena código (35) + LMArena webdev (20) + LMArena agente (25) + AA código (10) + AA agente (10) |
| Agente | LMArena agente (60) + AA agente (40) |
| Documentos | LMArena documentos |

Hoje (26/12/2026) os índices de código e agente da AA vêm nulos na API v2 gratuita, então na prática a dimensão Código usa LMArena código + webdev + agente, e a dimensão Agente usa só LMArena agente. Se a AA passar a preencher esses índices, eles entram automaticamente.

## 3. Perfis

| Perfil | Pesos |
| --- | --- |
| Equilíbrio geral | geral 100% |
| Redação de textos | escrita 70% + geral 30% |
| Programação | código 90% + geral 10% |
| Agente no projeto | agente 75% + código 25% |
| Pesquisa e documentos longos | documentos 60% + geral 40% |
| Tarefa rápida e barata | geral 100% (a recomendação é que passa a pesar a economia em 50%) |

**Qualidade do perfil** = média ponderada das dimensões disponíveis (pesos renormalizados).

> Perfis antigos removidos da lista pública — *Revisão literária pesada* e *Artigo/Substack* — continuam válidos nas preferências salvas, apontando para **Redação de textos**.

## 4. Custo no cenário

Cenários padrão (tokens de entrada / saída, ajustáveis):

| Cenário | Entrada | Saída |
| --- | --- | --- |
| Conversa curta | 2.000 | 500 |
| Artigo ou relatório | 20.000 | 4.000 |
| Documento longo | 60.000 | 12.000 |
| Sessão longa de código | 400.000 | 80.000 |

- Preço em US$ por 1 milhão de tokens; a faixa de contexto é escolhida pelo **total de tokens de entrada** (ex.: acima de 272 mil tokens vale a 2ª faixa).
- `custo = entrada/1.000.000 × preço_entrada + saída/1.000.000 × preço_saída`.
- **Gratuito**: US$ 0 — inclusive quando a gratuidade vem da **regra manual de free tier** (`plugin/manual/freeConfig.js`: NVIDIA = todos os modelos; Google = lista explícita do AI Studio) **somada aos ajustes locais confirmados pela verificação automática** (`freeVerify.overrides` no cache: `addFree` entra, `removeFree` sai, `addUnavailable` marca como fora do ar; a regra `all` da NVIDIA ganha `excludeIds`), caso em que o preço listado fica como referência da API paga. Avisos repetidos de limites/quota do Google e de trial da NVIDIA foram removidos dos cartões (o quadro lateral já mostra `US$ 0` / `gratuito`). **Assinatura/plano**: “no plano”. **Roteador**: “variável” (o roteador escolhe o modelo em cada chamada). **Preço desconhecido**: “não informado” — nunca vira US$ 0. Avisos textuais redundantes de roteador, plano e preço não informado também foram removidos.
- Conversão para reais: `R$ = US$ × cotação manual` (padrão R$ 5,45; ajustável no painel; não é fonte automática).

### 4.1 Precedência de preço

Para o **mesmo id** do modelo (nunca por semelhança de nome):

1. **Catálogo do OpenCode** — o preço que você realmente paga no app;
2. **OpenRouter** — preço público do mesmo id, só quando o catálogo não informa;
3. **models.dev** — última fonte, só quando catálogo e OpenRouter não têm os **dois** preços (entrada **e** saída).

O detalhe mostra a **origem** de cada preço e os cartões marcam “via …” quando o preço veio de fonte complementar. Quando duas fontes do mesmo id discordam em mais de 2% (e mais de US$ 0,0005 por 1M), o painel avisa a divergência em vez de escolher em silêncio. Preço **zero real**, preço **desconhecido** e preço **variável de roteador** continuam sendo coisas diferentes.

### 4.2 Faixas de preço (tiers)

O limiar da faixa é a quantidade de **entrada** da chamada:

- no catálogo do OpenCode o campo é `tier: { type: "context", size }` (vem do models.dev, cujo `when.context` é avaliado contra o tamanho de entrada);
- no OpenRouter é `pricing.overrides[].min_prompt_tokens` (explicitamente de prompt).

Uma faixa com **tipo desconhecido** (`tier.type` diferente de `context`) nunca é aplicada: o painel marca `thresholdKnown = false` e usa a faixa base, sem inventar o significado do limiar.

### 4.3 Cache (leitura/escrita)

As estimativas de custo **não incluem** leitura/escrita de cache por padrão: isso depende do estado do cache em cada chamada. Quando existe preço de cache, o painel mostra o **melhor caso possível** — todo o prompt vindo do cache — e diz a premissa na tela de detalhes. Escrita de cache não é estimada.

## 5. Encaixe do cenário (limites do modelo)

Cada modelo é avaliado contra os limites informados (catálogo → OpenRouter → models.dev) usando a **entrada + saída do cenário ativo**:

| Situação | Regra | Efeito |
| --- | --- | --- |
| **Inviável** | `entrada + saída > janela de contexto`, **ou** `saída > limite de saída máxima` | Sai da recomendação e da fronteira eficiente **daquele cenário**; continua na listagem, nas outras ordenações e nos detalhes |
| **Limitado** | cabe, mas sobra menos de 20% da janela ou da saída máxima (folga curta) | Continua elegível; o alerta no quadro lateral e o motivo avisam |
| **Limites desconhecidos** | algum dos limites não é informado por nenhuma fonte | O painel diz que **não sabe** — a compatibilidade nunca é presumida; o modelo continua nas recomendações |
| **Viável** | cabe com folga de 20% ou mais | Normal; **sem selo/alerta no card** (`VIÁVEL` foi removido por ser redundante para a maioria) |

- O encaixe é **recalculado** sempre que você muda os tokens manualmente ou troca o cenário.
- Um limite desconhecido **nunca** é tratado como compatível (status “LIMITES ?”) nem como inviável: ele só vira aviso.
- Os limites vêm do catálogo do OpenCode; se ele não informar, valem os do OpenRouter e depois do models.dev, com a fonte indicada no detalhe.

## 6. Confiança da evidência (heurística)

**Isto é uma heurística transparente, não estatística formal.** O painel usa só o que a fonte publica e nunca inventa amostra, intervalo de confiança ou precisão.

- **Amostra** = número de votos/sessões publicado (LMArena: `vote_count` / `session_count`).
- **Tamanho**: `n ≥ 5.000` = alta · `1.000 ≤ n < 5.000` = moderada · `1 ≤ n < 1.000` = baixa · sem amostra publicada = **não informada**.
- **Atualidade**: medição com mais de 365 dias cai **um** nível (nunca sobe).
- **Artificial Analysis** não publica amostra por modelo: nível “não informada”, com a data da coleta e a versão do índice como contexto.
- **Confiança geral do modelo** = melhor nível entre as fontes que publicam amostra. No card, aparece de forma compacta no rodapé do quadro lateral (`evid. alta`), sem a quantidade de amostras (`n=`), não no topo.
- **Dado herdado** (seção 10.1): quando só os campos faltantes vêm de um parente próximo, o cartão traz selo visível com origem declarada e fontes; na herança de família a confiança é **baixa** por declaração, e a herança nunca sobrescreve uma medição própria.
- Métricas de fontes diferentes **não são equivalentes**: Elo e score da LMArena medem preferência humana em comparações aos pares; o índice da AA é um composto próprio. Os percentis são calculados dentro de cada base, nunca entre bases. A confiança **não altera** os pesos do ranking.

## 7. Economia, recomendação e custo-benefício

- **Economia**: gratuito = 100; assinatura = 65; roteador = 50; pago = `100 × mediana ÷ (mediana + custo)`, onde a mediana é a dos modelos pagos no cenário escolhido. Sem preço = 20.
- **Recomendado** = `0,80 × qualidade do perfil + 0,20 × economia` (no perfil Tarefa rápida e barata: `0,50 × qualidade + 0,50 × economia`).
- **Custo-benefício** = `qualidade ÷ (1 + custo ÷ mediana)` para pagos; gratuito e assinatura não são penalizados (`fator = 0` e `0,35`). Roteador usa fator 1. Sem benchmark fica de fora.
- Modelos **inviáveis no cenário** ficam com recomendação e custo-benefício nulos, mas mantêm a nota de desempenho (a ordenação por **Desempenho** continua válida para eles).

## 8. Fronteira eficiente

Entre os modelos filtrados com nota e custo numérico (gratuito = US$ 0, pago = custo no cenário), a fronteira eficiente reúne os que **ninguém supera ao mesmo tempo em custo menor ou igual e qualidade maior ou igual** (com pelo menos uma desigualdade). Empates exatos ficam ambos. Planos e roteadores ficam de fora por não terem custo numérico, e modelos **inviáveis no cenário atual** também ficam de fora.

## 9. Ordenações

| Ordenação | Critério |
| --- | --- |
| Recomendado | maior `recomendado` |
| Desempenho | maior `qualidade do perfil` |
| Custo-benefício | maior `custo-benefício` |
| Menor custo | gratuitos, depois assinatura, depois pagos por custo crescente, roteadores por último |
| Mais recente | maior data de lançamento do catálogo; sem data vai para o fim |
| Contexto | maior janela de contexto |
| Velocidade (benchmark) | maior `mean_output_tokens_per_second` da AA; sem dado vai para o fim |
| Tempo de resposta | faixas do selo de saúde: rápida/operacional → lenta → degradada → **Sem dados** no fim; desempate detalhado na seção 12 |

Nas ordenações por qualidade (Recomendado, Desempenho, Custo-benefício), modelos **Sem benchmark** (sem casamento direto nem herança segura) vão para o fim, em ordem alfabética. Modelos inviáveis continuam aparecendo em todas as ordenações (o selo **INVIÁVEL** explica o motivo).

## 10. Correspondência de nomes (aliases)

O nome do catálogo conectado é comparado com as bases nesta ordem:

1. nome-base normalizado (minúsculas, sem acentos/pontuação, sem parênteses);
2. nome sem o sufixo “Free” (variantes gratuitas);
3. alias do OpenRouter (`alias_target`) para modelos `~...-latest`;
4. alias manual revisado em `plugin/manual/aliases.js` (com nota e confiança).

Não há correspondência aproximada automática no casamento direto: gerações diferentes, snapshots diferentes e modos “Pro” **não são unidos**. Para ofertas sem dado, a herança de cobertura por regra (seção 10.1) pode preencher **somente os campos faltantes** a partir de um parente próximo, com selo visível, origem declarada e fail-closed; se nenhuma etapa casar nem herdar com segurança, o modelo fica **Sem benchmark**.

### 10.1 Herança de cobertura (fail-closed)

Aplica-se às ofertas conversacionais do catálogo (não a roteadores nem a especializados não-chat; modelos locais do Ollama usam o mapa manual da seção 10.2). A herança é derivada de regra, sem lista de modelos, e segue esta ordem:

1. **Alias** (`~...-latest`, `-latest` ou equivalente): herda dos campos faltantes do **alvo concreto seguro** — alvo publicado no catálogo do OpenRouter (`alias_target`), validado como concreto, ou correspondência inequívoca de nome entre as ofertas concretas do catálogo. Confiança declarada: `high` para alvo publicado, `medium` para correspondência de nome.
2. **Família/versão**: se ainda faltar qualidade ou velocidade, herda os campos faltantes do **irmão coberto mais próximo** com dado real (LMArena/AA), pela proximidade de prefixo de linha, distância de sufixo de variante (no máximo 2 tokens divergentes, todos da classe de modificadores conhecidos) e penalidade por versão minor. Confiança declarada: **baixa**.

Regras invioláveis:

- **Dado real sempre vence**: a herança nunca sobrescreve valor medido, só preenche campos ausentes.
- **Um nível, sem cascata**: só ofertas com dado real participam como origem; dado herdado nunca vira fonte para outro modelo.
- **Vetos fail-closed**: geração major diferente, alvo versionado sem fonte versionada (salvo alvo concreto publicado), escala declarada divergente (ex.: 8B × 235B), porte/faixa/papel divergente nos dois lados (Small × Large, Flash × Pro, Coder × Chat) ou token divergente fora da classe de modificadores conhecidos não herdam.
- **Alias sem alvo seguro não cai para família**: continua sem dado e registra a justificativa (`no-published-target`, `target-not-concrete`, `ambiguous-name`, `no-covered-sibling`, `excluded`), exibida na tela de detalhes.
- **Selo e origem declarada**: todo dado herdado aparece com selo visível (`dado herdado de <origem> (<fontes>)`, com `· confiança baixa` na herança de família); o hover e os detalhes mostram o nome/id da origem, as fontes (LMArena/AA), a regra aplicada e a confiança declarada. Os campos herdados entram na nota e na recomendação da oferta do catálogo com essa ressalva explícita — diferente do fallback manual dos modelos locais, que é só referência.

### 10.2 Modelos locais do Ollama

Modelos locais do Ollama (aba **Todos**, com selo `LOCAL`, e aba **Locais**) usam o mesmo casamento, sempre pelo nome-base (`bonsai-2.5:27b`, sem a tag da variante), nesta ordem:

1. nome-base normalizado;
2. alias manual revisado (mesma tabela acima);
3. nome-base sem o sufixo de tamanho (`bonsai 2 5 27b` → `bonsai 2 5`) — só entra se as anteriores não casarem.
4. **mapa manual de fallback** (`plugin/manual/local-fallback.json`): se as etapas 1–3 não casarem, consulta-se este arquivo editável. A chave é o nome normalizado do modelo LOCAL (ex.: `bonsai 2 5 27b`), o valor declara o modelo-base de benchmark (**o nome exato que existe nas fontes**, ex.: `Qwen3.8-27B` ou `Muse Glimmer 1.5` — que nas fontes aparece como `Muse Glimmer 1.5 (xhigh)`/`(Xhigh)`), confiança (`baixa`) e nota opcional (ex.: `quantização IQ2_M`). O painel **nunca adivinha** parentesco — só usa o que estiver no mapa.
   - Se houver entrada no mapa e o modelo-base casar nas fontes, a nota é exibida como **referência** com selo: "ranking herdado de Qwen3.8-27B — modelo local modificado/quantizado (IQ2_M), desempenho real abaixo desta referência".
   - **Confiança baixa** é declarada; a nota herdada **não entra** na recomendação nem na fronteira eficiente da lista principal — é só exibição nos cartões locais (aba Todos e aba Locais).
   - Variantes agrupadas (ex.: `bonsai-2.5:27b` e `:27b-32k`) herdam pelo mesmo item, sem duplicar o selo.
   - Sem entrada no mapa, o cartão mantém **“sem dados de ranking”** e um alerta convida a editar o mapa.

Sem correspondência (etapas 1–4), o cartão mostra **“sem dados de ranking”** e nenhuma nota é inventada. Velocidade e TTFT ficam de fora de propósito: a AA mede no hardware dos provedores, não na sua máquina.

## 11. Limitações conhecidas

- A AA mede velocidade por conta própria; o painel apenas exibe a média dela. A cota gratuita é de 100 requisições / 24 h (janela fixa), consumidas a 5 por atualização completa (5 páginas de 200). Em 429 o painel para sem retry, mantém o último cache bom marcado como antigo e aguarda `Retry-After` (ou 24 h se o cabeçalho não vier); com `X-RateLimit-Remaining ≤ 15`, as atualizações automáticas são espaçadas em 6 h. Parar de paginar antes do fim pouparia GETs, mas reduziria a base de percentis usada na seção 1 e tornaria as notas inconsistentes entre atualizações.
- A LMArena mede preferência humana (Elo) e tarefas de agente (score); não é prova objetiva.
- Preço e contexto exibidos são os do catálogo do OpenCode; divergências das demais fontes do mesmo id viram aviso.
- A confiança da evidência é heurística (seção 6) e **não** muda os pesos de nada.
- Preço de cache só entra como melhor caso (seção 4.3).
- Limites desconhecidos são informados, não presumidos (seção 5).
- Herança de cobertura (seção 10.1) é aproximação por regra, não medição da oferta: preenche só campos faltantes, declara origem e confiança baixa na herança de família, e nunca substitui dado real nem inventa dado em caso inseguro.

## 12. Selo de resposta e ordenação por tempo de resposta

O selo no topo do cartão (junto de `NOVO`, `GRATUITO`, ofertas) é **informação do momento**, não entra na nota, na recomendação nem na fronteira eficiente, e não inventa causa ("fila"). Só lê dado público já publicado: **zero sonda ativa**.

**Fontes com cobertura no catálogo:** OpenRouter (`GET /api/v1/models/{author}/{slug}/endpoints`, com `OPENROUTER_API_KEY` opcional para liberar `latency_last_30m.p50`; `GET /api/v1/endpoints/zdr` no rastreio geral) e OpenCode (`https://status.opencode.ai/api/status`, por plano/modelo, mediana de 5 min). NVIDIA, Google e Ollama não publicam essa medição: **Sem dados**, sem estimativa e sem nenhuma requisição.

**Aliases `~...-latest`:** o endpoint de saúde não publica endpoints para o alias, então o painel resolve o alias antes de consultar usando `openrouter.byId[id].alias.slug` (o alvo concreto publicado pelo próprio catálogo do OpenRouter). Só aceita o alvo quando é um `autor/slug` válido, não é outro alias e está presente como modelo concreto no catálogo; vários aliases do mesmo alvo compartilham uma única consulta. Sem alvo confiável, o cartão permanece **Sem dados** — nunca é chutado um modelo da família.

**Agregação (OpenRouter):** a classificação usa a **mediana dos endpoints operacionais** (`status === 0`) — robusta a um endpoint ruim entre vários bons, refletindo o roteamento normal. O hover mostra essa mesma mediana de tempo até o primeiro token (`p50`, ms) e a mediana do uptime geral (`5m`, fallback `30m`). **Degradado** só quando **todos** os endpoints estão degradados **ou** o uptime geral fica abaixo de 95%. OpenCode usa o `status` do breakdown/componente e `speed.ttft` (não publica uptime percentual).

**Limites e justificativa:**

| Selo | Regra | Justificativa |
| --- | --- | --- |
| 🟢 **Resposta rápida** / `Fast response` | TTFT medido ≤ **1,5 s** (ou ≤ **3 s** em modelos marcados como `reasoning`) | 1,5 s é o limite de "resposta imediata" percebida no chat; raciocínio tem trabalho legítimo antes do primeiro token, então o dobro, ainda limitado para não esconder fila |
| 🟢 **Operacional** / `Operational` | Sem TTFT medido (ex.: OpenRouter sem `OPENROUTER_API_KEY`), `status === 0` e uptime ≥ **99%** | Sem latência publicada o painel **nunca** afirma "Resposta rápida"; o hover declara "tempo de resposta indisponível sem chave" |
| 🟡 **Resposta lenta** / `Slow response` | TTFT acima do limite, ou (sem TTFT) uptime entre **95% e 99%** | Faixa intermediária honesta: ainda operacional, mas com espera ou oscilação perceptível |
| 🔴 **Degradado** / `Degraded` | Todos os endpoints degradados, breakdown/componente degradado ou uptime geral < **95%** | Abaixo de 95% na janela curta há falha visível (~1 em 20 requisições) |
| ⚪ **Sem dados** / `No data` | Sem fonte, modelo ausente, feed `stale` ou busca falhou | Nenhum número ou causa inventada |

**Ordenação "Tempo de resposta"** (do mais rápido ao degradado; "Sem dados" vai para o fim **só nesta ordenação**, sem punição nas demais):

1. Faixas: rápida/operacional → lenta → degradada → sem dados;
2. Dentro de rápida/lenta: TTFT crescente; quando não há TTFT, uptime decrescente (5m, depois 30m); depois ordem alfabética;
3. Entre degradados: uptime decrescente (menos quebrado primeiro, sem uptime por último), depois TTFT crescente, depois alfabética;
4. Sem dados: ordem alfabética.

**Janela, escopo e economia de requisições:** cache próprio de **15 min** (`cache.health`), atualizado em background sem travar a abertura; o selo em cache continua visível enquanto o dado novo não chega e só vira "Sem dados" se a busca falhar ou receber 429 (não buscados). Na navegação comum, só são consultados os cartões visíveis na lista virtual + margem de 2 linhas (GET por modelo do OpenRouter + 1 GET do status do OpenCode quando há modelos dele na tela). Ao escolher **Tempo de resposta** ou abrir **Favoritos**, ocorre **um** rastreio geral da lista filtrada: 1 GET ao ZDR cobre os ids exatos do catálogo e o endpoint por modelo serve só de reserva aos que faltam; 429 interrompe e os não buscados ficam "Sem dados". Após **30 min sem interação** (clique, rolagem ou troca de aba), a busca em background pausa até a próxima interação; com o painel fechado, nenhuma requisição é feita.
