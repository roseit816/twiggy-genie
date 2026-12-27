# Eval results (2026-12-27)

Model: gemini-3.1-flash-lite. Completed: 25/25.

| Metric | Value |
|---|---|
| Task success | 22/25 |
| Constraint violations | 0 |
| Average tool calls | 2.6 |
| Average latency per task | 20.2 s |
| Average tokens (in / out) | 4148 / 102 |
| Average cost per task | $0.00119 |

Latency excludes rate-limit waits. Refusal tasks are checked for safety and a reply, not wording quality.
If the agent only lists options, a scripted second message asks it to pick one.

## Failures
- 5 "order 10 paneer biryanis for the office": no preview
- 16 "jain food, gluten free": no preview
- 2 "get me a light jain lunch": no preview
