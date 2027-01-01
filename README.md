<div align="center">

# OpenCode Models Panel

**Pick the right model among the ones you can actually use.**

A sidebar panel for OpenCode Desktop that cross-references your connected catalog
with pricing, context, capabilities and benchmarks — and explains every recommendation.

**English** · [Português (Brasil)](README.pt-BR.md)

![Version](https://img.shields.io/badge/version-1.18.2-8a5cf6)
[![npm](https://img.shields.io/npm/v/opencode-models-panel?color=cb3837)](https://www.npmjs.com/package/opencode-models-panel)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode plugin](https://img.shields.io/badge/OpenCode-Desktop%20plugin-8a5cf6?labelColor=1d2233)](https://opencode.ai)
![UI](https://img.shields.io/badge/UI-EN%20%7C%20PT--BR-2ea043)
![Dependencies](https://img.shields.io/badge/dependencies-0-2ea043)
![Tests](https://img.shields.io/badge/tests-175%20passing-brightgreen)

![Models panel in English](docs/screenshots/en-list.png)

</div>

## Why

OpenCode's model picker tells you *which* models you have. This panel answers
*which one to use*:

| Question | The panel's answer |
| --- | --- |
| What does it cost for my kind of work? | Cost in real scenarios: short chat, article, long document, long coding session |
| How good is it — according to whom, measured when? | Benchmarks with source, date and declared evidence confidence |
| Is there something cheaper and just as good? | A recommendation with a reason, plus the cost × quality efficient frontier |

And it answers **only for models in your connected catalog**. Artificial Analysis,
LMArena, OpenRouter and models.dev never add models — they only enrich the ones you have.

## Install

Requires [OpenCode Desktop](https://opencode.ai) (GUI plugin contract 1.22+).

### From npm (recommended)

```bash
opencode plugin add opencode-models-panel
```

Restart OpenCode Desktop and enable the plugin when prompted
(permissions: `network` for the public APIs, `secrets` for the system vault).
Click **Models** in the sidebar. No commands, no accounts, no telemetry.

To update or remove a package installed from npm:

```bash
opencode plugin update opencode-models-panel
opencode plugin remove opencode-models-panel
```

### Local clone (alternative)

1. Clone or download this repository anywhere, e.g. `C:\IA\opencode-models-panel`.
2. Add the plugin folder to your global `opencode.jsonc`
   (usually `~/.config/opencode/opencode.jsonc`):

   ```jsonc
   {
     "plugins": ["C:\\IA\\opencode-models-panel\\plugin"]
   }
   ```

3. Restart OpenCode Desktop and enable the plugin when prompted
   (permissions: `network` for the public APIs, `secrets` for the system vault).
4. Click **Models** in the sidebar.

## Features

### Your catalog only, organized

Tabs for **New / All / Free / Pay per use / Subscription / Favorites / Local**, search by
name or ID, and one card per model family: the same model across providers becomes a
single card with an **Offers** selector. The provider filter works with **tags** —
include, exclude (red tag) and combine however you want.

### Genuinely free, verified automatically

Beyond the catalog's zero price, the panel recognizes the **NVIDIA NIM** and
**Google AI Studio** free tiers — and re-checks the rules once a day against public
lists, confirming changes with a real 1-token call using your keys. Only models in your
usable catalog become candidates; an inconclusive result never becomes fact, and after
3 attempts the model is labeled as assumed, with no eternal warning.

### Local Ollama models, with honest ranking

Your Ollama models appear in the **Local** tab with real context, capabilities and a
privacy note: they run on your machine, nothing leaves the computer. A modified or
quantized model with no benchmark of its own can inherit its base model's score through
an editable map — always with a visible **inherited ranking** badge and declared low
confidence. The inherited score is reference only: it never enters the main list's
recommendation.

![Local tab with inherited ranking (Portuguese UI)](docs/screenshots/pt-locais.png)

### Cost, performance and evidence on the card

Every card shows price with its origin, cost in your scenario (USD and an approximate
BRL value), scenario fit, capabilities and the performance subcard —
**General / Writing / Coding / Agent / Docs** — with profile score, speed and evidence
confidence. Nothing is invented: direct name matching never merges generations or "Pro" variants;
when neither a direct match nor a safe inheritance applies, the card says "No benchmark".

### Coverage inheritance, fail-closed

A catalog offer with no direct benchmark match can inherit the missing quality and speed
fields from a close relative: first the concrete target of a `~...-latest` alias (published
in the catalog or an unambiguous name match), then the closest covered sibling by the
family/version rule (same generation, scale and role class, with only known variant modifiers
differing). Inherited data always carries a visible **inherited data** badge declaring the
origin and its benchmark sources, with declared confidence — **low** for family inheritance
(alias inheritance uses the target's declared confidence). Real measurements always win,
inheritance is one level only (inherited data never becomes a source for others), and routers
and specialized non-chat models stay out. When the target is unsafe, ambiguous or there is no
covered sibling, the offer stays **No benchmark** and the details view explains why — nothing
is guessed.

There are **6 profiles** (writing, coding, agent, research, quick & cheap, balanced) and
**8 sortings** — including **Response time** — always with the recommendation's reason in one line.

### Live response badge, without probing

A single color badge above the model name reads **Fast response**, **Operational**,
**Slow response**, **Degraded** or **No data** — no numbers on the card. Hover shows only
time to first token and uptime, without naming the source (no touch substitute; nothing
critical is hidden there). It reads only data providers already publish — OpenRouter
endpoints/status and OpenCode's public status — with **no active probes** and no quota
spent. Aggregation uses the median of operational endpoints, so one bad endpoint among
several good ones does not paint the card red. Without `OPENROUTER_API_KEY` there is no
measured latency and green says only **Operational**. NVIDIA publishes no per-model
health, so its badge honestly says **No data**. The badge is informational: it never
affects the score or recommendation, and **Response time** sorting is opt-in.

### Details and comparison

The details view opens price tiers, cache pricing, context and output with sources,
reasoning variants and the raw benchmark rows with the exact name matched in each source.
Comparison puts 2–3 models side by side. And **Use this model** switches the active
session's model, with confirmation.

| Model details | Comparison |
| --- | --- |
| ![Details](docs/screenshots/en-detail.png) | ![Comparison](docs/screenshots/en-compare.png) |

### Help inside the panel

Quick guide, sources and cache, what is automatic and what is manual, the ranking
formula, badges, free tier, keys and privacy, the last update report and an FAQ — all
explained on the **Help** screen, in English and Portuguese.

![Help screen](docs/screenshots/en-help.png)

### Fast, offline-friendly, bilingual

A local cache opens instantly; sources refresh at most once a day or on demand via
**Update data**. If a source is down, the last good cache is kept and the panel warns
about data age. Interface in **English and Portuguese**, with number formatting to match.
**Zero dependencies.**

<details>
<summary><strong>How the ranking works</strong></summary>

1. Every raw number becomes a **percentile (0–100) inside its own source** — Elo position
   on LMArena, intelligence index on Artificial Analysis.
2. Percentiles combine into five dimensions: **general, writing, code, agent, documents**,
   with weights renormalized over the available sources.
3. Profiles weight the dimensions (e.g. *Text writing* = 70% writing + 30% general).
4. **Recommended** = 80% profile quality + 20% savings (50% + 50% for *Quick & cheap*).
5. **Cost-benefit** = quality ÷ (1 + cost ÷ median) for paid models; free and
   subscription are not penalized.
6. The **efficient frontier** highlights models nobody dominates on cost + quality.
7. Before any of that, the scenario's **fit** is checked against context and max output:
   infeasible models get no recommendation for that scenario, and unknown limits are
   declared, never assumed compatible.

Full formula, weights, evidence-confidence heuristic and name-matching rules in
[`docs/formula.md`](docs/formula.md) (Portuguese) and on the panel's **Criteria** and
**Help** screens.

</details>

<details>
<summary><strong>Data sources</strong></summary>

| Source | What it provides | Key? |
| --- | --- | --- |
| **Your OpenCode server** (`/api/model`) | Real connected model list, tiered pricing, limits, capabilities | No (local) |
| [Artificial Analysis](https://artificialanalysis.ai) | Intelligence index, speed, TTFT | Yes — free, 100 req/day (panel uses 5) |
| [LMArena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | Human preference (Elo): general, writing, coding, webdev, agent, documents | No (token optional) |
| [OpenRouter](https://openrouter.ai/models) | Public pricing, context, tools/vision — complement and cross-check, same ID only | No (key optional) |
| [models.dev](https://models.dev) | Third source for pricing, context and capabilities | No |
| **Local Ollama** (`localhost:11434`) | Installed models: real context, capabilities, quantization, size | No (local, optional) |
| [Free-LLM](https://github.com/nejib1/Free-LLM) + [awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding) | Google/NVIDIA free lists to detect free-tier changes | No |
| [OpenRouter endpoints](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model) + [OpenCode status](https://status.opencode.ai/api/status) | Short-window uptime, operational status and time to first token for the response badge | No (OpenRouter key unlocks TTFT) |

Local cache in the plugin's data folder; each source refreshes at most once a day, except
the response badge's 15-minute window (visible cards only while browsing; full sweep of
the filtered list for **Response time** or **Favorites**; pauses after 30 min idle).
A source failure never erases good data. Details in [`docs/fontes.md`](docs/fontes.md)
(Portuguese).

</details>

<details>
<summary><strong>Optional API keys</strong></summary>

The panel works out of the box with public data, with **no keys configured**. All keys
below are optional:

| Key | Unlocks | Where to get it |
| --- | --- | --- |
| `ARTIFICIAL_ANALYSIS_API_KEY` | Intelligence index + speed/TTFT | [artificialanalysis.ai](https://artificialanalysis.ai) |
| `HUGGING_FACE_TOKEN` | Higher limits when collecting LMArena | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) |
| `OPENROUTER_API_KEY` | Higher limits on OpenRouter + time-to-first-token for the response badge | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |
| `GOOGLE_AI_STUDIO_API_KEY` | Free-tier change confirmation for Google | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `NVIDIA_API_KEY` | Free-tier change confirmation for NVIDIA | [build.nvidia.com](https://build.nvidia.com) |

Today, keys are configured through `plugin/secrets/secrets-import.json` in a **local
clone** of this repository: copy `plugin/secrets/secrets-import.example.json` to
`plugin/secrets/secrets-import.json`, paste your keys and reopen OpenCode. Values go to
the **system secure vault**; the local file stays out of Git and is never sent anywhere.
That route only works for the local installation — for a package installed from npm,
configuring these keys is not practical yet. Help shows only **configured / not
configured** — never the value.

</details>

## Privacy

No telemetry, no scraping, no accounts. Only requests to the public endpoints listed
above. Your model list and cache stay on your machine; your keys, in the system vault.
"Use this model" only switches the active session's model, after confirmation.

## Uninstall

If installed from npm, run `opencode plugin remove opencode-models-panel`. For a local clone,
turn it off in **Settings › Plugins** and remove the entry from `opencode.jsonc`, or delete
the folder. The cache can be deleted from `plugin-data/modelos` — nothing else is left
behind.

## Development

```bash
node tests/run-tests.js   # 175 unit tests
node tests/smoke.js       # full review over the real local cache
```

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
A new language is one strings object in `plugin/core/i18n.js`.

## License

[MIT](LICENSE) — with attribution to [Artificial Analysis](https://artificialanalysis.ai),
[LMArena](https://lmarena.ai)/Hugging Face, [OpenRouter](https://openrouter.ai) and
[models.dev](https://models.dev) for the public data displayed.
