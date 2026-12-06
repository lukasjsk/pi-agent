// Generation and prefill speed for the footer's speed segment, from the message
// lifecycle events (no wall-clock guesses between responses).
//
//   prefill:     request start (message_start) -> first streamed token, over the
//                UNCACHED prompt tokens only (pi's `input` plus cache-write): a
//                prompt-cache hit costs ~0 ms, so dividing the uncached count by a
//                wall clock that includes the cached prefix understates the rate;
//                the uncached count is what the engine actually processed.
//   generation:  first streamed token -> last streamed token, output tokens only
//
// While a response streams, `SpeedTracker` measures live from `message_update`
// events. At `message_end` it folds the finished numbers into the completed
// assistant message's persisted record (`usage.speed`), written the same way an
// extension replaces usage (docs: message_end handlers may return `{ message }`).
// Re-renders — including branch rebuilds after compaction or fork — find the
// speed again through the session entries, so the last response's speed survives
// exactly like the token and cost totals do.

/** Per-response speed in tokens per second. */
export interface ResponseSpeed {
  /** Output tokens per second, first streamed token to last. */
  generation: number;
  /** Uncached prompt tokens per second, request start to first streamed token. 0 when unknown. */
  prefill: number;
}

/** The persisted record `usage.speed`, as it appears on a branch entry. */
export interface PersistedSpeed {
  /** Output tokens per second, first token to last. */
  generation: number;
  /** Uncached prompt tokens per second, request start to first token. Absent when unknown. */
  prefill?: number;
}

/** Minimal assistant message shape the tracker reads and writes. */
export interface SpeedMessage {
  role?: string;
  stopReason?: string;
  provider?: string;
  model?: string;
  usage?: {
    input?: number;
    cacheWrite?: number;
    output?: number;
    speed?: PersistedSpeed;
  };
}

type StreamEvent = { type: string };

interface InFlight {
  key: string;
  startMs: number;
  firstTokenMs?: number;
  lastTokenMs?: number;
  outputTokens: number;
  /** Uncached prompt tokens: input + cacheRead - cacheWrite, the work the engine did. */
  uncachedInputTokens: number;
}

/**
 * Tokens the engine actually processed for the prompt. pi's `input` already excludes
 * cache hits (its parser computes input = prompt - cached - written), so the uncached
 * count is `input` plus cache-write tokens, which were computed but not read back.
 * Guarded at 0 for providers that report neither.
 */
export function uncachedPromptTokens(usage: { input?: number; cacheWrite?: number } | undefined): number {
  if (!usage) return 0;
  return Math.max(0, (usage.input ?? 0) + (usage.cacheWrite ?? 0));
}

/** Provider/model identity, so a model switch never shows the previous model's speed. */
export function modelKey(message: { provider?: string; model?: string } | undefined): string {
  return message ? `${message.provider ?? "?"}/${message.model ?? "?"}` : "?";
}

/** Stream-event types that mean "a token arrived". Tool-call argument deltas count. */
const TOKEN_EVENT_TYPES = new Set(["start", "text_delta", "thinking_delta", "toolcall_delta"]);

/** Finalize an in-flight measurement. Null when it cannot yield a generation rate. */
export function computeSpeed(f: InFlight): ResponseSpeed | null {
  if (f.firstTokenMs === undefined || f.lastTokenMs === undefined) return null;
  if (f.outputTokens <= 0) return null;
  const genMs = f.lastTokenMs - f.firstTokenMs;
  if (genMs <= 0) return null;
  const generation = (f.outputTokens * 1000) / genMs;
  let prefill = 0;
  if (f.uncachedInputTokens > 0 && f.firstTokenMs > f.startMs) {
    prefill = (f.uncachedInputTokens * 1000) / (f.firstTokenMs - f.startMs);
  }
  return { generation, prefill };
}

/** The live speed of an in-flight measurement, for footer renders during streaming. */
export function liveSpeed(f: InFlight | null, nowMs: number): ResponseSpeed | null {
  if (!f || f.firstTokenMs === undefined || f.outputTokens <= 0) return null;
  const genMs = nowMs - f.firstTokenMs;
  if (genMs <= 0) return null;
  return { generation: (f.outputTokens * 1000) / genMs, prefill: 0 };
}

