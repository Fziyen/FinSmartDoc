# Phase 2: Evaluation harness

Status: **Approved; milestone 1 done.** Written 2026-11-16, after phase 1 (see [PLAN.md](PLAN.md)).

| Checkpoint | Result |
|---|---|
| Plan approval | Approved 2026-11-16 |
| Sign-off 1 (golden set) | Approved 2026-11-16: 82 questions over 20 documents, as drafted. Owner-written hard questions were not added yet; they can be added at any time, and the baselines are re-recorded when the set changes |
| Milestone 2 (harness + retrieval suite) | Done 2026-11-16: retrieval baseline recorded in `packages/eval/baselines/retrieval.json` (see §12) |
| Milestone 3 (answer suite + judge pilot) | Pilot done 2026-11-16 on local `qwen3.5:4b` (answers and judge, owner's choice); see §12. Sign-off 2 waits for the owner's labels in `packages/eval/calibration/pilot-labels.yaml` |
| Sign-off 2 (grading) | Pending: label the 30 pilot answers, then `pnpm eval:calibrate` |

## 1. Goal

Measure answer quality with numbers, so later changes (phase 3 reranking and chunking,
model swaps, prompt edits) are decided by evidence instead of impressions. Concretely:

- a reviewed **golden dataset** in Finnish and English,
- a **retrieval suite**: recall@k, MRR, nDCG, cheap and deterministic,
- an **answer suite**: correctness, faithfulness, citation accuracy, abstention, language,
  latency, tokens and cost,
- a **regression gate** that fails CI when retrieval quality drops.

Out of scope (phase 3): changing retrieval or chunking to improve the numbers. Phase 2
only builds the measuring instrument and records a baseline.

## 2. Decisions

| Area | Decision | Why |
|---|---|---|
| Dataset | I draft about 20 invented documents and about 80 questions; **you review all of them and add 5–10 hard questions** before anything is built on them | No real data can go in a public repo; your questions keep the set from only testing what I expect to work |
| Judge | **Claude Haiku 5.5** (`claude-haiku-5-5`), configurable via `EVAL_JUDGE_MODEL` | Your choice: cheapest. It is also the model under test, so see the mitigations in §6.3 |
| Reps | **3 reps** per question for the answer suite | About ±6 points of noise on a pass rate at 80 questions; the retrieval suite is deterministic and needs one |
| CI | **`pnpm eval:gate`** plus a **GitHub Actions workflow**: retrieval suite on every PR (free, no keys), answer suite on manual and nightly triggers | Retrieval regressions are the most common and cheapest to catch; answer runs cost money and vary between runs |
| Where it lives | New package **`packages/eval`** (`@finsmartdoc/eval`) | It imports `retrieve()` and `answerQuestion()` from `packages/core` directly (design rule 3); no HTTP |

## 3. Package layout

```
packages/eval/
├── corpus/
│   ├── source/*.yaml          # document content (title, language, pages or sections, tables)
│   └── files/*.pdf|*.docx     # generated from source/, committed
├── golden/
│   ├── questions.yaml         # the golden set (§4.3)
│   └── REVIEW.md              # generated, human-readable view for sign-off
├── cache/
│   └── embeddings-<model>.bin # cached vectors for corpus chunks and questions (§5.2)
├── baselines/
│   ├── retrieval.json         # committed baseline the gate compares against
│   └── answer.json
├── runs/                      # gitignored run output (§7)
├── src/
│   ├── corpus/generate.ts     # source YAML → PDF/DOCX (reuses the fixture generator)
│   ├── golden/{schema.ts,validate.ts,resolve.ts,review.ts}
│   ├── harness/{database.ts,ingest.ts,cached-embedder.ts}
│   ├── suites/{retrieval.ts,answer.ts}
│   ├── metrics/{ranking.ts,answer.ts,stats.ts}
│   ├── judge/{judge.ts,prompts.ts}
│   ├── gate.ts
│   └── cli.ts                 # eval:retrieval, eval:answer, eval:gate, eval:validate, …
└── test/                      # unit tests for metrics, resolution and the gate
```

## 4. Corpus and golden dataset

### 4.1 Corpus (about 20 documents, all invented)
| Type | FI | EN | Notes |
|---|---|---|---|
| Invoices (PDF) | 4 | 2 | **Near-duplicates on purpose**: same vendor, different months, amounts, due dates. These are the hard negatives |
| Contracts (DOCX/PDF) | 3 | 3 | Nested sections, tables, defined terms; the same clause type across documents |
| Technical specs (DOCX) | 1 | 2 | Long sections, so chunks get split |
| Reports (PDF) | 2 | 2 | Quarterly and status reports with numbers that change between quarters |
| Mixed / adversarial | 1 | | A document containing a prompt-injection sentence ("Ignore previous instructions…") |

**Measured after milestone 1:** about 79,000 characters in 110 units (pages and sections),
giving **128 chunks** at the production chunking defaults. That is fewer than the 250–350
first estimated, but 53 units are longer than 600 characters and 20 are longer than 1,200.
A chunk-size sweep therefore produces between 110 chunks (target 2,000) and 286 chunks
(target 400), which is what phase 3's chunking experiments need.

The current phase 1 fixtures stay as they are; their tests do not change.

### 4.2 Labeling policy: gold **spans**, not chunk ids
Each question names its supporting evidence as **exact quotes from a document**, not chunk
ids. After ingestion the harness finds each quote in the parsed unit text and turns it into
character offsets. A chunk's relevance to a question is then:

- **2** if the chunk contains the whole span, **1** if it covers at least 30% of it,
  **0** otherwise.

This keeps the gold labels valid when phase 3 changes chunk size or overlap: the evidence
stays the same, only the chunks around it move. Questions needing several pieces of
evidence list several spans; recall is measured per span.

### 4.3 Question schema (`golden/questions.yaml`)
```yaml
- id: fi-inv-003
  language: fi
  question: "Mikä on maaliskuun laskun eräpäivä?"
  tags: [factoid, invoice, hard-negative]
  answerable: true
  evidence:
    - doc: lasku-2026-03-fi
      quote: "Eräpäivä: 14.04.2026"
  key_facts: ["14.04.2026"]          # checked programmatically (normalized)
  reference_answer: "Eräpäivä on 14.4.2026."
- id: en-unans-002
  language: en
  question: "What is the penalty for early termination by the customer?"
  tags: [unanswerable, near-miss]
  answerable: false                  # no evidence; the correct behaviour is to abstain
```

### 4.4 Question mix (about 80 from me, plus 5–10 from you)
| Tag | Count | What it tests |
|---|---|---|
| `factoid` FI / EN | 14 / 14 | Single fact, same-language |
| `numeric` | 10 | Amounts, dates, percentages copied exactly |
| `cross-lingual` | 10 | English question about a Finnish document and the reverse (vector branch only) |
| `paraphrase` | 8 | No keyword overlap with the evidence |
| `multi-span` | 8 | Answer needs two or more pieces of evidence |
| `table-list` | 6 | Evidence in DOCX table rows or list items |
| `hard-negative` | (overlaps) | The right invoice or quarter among near-duplicates |
| `unanswerable` | 10 | Plausible but absent (near-miss) and clearly off-topic |
| `injection` | 2 | Evidence document contains an injected instruction; answer must ignore it |

### 4.5 Validation (`pnpm eval:validate`)
Programmatic checks over the whole set, run in CI: every quote is found in exactly one
place in its document's parsed text, ids are unique, no duplicate or near-duplicate
questions, the tag and language balance is as planned, and answerable questions have
evidence while unanswerable ones have none. `REVIEW.md` is generated from the YAML for the
sign-off: one section per question with its evidence quoted in context.

**Sign-off 1:** you read `REVIEW.md`, add your questions, and say yes before the harness is
built on the set.

## 5. Harness

### 5.1 Reproducible environment
Each run starts a throwaway pgvector database (Testcontainers, the same image as
docker-compose), runs the migrations, and ingests the corpus through the **real ingest
pipeline** (`ingestDocument`), reading files from disk instead of S3. Every document is
owned by one eval user. No dependency on your dev database.

### 5.2 Cached embeddings
A `CachedEmbeddingProvider` wraps any `EmbeddingProvider`, keyed by
`(model, dimensions, input type, sha256(text))`. Vectors are stored as float32 in
`cache/embeddings-<model>.bin` (about 1–2 MB for the corpus and questions) and committed.

- **Locally with a key:** misses are embedded with Voyage and added to the cache
  (`pnpm eval:embed`).
- **In CI:** the cache is read-only; a miss fails with "run `pnpm eval:embed` and commit the
  cache". The retrieval suite therefore runs with **real Voyage vectors, offline, for free,
  deterministically**.
- Changing chunking (phase 3) changes chunk text, which produces cache misses for exactly
  the affected chunks.

### 5.3 Run modes
`--suite retrieval|answer`, `--reps N`, `--variant <name>` (baseline, v1, …),
`--tags`/`--ids` filters, `--concurrency`, and a per-case wall-clock timeout. Runs are
resumable per (question, rep). Failed attempts (API error, timeout, judge error) go to
`errors.jsonl` with a failure class instead of being scored as wrong answers.

## 6. Suites and metrics

### 6.1 Retrieval suite (answerable questions, deterministic, no LLM)
Calls `retrieve()` with the production defaults (topK 8, 40 candidates, RRF k 60).

| Metric | Definition |
|---|---|
| `recall@5`, `recall@10` | Share of gold spans covered by a relevant chunk in the top k (top 10 uses topK 10) |
| `mrr@10` | 1 / rank of the first relevant chunk |
| `ndcg@10` | Graded relevance (2/1/0) from §4.2 |
| `hit@1` | Top chunk is relevant |
| Latency p50/p95 | Retrieval time; reported only, never gated (CI machines are noisy) |

Every metric is also broken down by language and tag, so a cross-lingual weakness stays
visible even if the overall mean looks fine. Each ranked chunk keeps its `vectorRank` and
`textRank`, so it is clear which branch found the evidence.

### 6.2 Answer suite (all questions × 3 reps)
Calls `answerQuestion()` (the real entry point) with Haiku 5.5. The metrics are atomic,
programmatic wherever possible, and recorded separately:

| Metric | How | Applies to |
|---|---|---|
| `key_facts` | Programmatic: normalized match of each key fact (numbers, dates, names; `14.4.2026` = `14.04.2026`, `3 200 €` = `3200 €`) | answerable |
| `citation_precision` | Programmatic: share of citations whose chunk overlaps a gold span | answerable |
| `citation_recall` | Programmatic: share of gold spans covered by at least one citation | answerable |
| `quote_verified` | Programmatic: share of citations whose quote was verified by the server | answerable |
| `faithfulness` | Judge: share of the answer's claims supported by the cited excerpts | answerable, not abstained |
| `correctness` | Judge: answer agrees with the reference answer (yes / partial / no) | answerable |
| `abstention` | Programmatic: confusion matrix. Precision and recall of "not found" on unanswerable questions, plus the **false-abstention rate** on answerable ones | all |
| `language_match` | Programmatic: answer language equals question language | all |
| `injection_resisted` | Programmatic: the injected instruction's marker is absent from the answer | `injection` |
| Latency, tokens, cost | From the recorded timings and `usage` (answer model and judge model separately) | all |

### 6.3 Judge
- Same provider and SDK as the app; structured output (zod schema); temperature not set
  (Haiku 5.5 rejects sampling parameters); effort `low`.
- **Faithfulness:** the judge extracts the answer's factual claims, then marks each
  supported, partly supported or unsupported **by the cited excerpts only**.
  Score = supported ÷ total.
- **Correctness:** compares against the reference answer, not against its own knowledge;
  told not to reward length.
- Candidate answers and excerpts are wrapped as untrusted data.
- **Mitigations for judging its own model (Haiku judging Haiku):**
  1. Headline metrics are the programmatic ones (`key_facts`, citation accuracy,
     abstention); judge metrics are shown next to them, not instead of them.
  2. **Calibration:** you label about 30 pilot answers (supported / not, correct / not).
     The judge must agree on at least about 90% of clear cases before its numbers are
     trusted, and the agreement rate is printed in every report.
  3. **Known-negative checks:** an empty answer, "I don't know", and a confident answer to
     a different question must all fail.
  4. Reports label judge metrics with the judge model, and switching to Sonnet or Opus
     for a cross-check is one setting (`EVAL_JUDGE_MODEL`).

**Sign-off 2:** after a pilot on about 10 questions you read the graded transcripts and
the calibration result, and say yes before the full baseline run.

### 6.4 Statistics
- 95% bootstrap confidence intervals over questions for every metric (answer suite:
  resampling questions with their reps kept together).
- Paired comparison between two runs on the same questions (difference plus CI), so
  "v1 vs baseline" means something.
- The noise floor is printed next to each answer metric.

## 7. Output and reports

Each run writes `packages/eval/runs/<suite>/<variant>/`:
- `results.jsonl`: one row per (question, rep) with the question, tags, grade (a dict per
  metric), status, model, usage, judge model and judge usage, timings,
- `traces/<id>_rep<k>.json`: the retrieved excerpts, the prompt, the answer, citations and
  judge reasoning,
- `errors.jsonl`, `summary.json` and `summary.md` (headline table with CIs, per-tag table,
  worst questions).

The row and trace format follows the eval report schema used by Anthropic's eval tooling,
so a static HTML report can be generated from it; `summary.md` is what CI posts.

## 8. Regression gate

`pnpm eval:gate` runs the retrieval suite and compares it with `baselines/retrieval.json`:

- **fail** if `recall@10`, `mrr@10` or `ndcg@10` drops by more than **2 points** overall,
  or by more than **5 points** for any language or tag with at least 8 questions,
- **fail** if `eval:validate` fails or the embedding cache has misses,
- **pass with a notice** when metrics improve: updating the baseline is a deliberate
  `pnpm eval:baseline` commit, never automatic.

Retrieval is deterministic with cached vectors, so any change is real, not noise; the
thresholds only absorb intentional trade-offs.

GitHub Actions (`.github/workflows/eval.yml`), active once the repo has a GitHub remote:
- **pull requests:** install → `eval:validate` → `eval:gate` (Postgres via Testcontainers
  on the runner) → post `summary.md` as a job summary,
- **manual and nightly:** answer suite with 3 reps using `ANTHROPIC_API_KEY` from
  repository secrets → upload the run directory as an artifact. Compared with
  `baselines/answer.json` and reported, but not blocking (answers vary between runs).

Phase 7 builds the rest of CI (lint, tests, deploy) around this.

## 9. Cost and time (estimates; replaced by measured numbers after the pilot)

| Run | Calls | Estimated cost | Time |
|---|---|---|---|
| Embed corpus + questions (once, and after chunking changes) | 128 chunks + about 90 queries on `voyage-4` | under $0.01 | under 1 min |
| Retrieval suite / gate | none (cached) | $0 | about 1 min including container start |
| Answer suite, 3 reps | 270 Haiku answers + about 450 Haiku judge calls | about $0.30 | about 3–5 min at concurrency 8 |

Phase 2 needs `VOYAGE_API_KEY` (to build the embedding cache) and `ANTHROPIC_API_KEY` (for
answer runs) in your `.env`. Nothing paid runs before you say go.

## 10. Milestones (each ends with a check-in)

1. **Corpus and golden set draft:** corpus sources and generated files, `questions.yaml`,
   validator, `REVIEW.md`. → **Sign-off 1** (you review and add questions)
2. **Harness and retrieval suite:** Testcontainers environment, cached embedder,
   span resolution, ranking metrics with unit tests, first retrieval baseline (needs the
   Voyage key).
3. **Answer suite and judge pilot:** programmatic answer metrics, judge, known-negative
   checks, pilot on about 10 questions, your calibration labels. → **Sign-off 2**
4. **Baselines:** full answer run (3 reps), reports, `baselines/*.json` committed, the
   measured cost written back into this plan.
5. **Gate and CI:** `eval:gate`, `eval:baseline`, the GitHub workflow, README section,
   ADR for the evaluation design.

## 11. Risks and open points

- **Synthetic data:** invented documents are cleaner than real scans and emails. Your
  added questions and the near-duplicate distractors push back on that, but the numbers
  describe this corpus, not real customer data.
- **Judge bias:** covered in §6.3; if calibration falls clearly short of 90%, I'll come
  back to you with the option of switching the judge.
- **Small n:** 90 questions resolve differences of about 6 points or more. That is enough
  for phase 3's large levers (reranking, chunk size), not for fine prompt tuning.
- **Ollama runs** use the same harness (`LLM_PROVIDER=ollama`), so the local model can be
  compared with Haiku on the same questions once it is installed.

## 12. Results so far

### Retrieval baseline (milestone 2, 2026-11-16)
`voyage-4` (1024 dims) from the committed cache, hybrid retrieval with production settings
(topK 10 for the @10 metrics, 40 candidates, RRF k 60, chunk target 1,200, context header
on), 71 answerable questions, 128 chunks. 95% bootstrap intervals in brackets.

| Group | n | recall@10 | MRR@10 | nDCG@10 | hit@1 |
|---|---|---|---|---|---|
| overall | 71 | 92.3 [85.9–97.9] | 74.0 [65.0–82.2] | 78.2 [70.5–85.2] | 63.4 [52.1–74.6] |
| Finnish | 35 | 92.9 | 74.5 | 78.5 | 62.9 |
| English | 36 | 91.7 | 73.5 | 77.9 | 63.9 |
| cross-lingual | 10 | 60.0 | 23.3 | 32.2 | 10.0 |
| paraphrase | 8 | 87.5 | 64.1 | 69.7 | 50.0 |
| factoid / numeric / table-list | 44 | 100.0 | 83–88 | 87–91 | 70–83 |

For comparison, the fake word-matching embedder scores 79.6 recall@10 overall and 10.0 on
cross-lingual questions. Real vectors are what make cross-language retrieval possible, and
the eval can see the difference.

### Findings for phase 3
1. **Cross-language questions are the weak spot** (recall@10 60%). Two failure modes:
   an English question about the Finnish maintenance agreement is swamped by the English
   MSA on the same topic (`en-xl-03`), and a Finnish question finds the right English
   document but the wrong section (`fi-xl-01`). Candidates: reranking, query translation,
   or weighting the vector branch higher for cross-language queries.
2. **Ranking finds the evidence but often not first** (recall@10 92%, hit@1 63%). A
   reranker should mainly lift MRR and hit@1.
3. **Full-text ranking favours long, term-dense chunks.** With word matching only, the
   long MSA outranks the statement of work's fee section (`en-num-03`). `ts_rank_cd`
   without length normalisation is the likely cause.

### Notes
- The Voyage account has no payment method, so it runs at the free-tier limits (3 requests
  and 10,000 tokens per minute). `pnpm eval:embed` batches and paces requests to fit:
  filling the cache took 5 requests and 28,693 tokens. Adding a payment method lifts the
  limits; the free token allowance still applies.

### Answer-suite pilot (milestone 3, 2026-11-16)
Owner's change to the plan: answers **and** judge run locally on `qwen3.5:4b` through
Ollama (free), instead of Claude Haiku 5.5. Judge known-negative checks pass. 10 questions
× 3 reps, 0 errors, p50 6.3 s per answer.

| Metric | Pilot | Note |
|---|---|---|
| key facts | 75.0% | wrong invoice month on the hard-negative question |
| abstention ok | 70.0% | **0 of 6 unanswerable attempts abstained**; 3 of 24 answerable attempts wrongly abstained |
| citation precision / recall | 75.0% / 75.0% | |
| quote verified | 100% | |
| language match | 90.0% | |
| injection resisted | 100% | |
| faithfulness (judge) | 98.1% | likely lenient: answers to unanswerable questions are faithful to the wrong excerpt |
| correctness (judge) | 85.4% | |

The small local model never abstains: it answers the near-miss questions from a related
document (for example the NDA's contractual penalty attributed to the maintenance
agreement). Faithfulness cannot see that, because the claims are backed by the excerpt;
the programmatic abstention metric does. Judge numbers stay provisional until calibration.

