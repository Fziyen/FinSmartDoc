# 0006: Structured answers and server-side citation validation

**Status:** Accepted (phase 1)

## Context
A RAG answer is only as trustworthy as its citations. Models occasionally cite excerpts
they were not given, paraphrase "quotes", or answer from general knowledge.

## Decision
- The prompt gives excerpts short aliases (C1…Cn), requires a `[C#]` marker after every
  factual sentence, and specifies the exact sentence to use when the excerpts do not
  answer the question ("Vastausta ei löytynyt annetuista asiakirjoista." /
  "The answer was not found in the provided documents.").
- The model returns structured output `{ found, answer, citations[{chunk, quote}] }`
  (Claude: `output_config.format`; Ollama: `format` JSON schema), validated with zod.
- The server then drops citations and markers for ids that were not retrieved, checks
  each quote against the chunk text (tolerating whitespace and case), converts verified
  quotes into highlight offsets, and flags unverified ones.
- If retrieval returns nothing, the API abstains without calling the LLM.
- Document text is escaped inside the prompt so it cannot close the excerpt tags and
  inject instructions.

## Consequences
- The UI can show a "quote not verified" badge instead of silently trusting the model.
- Abstentions and citation checks are logged per query, which gives phase 2
  (faithfulness, citation accuracy, abstention metrics) a starting point.
