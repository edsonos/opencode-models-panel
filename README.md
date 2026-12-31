# OpenCode Models Panel

**[English](README.md)** | [Português (Brasil)](README.pt-BR.md)

**Current version: 1.14.1** — [all releases](https://github.com/edsonos/opencode-models-panel/releases)

A sidebar panel for **OpenCode Desktop** that lets you browse, compare and pick the AI models **you can actually use** — the ones in your own OpenCode connected catalog — enriched with public pricing, context window, capabilities and benchmark data.

![Models panel in English](docs/screenshots/en-list.png)

![Version](https://img.shields.io/badge/version-1.14.1-8a5cf6)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![OpenCode plugin](https://img.shields.io/badge/OpenCode-Desktop%20plugin-8a5cf6?labelColor=1d2233)](https://opencode.ai)
![UI](https://img.shields.io/badge/UI-EN%20%7C%20PT--BR-2ea043)
![Dependencies](https://img.shields.io/badge/dependencies-0-2ea043)
![Tests](https://img.shields.io/badge/tests-132%20passing-brightgreen)
![Contract](https://img.shields.io/badge/GUI%20contract-1.22%2B-8a5cf6)

## Why

OpenCode's model picker tells you *which* models you have, but not *which one to use*. This panel answers, in one click:

- What does this model **cost** for the kind of work I actually do (a quick chat, reviewing an article, a long coding session)?
- How **good** is it — and according to **whom**, measured **when**?
- Is there something **cheaper that is just as good** (or better)?

And it answers those questions **only for models you can actually use**: the panel's universe is your own OpenCode connected catalog. Everything else is data enrichment.

## Features

- **Sidebar entry + panel** — click **Models** in the sidebar (also in the `+` menu and the command palette). No commands required. On the new-conversation screen (no session routed yet, where panels cannot open) the same content opens in a modal dialog instead.
- **Your catalog only** — the list comes from your OpenCode server (`/api/model`), exactly like the app's own model picker. Artificial Analysis, LMArena, OpenRouter and models.dev never add models, they only enrich the ones you have.
- **Clear categories** — tabs for **New / All / Free / Pay per use / Subscription-plan / Favorites / Local** (tabs that run out of models disappear from the bar). Only the connected catalog is listed, so a `CONNECTED` badge would be redundant. Card headers stay lean: only `NEW` (releases from the last 15 days), `FREE`, `LOCAL` / `EMBEDDING`, and offer count / "Also paid" / "Also free". Price class, scenario fit, compact evidence confidence (`evid. high · n=…`) and efficient frontier live elsewhere in the card or in Criteria — never piled on top.
- **Provider filter with tags** — each click in the **Provider** menu includes or excludes a provider, and every choice becomes a **tag** visible beside the dropdown: inclusions narrow the list, **red** tags hide; click a tag to flip its mode and ✕ to remove it — as many as you want, mixed however you want (e.g. only OpenRouter, or OpenRouter minus Google). The filtering cuts the current list combined with search, minimum context, tools and vision; the **Filters** button counts what is active and the state persists across sessions.
- **Local Ollama models** — on panel open and on **Update data**, the plugin queries your local Ollama (`http://localhost:11434`, via `/api/tags` and `/api/show`). Installed models appear both in **All** (with a `LOCAL` badge, never `FREE`) and in their own **Local** tab — with a privacy note (they run on your machine; nothing leaves the computer), plus the real context and tool support straight from Ollama. Inherited fallback scores are display-only and never enter the main list's recommendation or efficient frontier. Variants of the same model with different context windows (e.g. `bonsai-2.5:27b` and `:27b-32k`) are **one item** with the variants listed; embedding models (e.g. `qwen3-embedding`) come in with an `EMBEDDING` badge, never as chat. **Ranking fallback via manual map**: if a local model's exact name doesn't match a benchmark source, a small editable map (`plugin/manual/local-fallback.json`) can declare a base model (e.g. `bonsai-2.5:27b` → `Qwen3.8-27B`). The base model's score is shown as a **reference** with a visible badge — "ranking inherited from Qwen3.8-27B — local modified/quantized model (IQ2_M), real performance below this reference" — and **low confidence** is declared. The inherited score **does not enter** the main list's recommendation or efficient frontier; it is display-only in the Local tab. Without a map entry the card still says "**no ranking data**" and an alert invites you to edit the map. With no Ollama running, nothing changes and no error appears.
- **One card per model family** — the same model offered free and paid, or across several providers (OpenRouter, OpenCode, NVIDIA…), becomes a single card with an **Offers** selector: price, limits, id and score always follow the chosen offer. A free model shows its limits in the side box and the zero price quietly in the card's footer.
- **Genuinely free (free tier)** — besides the catalog's zero price, a reviewed manual rule (`plugin/manual/freeConfig.js`) marks as `FREE` the models that are free on the provider's free tier: **all NVIDIA NIM models** and the explicit **Google AI Studio** list (Flash, Flash-Lite, Helium, Hydrogen, Gemma…). The listed price stays visible as the paid API reference; redundant "subject to limits / trial" notices were removed from the cards. **Automatic verification**: once a day (and on **Update data**) the rules are cross-checked against two public lists ([Free-LLM](https://github.com/nejib1/Free-LLM) and [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding), both MIT); only what changed is confirmed using your keys (`GOOGLE_AI_STUDIO_API_KEY` / `NVIDIA_API_KEY` — a real 1-token call per candidate proves the free tier; on NVIDIA the `/v1/models` list only discards models already gone from the API; a non-chat candidate is proven via an embeddings call or, without proof, assumed free — a labeled assumption that never becomes an adjustment), and a confirmed change is saved as a local adjustment in the cache — `freeConfig.js` is never rewritten. A model only counts as "left" if the source listed it on the previous check (the lists are curated), and anything already confirmed once is never probed again while nothing changed. **Scope**: only models in your OpenCode's usable (selectable) catalog become candidates — an id mentioned only by an external list never becomes a candidate, and non-chat models are never excluded for everyone. Without a key or on an inconclusive answer the current rule is kept, the **Update data** button gets a blinking warning dot and the warning shows the reason; after **3 consecutive inconclusive checks** (counter saved in the cache across panel opens) the model becomes a labeled assumption with no local adjustment, and the dot and warning disappear — if a source or the rule changes, it is probed again.
- **Cost in real scenarios** — four presets (short chat, article or report, long document, long coding session) with **adjustable input/output tokens**, multi-tier pricing applied automatically, USD **and** an approximate BRL value with a manual exchange rate.
- **Scenario fit** — only meaningful alerts (`LIMITED / INFEASIBLE / LIMITS ?`) appear in the card's side box; `VIABLE` was dropped because almost every model is viable and the scenario parameters are coarse. Infeasible models still leave the recommendation and the efficient frontier *for that scenario*, while staying in the list and details.
- **Performance breakdown upfront** — the wider side subcard shows **General / Writing / Coding / Agent / Docs** with values and mini bars, plus the overall profile score, tokens/s and TTFT at the bottom.
- **Evidence confidence** — `high / medium / low / not informed` from the sample the source actually publishes (LMArena votes/sessions) and the age of the measurement. It is a **declared heuristic**, shown compactly at the bottom of the side box (`evid. high`) without the redundant sample count: the panel never invents a sample, a confidence interval or a precision.
- **Capabilities upfront** — a compact highlighted row puts **Capabilities** on the left and **Tools / Vision / Reasoning** plus reasoning variants on the same line. The redundant "Copy ID" button was removed (the ID is selectable right in the panel), and the free price line sits right above the action buttons inside the left column for a shorter card.
- **Price with an origin** — precedence *OpenCode catalog → OpenRouter → models.dev* (same id only, never by similar name), the origin shown on the card/detail, and a warning whenever two sources disagree. A real zero price, an unknown price and a router's variable price stay three different things.
- **Benchmarks with sources and dates** — scores are 0–100 percentiles inside each source, never invented. Models without a reliable match show "No benchmark" instead of a made-up grade.
- **6 profiles × 7 sortings** — text writing, coding, project agent, research & long docs, quick & cheap task (plus balanced)… sorted by Recommended, Performance, Cost-benefit, Lowest cost, Newest, Context or Speed.
- **Menus that fit their content** — the panel's five selectors (Provider, Profile, Sort, Cost scenario and Minimum context) open as their own menus with **every option visible at once**, no scrolling; only a very long list gets a capped height.
- **Recommended with a reason** — each card explains in one line why it ranks where it does, and the full formula is one click away (Criteria / Help).
- **Efficient frontier** — models nobody beats on both quality and cost are listed in the Criteria panel (no extra badge cluttering the card header).
- **Compare 2–3 models** side by side, with mini score bars.
- **Details view** — price tiers, cache pricing, context/output with sources, capabilities, reasoning variants, raw benchmark rows and the exact name each source was matched against.
- **Use this model** — with a confirmation dialog, switches the active session's composer to the chosen model (and reasoning variant).
- **Bilingual UI** — English and Portuguese (Brazil), switchable in the header; number formatting follows the language too.
- **Fast + offline-friendly** — a local cache opens instantly; sources refresh at most once a day (or on demand via **Update data**); if a source is down, the last good cache is kept and the panel warns you about data age. The **More details** link beside the date opens the **Data update** screen: the save time, each source's state (with dates) and the report of the last run — the per-source tags left the top of the panel for a leaner header (search across the full width; Profile, Sort, Cost scenario, Filters and Provider with its tags on a single auto-wrapping row; **Criteria** beside **More details**).
- **Zero dependencies**, no telemetry, no scraping, no logins.

## Screenshots

| List (English) | List (Português) |
| --- | --- |
| ![List EN](docs/screenshots/en-list.png) | ![List PT](docs/screenshots/pt-list.png) |

| Model details | Compare | Help & sources |
| --- | --- | --- |
| ![Details](docs/screenshots/en-detail.png) | ![Compare](docs/screenshots/en-compare.png) | ![Help](docs/screenshots/en-help.png) |

## How the ranking works (short version)

1. Every raw number becomes a **percentile (0–100) inside its own source** — Elo position on LMArena categories, intelligence index on Artificial Analysis.
2. Percentiles combine into five dimensions: **general, writing, code, agent, documents** (weights are renormalized over the sources available for each model).
3. Profiles weight the dimensions (e.g. *Text writing* = 70% writing + 30% general).
4. **Recommended** = 80% profile quality + 20% savings (50% + 50% for *Quick & cheap task*). Savings favor free models and cheap paid ones, using the median cost of paid models in your scenario.
5. **Cost-benefit** = quality ÷ (1 + cost ÷ median) for paid models; free/subscription are not penalized.
6. The **efficient frontier** highlights models nobody dominates on cost + quality.
7. Before any of that, the scenario's **fit** is checked against the context window and the max output limit: infeasible models get no recommendation and no frontier spot for that scenario (their performance score is kept for the *Performance* sort), and unknown limits are flagged as "unknown limits" instead of being assumed compatible.

The full, honest formula — including every weight, the fit rules, the evidence-confidence heuristic and the name-matching rules — is in [`docs/formula.md`](docs/formula.md) (Portuguese) and inside the panel (**Criteria** and **Help** screens, in English or Portuguese).

## Data sources

| Source | What it provides | Key needed? |
| --- | --- | --- |
| **Your OpenCode server** (`/api/model`) | The actual connected model list, tiered pricing, context/output limits, capabilities | No (local) |
| [Artificial Analysis](https://artificialanalysis.ai) | Intelligence index, speed (tokens/s), TTFT | Yes — free API key, 100 requests/day (this panel uses 5/day) |
| [LMArena leaderboard](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) (via the public Hugging Face datasets server) | Human preference (Elo) for general / creative writing / coding / webdev, agent score, documents | No (a Hugging Face token is optional) |
| [OpenRouter public API](https://openrouter.ai/models) | Public prices (input/output/cache + `min_prompt_tokens` tiers), announced context, tool/vision support, `~latest` aliases — a complementary price when the catalog has none (same id only) and a divergence check | No (optional key raises rate limits) |
| [models.dev](https://models.dev) | Third source of price/context/capabilities for the same catalog IDs — used only when the catalog and OpenRouter have no reliable information | No |
| **Local Ollama** (`http://localhost:11434`, `/api/tags` + `/api/show`) | Models installed on your machine (**Local** tab): real context, capabilities (e.g. tool support), parameters, quantization, on-disk size and dates — cost US$ 0 | No (local; optional — without Ollama, nothing changes) |
| [Free-LLM](https://github.com/nejib1/Free-LLM) (`data/providers.json`, MIT) + [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding) (`registry.yaml`, MIT) | Lists of free models on Google AI Studio and NVIDIA NIM, used to detect changes in the free tier rules | No (confirming *changes* uses the Google/NVIDIA keys below) |

- **Caching**: everything is cached locally in the plugin's own data folder. Each source refreshes **at most once a day** on open; **Update data** forces it. A built-in LMArena snapshot (2026-12-24) is used as a fallback until the first successful collection. The free tier check follows the same 24 h deadline, downloads both lists in parallel and probes only the models that changed (limited concurrency, short timeouts, no repeated attempts). The local Ollama uses a short window: it is re-checked on panel open (at most once every 15 min) and always on **Update data**; with no response, the Local tab simply does not exist.
- **Failures never destroy good data**: if a source fails, the previous cache is kept, and the status chips / Help screen say exactly what failed and why.
- **Nothing is guessed**: price precedence, unknown context/output limits and benchmark evidence confidence are declared rules (see [`docs/formula.md`](docs/formula.md)); when a source does not publish something, the panel says *not informed* instead of filling the gap.
- **Attribution**: benchmark intelligence and speed data by [Artificial Analysis](https://artificialanalysis.ai); human-preference data from the [LMArena](https://lmarena.ai) leaderboard dataset. Prices from OpenRouter/`models.dev` may change without notice.

## Install

Requirements: [OpenCode Desktop](https://opencode.ai) (GUI plugin contract 1.22+).

1. Clone or download this repository anywhere, e.g. `C:\IA\opencode-models-panel` (the screenshots above came from Windows; macOS and Linux work the same way).
2. Add the plugin folder to your global `opencode.jsonc` (usually `~/.config/opencode/opencode.jsonc`):

```jsonc
{
  "plugins": ["C:\\IA\\opencode-models-panel\\plugin"]
}
```

3. Restart OpenCode Desktop. On first run the app asks you to enable the plugin and lists the permissions it requests: `network` (public APIs above) and `secrets` (storing your API keys in the OS keychain).
4. Click **Models** in the sidebar.

## Integrations & API keys (optional but recommended)

The panel works out of the box with public data. Five **optional integrations** make it better:

| Key | Unlocks | Where to get it |
| --- | --- | --- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | Intelligence index + speed/TTFT data (this is the only key that adds *new* data) | [artificialanalysis.ai](https://artificialanalysis.ai) — free tier, 100 requests/day |
| `HUGGING_FACE_TOKEN` | Slightly higher rate limits when collecting the LMArena leaderboard | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) |
| `OPENROUTER_API_KEY` | Higher rate limits for the OpenRouter public catalog | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| `GOOGLE_AI_STUDIO_API_KEY` | Confirms free tier changes on Google AI Studio (without a key the check only compares the lists and warns) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — free, no billing attached |
| `NVIDIA_API_KEY` | Confirms free tier changes on NVIDIA NIM | [build.nvidia.com](https://build.nvidia.com) — free developer program key |

**How to set them up:**

1. Copy the example file `plugin/secrets/secrets-import.example.json` to `plugin/secrets/secrets-import.json`.
2. Paste your keys between the quotes.
3. Reopen OpenCode. The plugin copies the values into the **OS secure vault** (Windows Credential Manager / macOS Keychain) via OpenCode's secrets service; the local file is never deleted, sent anywhere, or committed (it is in `.gitignore`).

The Help screen only ever shows **configured / not configured** — never a key value. No key is written to the cache, logs or reports. See [`docs/fontes.md`](docs/fontes.md) (Portuguese) for the full privacy notes.

## Privacy

- No telemetry. No scraping. No accounts. Only `GET` requests to the public endpoints listed above.
- Your model list stays on your machine (local cache in the plugin's data folder).
- API keys live in the OS keychain (or, as a fallback, in the local `plugin/secrets/secrets-import.json` file that Git ignores).
- "Use this model" only switches the active session's composer after an explicit confirmation.

## Uninstall

Turn the plugin off in **Settings › Plugins**, or remove the entry from the `plugins` list in `opencode.jsonc`, or delete the folder. Plugin data (cache) can be deleted from `plugin-data/modelos` — nothing else is left behind.

## Development

```bash
node tests/run-tests.js   # 132 unit tests (classification, pricing, limits/fit, evidence confidence, ranking, cache, sources, automatic free tier verification, tag-based provider filter, local Ollama models, UI render, i18n defaults)
node tests/smoke.js       # full review over your real local cache: all profiles × sorts × scenarios
```

```
plugin/
  plugin.toml     manifest (id "modelos", contract 1.22, capabilities: network + secrets)
  init.js         panel/slot/command registration, cache, secrets, actions
  ui.js           screens: list, details, compare, help (bilingual)
  core/           util, format, i18n (PT/EN), normalize, classify, pricing, rank, aa, lmarena, ollama, sources, catalog
  manual/         curated tables: name aliases, plan providers, built-in LMArena snapshot
  secrets/        local API keys (git-ignored) + example template
docs/             formula.md, fontes.md, screenshots/
tests/            run-tests.js, smoke.js
```

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Adding a language is one dictionary object in `plugin/core/i18n.js`.

## License

[MIT](LICENSE) — with explicit attribution to [Artificial Analysis](https://artificialanalysis.ai), [LMArena](https://lmarena.ai)/Hugging Face, [OpenRouter](https://openrouter.ai) and [models.dev](https://models.dev) for the public data this panel displays.