/** Read the speed off a persisted assistant message (branch entry or message_end event). */
export function speedFromMessage(message: SpeedMessage | undefined): ResponseSpeed | null {
  if (!message || message.role !== "assistant") return null;
  if (message.stopReason === "error" || message.stopReason === "aborted") return null;
  const speed = message.usage?.speed;
  if (!speed || !(speed.generation > 0)) return null;
  return { generation: speed.generation, prefill: speed.prefill ?? 0 };
}

export class SpeedTracker {
  #inFlight: InFlight | null = null;
  #latest: { key: string; speed: ResponseSpeed } | null = null;
  #now: () => number;

  /** `now` is injectable so tests can span measurable time without wall-clock waits. */
  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /** Start measuring a new message. Non-assistant messages clear the state. */
  start(message: SpeedMessage): void {
    if (message.role !== "assistant") {
      this.#inFlight = null;
      return;
    }
    this.#inFlight = {
      key: modelKey(message),
      startMs: this.#now(),
      outputTokens: message.usage?.output ?? 0,
      uncachedInputTokens: uncachedPromptTokens(message.usage),
    };
  }

  /** One stream event for the in-flight assistant message. */
  update(event: StreamEvent & { message?: SpeedMessage }): void {
    const f = this.#inFlight;
    if (!f) return;
    // partial carries cumulative usage; take the processed-prompt size as it grows.
    const usage = event.message?.usage;
    if (usage) f.uncachedInputTokens = uncachedPromptTokens(usage);
    if (usage?.output !== undefined) f.outputTokens = Math.max(f.outputTokens, usage.output);
    if (TOKEN_EVENT_TYPES.has(event.type)) {
      const now = this.#now();
      f.firstTokenMs ??= now;
      f.lastTokenMs = now;
    }
  }

  /**
   * Finalize the in-flight measurement (message_end). Returns the persisted
   * record to write back onto the message, or null when nothing was measured.
   *
   * `finalMessage` is the finalized message pi hands to message_end handlers.
   * Providers that report usage only on the final chunk (llama.cpp) leave the
   * in-flight record without the cache split, so the finalized usage is folded
   * in here: it carries the true uncached prompt count the prefill rate needs.
   */
  finish(finalMessage?: SpeedMessage): PersistedSpeed | null {
    const f = this.#inFlight;
    this.#inFlight = null;
    if (!f) return null;
    const finalUsage = finalMessage?.usage;
    if (finalUsage) {
      f.uncachedInputTokens = uncachedPromptTokens(finalUsage);
      if (finalUsage.output !== undefined) f.outputTokens = Math.max(f.outputTokens, finalUsage.output);
    }
    const speed = computeSpeed(f);
    if (!speed) return null;
    this.#latest = { key: f.key, speed };
    const persisted: PersistedSpeed = { generation: speed.generation };
    if (speed.prefill > 0) persisted.prefill = speed.prefill;
    return persisted;
  }

  /** Live speed while tokens stream, or null between responses. */
  live(): ResponseSpeed | null {
    return liveSpeed(this.#inFlight, this.#now());
  }

  /** Last completed speed for a model, for re-renders between responses. */
  latest(key: string): ResponseSpeed | null {
    return this.#latest?.key === key ? this.#latest.speed : null;
  }

  clear(): void {
    this.#inFlight = null;
    this.#latest = null;
  }
}

/**
 * Wire a tracker to pi's message lifecycle events. Exported so the event plumbing
 * is testable without a pi runtime; index.ts calls this with the real ExtensionAPI.
 */
export function attachSpeedTracking(
  tracker: SpeedTracker,
  handlers: { on(event: string, handler: (event: any) => void): void },
): void {
  handlers.on("message_start", (event: { message?: SpeedMessage }) => {
    tracker.start(event.message ?? {});
  });
  handlers.on("message_update", (event: { message?: SpeedMessage; assistantMessageEvent?: { type?: string } }) => {
    if (event.message?.role !== "assistant") return;
    tracker.update({ type: event.assistantMessageEvent?.type ?? "none", message: event.message });
  });
  handlers.on("message_end", (event: { message?: SpeedMessage }) => {
    const message = event.message;
    if (message?.role !== "assistant") return;
    // Pass the finalized message: its usage carries the cache split that only
    // arrives on the final chunk for providers like llama.cpp.
    const persisted = tracker.finish(message);
    if (!persisted) return;
    // Fold the measurement into the message's usage so it persists with the
    // entry and survives branch rebuilds (same mechanism the docs prescribe for
    // usage replacements at message_end).
    message.usage = { ...message.usage, speed: persisted };
  });
}
