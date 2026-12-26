# Fontes de dados, atualização e privacidade

## Universo do painel

A lista principal tem **somente** os modelos do catálogo conectado do OpenCode do usuário (o mesmo que o seletor de modelos do app usa). As demais fontes só enriquecem esses modelos — nenhuma delas adiciona linhas ao painel.

## Fontes

| Fonte | Para que serve | Endpoint | Frequência / limite |
| --- | --- | --- | --- |
| Catálogo do OpenCode | Lista real de modelos conectados, preço em faixas, contexto, saída, capacidades, variantes | Serviço `Server.RequestAsync("GET", "/api/model")` (servidor local); se indisponível, `Models.List()`; se ainda vazio, captura embutida de 26/12/2026 | 1 requisição local por atualização |
| OpenRouter API | Preços públicos, contexto anunciado, capacidade de ferramentas/visão, aliases de modelos `~...-latest`; usado para conferir divergências | `https://openrouter.ai/api/v1/models` | 1 requisição; funciona sem chave (a chave melhora o limite) |
| models.dev | Preencher lacunas de preço, contexto e capacidades dos mesmos IDs do catálogo | `https://models.dev/api.json` (baixado e filtrado para os IDs necessários antes de guardar) | 1 requisição (~7,5 MB) |
| Artificial Analysis | Índice de inteligência, índices de código/agente (hoje nulos), velocidade média de saída e TTFT | `https://artificialanalysis.ai/api/v2/language/models/free?page=N` (5 páginas de 200), cabeçalho `x-api-key` | 5 requisições; limite gratuito de 100/dia por chave. Crédito obrigatório: Artificial Analysis (https://artificialanalysis.ai) |
| LMArena | Preferência humana por categoria (geral, escrita criativa, código, webdev, agente, documentos) | `https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=...&split=latest&where=...` (19 páginas de 100) | 19 requisições; token do Hugging Face é opcional; retry com espera em HTTP 429 |

## Atualização e cache

- Tudo fica em um cache local (`plugin-data/modelos/cache.json`), no máximo 100% local ao plugin.
- Na abertura, o painel mostra o cache na hora e só atualiza automaticamente uma fonte se o último **sucesso** dela tiver mais de 24 h. Uma falha recente (menos de 30 min) não é repetida automaticamente para não insistir em fonte fora do ar.
- O botão **Atualizar dados** força todas as fontes agora e mostra o progresso e um relatório por fonte (também visível na Ajuda).
- Se uma fonte falhar (fora do ar, HTTP 429, tempo esgotado, sem chave), **o cache bom anterior é mantido** e o painel avisa a idade dos dados e o motivo. Sem internet, o painel continua útil com o último cache.
- Tempos máximos por fonte na atualização: OpenRouter 25 s, models.dev 60 s, AA 65 s, LMArena 60 s.
- A LMArena também tem um snapshot embutido de 24/12/2026 usado apenas como reserva quando ainda não há cache coletado.

## Chaves de API

- `ARTIFICIAL_ANALYSIS_API_KEY` — necessária para a Artificial Analysis.
- `HUGGING_FACE_TOKEN` — opcional; enviada como `Authorization: Bearer` ao servidor de datasets do Hugging Face.
- `OPENROUTER_API_KEY` — opcional; enviada como `Authorization: Bearer` à API pública do OpenRouter.

As chaves ficam na pasta local de segredos do projeto: `plugin/secrets/secrets-import.json` (o sandbox do OpenCode só permite ao plugin ler arquivos dentro da própria pasta do plugin). Ao abrir, o plugin copia os valores para o cofre seguro do sistema operacional (Windows Credential Manager), pelo serviço `Secrets` do OpenCode, no namespace do plugin. O arquivo local não é apagado. Se o cofre não estiver disponível, o plugin usa o próprio arquivo local. O painel mostra apenas “configurada / não configurada”.

Nenhuma chave é gravada no cache, em relatórios, em logs do plugin ou em mensagens de erro. Erros de rede são reduzidos a códigos como “HTTP 429” ou “chave recusada”.

O arquivo legado `plugin-data/modelos/secrets-import.json` continua sendo aceito e é apagado depois de importado com sucesso. Também existe suporte de leitura a `secrets-fallback.json` (mesmo formato) em `plugin-data/modelos/`.

> Se você colou suas chaves em uma conversa de chat, considere rotacioná-las nos sites dos provedores depois. Não compartilhe a pasta `plugin/secrets`.

## Dados manuais (revisáveis)

- `plugin/manual/aliases.js` — correspondências de nomes revisadas à mão (com nota e confiança). Gerado a partir de `aliases.json`.
- `plugin/manual/planConfig.js` — provedores de assinatura/plano; só tem efeito se aparecerem no catálogo conectado.
- `plugin/manual/lmSnapshot.js` — snapshot embutido da LMArena (reserva).
- `plugin/manual/seed.js` — captura embutida do catálogo conectado (reserva quando o servidor local não responde).
- Cotação US$→R$ e premissas de tokens: ajustadas no painel.

## Privacidade

- Não há login, scraping ou uso de fontes com senha.
- Só os endpoints públicos listados acima são chamados; nenhum dado do usuário é enviado para fora (apenas as requisições GET descritas, sem conteúdo de conversas).
