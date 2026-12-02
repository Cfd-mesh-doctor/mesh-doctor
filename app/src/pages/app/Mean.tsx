// SPDX-License-Identifier: GPL-3.0-or-later
// A number as a case's results give it, on its results page and its own page alike: a force's mean ± how sure it is,
// and a share or a length ± its own, in its unit.
import type { ResultForce } from "@/engine/types";
import { uText } from "./raceNumbers";
import { newtons, plusMinus } from "./resultsView";

/** A force's mean with how sure it is, as the Results list's cards give it: "16.12 ± 0.0097". */
export function Mean({ f }: { f: ResultForce | null }) {
  return (
    <>
      <span className="tabular-nums">{newtons(f)}</span>{" "}
      <span className="text-xs text-muted-foreground">{plusMinus(f)}</span>
    </>
  );
}

/** A share, ± its uncertainty in points, or a length in m, ± its own, as the Mean of a force is written. */
export function Ratio({ text, u, unit }: { text: string; u: number | null; unit: string }) {
  return (
    <>
      <span className="tabular-nums">{text}</span>{" "}
      {u != null && <span className="text-xs whitespace-nowrap text-muted-foreground">± {uText(u)}&nbsp;{unit}</span>}
    </>
  );
}
