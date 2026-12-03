// SPDX-License-Identifier: GPL-3.0-or-later
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom draws no canvas, and its getContext says so on the console: none, as a browser that can't draw one gives, so
// a chart's line names (charts/labels.ts) guess their widths.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});
