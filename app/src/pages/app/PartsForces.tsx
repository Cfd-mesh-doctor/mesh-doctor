// SPDX-License-Identifier: GPL-3.0-or-later
// A case's forces per part (GET /parts/{case}, API 1.33), a part of its own page (CasePage.tsx, #parts) and of its
// results page (CaseResults.tsx): each part's drag and vertical force with its share of the model's as a bar, its CdA
// and ClA and how much of its drag is friction, its walls on opening it, and the model's sum checked against its run's
// own total, as its newest parts job worked them out, which Work out forces per part starts; Group its walls… sets which
// walls make each part (PartsGroupsDialog.tsx). A half model's forces, CdA and ClA are doubled for the whole car, as
// its results are; its shares are as they are.
import { ChevronRight, Group, ListChecks, Shapes } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ToneBadge } from "@/components/shared/badges";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { NUMBERS, ROW_NAME, RowCard } from "@/components/shared/listRow";
import { More } from "@/components/shared/More";
import { Symbols } from "@/components/shared/Sym";
import { When } from "@/components/shared/When";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError, explain } from "@/engine/errors";
import { useStartJob } from "@/engine/hooks";
import { isActive, type Parts, type PartsGroup } from "@/engine/types";
import { formatCount, formatNumber, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { Go, LINE, LINK, Part, Warnings } from "./casePart";
import { useCaseParts } from "./caseParts";
import { PartsGroupsDialog } from "./PartsGroupsDialog";
import {
  barOf, frictionShare, offText, partsBadge, partsFactor, partsWarnings, shareScale, shareText, signed, verticalWord,
  wallsOf, type Scale,
} from "./partsView";

/** A part's share of the model's force as a bar on its column's scale, with the zero line where a share is below 0;
 *  its number is beside it, so the bar is only drawn. Its colours are kept on paper too. */
function ShareBar({ share, scale }: { share: number | null; scale: Scale }) {
  if (share == null) return null;
  const { left, width, zero } = barOf(share, scale);
  return (
    <span className="relative inline-block h-2 w-14 shrink-0 rounded-full bg-surface-2 align-middle ring-1 ring-border ring-inset [print-color-adjust:exact] sm:w-20" aria-hidden>
      <span className="absolute inset-y-0 rounded-full bg-chart-1" style={{ left: `${left}%`, width: `${width}%` }} />
      {scale.lo < 0 && <span className="absolute -inset-y-0.5 w-px bg-muted-foreground" style={{ left: `${zero}%` }} />}
    </span>
  );
}

/** A force and, under it, its share of the model's with its bar. */
function ForceCell({ n, share, scale }: { n: number; share: number | null; scale: Scale | null }) {
  return (
    <TD className={NUMBERS}>
      <div>{signed(n)}</div>
      <div className="mt-0.5 flex items-center justify-end gap-2 text-xs text-muted-foreground">
        {scale && <ShareBar share={share} scale={scale} />}
        <span className="min-w-12">{shareText(share)}</span>
      </div>
    </TD>
  );
}

/** Its walls, each with its drag and vertical force: what a part takes, on opening it. */
function WallList({ doc, g, factor, label, indent }: {
  doc: Parts; g: PartsGroup; factor: number; label: string; indent?: boolean;
}) {
  const word = verticalWord(doc).toLowerCase();
  return (
    <ul aria-label={label} className={cn("grid gap-x-6 gap-y-1 text-[0.8125rem] sm:grid-cols-2 xl:grid-cols-3", indent && "pl-5")}>
      {wallsOf(doc, g).map((w) => (
        <li key={w.name} className="min-w-0">
          <span className="font-medium wrap-anywhere">{w.name}</span>{" "}
          <span className="text-muted-foreground tabular-nums">
            drag {signed(w.drag * factor)}&nbsp;N · {word} {signed(w.vertical * factor)}&nbsp;N
          </span>
        </li>
      ))}
    </ul>
  );
}

const COLUMNS = 6;

/** A part's row, whose name opens its walls under it. */
function PartRow({ doc, g, factor, drag, vertical }: {
  doc: Parts; g: PartsGroup; factor: number; drag: Scale; vertical: Scale | null;
}) {
  const [open, setOpen] = useState(false);
  const wallsId = useId();
  const walls = formatCount(g.patches.length, "wall");
  return (
    <>
      <TR>
        <TD className={ROW_NAME}>
          {g.patches.length ? (
            <button type="button" aria-expanded={open} aria-controls={open ? wallsId : undefined}
              onClick={() => setOpen((o) => !o)}
              className="-mx-1 inline-flex min-h-6 items-start gap-1 rounded-md px-1 text-left hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
              <span className="min-w-0">
                <span className="block wrap-anywhere">{g.name}</span>{" "}
                <span className="block text-xs font-normal text-muted-foreground">{walls}</span>
              </span>
            </button>
          ) : (
            <span className="block pl-5">
              <span className="block wrap-anywhere">{g.name}</span>{" "}
              <span className="block text-xs font-normal text-muted-foreground">takes no wall</span>
            </span>
          )}
        </TD>
        <ForceCell n={g.drag * factor} share={g.dragShare} scale={drag} />
        <ForceCell n={g.vertical * factor} share={g.verticalShare} scale={vertical} />
        <TD className={cn(NUMBERS, "hidden md:table-cell")}>{signed(g.CdA == null ? null : g.CdA * factor)}</TD>
        <TD className={cn(NUMBERS, "hidden md:table-cell")}>{signed(g.ClA == null ? null : g.ClA * factor)}</TD>
        <TD className={cn(NUMBERS, "hidden lg:table-cell")}>{shareText(frictionShare(g))}</TD>
      </TR>
      {open && (
        <TR className="hover:bg-transparent">
          <TD id={wallsId} colSpan={COLUMNS} className="bg-surface-2/50 py-2.5 whitespace-normal">
            <WallList doc={doc} g={g} factor={factor} label={`Walls of ${g.name}`} indent />
          </TD>
        </TR>
      )}
    </>
  );
}

/** On a phone, a part as a card: its drag and vertical force with their shares and bars, its CdA, ClA and friction,
 *  and its walls under Its walls. */
function PartCard({ doc, g, factor, drag, vertical, total }: {
  doc: Parts; g: PartsGroup; factor: number; drag: Scale | null; vertical: Scale | null; total?: boolean;
}) {
  const word = verticalWord(doc);
  const row = (label: string, n: number, share: number | null, scale: Scale | null) => (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-2 tabular-nums">
        <span className="min-w-16">{signed(n)}&nbsp;N</span>
        {scale && <ShareBar share={share} scale={scale} />}
        <span className="text-muted-foreground">{shareText(share)}</span>
      </dd>
    </>
  );
  return (
    <RowCard opens={false}
      name={<span className={ROW_NAME}>{g.name}</span>}
      line={total ? "its parts' sum" : g.patches.length ? formatCount(g.patches.length, "wall") : "takes no wall"}
      facts={[
        <Symbols key="cda" text={`CdA ${signed(g.CdA == null ? null : g.CdA * factor)}\u00a0m²`} />,
        <Symbols key="cla" text={`ClA ${signed(g.ClA == null ? null : g.ClA * factor)}\u00a0m²`} />,
        `friction ${shareText(frictionShare(g))} of its drag`,
      ]}
      actions={!total && g.patches.length > 0 && (
        <More label="Its walls">
          <WallList doc={doc} g={g} factor={factor} label={`Walls of ${g.name}`} />
        </More>
      )}>
      <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-xs">
        {row("Drag", g.drag * factor, g.dragShare, drag)}
        {row(word, g.vertical * factor, g.verticalShare, vertical)}
      </dl>
    </RowCard>
  );
}

/** The model's sum as a part of its own: every share 100 %. */
const modelTotal = (doc: Parts): PartsGroup => ({
  name: "Model total", patterns: [], patches: [], ...doc.total, dragShare: 1, verticalShare: 1,
});

/** The model's sum against its run's own total force group at that time, or its mean for a mean flow. */
function CheckLine({ doc, factor }: { doc: Parts; factor: number }) {
  const run = doc.run;
  if (!run) {
    return (
      <p className={LINE}>
        Not checked against its run: it has no force history of this model at this time.
      </p>
    );
  }
  const word = verticalWord(doc).toLowerCase();
  return (
    <p className={LINE}>
      Checked against its run&apos;s own total force group, {run.group},{" "}
      {run.over === "mean" ? <>averaged from {formatNumber(run.from)}&nbsp;s to {doc.time}&nbsp;s</> : <>at written time {doc.time}</>}:{" "}
      <span className="tabular-nums">{signed(run.drag * factor)}&nbsp;N</span> of drag and{" "}
      <span className="tabular-nums">{signed(run.vertical * factor)}&nbsp;N</span> of {word}
      {run.off != null && <>, {offText(run.off)} from its parts&apos; sum</>}.
    </p>
  );
}

/** Forces per part at its latest result (API 1.33), as its newest parts job worked them out: each part's drag and
 *  vertical force with its share of the model's as a bar, its CdA, ClA and how much of its drag is friction, its walls
 *  on opening it (on a phone, a card per part), the model's total, and the check against its run's own total as a
 *  badge and a line, with the engine's plain warnings and notes. A half model's doubled for the whole car unless
 *  `doubled` is false (its results page's switch). Work out forces per part starts a parts job, which only reads the
 *  case; while it works, or when it failed, the card says so. `solved`: it has a written result; `id`: a place a link
 *  leads to (its case's page's #parts); `children`: what the page it is on says first. */
export function PartsForces({ name, solved, id, doubled = true, children }: {
  name: string; solved: boolean; id?: string; doubled?: boolean; children?: ReactNode;
}) {
  const { mode } = useEngine();
  const to = useAppPath();
  const { info, can, job, q } = useCaseParts(name);
  const start = useStartJob();
  const phone = usePhone();
  const whyId = useId();
  const [grouping, setGrouping] = useState(false);
  const working = job != null && isActive(job.state);
  const doc = q.data;
  const code = q.isError ? asEngineError(q.error).code : null;
  const failed = !working && job?.state === "failed" ? job : undefined;
  const demo = mode === "demo";
  const why = demo
    ? `The demo can't work them out${doc ? " again" : ""}: with your own engine paired, this reads the case's latest result.`
    : info.isPending ? "Waiting for your engine's answer."
      : !can ? "Your engine can't work them out yet: update it, as said above."
        : !solved ? "Solve it first: its forces come from a solved result."
          : working ? "They're being worked out: they show here once done." : undefined;
  const ready = why == null && !start.isPending;
  const label = `Forces per part of ${name}`;
  const jobLink = job && <Link to={to(`/jobs?job=${encodeURIComponent(job.id)}`)} className={LINK}>its job</Link>;
  const factor = doc ? partsFactor(doc, doubled) : 1;
  const badge = doc ? partsBadge(doc) : null;
  const walls = doc ? doc.patches.filter((p) => p.model).length : 0;
  const drag = doc ? shareScale(doc.groups.map((g) => g.dragShare)) : null;
  const vertical = doc ? shareScale(doc.groups.map((g) => g.verticalShare)) : null;
  return (
    <Part
      id={id}
      icon={Shapes}
      title="Forces per part"
      badge={badge ? <ToneBadge shown={badge} /> : undefined}
      line={doc ? (
        <>
          {formatCount(doc.groups.length, "part")} of {formatCount(walls, "wall")},{" "}
          {doc.grouping === "set" ? "as grouped for it" : "guessed from their names"}
          {" · "}written time {doc.time}{doc.flow === "mean" && ", its mean flow"}
          {factor === 2 && " · a half model, doubled"}
          {job?.state === "done" && job.finished && <> · worked out <When iso={job.finished} /></>}
        </>
      ) : undefined}
      actions={(
        <>
          <Button variant="secondary" size="sm" aria-disabled={!ready || undefined}
            aria-describedby={why ? whyId : undefined} onClick={() => {
              if (ready) start.mutate({ kind: "parts", params: { name } });
            }}>
            <Shapes aria-hidden />{start.isPending ? "Starting…" : doc ? "Work out again" : "Work out forces per part"}
          </Button>
          {doc && (
            <Button variant="secondary" size="sm" onClick={() => setGrouping(true)}>
              <Group aria-hidden />Group its walls…
            </Button>
          )}
          {job && <Go to={to(`/jobs?job=${encodeURIComponent(job.id)}`)} icon={ListChecks}>Its job</Go>}
          {why && <p id={whyId} className={cn(LINE, "basis-full")}>{why}</p>}
        </>
      )}
    >
      {children}
      {doc && <PartsGroupsDialog doc={doc} open={grouping} onOpenChange={setGrouping} />}
      {working && (
        <p className={LINE}>
          Being worked out at its latest result{job.started && <>, started <When iso={job.started} /></>}: see {jobLink}.
        </p>
      )}
      {failed && (
        <p className="text-[0.8125rem] text-danger">
          The last try stopped with an error: {keepUnits(failed.error || `exit code ${failed.exitCode ?? "?"}`)}. See {jobLink} for
          its log.
        </p>
      )}
      {start.isError && <ErrorPanel compact error={start.error} />}
      {!can && !demo ? (
        info.isPending ? <p className={LINE}>…</p>
          : <p className={LINE}>Your engine is older than forces per part (API 1.33): update Mesh Doctor to see them here.</p>
      ) : q.isPending && !working ? <p className={LINE}>…</p>
        : !doc ? (
          code === "not-found" ? (
            !working && (
              <p className={LINE}>
                Not worked out yet.{" "}
                {solved ? "Work out forces per part runs OpenFOAM's forces on each of its walls at its latest result, in "
                  + "a throwaway folder of links to it, so the case is only read; it takes seconds."
                  : "They come from a solved result: solve it first."}
              </p>
            )
          ) : q.isError && <p className={LINE}>Its forces per part didn&apos;t load. {explain(asEngineError(q.error)).title}.</p>
        ) : (
          <>
            {phone ? (
              <ul aria-label={label} className="-mx-5 divide-y divide-border border-y border-border">
                {doc.groups.map((g) => (
                  <PartCard key={g.name} doc={doc} g={g} factor={factor} drag={drag} vertical={vertical} />
                ))}
                <PartCard doc={doc} g={modelTotal(doc)} factor={factor} drag={null} vertical={null} total />
              </ul>
            ) : (
              <div className="-mx-5">
                <Table aria-label={label}>
                  <THead className="border-t">
                    <TR className="hover:bg-transparent">
                      <TH>Part</TH>
                      <TH className={NUMBERS}>Drag (N)</TH>
                      <TH className={NUMBERS}>{verticalWord(doc)} (N)</TH>
                      <TH className={cn(NUMBERS, "hidden md:table-cell")}><Symbols text="CdA (m²)" /></TH>
                      <TH className={cn(NUMBERS, "hidden md:table-cell")}><Symbols text="ClA (m²)" /></TH>
                      <TH className={cn(NUMBERS, "hidden lg:table-cell")}>Friction</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {doc.groups.map((g) => (
                      <PartRow key={g.name} doc={doc} g={g} factor={factor} drag={drag!} vertical={vertical} />
                    ))}
                    <TR className="font-medium hover:bg-transparent">
                      <TD><span className="block pl-5">Model total</span></TD>
                      <ForceCell n={doc.total.drag * factor} share={1} scale={null} />
                      <ForceCell n={doc.total.vertical * factor} share={1} scale={null} />
                      <TD className={cn(NUMBERS, "hidden md:table-cell")}>{signed(doc.total.CdA == null ? null : doc.total.CdA * factor)}</TD>
                      <TD className={cn(NUMBERS, "hidden md:table-cell")}>{signed(doc.total.ClA == null ? null : doc.total.ClA * factor)}</TD>
                      <TD className={cn(NUMBERS, "hidden lg:table-cell")}>{shareText(frictionShare(doc.total))}</TD>
                    </TR>
                  </TBody>
                </Table>
              </div>
            )}
            <CheckLine doc={doc} factor={factor} />
            {factor === 2 && (
              <p className={LINE}>
                A half model: its forces, <Symbols text="CdA and ClA" /> are doubled for the whole car, as its results
                are; its shares are as they are.
              </p>
            )}
            <Warnings items={partsWarnings(doc, factor)} />
            {doc.notes.map((n) => <p key={n} className={LINE}><Symbols text={keepUnits(n)} /></p>)}
            <More label="How to read it">
              Worked out by OpenFOAM&apos;s forces on each wall at the written time shown, after the run, in a
              throwaway folder of links to the case. Its model is the walls its run&apos;s total force group covers
              (else every wall but those named like a ground, a road or a tunnel), grouped into parts by their names:
              guessed from common ones (fw as the front wing, and so on) until Group its walls… sets them, each part a
              name and its walls&apos; names or patterns on them, kept for the case and taken at once, with no new
              run. A wall no part takes is a part of its own. A part&apos;s share is of the model&apos;s sum: one pushing
              the other way has a share below 0, and then the others&apos; add up to more than 100&nbsp;%. The
              vertical force&apos;s shares are left out where the model&apos;s is under 5&nbsp;% of its drag, where
              they mean little. Friction: how much of a part&apos;s drag is the friction&apos;s (viscous), the rest
              being the pressure&apos;s. Its run&apos;s own total agrees with the parts&apos; sum within 1&nbsp;% at a
              written time, or 5&nbsp;% for a mean flow, whose friction is worked out from the mean flow and so is
              near, not exact.
            </More>
          </>
        )}
    </Part>
  );
}
