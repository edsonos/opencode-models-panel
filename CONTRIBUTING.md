# Contributing / Como contribuir

Obrigado pelo interesse! Este plugin é pequeno, sem dependências e escrito em JavaScript puro (CommonJS, ES2021) — qualquer ajuda é bem-vinda.

## Como rodar o projeto

```bash
git clone https://github.com/edsonos/opencode-models-panel.git
cd opencode-models-panel
node tests/run-tests.js    # 175 testes do núcleo (inclui verificação automática de free tier, filtro de provedor em tags, modelos locais do Ollama, herança de cobertura, selo de resposta e render da interface)
node tests/smoke.js        # revisão com o cache local real (opcional)
```

O plugin em si roda dentro do OpenCode Desktop (contrato de GUI 1.22+). Aponte a pasta `plugin/` na lista `plugins` do seu `opencode.jsonc` para testar localmente.

## Onde mexer

- `plugin/core/` — toda a lógica (classificação, preços, ranking, fontes, catálogo, `inheritance.js` para a herança de cobertura por regra e `health.js` para o selo de resposta). Sem UI, sem rede acoplada: fácil de testar.
- `plugin/ui.js` — telas (lista, detalhes, comparação, ajuda).
- `plugin/core/i18n.js` — dicionários de idioma. Um novo idioma = um novo objeto de strings (veja `PT` e `EN`).
- `plugin/manual/` — tabelas curadas em `.js` (fonte oficial editável, carregada por `init.js`): `aliases.js`, `planConfig.js`, `freeConfig.js`, `lmSnapshot.js`, `local-fallback.js` e `seed.js`. Não há cópias `.json` paralelas.

## Regras do projeto

- **Nunca** inclua chaves de API em commits, capturas de tela ou issues. O arquivo `plugin/secrets/secrets-import.json` é ignorado pelo Git de propósito.
- Nenhuma nota de benchmark pode ser inventada: modelo sem casamento confiável fica "Sem benchmark", **salvo** herança de cobertura fail-closed (seção 10.1 de `docs/formula.md`), que preenche só os campos faltantes de um parente próximo, sempre com selo visível de dado herdado, origem declarada e confiança baixa declarada na herança de família. Dado real nunca é sobrescrito, a herança é de um nível (sem cascata) e casos inseguros continuam sem dado, com justificativa nos detalhes.
- Não una gerações ou variantes diferentes de um modelo no casamento direto por nome parecido. A herança por regra só aceita sufixos de variante conhecidos dentro da mesma geração, escala e classe de papel, sem alvo ambíguo, e exclui roteadores e especializados não-chat (a regra está em `plugin/core/inheritance.js` e `docs/formula.md`).
- Não presuma compatibilidade nem estatística: limite não informado = "limites desconhecidos"; amostra não publicada = "não informada". Precedência de preço: catálogo → OpenRouter → models.dev, sempre pelo mesmo id.
- Mantenha os textos da interface em português e inglês (os dois dicionários precisam ficar em sincronia).
- Rode `node tests/run-tests.js` antes de enviar um PR; adicione testes para qualquer comportamento novo.

## Novos idiomas

Copie o objeto `EN` em `plugin/core/i18n.js`, traduza e registre em `getStrings`. Se quiser, adicione um seletor de idioma — hoje o painel tem PT/EN.

## Licença

Ao contribuir, você concorda que sua contribuição será publicada sob a licença MIT do projeto.
