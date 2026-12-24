---
id: W-5C0E9A
status: active
superseded_by:
origin: claude
summary: Copilot's runtime gets one turn for each question and is stopped at the first failure, because it otherwise asks again by itself, at the cost of more requests.
locations:
  - server/copilot/runtime.ts#CopilotRuntime.ask
created: 2026-12-24
---

## What was asked

A plan's allowance should not be spent on anything the reader did not ask for
([ADR-0012](../adr/0012-chatgpt-plan-through-a-local-helper.md): no resending at a cost).

## What was done and why

The runtime is made for agents, which go on by themselves until a task is done. Tried against a stand-in
for the model, with version 2.0.16 of the SDK, a reply that stopped at the length limit made it ask twice
more, and it gave back only the last piece. With `maxToolTurns: 1` it asked once, and reported
`max_tool_turns`, which the app shows as a reply that was cut off, as with every other provider.

The name of the option speaks of tools, and there are none here. It still counts every turn.

The option does not cover failures. After an error of the server, or a reply that broke off, the runtime
sent the same question up to five more times, and each may count. So the first `model.call_failure` ends
the question, and the app decides what to do, as with every other provider. Only a request that GitHub calls
malformed (400) still goes out twice, since the second follows too closely to be stopped.

## Alternatives rejected

- Stopping at the second turn from the runtime's events: the second request has gone by then.
- Joining the pieces: a longer reply than asked for is most often a model going round in circles.

## Assumptions

- The option counts a carried-on reply as a turn in later versions of the SDK too. A test with the real
  runtime is not part of `npm test`, so this has to be tried again when the SDK is updated.

## When to revisit

When the SDK is updated, or gives a way to turn carrying on off by name.
