// SPDX-License-Identifier: GPL-3.0-or-later
// A picture of the app on the home page: a case's results as the app shows them, from the demo's recorded run of the
// coarse Ahmed body. The vortices behind it, from the gallery (its dark twin on a dark page), over the four numbers its
// results page leads with (raceNumbers' leadNumbers: a half model's doubled for the whole body), each ± how sure it is.
import vorticesDark from "../../../../docs/images/ahmed_Q20000_rear34.dark.png";
import vortices from "../../../../docs/images/ahmed_Q20000_rear34.png";
import recorded from "@/demo/results.json";
import type { CaseResults } from "@/engine/types";
import { Symbols } from "@/components/shared/Sym";
import { useDarkPage } from "@/lib/theme";
import { halfModel, leadNumbers } from "@/pages/app/raceNumbers";
import { windowSpan } from "@/pages/app/resultsView";

const doc = recorded as unknown as CaseResults;
const half = halfModel(doc);

/** How sure a number is: its note's first part, its ± (its drift, or what it is, is for its results page). */
function sure(note: string | undefined): string | undefined {
  const first = note?.split(" · ")[0];
  return first?.startsWith("±") ? first : undefined;
}

/** The numbers its results page leads with, each with how sure it is. */
const NUMBERS = leadNumbers(doc, half).map((n) => ({ label: n.label, value: n.value, sure: sure(n.note) }));

/** What a screen reader says for the picture: what it shows, and the numbers. */
const HERO_LABEL = "A case's results in the Mesh Doctor app: the vortices behind the demo's coarse Ahmed body, "
  + `and the numbers its results lead with: ${NUMBERS.map((n) => `${n.label} ${n.value}`).join(", ")}`;

export function HeroPreview() {
  const dark = useDarkPage();
  return (
    <div role="img" aria-label={HERO_LABEL}
      className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-pop">
      <div className="flex h-9 items-center gap-1.5 border-b border-border bg-surface-2 px-3.5" aria-hidden>
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="mx-auto rounded-md bg-surface px-3 py-0.5 font-mono text-[0.6875rem] text-muted-foreground ring-1 ring-border">
          Results · {doc.case}
        </span>
      </div>
      {/* A container: the numbers go four across only when the card is wide enough, wherever the page puts it */}
      <div className="@container p-4 sm:p-5" aria-hidden>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="text-sm font-semibold wrap-anywhere">{doc.case}</span>
          <span className="text-[0.6875rem] text-muted-foreground">
            Averaged over {windowSpan(doc)}{half && " · doubled for the whole body"}
          </span>
        </div>
        {/* 2:1 from the picture's bottom, past its title lines, which the line above says better at this size */}
        <img src={dark ? vorticesDark : vortices} alt="" width={1280} height={720} decoding="async"
          className="mt-3 aspect-[2/1] w-full rounded-lg border border-border bg-surface object-cover object-bottom" />
        {/* One strip, its numbers parted by lines (the border's colour through a 1 px gap): a row of four, or two by
            two. Each number's label, value and ± are rows of the strip's grid (subgrid), so a label on two lines keeps
            the values beside it in line. */}
        <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border shadow-card @md:grid-cols-4">
          {NUMBERS.map((n) => (
            <div key={n.label} className="row-span-3 grid grid-rows-subgrid gap-0 bg-surface p-2.5">
              {/* Wraps rather than being cut off, when the browser's text is made larger. */}
              <div className="text-[0.65625rem] leading-snug wrap-break-word text-muted-foreground"><Symbols text={n.label} /></div>
              {/* A size smaller under 24 rem, where two tiles a row have no room for a number and its unit at 16 px */}
              <div className="mt-0.5 text-sm font-semibold tracking-tight tabular-nums min-[24rem]:text-base">{n.value}</div>
              <div className="text-[0.625rem] wrap-break-word text-muted-foreground tabular-nums">{n.sure}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
