import assert from "node:assert/strict";
import test from "node:test";

import {
  attachSpeedTracking,
  computeSpeed,
  liveSpeed,
  modelKey,
  SpeedTracker,
  speedFromMessage,
  uncachedPromptTokens,
} from "./speed.ts";

const assistant = (over: Record<string, unknown> = {}) => ({
  role: "assistant",
  provider: "local-qwen4",
  model: "qwen4",
  usage: { input: 1000, output: 0 },
  ...over,
});

/** A tracker on a manually advanced clock, so timing assertions are exact. */
function fakeClockTracker() {
  let now = 1_000_000;
  const tracker = new SpeedTracker(() => now);
  return { tracker, advance: (ms: number) => { now += ms; }, now: () => now };
}

test("computeSpeed: generation spans first to last token, prefill start to first token", () => {
  const speed = computeSpeed({
    key: "p/m",
    startMs: 0,
    firstTokenMs: 500, // 1000 uncached tokens over 500ms -> 2000 tok/s prefill
    lastTokenMs: 2500, // 2000 output tokens over 2000ms -> 1000 tok/s generation
    outputTokens: 2000,
    uncachedInputTokens: 1000,
  });
  assert.equal(speed?.generation, 1000);
  assert.equal(speed?.prefill, 2000);
});

test("computeSpeed: no prefill when the processed-prompt size is unknown or tokens arrived instantly", () => {
  assert.equal(computeSpeed({ key: "p/m", startMs: 0, firstTokenMs: 100, lastTokenMs: 200, outputTokens: 100, uncachedInputTokens: 0 })?.prefill, 0);
  assert.equal(computeSpeed({ key: "p/m", startMs: 0, firstTokenMs: 0, lastTokenMs: 100, outputTokens: 100, uncachedInputTokens: 500 })?.prefill, 0);
});

test("computeSpeed: null without tokens or output", () => {
  assert.equal(computeSpeed({ key: "p/m", startMs: 0, outputTokens: 0, uncachedInputTokens: 0 }), null);
  assert.equal(computeSpeed({ key: "p/m", startMs: 0, firstTokenMs: 10, outputTokens: 0, uncachedInputTokens: 0 }), null);
  // Single instant response: first == last token time, no measurable rate.
  assert.equal(computeSpeed({ key: "p/m", startMs: 0, firstTokenMs: 10, lastTokenMs: 10, outputTokens: 5, uncachedInputTokens: 0 }), null);
});

test("liveSpeed: tracks elapsed time since the first token", () => {
  const inFlight = { key: "p/m", startMs: 0, firstTokenMs: 1000, lastTokenMs: 2000, outputTokens: 100, uncachedInputTokens: 0 };
  // 100 tokens measured 2s after the first token -> 50 tok/s
  assert.equal(liveSpeed(inFlight, 3000)?.generation, 50);
  assert.equal(liveSpeed({ ...inFlight, firstTokenMs: undefined }, 5000), null); // no token yet
  assert.equal(liveSpeed({ ...inFlight, outputTokens: 0 }, 5000), null); // no output
  assert.equal(liveSpeed(null, 3000), null);
});

test("liveSpeed: falls back to content deltas when usage arrives only at the end", () => {
  // OpenAI-style gateways (this repo's opencode-go provider included) attach usage to
  // the final stream chunk only, so a usage-based live rate would stay hidden for the
  // whole response. The delta count is the progress signal there.
  const inFlight = { key: "p/m", startMs: 0, firstTokenMs: 1000, outputTokens: 0, streamedTokens: 200, uncachedInputTokens: 0 };
  assert.equal(liveSpeed(inFlight, 3000)?.generation, 100);
  // A usage count wins once it is larger: it is exact, the deltas only bound it.
  assert.equal(liveSpeed({ ...inFlight, outputTokens: 400 }, 3000)?.generation, 200);
});

test("uncachedPromptTokens: input already excludes cache hits; writes count", () => {
  // pi's parser computes input = prompt - cached - written, so cacheRead must NOT
  // be added back (that double-counted the cached prefix and was the bug).
  assert.equal(uncachedPromptTokens({ input: 100, cacheWrite: 0 }), 100);
  assert.equal(uncachedPromptTokens({ input: 100 }), 100);
  // A write was computed but not read back, so it belongs to the processed count.
  assert.equal(uncachedPromptTokens({ input: 100, cacheWrite: 40 }), 140);
  assert.equal(uncachedPromptTokens(undefined), 0);
});

