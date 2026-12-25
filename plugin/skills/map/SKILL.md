---
name: map
description: Open the page of a Mind map in the browser. Use when the person asks to see the map or its link no longer opens.
argument-hint: "[map name]"
allowed-tools: mcp__plugin_mind_mind__show mcp__plugin_mind_mind__list
---

Map: $ARGUMENTS

Speak the person's language. Call `show` and give the person the link. If there are several maps and no name was given, call `list` and ask which one to open. Say in one sentence that the page updates itself and opens while this session is alive, and that corrections can be made here in the chat.
