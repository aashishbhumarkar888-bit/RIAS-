---
name: meeting-and-study-prep
description: Compile a focused study or interview prep brief using Chronicles memory, past sessions, and web research.
triggers: study prep, interview prep, prepare for, notes on, revise
autonomy_tier: TIER_1_AUTO
version: 1
---

# Meeting & Study Prep Brief

## Procedure
1. Call `search_past_sessions` with the topic keywords to surface prior discussions, fixes, or study notes.
2. Review active project contexts and Chronicles facts relevant to the topic.
3. If needed, inspect documentation or technical references via `inspect_webpage` or `web_search`.
4. Deliver a structured 1-page prep brief: **Core Concepts**, **Key Trade-offs / Gotchas**, **Practice Checklist**, and save important takeaways via `memory_add` if requested.

## Verification Checklist
- Grounded in verified memory/docs with clear next revision steps.
