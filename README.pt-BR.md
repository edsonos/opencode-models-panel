<div align="center">

# Painel de Modelos para OpenCode

**Escolha o modelo certo entre os que você realmente pode usar.**

Um painel para a barra lateral do OpenCode Desktop que cruza o seu catálogo conectado
com preço, contexto, capacidades e benchmarks — e explica cada recomendação.

[English](README.md) · **Português (Brasil)**

![Versão](https://img.shields.io/badge/vers%C3%A3o-1.18.1-8a5cf6)
[![npm](https://img.shields.io/npm/v/opencode-models-panel?color=cb3837)](https://www.npmjs.com/package/opencode-models-panel)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![Plugin OpenCode](https://img.shields.io/badge/OpenCode-Desktop%20plugin-8a5cf6?labelColor=1d2233)](https://opencode.ai)
![UI](https://img.shields.io/badge/UI-EN%20%7C%20PT--BR-2ea043)
![Dependências](https://img.shields.io/badge/depend%C3%AAncias-0-2ea043)
![Testes](https://img.shields.io/badge/testes-175%20passando-brightgreen)

![Painel de Modelos em português](docs/screenshots/pt-list.png)

</div>

## Por quê

O seletor de modelos do OpenCode diz *quais* modelos você tem. Este painel responde
*qual usar*:

| Pergunta | Resposta do painel |
| --- | --- |
| Quanto custa pro meu tipo de trabalho? | Custo em cenários reais: conversa curta, artigo, documento longo, sessão longa de código |
| Quão bom ele é — segundo quem, medido quando? | Benchmarks com fonte, data e confiança da evidência declarada |
| Tem algo mais barato e tão bom? | Recomendação com motivo e fronteira eficiente de custo × qualidade |

E responde **só para modelos do seu catálogo conectado**. Artificial Analysis, LMArena,
OpenRouter e models.dev nunca adicionam modelos — só enriquecem os que você já tem.

## Instalação

Requisito: [OpenCode Desktop](https://opencode.ai) (contrato de plugin GUI 1.22+).

### Pelo npm (recomendado)

```bash
opencode plugin add opencode-models-panel
```

Reinicie o OpenCode Desktop e habilite o plugin quando o app pedir
(permissões: `network` para as APIs públicas e `secrets` para o cofre do sistema).
Clique em **Modelos** na barra lateral. Sem comandos, sem contas, sem telemetria.

Para atualizar ou remover uma instalação pelo npm:

```bash
opencode plugin update opencode-models-panel
opencode plugin remove opencode-models-panel
```

### Clone local (alternativa)

1. Clone ou baixe este repositório em qualquer pasta, ex. `C:\IA\opencode-models-panel`.
2. Acrescente a pasta do plugin ao `opencode.jsonc` global
   (normalmente `~/.config/opencode/opencode.jsonc`):

   ```jsonc
   {
     "plugins": ["C:\\IA\\opencode-models-panel\\plugin"]
   }
   ```

3. Reinicie o OpenCode Desktop e habilite o plugin quando o app pedir
   (permissões: `network` para as APIs públicas e `secrets` para o cofre do sistema).
4. Clique em **Modelos** na barra lateral.

## Recursos

### Só o seu catálogo, organizado

Abas **Novos / Todos / Gratuitos / Pagos por uso / Assinatura / Favoritos / Locais**,
busca por nome ou ID e um cartão por família de modelo: o mesmo modelo em vários
provedores vira um cartão só, com seletor de **Ofertas**. O filtro de provedor funciona
por **tags** — inclua, exclua (tag vermelha) e combine como quiser.

### Grátis de verdade, verificado sozinho

Além do preço zero do catálogo, o painel reconhece o free tier da **NVIDIA NIM** e do
**Google AI Studio** — e confere as regras uma vez por dia contra listas públicas,
confirmando mudanças com uma chamada real de 1 token usando as suas chaves. Só entra na
conferência modelo do seu catálogo utilizável; resultado inconclusivo nunca vira fato,
e após 3 tentativas o modelo é rotulado como presumido, sem aviso eterno.

### Modelos locais do Ollama, com ranking honesto

Seus modelos do Ollama aparecem na aba **Locais** com contexto real, capacidades e nota
de privacidade: rodam na sua máquina, nada sai do computador. Modelo modificado ou
quantizado sem benchmark próprio pode herdar a nota do modelo-base por um mapa editável —
sempre com selo visível de **ranking herdado** e confiança baixa declarada. A nota herdada
é só referência: nunca entra na recomendação da lista principal.

![Aba Locais com ranking herdado](docs/screenshots/pt-locais.png)

### Custo, desempenho e evidência no cartão

Cada cartão mostra preço com origem, custo no seu cenário (US$ e valor aproximado em
reais), encaixe no cenário, capacidades e o subcard de desempenho —
**Geral / Escrita / Código / Agente / Docs** — com nota do perfil, velocidade e
confiança da evidência. Nada é inventado: o casamento direto não une gerações nem modos
“Pro”; quando não há nem correspondência confiável nem herança segura, o cartão diz
"Sem benchmark".

### Herança de cobertura, fail-closed

Uma oferta do catálogo sem benchmark próprio pode herdar só os campos faltantes de qualidade
e velocidade de um parente próximo: primeiro o alvo concreto de um alias `~...-latest`
(publicado no catálogo ou casamento inequívoco de nome), depois o irmão coberto mais próximo
pela regra de família/versão (mesma geração, escala e classe de papel, divergindo só em
modificadores de variante conhecidos). O dado herdado sempre traz um selo visível de **dado
herdado**, com origem declarada e fontes de benchmark, e confiança declarada — **baixa** na
herança de família (na herança de alias, a confiança declarada do alvo). Dado medido sempre
vence, a herança é de um nível só (dado herdado nunca vira fonte para outros) e roteadores e
especializados não-chat ficam fora. Sem alvo seguro, com ambiguidade ou sem irmão coberto, a
oferta continua **Sem benchmark** e a tela de detalhes explica o motivo — nada é adivinhado.

São **6 perfis** (redação, programação, agente, pesquisa, tarefa rápida e barata,
equilíbrio geral) e **8 ordenações** — incluindo **Tempo de resposta** —, sempre com o
motivo da recomendação em uma linha.

### Selo de resposta ao vivo, sem sonda

Um selo colorido acima do nome lê **Resposta rápida**, **Operacional**, **Resposta lenta**,
**Degradado** ou **Sem dados** — nenhum número no cartão. O hover mostra só tempo até o
primeiro token e uptime, sem citar a fonte (sem substituto em toque; nada crítico fica
escondido ali). Usa apenas dado que o provedor já publica (endpoints/status do OpenRouter
e status público do OpenCode), **sem sonda ativa** e sem gastar cota. A classificação usa
a mediana dos endpoints operacionais: um endpoint ruim entre vários bons não pinta o
cartão de vermelho. Sem `OPENROUTER_API_KEY` não há latência medida e o verde diz apenas
**Operacional**; a NVIDIA não publica saúde por modelo, então seu selo é honestamente
**Sem dados**. O selo é informação: não entra na nota nem na recomendação, e ordenar por
**Tempo de resposta** é escolha sua no menu.

### Detalhes e comparação

A tela de detalhes abre faixas de preço, cache, contexto e saída com fontes, variantes
de raciocínio e as linhas brutas de benchmark com o nome exato casado em cada fonte.
A comparação coloca 2–3 modelos lado a lado. E **Usar este modelo** troca o modelo da
sessão ativa, com confirmação.

| Detalhes do modelo | Comparação |
| --- | --- |
| ![Detalhes](docs/screenshots/en-detail.png) | ![Comparação](docs/screenshots/en-compare.png) |

### Ajuda dentro do painel

Guia rápido, fontes e cache, o que é automático e o que é manual, fórmula do ranking,
selos, free tier, chaves e privacidade, relatório da última atualização e FAQ — tudo
explicado na tela **Ajuda**, em português e inglês.

![Tela de ajuda](docs/screenshots/en-help.png)

### Rápido, offline e bilíngue

Cache local abre na hora; as fontes atualizam no máximo uma vez por dia ou sob demanda
em **Atualizar dados**. Se uma fonte cai, o último cache bom é mantido e o painel avisa
a idade dos dados. Interface em **português e inglês**, com formatação de números no
idioma escolhido. **Zero dependências.**

<details>
<summary><strong>Como o ranking funciona</strong></summary>

1. Cada número bruto vira um **percentil (0–100) dentro da própria fonte** — posição de
   Elo na LMArena, índice de inteligência na Artificial Analysis.
2. Os percentis se combinam em cinco dimensões: **geral, escrita, código, agente e
   documentos**, com pesos renormalizados sobre as fontes disponíveis.
3. Os perfis ponderam as dimensões (ex.: *Redação de textos* = 70% escrita + 30% geral).
4. **Recomendado** = 80% qualidade do perfil + 20% economia (50% + 50% em
   *Tarefa rápida e barata*).
5. **Custo-benefício** = qualidade ÷ (1 + custo ÷ mediana) para pagos; gratuitos e
   assinatura não são penalizados.
6. A **fronteira eficiente** destaca quem ninguém domina em custo + qualidade.
7. Antes de tudo, o **encaixe do cenário** é verificado contra contexto e saída máxima:
   inviável não ganha recomendação naquele cenário, e limite desconhecido é declarado,
   nunca presumido compatível.

Fórmula completa, pesos, heurística de confiança e regras de casamento de nomes em
[`docs/formula.md`](docs/formula.md) e nas telas **Critérios** e **Ajuda** do painel.

</details>

<details>
<summary><strong>Fontes de dados</strong></summary>

| Fonte | O que fornece | Chave? |
| --- | --- | --- |
| **Servidor do seu OpenCode** (`/api/model`) | Lista real de modelos conectados, preço em faixas, limites, capacidades | Não (local) |
| [Artificial Analysis](https://artificialanalysis.ai) | Índice de inteligência, velocidade, TTFT | Sim — gratuita, 100 req/dia (o painel usa 5) |
| [LMArena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | Preferência humana (Elo): geral, escrita, código, webdev, agente, documentos | Não (token opcional) |
| [OpenRouter](https://openrouter.ai/models) | Preços públicos, contexto, ferramentas/visão — complemento e conferência, só pelo mesmo ID | Não (chave opcional) |
| [models.dev](https://models.dev) | Terceira fonte de preço, contexto e capacidades | Não |
| **Ollama local** (`localhost:11434`) | Modelos instalados: contexto real, capacidades, quantização, tamanho | Não (local, opcional) |
| [Free-LLM](https://github.com/nejib1/Free-LLM) + [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding) | Listas de gratuitos Google/NVIDIA para detectar mudança de free tier | Não |
| [Endpoints OpenRouter](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model) + [status do OpenCode](https://status.opencode.ai/api/status) | Uptime, status operacional e tempo até o primeiro token de janela curta para o selo de resposta | Não (chave OpenRouter libera TTFT) |

Cache local na pasta de dados do plugin; cada fonte atualiza no máximo uma vez por dia,
exceto o selo de resposta (janela de 15 min, só cartões visíveis na navegação comum e
rastreio geral da lista filtrada em **Tempo de resposta** / **Favoritos**; pausa após
30 min sem interação).
Falha de fonte nunca apaga dado bom. Detalhes em [`docs/fontes.md`](docs/fontes.md).

</details>

<details>
<summary><strong>Chaves de API opcionais</strong></summary>

O painel funciona de fábrica com dados públicos, **sem nenhuma chave configurada**.
Todas as chaves abaixo são opcionais:

| Chave | Desbloqueia | Onde conseguir |
| --- | --- | --- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | Índice de inteligência + velocidade/TTFT | [artificialanalysis.ai](https://artificialanalysis.ai) |
| `HUGGING_FACE_TOKEN` | Limites maiores na coleta da LMArena | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) |
| `OPENROUTER_API_KEY` | Limites maiores na API do OpenRouter + tempo até o primeiro token no selo de resposta | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| `GOOGLE_AI_STUDIO_API_KEY` | Confirmação de mudança no free tier do Google | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `NVIDIA_API_KEY` | Confirmação de mudança no free tier da NVIDIA | [build.nvidia.com](https://build.nvidia.com) |

Hoje a configuração é feita pelo arquivo `plugin/secrets/secrets-import.json` de uma
**instalação local** deste repositório: copie
`plugin/secrets/secrets-import.example.json` para `plugin/secrets/secrets-import.json`,
cole as chaves e reabra o OpenCode. Os valores vão para o **cofre seguro do sistema**; o
arquivo local fica fora do Git e nunca é enviado a lugar nenhum. Esse caminho só vale
para a instalação local — para quem instala pelo npm, configurar essas chaves ainda não é
prático. A Ajuda mostra só **configurada / não configurada** — nunca o valor.

</details>

## Privacidade

Sem telemetria, sem scraping, sem contas. Só requisições aos endpoints públicos listados
acima. Sua lista de modelos e seu cache ficam na sua máquina; suas chaves, no cofre do
sistema. "Usar este modelo" só troca o modelo da sessão ativa, após confirmação.

## Desinstalar

Para instalação pelo npm, rode `opencode plugin remove opencode-models-panel`. Para clone
local, desligue em **Configurações › Plugins** e remova a entrada do `opencode.jsonc` ou
apague a pasta. O cache pode ser apagado de `plugin-data/modelos` — nada mais fica para
trás.

## Desenvolvimento

```bash
node tests/run-tests.js   # 175 testes de unidade
node tests/smoke.js       # revisão completa sobre o cache local real
```

Contribuições são bem-vindas — veja [CONTRIBUTING.md](CONTRIBUTING.md).
Um novo idioma é um objeto de strings em `plugin/core/i18n.js`.

## Licença

[MIT](LICENSE) — com atribuição a [Artificial Analysis](https://artificialanalysis.ai),
[LMArena](https://lmarena.ai)/Hugging Face, [OpenRouter](https://openrouter.ai) e
[models.dev](https://models.dev) pelos dados públicos exibidos.