test("tracker: a cache-hit turn measures prefill over the uncached tokens only", () => {
  // The agent-turn case: 44k context, 42k served from the prompt cache, 2k actually
  // processed. pi reports input=2000 (cached excluded) and llama.cpp sends usage only
  // on the final chunk, so the in-flight message_start carries zero usage and the
  // uncached count arrives at message_end. 2000 uncached tokens over the 1s to the
  // first token -> 2000 tok/s, regardless of the 42k cached prefix.
  const { tracker, advance } = fakeClockTracker();
  const message = assistant({ usage: { input: 0, output: 0 } }); // message_start: usage unknown yet
  tracker.start(message as any);
  advance(1000); // engine processed 2000 uncached tokens in that second -> 2000 tok/s
  tracker.update({ type: "start", message: message as any }); // headers only, no content yet
  // Final usage chunk (pi maps it onto the partial before message_end fires).
  const finalMessage = { ...message, usage: { input: 2000, cacheWrite: 0, output: 50 } };
  tracker.update({ type: "text_delta", message: finalMessage as any }); // first token at 1000ms
  advance(100);
  // Live renders never report prefill: the finalized usage is not in yet.
  assert.equal(tracker.live()?.prefill, 0);
  tracker.update({ type: "text_delta", message: finalMessage as any }); // last token at 1100ms
  // message_end: finish() folds in the finalized usage. 2000 uncached tokens over the
  // 1.0s to the first token -> 2000 tok/s.
  const persisted = tracker.finish(finalMessage as any);
  assert.ok(persisted && Math.abs(persisted.prefill - 2000) < 1e-9, `prefill ${persisted?.prefill}`);
});

test("tracker: a streamed response yields generation and prefill, then persists on the message", () => {
  const { tracker, advance } = fakeClockTracker();
  const message = assistant({ usage: { input: 1000, output: 0 } });
  tracker.start(message as any);
  advance(500); // prefill: 1000 uncached tokens over 500ms -> 2000 tok/s
  tracker.update({ type: "start", message: message as any });
  for (let i = 0; i < 200; i++) {
    advance(5); // 200 tokens over 1000ms -> 200 tok/s
    tracker.update({ type: "text_delta", message: { ...message, usage: { input: 1000, output: i + 1 } } as any });
  }
  const live = tracker.live();
  assert.ok(live && live.generation > 0);
  const persisted = tracker.finish();
  // finish() stamps at the clock's current time; last token was the final update.
  assert.ok(persisted && persisted.generation > 0, "generation should be positive");
  assert.ok(persisted && (persisted.prefill ?? 0) > 0, "prefill should be measured");
  // The same speed is readable back off the message record.
  const read = speedFromMessage({ ...message, usage: { ...message.usage, speed: persisted! } } as any);
  assert.equal(read?.generation, persisted!.generation);
});

test("tracker: the stream-open event is not a token", () => {
  // `start` means the HTTP response opened, which for a remote model is the round
  // trip, not the first token. Dating firstTokenMs to it would report prefill over
  // the network latency and generation from before any content existed.
  const { tracker, advance } = fakeClockTracker();
  tracker.start(assistant() as any);
  tracker.update({ type: "start" });
  advance(100);
  assert.equal(tracker.live(), null);
});

test("tracker: a stream without usage measures live from deltas and finalizes on usage", () => {
  const { tracker, advance } = fakeClockTracker();
  const message = assistant({ usage: { input: 1000, output: 0 } });
  tracker.start(message as any);
  advance(500);
  tracker.update({ type: "start", message: message as any });
  advance(1000);
  // 100 deltas over the next second, with no usage on any of them.
  for (let i = 0; i < 100; i++) {
    tracker.update({ type: "text_delta", message: message as any });
    advance(10);
  }
  const live = tracker.live();
  assert.ok(live && Math.abs(live.generation - 100) < 1e-9, `live ${live?.generation}`);

  // The finalized usage replaces the delta estimate: 120 tokens over the 990ms
  // between the first and last delta.
  const persisted = tracker.finish({ ...message, usage: { input: 1000, output: 120 } } as any);
  assert.ok(persisted && Math.abs(persisted.generation - (120 * 1000) / 990) < 1e-9, `gen ${persisted?.generation}`);
  assert.ok((persisted?.prefill ?? 0) > 0, "prefill should still be measured");
});

