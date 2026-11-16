# Retrieval eval: baseline

Embedding model `voyage-4` · 71 answerable questions · 20 documents, 128 chunks · topK 10, candidates 40, RRF k 60 · chunk target 1200 chars, context header on

Scores are percentages with 95% bootstrap confidence intervals.

| Group         | n   | recall@10           | recall@5            | MRR@10            | nDCG@10           | hit@1             |
| ------------- | --- | ------------------- | ------------------- | ----------------- | ----------------- | ----------------- |
| **overall**   | 71  | 92.3 (85.9–97.9)    | 89.4 (81.7–95.8)    | 74.0 (65.0–82.2)  | 78.2 (70.5–85.2)  | 63.4 (52.1–74.6)  |
| lang: en      | 36  | 91.7 (80.6–100.0)   | 86.1 (75.0–97.2)    | 73.5 (60.5–85.1)  | 77.9 (66.5–88.1)  | 63.9 (47.2–77.8)  |
| lang: fi      | 35  | 92.9 (84.3–100.0)   | 92.9 (84.3–100.0)   | 74.5 (63.3–85.2)  | 78.5 (69.2–87.3)  | 62.9 (48.5–77.1)  |
| cross-lingual | 10  | 60.0 (30.0–90.0)    | 50.0 (20.0–80.0)    | 23.3 (8.3–44.2)   | 32.2 (12.9–52.2)  | 10.0 (0.0–30.0)   |
| factoid       | 28  | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | 84.5 (74.4–94.0)  | 88.4 (80.9–95.6)  | 75.0 (60.7–89.3)  |
| injection     | 1   | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | 33.3 (33.3–33.3)  | 50.0 (50.0–50.0)  | 0.0 (0.0–0.0)     |
| multi-span    | 8   | 93.8 (81.3–100.0)   | 93.8 (81.3–100.0)   | 93.8 (81.3–100.0) | 91.3 (78.8–100.0) | 87.5 (62.5–100.0) |
| numeric       | 10  | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | 83.3 (65.0–100.0) | 87.6 (73.9–100.0) | 70.0 (40.0–100.0) |
| paraphrase    | 8   | 87.5 (62.5–100.0)   | 75.0 (37.5–100.0)   | 64.1 (35.9–89.1)  | 69.7 (44.7–91.4)  | 50.0 (12.5–87.5)  |
| table-list    | 6   | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | 87.5 (62.5–100.0) | 90.5 (71.5–100.0) | 83.3 (50.0–100.0) |

Retrieval latency: p50 6 ms, p95 9 ms (reported only, never gated).

## Weakest questions (by nDCG@10)

| Question                                                                                               | nDCG@10 | recall@10 |
| ------------------------------------------------------------------------------------------------------ | ------- | --------- |
| en-xl-03: What monthly availability does Esimerkki Ohjelmistot guarantee in the maintenance agreement? | 0.0     | 0.0       |
| en-xl-04: How fast must views open in the purchase invoice processing system?                          | 0.0     | 0.0       |
| en-xl-06: How many people did the company employ at the end of June 2026?                              | 0.0     | 0.0       |
| fi-xl-01: Mikä on Order API:n pyyntöraja minuutissa?                                                   | 0.0     | 0.0       |
| fi-para-04: Mitä toimittaja maksaa takaisin, jos järjestelmä on liian usein poissa käytöstä?           | 0.0     | 0.0       |
| en-para-01: What happens if a partner fires off too many calls at the order interface?                 | 31.5    | 100.0     |
| en-xl-05: What was the company's revenue in the first quarter of 2026?                                 | 35.6    | 100.0     |
| fi-fact-12: Montako henkilöä yhtiössä työskenteli maaliskuun 2026 lopussa?                             | 43.1    | 100.0     |
