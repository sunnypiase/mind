---
name: brief
description: Build the final brief of a task from a Mind map for the implementer.
argument-hint: "[map name]"
allowed-tools: mcp__plugin_mind_mind__brief mcp__plugin_mind_mind__read mcp__plugin_mind_mind__ask mcp__plugin_mind_mind__edit
---

Map: $ARGUMENTS

Speak the person's language. Call `brief`. Say where the file is and retell the outcome in a few lines. If the brief is still a draft, name what is missing and offer to continue the discussion. If everything is ready, call `ask` with `target: "brief"` and ask the person to confirm the brief as a whole. After they agree, record `confirm` and build the file once more. Do not start the implementation yourself.
