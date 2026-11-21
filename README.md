> **The overall goal remains active.** [Project goal](docs/project-goal.md) and [current state](docs/current-state.md) are the canonical entry points. Version 0.8 is a working semantic kernel with domain prototypes, not overall project completion. Current source is being tested against the original **40 cases across 19 sites**: see [website benchmarks](benchmarks/README.md).

> **Run and verify.** No `npm install`, no dependencies; Node 24+ (`node -v` here: 24.22.2). Which commands work depends on which tree you have, so the two situations are separate below. **A** is a working tree that has the sources (this one included, with a caveat about its `dist`). **B** is what `git clone` gives you today, and it does not contain the code A runs.
>
> **A. A working tree that has the sources** — `semantic/dist/` is not tracked in Git and is not meant to be: it is generated, and the one command that generates it is `node semantic/verify.mjs` (it writes `dist/index.html`, `dist/readers/*.html` and the packaged bundle under `dist/runtime/`). Nothing else builds it, and this repository ships no prebuilt `dist`. So what `demo.mjs` serves depends on whether a build has run in that tree, not on which tree it is. A tree where no build has run has no `dist/runtime/current.json` and starts in the **source state** (A1). After `node semantic/verify.mjs` has run once, that pointer exists and the demo serves the packaged lab instead (**A2**). A tree that has been built once keeps serving that package on later runs, and it is whatever that build produced — this working tree's `dist` comes from an earlier run, so its 4179 today answers with that older bundle (`/` 119,859 B, `/readers/reflow-story.html` 68,933 B) rather than with the 153,134 B package A2 describes. Nothing warns you about that gap; `node semantic/verify.mjs` closes it by rebuilding.
>
> ```sh
> node semantic/demo.mjs                 # 4176-4178 always; a fourth line for 4179 only if a build already ran
> node semantic/verify.mjs               # release chain: rebuild, 272 tests, 12 browser groups, package (~68-101 s here)
> node semantic/demo.mjs                 # restart: a fourth line, 4179, serving the packaged lab
> ```
>
> **A1. Source state** — numbers below are from a copy with `semantic/dist` and `.data` deleted, not from this tree's `dist` (see A) — `.scratch/429/t-src2`, 5,579 files): 4176 equipment loans, 4177 support tickets and 4178 reservations each return the 2,742-byte app shell, and `/app.mjs` (11,055 B), `/style.css` (15,154 B) and `/policy` (2,825 B) all return 200. The process printed exactly three lines and then waited; nothing else starts. **4179 is absent in this state** — `semantic/demo.mjs:13-17` defaults to `semantic/compat/v05/workflow` and keeps it when `dist/runtime/current.json` is missing, and `:26-27` only add the artifact host when the bundle root already has a `lab.html`; `semantic/compat/v05/` contains no `lab.html`, so the fourth line never prints and 4179 refuses the connection.
>
> **A2. Release state** — measured on that same fresh copy, so these are what a build from the current sources produces, not what this tree serves today (see A): `node semantic/verify.mjs` with no flag rebuilt `dist/index.html` from source, ran 272 tests with 0 failures and all 12 browser groups with 0 skips in **101 s on a loaded machine** (68 s on an idle one; the browser groups dominate and the range is the machine, not the code), and `semantic/build-release.mjs` prepared the bundle under `dist/runtime/<release>/` together with a candidate pointer, checked that candidate under real HTTP and CSP, and only then atomically moved `dist/runtime/current.json` onto it (`build-release.mjs:34`). A candidate whose delivery check fails leaves the pointer where it was. "Immutable" here means content-addressed and reproducible from the same sources with the same `build-release.mjs`: three independent clean copies here produced the same release id `b313767b…`, and that id is `sha256` over the manifest's file hashes. It is not a pure function of the bytes alone — the hash is taken over the file map in insertion order (`build-release.mjs:59`), so reordering that list would mint a different id for identical content. Restarting the demo then printed a fourth line, `semantic-lab: http://127.0.0.1:<port-base + 3>` — the runs measured here used `--port-base 4296` and `4386` and printed 4299 and 4389, so the default base of 4176 yields 4179. `GET` on that port returned 153,134 B for `/` and 120,063 B for `/readers/reflow-story.html`. `node semantic/verify.mjs --check-only` runs the same source and test steps but skips the browser groups and never packages, so it leaves the deployed pointer unchanged. Starting the demo twice from **the same tree** fails earlier than the ports: the store holds `<dir>/store.lock` with the owner's pid, so the second run exits 1 with `Error: This data directory is already locked. Stop its owner before opening another server.` and changes nothing (`semantic/workflow/store.mjs:21,25`). The same tree against **ports already taken by another tree** is a different failure: it exits 1 with `listen EADDRINUSE: address already in use 127.0.0.1:<port>` from the first domain that cannot bind, after the earlier ones in that loop have closed again. Either way no second copy is left running. Pass `--port-base N` to use N, N+1, N+2 and, after A2, N+3.
> **B. What a clone gets.** Two dates matter here. **This `HEAD` now contains `semantic/`**, so a clone of it reaches A with one command — `node semantic/verify.mjs` — and does not need `dist` in the repository. That was measured on a tree assembled from `HEAD` plus exactly this commit's paths (3,344 files, no `dist`, no `.scratch`, no `.praxis2`): it rebuilt release `b313767b…`, the same id the working tree produces from its own sources, and its artifact port answered 153,134 B for `/` and 120,063 B for `/readers/reflow-story.html`, with 272 tests, 0 failures, 12 browser groups, 0 skips. **It is not pushed**, so a clone of `origin/master` still gets the older tree described next; that measurement is kept because it is the reason this commit exists. Measured on `origin/master` 2026-11-20, and worse than "no tracked dist": that repository contained **no `semantic/` directory at all** — `git ls-tree -r --name-only origin/master semantic` printed nothing, `git cat-file -e HEAD:semantic/demo.mjs` failed with `fatal: path 'semantic/demo.mjs' exists on disk, but not in 'HEAD'`, and its `README.md` was the 10,097 B m1-era file whose quick start is `node m1/eval/pipeline.mjs`, so a clone did not even show the section you are reading. Getting from that tree to A took a commit that adds `semantic/`, `benchmarks/` and these two root READMEs together, not `semantic/` alone: measured, not estimated, `semantic/` on its own exited 1 with **7 failed steps** (`Cannot find module ... benchmarks/cases/huawei-cn-consumer-phones/build-model.mjs`), and adding only `benchmarks/cases` + `benchmarks/artifacts` still exited 1 with **8** (`ENOENT ... benchmarks/captures/huawei-cn-consumer-phones/browser-2026-11-13T07-15-01-852Z/capture.json`), which is why the commit below carries them. **Not fetch-verified:** the local `origin/master` ref dates from 2026-11-12 and two `git fetch` attempts were cut off mid-transfer, so the remote state was checked against the GitHub web page on 2026-11-20; the two sources agree on the top-level listing.
> **B. A clone of `origin/master` today** — measured 2026-11-20, and worse than "no tracked dist": the repository contains **no `semantic/` directory at all**. `git ls-tree -r --name-only origin/master semantic` prints nothing; `git cat-file -e HEAD:semantic/demo.mjs` fails with `fatal: path 'semantic/demo.mjs' exists on disk, but not in 'HEAD'`; the top level is `.scratch assets corpus docs m1 tools` plus `CONTRIBUTING.md`, `LICENSE.md` and the two READMEs. Its `README.md` is 10,097 B and is the m1-era file: its quick start is `node m1/eval/pipeline.mjs` and it never mentions `semantic/demo.mjs`, so a clone does not even show you this section. Typing A's first command there stops with `Error: Cannot find module ... semantic/demo.mjs`. Making B reach A takes a commit that adds `semantic/` **and these two root READMEs** — the 425-file first-commit list covers `semantic/`, `benchmarks/`, `docs/` and `m1/` but not the root READMEs — plus the `benchmarks/` data those steps read. Measured, not estimated: `semantic/` on its own exits 1 with **7 failed steps** (`Cannot find module ... benchmarks/cases/huawei-cn-consumer-phones/build-model.mjs`), and adding only `benchmarks/cases` + `benchmarks/artifacts` still exits 1 with **8** (`ENOENT ... benchmarks/captures/huawei-cn-consumer-phones/browser-2026-11-13T07-15-01-852Z/capture.json`). The only tree actually tested green (`.scratch/429/t-425exact`) was 564 files before the run: the 425-file list **plus 139 files already tracked in HEAD**, no `dist`. Running verify there gave 272 tests, 0 failures, 12 browser groups, `releaseEligible=true` in 72 s, and generated the other 69 files (dist and the two case models). So the open question is whether to add the 425; the 139 are already in the repository. Note that HEAD's `README.md` is 8,257 B and never mentions `semantic/demo.mjs` — the section you are reading is the working copy's version of this file and only becomes visible to a clone once these two READMEs are committed too. **Not fetch-verified:** the local `origin/master` ref dates from 2026-11-12 and two `git fetch` attempts were cut off mid-transfer, so the remote state here was checked against the GitHub web page on 2026-11-20; the two sources agree on the top-level listing.
>
> [Current evidence](semantic/evidence/current.json) keeps the log of the last actual run, pass or fail. `node benchmarks/build-exhibit.mjs` and `node benchmarks/serve-exhibit.mjs` provide a local source/output comparison. See [runtime documentation](semantic/README.md).

