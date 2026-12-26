# Fórmula do ranking do painel Modelos

A mesma explicação aparece no painel, no botão **Critérios** e na tela **Ajuda**.
Nenhuma nota é inventada: quando um modelo não tem correspondência confiável nas bases de benchmark, ele fica **Sem benchmark** e vai para o fim das ordenações por qualidade.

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
| Escrita criativa | escrita 70% + geral 30% |
| Revisão literária pesada | escrita 45% + documentos 25% + geral 30% |
| Artigo/Substack | escrita 55% + geral 25% + documentos 20% |
| Código e vibe coding | código 90% + geral 10% |
| Agente no projeto | agente 75% + código 25% |
| Pesquisa e documentos longos | documentos 60% + geral 40% |
| Tarefa rápida e barata | geral 100% (a recomendação é que passa a pesar a economia em 50%) |

**Qualidade do perfil** = média ponderada das dimensões disponíveis (pesos renormalizados).

## 4. Custo no cenário

Cenários padrão (tokens de entrada / saída, ajustáveis):

| Cenário | Entrada | Saída |
| --- | --- | --- |
| Conversa curta | 2.000 | 500 |
| Revisão de artigo | 20.000 | 4.000 |
| Revisão pesada de conto | 60.000 | 12.000 |
| Sessão longa de código | 400.000 | 80.000 |

- Preço em US$ por 1 milhão de tokens; a faixa de contexto é escolhida pelo **total de tokens de entrada** (ex.: acima de 272 mil tokens vale a 2ª faixa).
- `custo = entrada/1.000.000 × preço_entrada + saída/1.000.000 × preço_saída`.
- **Gratuito**: US$ 0 (sujeito a limites/quota do provedor). **Assinatura/plano**: “consome limite do plano”. **Roteador**: “preço variável” (o roteador escolhe o modelo em cada chamada).
- Conversão para reais: `R$ = US$ × cotação manual` (padrão R$ 5,45; ajustável no painel; não é fonte automática).

## 5. Economia, recomendação e custo-benefício

- **Economia**: gratuito = 100; assinatura = 65; roteador = 50; pago = `100 × mediana ÷ (mediana + custo)`, onde a mediana é a dos modelos pagos no cenário escolhido. Sem preço = 20.
- **Recomendado** = `0,80 × qualidade do perfil + 0,20 × economia` (no perfil Tarefa rápida e barata: `0,50 × qualidade + 0,50 × economia`).
- **Custo-benefício** = `qualidade ÷ (1 + custo ÷ mediana)` para pagos; gratuito e assinatura não são penalizados (`fator = 0` e `0,35`). Roteador usa fator 1. Sem benchmark fica de fora.

## 6. Fronteira eficiente

Entre os modelos filtrados com nota e custo numérico (gratuito = US$ 0, pago = custo no cenário), a fronteira eficiente reúne os que **ninguém supera ao mesmo tempo em custo menor ou igual e qualidade maior ou igual** (com pelo menos uma desigualdade). Empates exatos ficam ambos. Planos e roteadores ficam de fora por não terem custo numérico.

## 7. Ordenações

| Ordenação | Critério |
| --- | --- |
| Recomendado | maior `recomendado` |
| Desempenho | maior `qualidade do perfil` |
| Custo-benefício | maior `custo-benefício` |
| Menor custo | gratuitos, depois assinatura, depois pagos por custo crescente, roteadores por último |
| Contexto | maior janela de contexto |
| Velocidade | maior `mean_output_tokens_per_second` da AA; sem dado vai para o fim |

Nas ordenações por qualidade (Recomendado, Desempenho, Custo-benefício), modelos **Sem benchmark** vão para o fim, em ordem alfabética.

## 8. Correspondência de nomes (aliases)

O nome do catálogo conectado é comparado com as bases nesta ordem:

1. nome-base normalizado (minúsculas, sem acentos/pontuação, sem parênteses);
2. nome sem o sufixo “Free” (variantes gratuitas);
3. alias do OpenRouter (`alias_target`) para modelos `~...-latest`;
4. alias manual revisado em `plugin/manual/aliases.js` (com nota e confiança).

Não há correspondência aproximada automática: gerações diferentes, snapshots diferentes e modos “Pro” não são unidos. Se nenhuma etapa casar, o modelo fica **Sem benchmark**.

## 9. Limitações conhecidas

- A AA mede velocidade por conta própria; o painel apenas exibe a média dela.
- A LMArena mede preferência humana (Elo) e tarefas de agente (score); não é prova objetiva.
- Preço e contexto exibidos são os do catálogo do OpenCode; divergências do OpenRouter viram aviso.
