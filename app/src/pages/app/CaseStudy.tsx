// SPDX-License-Identifier: GPL-3.0-or-later
// A study's case, under the header of its run's page and its results page: the study it is a case of (the link to the
// study's page), its value of the setting the study varies and its place in the order solved ("case 2 of 5", as its
// name's number has it), and the nearest case made either side of it in the order of the setting, each the link to
// that case's same page, so a study's cases can be stepped through along its curve. Nothing for a case no study has,
// or from an engine before API 1.36, which has no studies.
import { ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useAppPath } from "@/engine/context";
import { IDLE_POLL_MS, useStudies } from "@/engine/hooks";
import type { StudyBrief } from "@/engine/types";
import { withUnit } from "./caseStart";
import { resultsPagePath } from "./resultsView";
import { caseOfStudy, settingAt } from "./studyView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** Under a study's case's header: which study, its value and place, and its neighbours. `page`: the page it is on,
 *  which its neighbours' links open too. */
export function CaseStudy({ name, page }: { name: string; page: "run" | "results" }) {
  const to = useAppPath();
  const studies = useStudies(IDLE_POLL_MS);
  const at = caseOfStudy(studies.data?.items, name);
  if (!at) return null;
  const { study, point, k, n, lower, higher } = at;
  const pathOf = (c: string) => to(page === "run" ? `/solve/${encodeURIComponent(c)}` : resultsPagePath(c));
  const step = (p: StudyBrief["points"][number] | null, way: "Lower" | "Higher") => p && (
    <Button variant="ghost" size="sm" asChild>
      <Link to={pathOf(p.case)}>
        {way === "Lower" && <ChevronLeft aria-hidden />}
        <span className="sr-only">{way} {study.label.toLowerCase()}:</span>{" "}{p.case}, {withUnit(p.value, study.unit)}
        {way === "Higher" && <ChevronRight aria-hidden />}
      </Link>
    </Button>
  );
  return (
    <nav aria-label={`Its study, ${study.name}`}
      className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-card px-4 py-2 text-sm">
      <p className="flex min-w-0 items-start gap-2 py-1">
        <SlidersHorizontal className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-pretty">
          Case {k} of {n} of the study{" "}
          <Link to={to(`/studies/${encodeURIComponent(study.name)}`)} className={LINK}>{study.name}</Link>, at{" "}
          {settingAt(study, point.value)}
        </span>
      </p>
      {(lower || higher) && (
        <div className="-mx-2 flex flex-wrap gap-1">
          {step(lower, "Lower")}
          {step(higher, "Higher")}
        </div>
      )}
    </nav>
  );
}