---

The following **m1 documentation is historical**. Its gallery, commands and pass claims do not describe the current kernel; its quick start is not the current entry point.

**English** | [简体中文](README.zh-CN.md)

<img src="assets/logo.svg" alt="AutoFE" width="200" height="40">

# AutoFE

### Business intent in, frontend out.

**AutoFE is an intent-driven frontend: the author declares what a page means — roles, priorities, relations and actions — and one shared decision layer renders that same model as HTML, plain text and Markdown, so presentation can change without the business meaning changing with it.**

![The `linear-app/home` model rendered by the engine](m1/curated/assets/62-linear-demo-0.png)

<sub>One curated model (`m1/curated/linear-app/home.json`) rendered by `m1/render.mjs` at 1320×720. No per-site CSS, no per-site template — the page is produced from the model alone.</sub>

## Quick start

```sh
git clone https://github.com/ZisIsNotZis/autofe.git
cd autofe
node m1/eval/pipeline.mjs          # render every curated model + run the gates (~1 min)
```

No `npm install` — the grammar, the validator and the three renderers have no dependencies.

Render one page, or check one model:

```sh
node m1/render.mjs m1/curated/gov-uk/ni-rates-letters.json /tmp/ni-rates.html
node m1/render-md.mjs m1/curated/sspai-com/post-114716.json /tmp/post.md
node m1/validate.mjs m1/curated/*/*.json
```

