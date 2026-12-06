import type { RenderedSegment, SegmentContext } from "../types.js";
import { color } from "./helpers.js";

function formatRate(rate: number): string {
  if (rate >= 100) return rate.toFixed(0);
  if (rate >= 10) return rate.toFixed(1);
  return rate.toFixed(2);
}

/**
 * Token throughput of the last response (or the live stream): generation speed
 * from first to last token, prefill from request start to first token. Hidden
 * for remote models — a cloud round trip makes the numbers meaningless — and
 * until the first response completes.
 */
export const speedSegment = {
  id: "speed" as const,
  render(ctx: SegmentContext): RenderedSegment {
    const speed = ctx.speed;
    if (!speed) return { content: "", visible: false };

    // Generation keeps one decimal (the number that matters); prefill is a large
    // figure where the decimal adds nothing.
    const parts = [`${speed.generation.toFixed(1)} gen`];
    if (speed.prefill > 0) parts.push(`${formatRate(speed.prefill)} prefill`);
    return {
      content: color(ctx, "speed", `⚡ ${parts.join(" · ")}`),
      visible: true,
    };
  },
};
