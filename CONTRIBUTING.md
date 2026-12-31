# Contributing / Como contribuir

Obrigado pelo interesse! Este plugin é pequeno, sem dependências e escrito em JavaScript puro (CommonJS, ES2021) — qualquer ajuda é bem-vinda.

## Como rodar o projeto

```bash
git clone https://github.com/edsonos/opencode-models-panel.git
cd opencode-models-panel
node tests/run-tests.js    # 155 testes do núcleo (inclui verificação automática de free tier, filtro de provedor em tags, modelos locais do Ollama, selo de resposta e render da interface)
node tests/smoke.js        # revisão com o cache local real (opcional)
```

O plugin em si roda dentro do OpenCode Desktop (contrato de GUI 1.22+). Aponte a pasta `plugin/` na lista `plugins` do seu `opencode.jsonc` para testar localmente.

## Onde mexer

- `plugin/core/` — toda a lógica (classificação, preços, ranking, fontes, catálogo e `health.js` para o selo de resposta). Sem UI, sem rede acoplada: fácil de testar.
- `plugin/ui.js` — telas (lista, detalhes, comparação, ajuda).
- `plugin/core/i18n.js` — dicionários de idioma. Um novo idioma = um novo objeto de strings (veja `PT` e `EN`).
- `plugin/manual/` — tabelas curadas (aliases de nomes, provedores de plano, snapshot LMArena).

## Regras do projeto

- **Nunca** inclua chaves de API em commits, capturas de tela ou issues. O arquivo `plugin/secrets/secrets-import.json` é ignorado pelo Git de propósito.
- Nenhuma nota de benchmark pode ser inventada: modelo sem fonte confiável fica "Sem benchmark".
- Não una gerações ou variantes diferentes de um modelo por nome parecido (a regra está em `docs/formula.md`).
- Não presuma compatibilidade nem estatística: limite não informado = "limites desconhecidos"; amostra não publicada = "não informada". Precedência de preço: catálogo → OpenRouter → models.dev, sempre pelo mesmo id.
- Mantenha os textos da interface em português e inglês (os dois dicionários precisam ficar em sincronia).
- Rode `node tests/run-tests.js` antes de enviar um PR; adicione testes para qualquer comportamento novo.

## Novos idiomas

Copie o objeto `EN` em `plugin/core/i18n.js`, traduza e registre em `getStrings`. Se quiser, adicione um seletor de idioma — hoje o painel tem PT/EN.

## Licença

Ao contribuir, você concorda que sua contribuição será publicada sob a licença MIT do projeto.