## What it can do now

- **A closed grammar for page meaning.** Models use reserved `_`-keys only (`_intent`, `_scope`, `_subject`, `_rel`, `_when`, `_expose`, `_fields`, `_primary`, `_empty`, `_items`, `_lines`, `_action`). An unknown key is a hard error, not a warning — the grammar has no escape hatch for styling.
- **Three render targets from one model.** HTML (`m1/render.mjs`), plain text (`m1/render-text.mjs`) and GFM Markdown (`m1/render-md.mjs`). Each imports `m1/axis.mjs` and `m1/model-lib.mjs` and **never** another renderer; renderer code contains zero model-semantic tokens.
- **Page archetypes derived, not declared by hand.** `_scope`/`_subject` determine a page frame (marketing, catalog, search, reading, profile, table, detail) and a two-zone feed+rail or mosaic layout; `default` is no longer a legal outcome.
- **Schema-checked composite primitives.** `m1/composites.json` declares `search`, `table`, `login`, `paginator` and `form` as named expansions with typed slots, so a model that claims a composite but misses a slot fails validation with a path.
- **Deterministic output.** Same model + same context ⇒ byte-identical HTML. The renderers are pure functions: no AI, no network, no clock.
- **26 gates, each with a negative control.** Fact fidelity (HTML and Markdown), source coverage, capture↔model integrity, no image upscaling, link coverage/ownership, label language, quotes, affordance, composition, page frame, taste geometry, and a screenshot⇄HTML hash manifest that refuses to pass when a PNG no longer matches the page it claims to show.
- **A capture pipeline built on real sites.** `tools/capture/` drives a local `chrome-headless-shell` through `playwright-core` to record DOM, accessibility tree, JSON-LD, screenshots and per-element geometry, honouring robots decisions, host pacing, artifact caps, and recording every failure in `corpus/failures.json`.
- **Evidence you can look at.** 41 curated models across 19 sites, their renders, and a side-by-side “original | render” gallery (`node m1/eval/side-by-side.mjs`).

## How it works

