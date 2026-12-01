// SPDX-License-Identifier: GPL-3.0-or-later
// A solved case's results (GET /results/{case}, API 1.23), its numbers first: the window they are averaged over (the
// judge's, unless the address asks for another: ?from=&to=) and the judge's verdict; its total group's drag, downforce
// or lift, L/D and CdA, with how sure each mean is and how far it still drifts; its plain warnings, under the numbers
// they concern; every force group's forces. Then its force charts (ForceCharts.tsx, API 1.24), a group's forces over
// the whole run with the window shaded: dragging its edges, or moving them with the arrow keys, asks for another, as
// the Averaging window's From and To under them do (Change the window, by the numbers, goes there); then every group's
// coefficients, and how far its residuals fell. While another window is being averaged, the last one's numbers stay,
// dimmed. Compare… opens the Compare screen with this case as a, to pick the case to compare it with; Its run opens
// the page of its solve, when the engine lists one (GET /runs: a case Mesh Doctor made), as that page's Results leads
// here; the header says what such a case was made from, with the settings that differ from its template's own. On a phone each force group's forces and coefficients are a card, two by two, as the Results list's cases are,
// and its residuals a table without First.
import { ArrowLeft, ArrowLeftRight, ChartLine, FolderOpen, Hourglass, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { CamelCaseName, EmptyState, Field, PageHeader, StatTile } from "@/components/shared/page";
import { JudgeBadge } from "@/components/shared/badges";
import { Term } from "@/components/shared/Term";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useCaseResults, useCases, useRuns, useTemplates } from "@/engine/hooks";
import type { CaseResults, ResultForce, ResultsWindow } from "@/engine/types";
import { focusFirstWrong } from "@/lib/firstWrong";
import { formatCellCount, formatDateTime, formatNumber, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { casePath } from "./caseView";
import { comparePagePath } from "./compareView";
import { ForceCharts } from "./ForceCharts";
import { DriftBadge } from "./Results";
import {
  chartWindow, driftText, driftWarns, newtons, ordersText, plusMinus, resultsPagePath, spanText, totalGroup,
  verticalWord, windowNumber, windowOf, windowProblem, windowText,
} from "./resultsView";
import { madeFrom } from "./solveStart";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

const N = (f: ResultForce | null | undefined) => (f ? `${newtons(f)} N` : "–");
const m2 = (x: number | null | undefined) => (x == null ? "–" : `${formatNumber(x)} m²`);

/** Its plain warnings: a drift over 1 %, a symmetry plane, no q. */
function Warnings({ warnings }: { warnings: string[] }) {
  return (
    <div role="note" className="mb-4 rounded-xl border border-warning/25 bg-warning-soft/60 p-4">
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Before you compare it</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** What its numbers are averaged over, before them: the window in words, and the judge's verdict on the run. Change
 * the window goes to the Averaging window's From, under the charts. */
function Over({ doc, onChange }: { doc: CaseResults; onChange: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-[0.8125rem] text-muted-foreground">
      <p>
        {windowText(doc)}{" "}
        <button type="button" onClick={onChange} className={cn(LINK, "whitespace-nowrap")}>Change the window</button>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span>The <Term name="judge">judge&apos;s verdict</Term></span> <JudgeBadge verdict={doc.verdict} why term />
      </div>
    </div>
  );
}

/** The total group's numbers: its drag and vertical force with how sure each is and its drift, L/D and CdA; two by
 * two on a phone, as the Overview's, so all four are on its first screen. */
function Headline({ doc }: { doc: CaseResults }) {
  const g = totalGroup(doc);
  const word = verticalWord(doc);
  // each part whole on a line, so a narrow tile breaks between them: "± 0.0097 N ·", "drift 0.1 %"
  const whole = (s: string) => s.replace(/ /g, "\u00a0");
  const sure = (f: ResultForce | null | undefined) =>
    [plusMinus(f) && whole(`${plusMinus(f)} N`), f?.drift != null && whole(`drift ${driftText(f.drift)}`)]
      .filter((x): x is string => typeof x === "string" && x !== "").join(" · ") || undefined;
  const warn = (f: ResultForce | null | undefined) => driftWarns(f, doc);
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <StatTile label="Drag" value={N(g?.drag)} hint={sure(g?.drag)}
        tone={warn(g?.drag) ? "warning" : undefined} icon={warn(g?.drag) ? TriangleAlert : undefined} />
      <StatTile label={word} value={N(g?.vertical)} hint={sure(g?.vertical)}
        tone={warn(g?.vertical) ? "warning" : undefined} icon={warn(g?.vertical) ? TriangleAlert : undefined} />
      <StatTile label="L/D" value={formatNumber(g?.LD, 3)} hint={`${word} over drag`} />
      <StatTile label="CdA" value={m2(g?.CdA)}
        hint={g?.Cd != null ? `Cd ${formatNumber(g.Cd)}, over its forceCoeffs's ${m2(g.Aref)}` : "Its drag over q"} />
    </div>
  );
}

/** The window's form: From and To ask for another window (the address keeps it), and The judge's window goes back.
 * The window the numbers are over, and the judge's verdict, are said by the numbers (Over). `id` starts its fields'
 * ids: From's is `${id}-from`, for Change the window. */
function WindowCard({ id, name, doc, w }: { id: string; name: string; doc: CaseResults | undefined; w: ResultsWindow }) {
  const to = useAppPath();
  const navigate = useNavigate();
  const [from, setFrom] = useState(w.from == null ? "" : String(w.from));
  const [upTo, setUpTo] = useState(w.to == null ? "" : String(w.to));
  const problem = windowProblem(from, upTo);
  const [f, t] = [windowNumber(from), windowNumber(upTo)];
  const crossed = f != null && t != null && f >= t;
  const judges = w.from == null && w.to == null;
  const unit = doc == null ? "" : doc.transient ? " (s)" : " (iteration)";
  const hint = `The forces after From, up to and with To, in ${doc?.transient ? "seconds of flow" : doc ? "iterations"
    : "iterations or a transient run's seconds of flow"}. Leave From empty for the judge's window, and To for the end.`;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (problem) {
      focusFirstWrong(e.currentTarget); // to the field to fix, which says what's wrong
      return;
    }
    void navigate(to(resultsPagePath(name, { from: f, to: t })));
  }
  const field = (key: "from" | "to", label: string, value: string, set: (v: string) => void, bad: boolean) => (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium">{label}{unit}</label>
      <Input
        id={`${id}-${key}`}
        value={value}
        onChange={(e) => set(e.target.value.trim())}
        inputMode="decimal"
        aria-invalid={bad ? true : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        placeholder={key === "from" ? "judge's" : "end"}
        className={cn("w-32 tabular-nums", bad && "border-danger")}
      />
    </div>
  );

  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Averaging window</CardTitle>
          <CardDescription>
            {doc ? `To average its forces over other ${doc.transient ? "times" : "iterations"}, type From and To, or `
              + "drag the edges of the shaded part on the charts above."
              : "Pick the iterations or times to average its forces over."}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label="Averaging window" className="flex flex-wrap items-end gap-3">
          {field("from", "From", from, setFrom, (from !== "" && f == null) || crossed)}
          {field("to", "To", upTo, setUpTo, (upTo !== "" && t == null) || crossed)}
          <Button type="submit" size="sm" className="mb-px">Average</Button>
          <Button type="button" variant="ghost" size="sm" className="mb-px" disabled={judges}
            onClick={() => void navigate(to(resultsPagePath(name)))}>
            <RotateCcw aria-hidden /> The judge&apos;s window
          </Button>
        </form>
        <p id={`${id}-hint`} className={cn("mt-2 text-xs", problem ? "text-danger" : "text-muted-foreground")}>
          {problem ?? hint}
        </p>
      </CardContent>
    </Card>
  );
}

/** A force's drift: a warning when it counts (over 1 %, of a force large enough to judge), else plain. */
function Drift({ f, doc }: { f: ResultForce | null; doc: CaseResults }) {
  return driftWarns(f, doc) ? <DriftBadge drift={f?.drift ?? null} />
    : <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{driftText(f?.drift)}</span>;
}

/** A force's three cells: its mean ± how sure it is, its standard deviation (from md) and its drift. */
function ForceCells({ f, doc }: { f: ResultForce | null; doc: CaseResults }) {
  return (
    <>
      <TD className="text-right tabular-nums whitespace-nowrap">
        {newtons(f)}
        <div className="text-xs text-muted-foreground">{plusMinus(f)}</div>
      </TD>
      <TD className="hidden text-right tabular-nums text-muted-foreground md:table-cell">{formatNumber(f?.sd, 3)}</TD>
      <TD className="text-right"><Drift f={f} doc={doc} /></TD>
    </>
  );
}

const patchesText = (p: string[] | null) => (p ? p.join(", ") : "its patches aren't named in system/");

type Group = CaseResults["groups"][number];

function GroupName({ g }: { g: Group }) {
  return (
    <TD>
      <span className="font-medium wrap-anywhere"><CamelCaseName name={g.name} /></span>
      {g.total && <Badge tone="primary" className="ml-2">Total</Badge>}
      <div className="text-xs text-muted-foreground wrap-anywhere">{patchesText(g.patches)}</div>
    </TD>
  );
}

/**
 * On a phone, each force group a card: its name and patches across the card's width, then its numbers two by two
 * (`fields`), as the Results list's cases are. Their tables there gave a group's name about 70 px, so its patches broke
 * mid-word ("ahmedGrou", "p"), and scrolled sideways by 90 px at 412 px and 182 at 320, with L/D and Cl out of sight.
 */
function GroupCards({ doc, fields }: { doc: CaseResults; fields: (g: Group) => ReactNode }) {
  return (
    <ul className="divide-y divide-border border-t border-border">
      {doc.groups.map((g) => (
        <li key={g.name} className="px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 text-sm font-medium wrap-break-word"><CamelCaseName name={g.name} /></span>
            {g.total && <Badge tone="primary">Total</Badge>}
          </div>
          <div className="text-xs text-muted-foreground wrap-break-word">{patchesText(g.patches)}</div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">{fields(g)}</dl>
        </li>
      ))}
    </ul>
  );
}

/** A force's mean with how sure it is, as the Results list's cards give it: "16.12 ± 0.0097". */
function Mean({ f }: { f: ResultForce | null }) {
  return (
    <>
      <span className="tabular-nums">{newtons(f)}</span>{" "}
      <span className="text-xs text-muted-foreground">{plusMinus(f)}</span>
    </>
  );
}

const num = (x: number | null) => <span className="tabular-nums">{formatNumber(x)}</span>;

function ForcesCard({ doc }: { doc: CaseResults }) {
  const word = verticalWord(doc);
  const phone = usePhone();
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Forces</CardTitle>
          <CardDescription>
            Each force group&apos;s mean over the window, in N, ± how sure it is (the 95 % interval of 5 batch means,
            from 25 values), {phone ? "and" : "its standard deviation, and"} its drift: how far it changed between the
            window&apos;s two halves.
          </CardDescription>
        </div>
      </CardHeader>
      {/* On a phone, the drag's numbers on the left and the downforce's or lift's on the right; the standard deviation
          shows from md, as in the table. */}
      {phone ? (
        <GroupCards doc={doc} fields={(g) => (
          <>
            <Field label="Drag (N)"><Mean f={g.drag} /></Field>
            <Field label={`${word} (N)`}><Mean f={g.vertical} /></Field>
            <Field label="Drag drift"><Drift f={g.drag} doc={doc} /></Field>
            <Field label={`${word} drift`}><Drift f={g.vertical} doc={doc} /></Field>
            <Field label="L/D"><span className="tabular-nums">{formatNumber(g.LD, 3)}</span></Field>
          </>
        )} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Force group</TH>
              <TH className="text-right">Drag (N)</TH>
              <TH className="hidden text-right md:table-cell">sd</TH>
              <TH className="text-right">Drift</TH>
              <TH className="text-right">{word} (N)</TH>
              <TH className="hidden text-right md:table-cell">sd</TH>
              <TH className="text-right">Drift</TH>
              <TH className="text-right">L/D</TH>
            </TR>
          </THead>
          <TBody>
            {doc.groups.map((g) => (
              <TR key={g.name}>
                <GroupName g={g} />
                <ForceCells f={g.drag} doc={doc} />
                <ForceCells f={g.vertical} doc={doc} />
                <TD className="text-right tabular-nums">{formatNumber(g.LD, 3)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function CoefficientsCard({ doc }: { doc: CaseResults }) {
  const word = verticalWord(doc);
  const phone = usePhone();
  const q = doc.q == null
    ? "Without its freestream speed (0/U) and density (rhoInf), CdA and ClA can't be worked out."
    : `CdA and ClA are each force over q, ½ ρ U² = ${formatNumber(doc.q)} Pa (ρ ${formatNumber(doc.rho)} kg/m³, `
      + `U ${formatNumber(doc.Uinf)} m/s).`;
  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Coefficients</CardTitle>
          <CardDescription>
            {q} Cd and Cl are over ½ ρ U² Aref of the forceCoeffs function object that covers its patches; ClA and Cl
            are of its {word.toLowerCase()}.
          </CardDescription>
        </div>
      </CardHeader>
      {/* On a phone, the drag's on the left and the downforce's or lift's on the right, then the area they are over */}
      {phone ? (
        <GroupCards doc={doc} fields={(g) => (
          <>
            <Field label="CdA (m²)">{num(g.CdA)}</Field>
            <Field label="ClA (m²)">{num(g.ClA)}</Field>
            <Field label="Cd">{num(g.Cd)}</Field>
            <Field label="Cl">{num(g.Cl)}</Field>
            <Field label="Aref (m²)">{num(g.Aref)}</Field>
          </>
        )} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Force group</TH>
              <TH className="text-right">CdA (m²)</TH>
              <TH className="text-right">ClA (m²)</TH>
              <TH className="hidden text-right sm:table-cell">Aref (m²)</TH>
              <TH className="text-right">Cd</TH>
              <TH className="text-right">Cl</TH>
            </TR>
          </THead>
          <TBody>
            {doc.groups.map((g) => (
              <TR key={g.name}>
                <GroupName g={g} />
                <TD className="text-right tabular-nums">{formatNumber(g.CdA)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.ClA)}</TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(g.Aref)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.Cd)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(g.Cl)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function ResidualsCard({ doc }: { doc: CaseResults }) {
  const fields = Object.entries(doc.residuals);
  if (!fields.length) return null;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Residuals</CardTitle>
          <CardDescription>
            How far each fell up to the window&apos;s end: from the largest of its first 10 values to the median of its
            last 20.
          </CardDescription>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            {/* First from sm: on a phone the four columns were 48 px wider than a 320 px screen's card, Fell cut off */}
            <TH>Field</TH>
            <TH className="hidden text-right sm:table-cell">First</TH>
            <TH className="text-right">Final</TH>
            <TH className="text-right">Fell</TH>
          </TR>
        </THead>
        <TBody>
          {fields.map(([field, r]) => (
            <TR key={field}>
              <TD className="font-mono text-[0.8125rem]">{field}</TD>
              <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(r.first, 3)}</TD>
              <TD className="text-right tabular-nums">{formatNumber(r.final, 3)}</TD>
              <TD className="text-right tabular-nums whitespace-nowrap">{ordersText(r.orders)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

/** The last window's numbers, dimmed while another is averaged. */
function Dim({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <div className={cn("transition-opacity", busy && "opacity-60")} aria-busy={busy || undefined}>{children}</div>;
}

/** Why there are no numbers to show: nothing to average yet, or a window it can't take (not-ready), or one the demo
 * didn't record (unavailable). */
function Refused({ code, message, demo }: { code: string; message: string; demo: boolean }) {
  const title = code === "unavailable" && demo ? "Not in the demo" : "Nothing to average";
  return (
    <Card className="p-5" role="status">
      <div className="flex gap-3">
        <Hourglass className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{message}</p>
        </div>
      </div>
    </Card>
  );
}

export function CaseResultsPage() {
  const { name = "" } = useParams();
  useTitle(`Results of ${name}`);
  const { mode } = useEngine();
  const to = useAppPath();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const w = windowOf(params);
  const q = useCaseResults(name, w);
  const doc = q.data;
  const e = q.isError ? asEngineError(q.error) : null;
  const runs = useRuns(false);
  const solved = runs.data?.items.some((r) => r.name === name) ?? false;
  // A case Mesh Doctor made: what from, with the settings it was made with that differ from its template's own.
  const cases = useCases();
  const made = cases.data?.made?.[name];
  const templates = useTemplates(made != null);
  const from = madeFrom(made, templates.data?.items);
  const formId = useId();
  // The force charts stand above the window's form, and until their history is read they're a line high: drawn, they
  // push the form down, out of sight. So Change the window, pressed before then, brings From back once they are.
  const drawnFor = useRef<string | null>(null);
  const fromAgain = useRef(false);
  const chartsDrawn = useCallback(() => {
    drawnFor.current = name;
    if (!fromAgain.current) return;
    fromAgain.current = false;
    const from = document.getElementById(`${formId}-from`);
    if (from && document.activeElement === from) from.scrollIntoView({ block: "center" });
  }, [name, formId]);

  // Change the window: the Averaging window's From in sight and focused, to type another start in.
  function changeWindow() {
    const from = document.getElementById(`${formId}-from`);
    if (!from) return;
    from.focus({ preventScroll: true });
    from.scrollIntoView({ block: "center" });
    fromAgain.current = drawnFor.current !== name;
  }

  const sub = [
    "Results",
    doc && `${doc.transient ? "Transient" : "Steady"}, ${spanText(doc)}`,
    doc?.cells != null && formatCellCount(doc.cells),
    from,
    // The exact time too, as a run's page gives it: a touch screen or the keyboard can't hover for it.
    doc?.updated && `forces written ${formatRelative(doc.updated)} (${formatDateTime(doc.updated)})`,
    mode === "demo" && "recorded demo",
  ].filter((x): x is string => typeof x === "string");
  const header = (
    <PageHeader
      title={name}
      description={sub.join(" · ")}
      actions={(
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" asChild>
            <Link to={to("/results")}><ArrowLeft />Results</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link to={to(casePath(name))}><FolderOpen />Its case</Link>
          </Button>
          <Button variant="secondary" asChild>
            <Link to={to(comparePagePath({ a: name }))}><ArrowLeftRight />Compare…</Link>
          </Button>
          {solved && (
            <Button variant="ghost" asChild>
              <Link to={to(`/solve/${encodeURIComponent(name)}`)}><Play />Its run</Link>
            </Button>
          )}
        </div>
      )}
    />
  );
  // The form starts again from the address's window when it changes (Back, or The judge's window).
  const windowCard = <WindowCard key={`${w.from}:${w.to}`} id={formId} name={name} doc={doc} w={w} />;
  // The charts' window is the address's as soon as it changes, while the numbers for it are still being averaged.
  const charts = (
    <ForceCharts name={name} window={chartWindow(w, doc)} onDrawn={chartsDrawn}
      onWindow={(from, upTo) => void navigate(to(resultsPagePath(name, { from, to: upTo })))} />
  );

  if (!doc) {
    if (e?.code === "not-found") {
      const old = e.message.startsWith("no such API route");
      return (
        <>
          {header}
          <Card>
            <EmptyState icon={ChartLine} title={old ? "Your engine can't show results yet" : "No such case"}>
              {old ? "It is older than the Results screen (it speaks API 1.22 or older). Update Mesh Doctor on your "
                + "computer, then see them here." : `The engine has no case ${name} in its cases folder: it may have `
                + "been renamed or deleted. "}
              {!old && <Link to={to("/results")} className={LINK}>See the cases with results</Link>}
            </EmptyState>
          </Card>
        </>
      );
    }
    const asked = w.from != null || w.to != null;
    return (
      <>
        {header}
        {asked && windowCard}
        {e && (e.code === "not-ready" || e.code === "unavailable") ? (
          <>
            <Refused code={e.code} message={e.message} demo={mode === "demo"} />
            {/* the run's forces, to move the window back to where there are some */}
            <div className="mt-4">{charts}</div>
          </>
        ) : q.isError ? (
          <ErrorPanel error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : (
          <Card className="p-5">
            <p role="status" className="text-sm text-muted-foreground">Averaging its forces…</p>
          </Card>
        )}
      </>
    );
  }

  return (
    <>
      {header}
      {q.isError && (
        <ErrorPanel compact className="mb-4" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      )}
      {/* its numbers first, and what they are over; the warnings under them; the window's form under the charts */}
      <Dim busy={q.isPlaceholderData}>
        <Over doc={doc} onChange={changeWindow} />
        <Headline doc={doc} />
      </Dim>
      {doc.warnings.length > 0 && <Warnings warnings={doc.warnings} />}
      <Dim busy={q.isPlaceholderData}><ForcesCard doc={doc} /></Dim>
      {charts}
      {windowCard}
      <Dim busy={q.isPlaceholderData}>
        <CoefficientsCard doc={doc} />
        <ResidualsCard doc={doc} />
      </Dim>
    </>
  );
}