test("tracker: non-assistant messages and errors never produce a speed", () => {
  const tracker = new SpeedTracker();
  tracker.start({ role: "user" } as any);
  tracker.update({ type: "text_delta" });
  assert.equal(tracker.finish(), null);

  const aborted = assistant({ stopReason: "aborted", usage: { input: 10, output: 5, speed: { generation: 100 } } });
  assert.equal(speedFromMessage(aborted as any), null);
});

test("tracker: latest is scoped per model, so a switch never shows the previous model's speed", () => {
  const { tracker, advance } = fakeClockTracker();
  const m1 = assistant();
  tracker.start(m1 as any);
  tracker.update({ type: "text_delta", message: { ...m1, usage: { input: 0, output: 10 } } as any });
  advance(100);
  tracker.update({ type: "text_delta", message: { ...m1, usage: { input: 0, output: 10 } } as any });
  tracker.finish();
  assert.ok(tracker.latest("local-qwen4/qwen4"));
  assert.equal(tracker.latest("other/model"), null);
});

test("attachSpeedTracking: folds the persisted speed into the message_end event's usage", () => {
  let now = 1_000_000;
  const tracker = new SpeedTracker(() => now);
  const handlers = new Map<string, (event: any) => void>();
  attachSpeedTracking(tracker, { on: (name, handler) => handlers.set(name, handler) });

  const startMessage = assistant({ usage: { input: 1000, output: 0 } });
  handlers.get("message_start")!({ message: startMessage });
  now += 500;
  handlers.get("message_update")!({ message: { ...startMessage, usage: { input: 1000, output: 50 } }, assistantMessageEvent: { type: "text_delta" } });
  now += 500;
  handlers.get("message_update")!({ message: { ...startMessage, usage: { input: 1000, output: 100 } }, assistantMessageEvent: { type: "text_delta" } });
  // message_end carries its own finalized message object (as pi does): the handler
  // writes the measurement onto that object's usage.
  const endMessage: Record<string, any> = { ...startMessage, usage: { input: 1000, output: 100 } };
  handlers.get("message_end")!({ message: endMessage });

  // 100 output tokens over 500ms of streaming -> 200 tok/s.
  assert.equal(endMessage.usage.speed.generation, 200);
  // The finalized usage's cache split feeds prefill: 1000 uncached tokens over the
  // 500ms to first token -> 2000 tok/s.
  assert.equal(endMessage.usage.speed.prefill, 2000);
});

test("speedFromMessage: reads persisted usage.speed and rejects unusable records", () => {
  assert.equal(speedFromMessage(undefined), null);
  assert.equal(speedFromMessage({ role: "user" }), null);
  assert.equal(speedFromMessage(assistant()), null); // no speed record
  const withSpeed = speedFromMessage({ ...assistant(), usage: { input: 0, output: 10, speed: { generation: 99.3, prefill: 2000 } } } as any);
  assert.equal(withSpeed?.generation, 99.3);
  assert.equal(withSpeed?.prefill, 2000);
});

test("modelKey: provider/model identity for stale-speed guarding", () => {
  assert.equal(modelKey({ provider: "p", model: "m" }), "p/m");
  assert.equal(modelKey(undefined), "?");
});

test("the footer's model lookup key matches the key built from messages", () => {
  // Regression: pi's Model carries `id`, not `model`. index.ts must build the lookup
  // key from { provider, model: model.id }, or it never matches what SpeedTracker
  // records from message.provider/message.model and the speed segment stays hidden.
  const message = { role: "assistant", provider: "local-qwen4", model: "unsloth/Qwen4-35B-A3B-GGUF:UD-IQ4_XS" };
  const piModel = { provider: "local-qwen4", id: "unsloth/Qwen4-35B-A3B-GGUF:UD-IQ4_XS" };
  assert.equal(modelKey({ provider: (piModel as any).provider, model: (piModel as any).id }), modelKey(message));
  // And the naive reading of the Model shape does NOT match — that was the bug.
  assert.notEqual(modelKey(piModel as any), modelKey(message));
});