```
model.json ──► m1/model-lib.mjs ──► m1/axis.mjs ──┬─► m1/render.mjs      → HTML
 (business      (model semantics:    (the only       ├─► m1/render-text.mjs → plain text
  intent)        roles, paths,        decision      └─► m1/render-md.mjs   → Markdown
                 expressions)        layer)
```

`m1/axis.mjs` owns every shared decision — form selection, comparison, header/label resolution, node render plan, control visibility. The renderers only turn those decisions into their own notation (`<table>` · aligned text · `| table |`). The point of the design is testable: adding the Markdown target required presentation only, and the remaining re-derivations are recorded rather than hidden (`docs/three-targets.md`).

## Repository layout

```
m1/                 the engine
  axis.mjs          shared decision layer (imported by all three renderers)
  model-lib.mjs     model semantics: roles, paths, expression parsing
  render.mjs        HTML target
  render-text.mjs   plain-text target
  render-md.mjs     Markdown target
  validate.mjs      closed-grammar validator (unknown key = error)
  composites.json   named composite primitives and their typed slots
  curated/          curated models, renders, assets, curation logs
  eval/             pipeline, metrics, 26 gates and their self-tests, gallery
  extract/          model drafts derived from captured pages
tools/capture/      headless capture pipeline (corpus producer)
corpus/             captured pages + durable evidence (page captures are regenerable)
docs/               product commitment, design basis, grammar/composition/layout specs
.scratch/           per-round working records and review reports
```

## Development

```sh
node m1/eval/pipeline.mjs                      # render + fidelity + validation + all gates (~1 min)
node m1/eval/pipeline.mjs --shots              # additionally re-shoot PNGs and rebuild the gallery (~3 min)
node m1/eval/pipeline.mjs --check-shots        # assert PNGs still match the current HTML (no re-render)
node m1/validate.mjs m1/curated/*/*.json       # validate models only
node m1/eval/side-by-side.mjs [site/page ...]  # “original | render” comparison images
node m1/eval/three-target-preview.mjs          # regenerate docs/three-targets.md from real output
```

Anything that needs a browser (`--shots`, `side-by-side`, the visual audit) uses a browser already on disk; point it explicitly with:

```sh
AUTOFE_CHROME_PATH=/path/to/chrome-headless-shell \
AUTOFE_PLAYWRIGHT_CORE=/path/to/playwright-core node m1/eval/pipeline.mjs --shots
```

A gate that cannot fail is not a gate: every check in `m1/eval/` ships with a self-test that feeds it a known-bad sample, and those self-tests run inside the pipeline.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The project is currently a closed, single-author research codebase — the grammar is versioned and changes are recorded before they are coded.

## Roadmap

**Implemented**

- Closed grammar, validator, and three isomorphic render targets sharing one decision layer.
- Page composition derivation (seven page frames, feed+rail, centered reading column, mosaic) and the intent gate that fails when a declared composition is not delivered at runtime.
- Composite primitives: `search`, `table`, `login`, `paginator`, `form` with schema-checked slots.
- Corpus capture pipeline with robots, pacing and failure accounting; 41 curated models across 19 sites.
- Design language: Chinese-aware type scale, band rhythm, brand accent tokens measured from captured chrome, media role sizing, no-upscale rule.
- Evidence gates, gallery and side-by-side delivery artifacts.

**Planned**

- Dashboard / data-viz primitives — the corpus has a dashboard page but the grammar has no chart, series or unit-bearing value primitive.
- Prototype-specific frames for `search`, `table` and `profile`, which today only have the generic frame.
- `_region` as a semantic declaration, replacing the two-zone layout that is currently inferred from structure.
- Capture fidelity: image `src`/`alt` on captured nodes, collapsed panels captured element-by-element, the 1000-character node-text cap.
- M5 brand layer: currency glyphs, type scale and radius tokens.

The direction is that a backend should never have to describe pixels: as the primitive vocabulary grows, more of a real page becomes declarable intent, and the engine keeps the freedom to render the same meaning for another device, brand or language.

> Status honesty: the current head is a work-in-progress round-62 visual-repair checkpoint. Gates and reports from earlier revisions are snapshots — rerun the pipeline rather than trusting a number quoted in a document. Known gaps are listed in `docs/m1/composition.md` §8 and `m1/failures.md`.

## License

[GNU Affero General Public License v3.0](LICENSE.md) © ZisIsNotZis.
