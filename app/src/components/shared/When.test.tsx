// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatDateTime } from "@/lib/format";
import { When } from "./When";

describe("a time said the short way", () => {
  it("is a <time> with its exact date and time, said after it, not only on a pointer's hover", () => {
    const iso = new Date(Date.now() - 2 * 3600_000).toISOString();
    const { container } = render(<When iso={iso} />);
    const time = container.querySelector("time")!;
    expect(time).toHaveAttribute("datetime", iso);
    expect(time.textContent).toBe(`2 hours ago (${formatDateTime(iso)})`);
    expect(time.querySelector(".sr-only")).toHaveTextContent(formatDateTime(iso));
  });

  it("is a dash with no time", () => {
    const { container } = render(<When iso={undefined} />);
    expect(container.textContent).toBe("–");
    expect(container.querySelector("time")).toBeNull();
  });
});
