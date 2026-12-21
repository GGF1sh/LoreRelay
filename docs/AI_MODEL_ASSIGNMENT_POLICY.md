# LoreRelay AI Model Assignment Policy

> Status: Canonical model-routing policy
> Owner preference: Keisuke
> Updated: 2026-12-22 JST

## Authority

This file is the source of truth for model assignment in new LoreRelay handoffs.

The active subscriptions are **Claude, Grok, and Gemini**. Claude is the Chief Integrator.

When an older chat, archived task, PR comment, Google Drive note, `docs/AI_INTEGRATOR_CHAT_HANDOFF.md`, or `docs/AI_REVIEW_BACKLOG.md` names a different integrator or model, this policy wins. Historical evidence does not need to be rewritten.

## Default routing

| Role | AI / Model | Client | Effort | Use |
| --- | --- | --- | --- | --- |
| Chief Integrator | Claude Opus 5.6 | Claude Code | High | architecture, orchestration, integration, merge-readiness report |
| Critical runtime implementation / repair | Claude Opus 5.6 | Claude Code | xHigh | save integrity, high-risk state transitions, races, crash windows |
| Normal implementation / repair | Grok 4.7 | Grok Build | High | bounded code work with a written brief |
| Small mechanical repair / docs | Claude Sonnet 5.6 | Claude Code | Medium | wording, small touch set, document cleanup |
| Independent review before merge | Gemini 4 Carbon | Antigravity | High | High-risk changes, adversarial architecture review |
| Broad same-pattern audit | Gemini 4 Neon | Antigravity | Medium | bulk audit; not an acceptance verdict for High-risk work |
| Gameplay exploit / boredom breaker | Grok 4.7 | Grok Build | Medium | dominant strategy / repetitive loop attacks |

This is a starting allocation, not a benchmark result on LoreRelay. Revise it when actual results disagree.

## Routing rule

1. Keep one implementation lane at a time. The Chief Integrator writes the brief and assigns the lane.
2. When independent review is required, use a different AI from the one that implemented the change. The verification policy decides whether review is required.
3. Always include the exact current model and effort in a handoff.
4. Select the model explicitly. Do not rely on a client's default; Grok Build may default to an older model.
5. If a listed model or effort is unavailable in the client, stop and tell the Chief Integrator. Do not substitute silently.
6. Merge authorization is unchanged and stays with `00_LORE_RELAY_WORKFLOW.md` and `docs/AI_WORKFLOW.md`.

## Retired from new assignments

Do not assign new LoreRelay development work to ChatGPT, Codex, or o3 unless the owner asks for it. Do not use the older Claude, Grok, or Gemini models named in past task packets.

This covers development work only. It does not remove or deprecate any GM connection that LoreRelay offers to players, including Codex App Server.

## Historical references

Existing merged PRs, review comments, task reports, and old handoff snapshots may retain retired model names as historical evidence. Do not edit those solely to erase the name. The rule applies to new routing decisions and new handoff wording.
