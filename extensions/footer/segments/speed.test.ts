import assert from "node:assert/strict";
import test from "node:test";

import type { SegmentContext } from "../types.ts";
import { speedSegment } from "./speed.ts";

const baseContext = {
  model: undefined,
  isLocalModel: true,
  thinkingLevel: "off",
  sessionId: undefined,
  usageStats: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
  subagentCosts: {},
  speed: undefined,
  providerUsage: undefined,
  contextPercent: 0,
  contextTokens: 0,
  contextWindow: 0,
  usingSubscription: false,
  sessionStartTime: 0,
  git: { branch: null, staged: 0, unstaged: 0, untracked: 0 },
  options: {},
  width: 80,
  theme: { fg: (_name: string, text: string) => text } as any,
  colors: {},
  icons: {} as any,
} satisfies SegmentContext;

const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("speed segment is hidden without a measurement", () => {
  assert.equal(speedSegment.render(baseContext).visible, false);
});

test("speed segment shows generation only when prefill is unknown", () => {
  const rendered = speedSegment.render({ ...baseContext, speed: { generation: 99.3, prefill: 0 } });
  assert.equal(rendered.visible, true);
  assert.equal(stripAnsi(rendered.content), "⚡ 99.3 gen");
  // Slow rates keep their decimals.
  assert.equal(stripAnsi(speedSegment.render({ ...baseContext, speed: { generation: 4.25, prefill: 0 } }).content), "⚡ 4.3 gen");
});

test("speed segment shows generation and prefill with their rates", () => {
  const rendered = speedSegment.render({ ...baseContext, speed: { generation: 8.42, prefill: 1567.8 } });
  assert.equal(stripAnsi(rendered.content), "⚡ 8.4 gen · 1568 prefill");
  // Prefill rounds to whole tokens per second.
  assert.equal(stripAnsi(speedSegment.render({ ...baseContext, speed: { generation: 99.3, prefill: 2026.4 } }).content), "⚡ 99.3 gen · 2026 prefill");
});
