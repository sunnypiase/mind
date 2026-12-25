---
name: review
description: Check the cards of a Mind map with independent readers that have a clean context, and deal with their remarks.
argument-hint: "[map name] [claude|codex]"
disable-model-invocation: true
allowed-tools: mcp__plugin_mind_mind__review mcp__plugin_mind_mind__read mcp__plugin_mind_mind__edit mcp__plugin_mind_mind__ask
---

Request: $ARGUMENTS

Speak the person's language. Call `review` for the named map. If codex is named, pass `provider: "codex"`.

Check every remark against the predecessors of the card (`read` with `node`). If the gap is real, link the card to the decision it needs, add an intermediate question or refine the wording. If this changes the meaning of an accepted decision, discuss it with the person first. If the remark is wrong, use `dismiss_review`. Review the corrected cards and everything below them again until no confirmed remarks remain.

Tell the person how many cards were reviewed, what was fixed, and what was dismissed and why.
