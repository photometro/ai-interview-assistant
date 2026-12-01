# Configurable learning batches and background AI preparation

## Status

Accepted

## Context

Generating a complete learning package after a learner opens a question puts model latency directly in the practice flow. Import already has the source question, reference answer, category, and excerpt needed to begin preparing content earlier.

The learner also needs control over the size of each practice group and how much AI work starts during import. A fixed five-question burst is too rigid, while generating every question at once can make imports expensive and slow. AI-produced instructional material should be immediately usable without implying that a person checked it.

## Decision

- Global settings define the defaults for new books: 3, 5, 8, or 10 questions per group, and 0 to 3 groups to prewarm after import. Import can override both values; the chosen values are stored with the book.
- Import creates queued jobs for up to `group size × prewarm groups` questions and returns without waiting for AI. Jobs remain queued if the API key is not configured and resume when it is added.
- A single background worker processes jobs serially. Startup recovers jobs left in `processing` as `queued`; editing a source question invalidates its generated package.
- On successful generation, the canonical question row receives the package immediately with `source: ai` and `reviewed: false`. It is usable in the learning flow without a manual approval step, while the interface clearly says it is AI-generated and not human-verified. The original question and reference answer remain unchanged.
- After a learner completes a group, the next group is queued automatically. The interface offers that group as the next step; it does not repeat the completed group.
- The existing generation and validation route remains the sole package generator. Preparation status and package contents stay in SQLite so they survive browser cache clearing and service restarts.
- AI usage records are stored locally in SQLite: model token counts, OCR pages, ASR seconds, TTS billed characters, and successful document parses. Cost is an estimate based on the configured provider's published rates at request time. When a successful document parse does not report its page count, the event is counted as unpriced instead of inventing an amount.

## Consequences

Import stays responsive while preparation overlaps with other work. Learners can start before preparation finishes, and later groups are prepared as they progress. Group and prewarm controls bound initial work, although the selected settings can still trigger paid provider requests. AI packages are directly useful but remain visibly unverified. Cost statistics are useful for monitoring local usage, but they are estimates rather than provider billing records.
