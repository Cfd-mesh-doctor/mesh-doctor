// SPDX-License-Identifier: GPL-3.0-or-later
// Two runs' results compared (GET /compare, API 1.25): two cases from the cases folder (as a mesh study, one design at
// two mesh sizes, or not), or an A/B test's two runs (?abtest=), averaged over the same window: up to the shorter run's
// end, from the later of their judges' starts, unless the address asks for another (?from=&to=). For each force group
// in both, b's difference from a in N and in %, and whether it is real or inside the noise (both means' uncertainty and
// drift); a mesh study also says whether each force moves less between the meshes than it swings. With both cases'
// axles and moments in their forces (API 1.28), each group's aero balance is compared the same way: the share of its
// downforce or lift on the front axle (its difference in points) and each axle's share of it in N. Plain warnings come
// first. Both runs' forces are drawn on one chart for each force (two cases' from GET /results/{case}/forces, an A/B
// test's two runs' from GET /abtests/{name}/forces, API 1.26), and their shares on the front axle on one more, the
// window shaded: dragging its edges asks for another, as From and To do; then two cases' same picture of each, side by
// side (ComparePictures.tsx). A case's results page opens it with that case as a (Compare…), to pick b. Two runs at
// different speeds or air densities are compared in CdA and ClA, in m², each force over its own run's q (API 1.35):
// the tables and the charts say so, and each side its air. How the two are meshed, from their dictionaries, comes
// after the tables: each setting that differs side by side, what is the same and what couldn't be read.
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftRight, Hourglass, RotateCcw, TriangleAlert } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ChartKey, GroupSwatch, KeyItem, MarkSample } from "@/components/charts/ChartKey";
import { LineChart, type Band, type Level } from "@/components/charts/LineChart";
import { NEUTRAL, groupHues, hueOf, type Hue } from "@/components/charts/palette";
import { meanWidth } from "@/components/charts/scale";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { TextWithCode } from "@/components/shared/InlineCode";
import { CamelCaseName, EmptyState, PageHeader } from "@/components/shared/page";
import { JudgeBadge } from "@/components/shared/badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardMore } from "@/components/shared/More";
import { Symbols } from "@/components/shared/Sym";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useAbtestForces, useComparison, useForceHistory, useResultsList, useTemplates } from "@/engine/hooks";
import type { CompareAsk, ComparedGroup, ComparedSide, Comparison, ForceHistory } from "@/engine/types";
import { focusFirstWrong } from "@/lib/firstWrong";
import { formatInt, formatNumber, keepUnits } from "@/lib/format";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import {
  KIND_TEXT, airText, andList, askOf, comparePagePath, compareWindowText, forceName, forceUnit, inCoefficients, meshCheck,
  named, sideText, sideWindowText, signed, signedPercent, verdictOf,
} from "./compareView";
import { ItsCaseLink } from "./CaseName";
import { ComparePicturesCard } from "./ComparePictures";
import { FIELD } from "./dialogParts";
import { RUNNING_SHARE, SHARE_CHART, WINDOW_MEAN } from "./ForceCharts";
import { SHARE_MIN, frontShares } from "./raceNumbers";
import { resultsPagePath, windowNumber, windowProblem } from "./resultsView";
import { timeNumber } from "./solveStart";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** A line as each run's is drawn on the charts: a's solid, b's dashed. */
function LineSwatch({ tag, hue }: { tag: "a" | "b"; hue: Hue }) {
  return tag === "a" ? <MarkSample stroke={hue.stroke} /> : <MarkSample kind="dashed" stroke={NEUTRAL.stroke} />;
}

/** Its plain warnings: meshes of different sizes in a design comparison, a half model against a whole one, vertical
 *  forces that point opposite ways, a run still drifting, too few values, groups only one has. */
function Warnings({ warnings }: { warnings: string[] }) {
  return (
    <div role="note" className="mb-4 rounded-xl border border-warning/25 bg-warning-soft/60 p-4">
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Before you trust a difference</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-muted-foreground">
            {warnings.map((w) => <li key={w}>{keepUnits(w)}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** What to compare: two cases with results (those the engine lists, and the two asked for), and whether they are a
 *  mesh study; Compare asks for them over their judges' window. */
function PickCard({ ask }: { ask: CompareAsk }) {
  const id = useId();
  const to = useAppPath();
  const navigate = useNavigate();
  const list = useResultsList();
  const [a, setA] = useState(ask.a ?? "");
  const [b, setB] = useState(ask.b ?? "");
  const [mesh, setMesh] = useState(ask.mesh);
  const [tried, setTried] = useState(false);
  const names = [...new Set([...(list.data?.items.map((d) => d.case) ?? []), ...[ask.a, ask.b].filter((x) => x != null)])];
  const problem = !a || !b ? "Pick two cases to compare." : a === b ? "Pick two different cases." : null;
  const shown = tried && problem;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Marked at once, so the focus can go to the first field to fix: a screen reader reads it with what's wrong.
    flushSync(() => setTried(true));
    if (problem) {
      focusFirstWrong(e.currentTarget);
      return;
    }
    void navigate(to(comparePagePath({ a, b, mesh })));
  }
  const select = (key: "a" | "b", value: string, set: (v: string) => void) => {
    // Marked wrong with the red edge the other wrong fields have, as well as for a screen reader.
    const wrong = shown && (!value || a === b);
    return (
      <div className="min-w-0 flex-1 basis-48 space-y-1.5 sm:max-w-xs">
        <label htmlFor={`${id}-${key}`} className="block text-sm font-medium">Case {key}</label>
        <select id={`${id}-${key}`} className={cn(FIELD, wrong && "border-danger")} value={value}
          aria-describedby={`${id}-hint`} aria-invalid={wrong || undefined} onChange={(e) => set(e.target.value)}>
          <option value="">{list.isPending ? "Reading the cases…" : "Pick a case"}</option>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
    );
  };
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>What to compare</CardTitle>
        <CardDescription>Two cases with results, each difference b&apos;s less a&apos;s.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label="What to compare" className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            {select("a", a, setA)}
            {select("b", b, setB)}
            <Button type="submit" size="sm" className="mb-px">Compare</Button>
          </div>
          <label className="flex items-start gap-2 text-[0.8125rem]">
            <input type="checkbox" checked={mesh} onChange={(e) => setMesh(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-primary" />
            <span>
              <span className="font-medium">A mesh study</span>
              <span className="block text-xs text-muted-foreground">
                One design at two mesh sizes: each force also says whether it moves less between the meshes than it
                swings. Two cases Mesh Doctor made from one template at two sizes, with the same settings, are one
                without it.
              </span>
            </span>
          </label>
        </form>
        <p id={`${id}-hint`} className={cn("mt-2 text-xs", shown ? "text-danger" : "text-muted-foreground")}>
          {shown ? problem : list.isError
            ? "The engine didn't list its cases with results: pick from the two asked for, or go back to Results."
            : "The cases the Results screen lists: those with a force history."}
        </p>
      </CardContent>
    </Card>
  );
}

/** The window both are averaged over, in words; From and To ask for another (the address keeps it), and Their
 *  judges' window goes back. */
function CompareWindow({ ask, doc }: { ask: CompareAsk; doc: Comparison | undefined }) {
  const id = useId();
  const to = useAppPath();
  const navigate = useNavigate();
  const [from, setFrom] = useState(ask.from == null ? "" : String(ask.from));
  const [upTo, setUpTo] = useState(ask.to == null ? "" : String(ask.to));
  const problem = windowProblem(from, upTo);
  const [f, t] = [windowNumber(from), windowNumber(upTo)];
  const crossed = f != null && t != null && f >= t;
  const transient = doc?.a.transient;
  const unit = doc == null ? "" : transient ? " (s)" : " (iteration)";
  const hint = `The forces after From, up to and with To, in ${transient ? "seconds of flow" : doc ? "iterations"
    : "iterations or a transient run's seconds of flow"}. Leave From empty for the later of their judges' starts, and To `
    + "for the shorter run's end.";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (problem) {
      focusFirstWrong(e.currentTarget); // to the field to fix, which says what's wrong
      return;
    }
    void navigate(to(comparePagePath({ ...ask, from: f, to: t })));
  }
  const field = (key: "from" | "to", label: string, value: string, set: (v: string) => void, bad: boolean) => (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium">{label}{unit}</label>
      <Input id={`${id}-${key}`} value={value} onChange={(e) => set(e.target.value.trim())} inputMode="decimal"
        aria-invalid={bad ? true : undefined} aria-describedby={`${id}-hint`} autoComplete="off"
        placeholder={key === "from" ? "judges'" : "end"} className={cn("w-32 tabular-nums", bad && "border-danger")} />
    </div>
  );
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>Averaging window</CardTitle>
        <CardDescription>{doc ? compareWindowText(doc) : "Pick the iterations or times to average both runs over."}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label="Averaging window" className="flex flex-wrap items-end gap-3">
          {field("from", "From", from, setFrom, (from !== "" && f == null) || crossed)}
          {field("to", "To", upTo, setUpTo, (upTo !== "" && t == null) || crossed)}
          <Button type="submit" size="sm" className="mb-px">Average</Button>
          <Button type="button" variant="ghost" size="sm" className="mb-px" disabled={ask.from == null && ask.to == null}
            onClick={() => void navigate(to(comparePagePath({ ...ask, from: null, to: null })))}>
            <RotateCcw aria-hidden /> Their judges&apos; window
          </Button>
        </form>
        <p id={`${id}-hint`} className={cn("mt-2 text-xs", problem ? "text-danger" : "text-muted-foreground")}>
          {problem ?? hint}
        </p>
      </CardContent>
    </Card>
  );
}

/** One side: its name (a link to its results, for a case, with Its case at the end of its line), whether it is steady,
 *  its cells, what it was made from, its values in the window and the judge's verdict; its own window where they share
 *  none. */
function Side({ tag, s, link, own, hue }: {
  tag: "a" | "b"; s: ComparedSide; link: boolean; own: boolean;
  /** the colour of the group its charts show: a's lines are in it */
  hue: Hue;
}) {
  const to = useAppPath();
  // The engine's templates, for the settings a side made from one was made with: asked for only then.
  const templates = useTemplates(s.made != null);
  const air = airText(s);
  return (
    <div className="min-w-0 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <LineSwatch tag={tag} hue={hue} />
        <span className="text-xs font-semibold text-muted-foreground">{tag}</span>
        {link ? <Link to={to(resultsPagePath(s.case))} className={cn(LINK, "wrap-anywhere")}>{s.case}</Link>
          : <span className="font-medium wrap-anywhere">{s.case}</span>}
        {link && <ItsCaseLink name={s.case} className="ml-auto" />}
      </div>
      <p className="mt-1 text-[0.8125rem] text-muted-foreground">{sideText(s, templates.data?.items)}</p>
      {air && <p className="mt-1 text-[0.8125rem] text-muted-foreground">Air {air}</p>}
      {own &&<p className="mt-1 text-[0.8125rem] text-muted-foreground">Averaged over {sideWindowText(s)}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted-foreground">
        The judge&apos;s verdict <JudgeBadge verdict={s.verdict} why />
      </div>
    </div>
  );
}

function SidesCard({ doc, links, hue }: { doc: Comparison; links: boolean; hue: Hue }) {
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>The two runs</CardTitle>
        <CardDescription>{KIND_TEXT[doc.kind]}: each difference below is b&apos;s less a&apos;s.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <Side tag="a" s={doc.a} link={links} own={doc.window == null} hue={hue} />
        <Side tag="b" s={doc.b} link={links} own={doc.window == null} hue={hue} />
      </CardContent>
    </Card>
  );
}

function GroupCell({ g, span, hue }: { g: ComparedGroup; span: number; hue: Hue }) {
  return (
    <TD rowSpan={span} className="align-top">
      <GroupSwatch hue={hue} className="mr-2" />
      <span className="font-medium wrap-anywhere"><CamelCaseName name={g.name} /></span>
      {g.total && <Badge tone="primary" className="ml-2">Total</Badge>}
      {g.nameB !== g.name && <div className="text-xs text-muted-foreground wrap-anywhere">in b: {g.nameB}</div>}
    </TD>
  );
}

/** Each force of each group in both: a's and b's means, b's difference in N and %, its noise and its verdict; and in a
 *  mesh study whether it moves less between the meshes than it swings. */
function DifferencesCard({ doc, hues }: { doc: Comparison; hues: Map<string, Hue> }) {
  const mesh = doc.kind === "mesh";
  const unit = forceUnit(doc);
  const rows = doc.groups.flatMap((g) => {
    const forces = ([["drag", forceName(doc, "drag"), g.drag], ["vertical", forceName(doc, "vertical"), g.vertical]] as const)
      .flatMap(([key, label, x]) => (x ? [{ key, label, x }] : []));
    return forces.map((f, i) => ({ g, ...f, first: i === 0, span: forces.length }));
  });
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>Differences</CardTitle>
        <CardDescription>
          {inCoefficients(doc)
            ? <>b&apos;s mean less a&apos;s, for each force group in both, as <Symbols text="CdA" /> and{" "}
              <Symbols text="ClA" /> in m² (each force over its own run&apos;s q, as they ran at different speeds or in
              different air) and in % of a&apos;s.</>
            : "b's mean less a's, for each force group in both, in N and in % of a's."}
        </CardDescription>
        <CardMore>
          A difference is real when it is larger than its noise: each mean&apos;s uncertainty (the 95&nbsp;% interval of 5
          batch means) or its drift between the window&apos;s two halves, whichever is larger, the two added in
          quadrature; else it is inside the noise. A force under 1&nbsp;% of the total drag is marked small: judge it by its
          {unit === "N" ? " N" : " m²"}, not its %.
          {inCoefficients(doc) && " A coefficient still moves a little with the speed, as its Reynolds number does, so "
            + "part of a small difference may be the speed's."}
          {mesh && " Between the meshes: whether each force moves less than it swings (the larger standard deviation), "
            + "the test of mesh independence."}
        </CardMore>
      </CardHeader>
      <Table aria-label="Differences">
        <THead>
          <TR className="hover:bg-transparent">
            <TH>Force group</TH>
            <TH>Force</TH>
            <TH className="hidden text-right sm:table-cell">a ({unit})</TH>
            <TH className="hidden text-right sm:table-cell">b ({unit})</TH>
            <TH className="text-right">b − a ({unit})</TH>
            <TH className="text-right">%</TH>
            <TH className="hidden text-right md:table-cell">Noise ({unit})</TH>
            <TH>Verdict</TH>
            {mesh && <TH>Between the meshes</TH>}
          </TR>
        </THead>
        <TBody>
          {rows.map(({ g, key, label, x, first, span }) => {
            const v = verdictOf(x);
            const m = meshCheck(x);
            return (
              <TR key={`${g.name}:${key}`}>
                {first && <GroupCell g={g} span={span} hue={hueOf(hues, g.name)} />}
                <TD className="whitespace-nowrap">
                  <Symbols text={label} />{x.small && <Badge className="ml-2">small</Badge>}
                </TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(x.a)}</TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(x.b)}</TD>
                <TD className="text-right font-medium tabular-nums whitespace-nowrap">{signed(x.diff)}</TD>
                <TD className="text-right tabular-nums whitespace-nowrap">{signedPercent(x.pct)}</TD>
                <TD className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                  {formatNumber(x.noise, 2)}
                </TD>
                <TD><Badge tone={v.tone} className="whitespace-nowrap">{v.text}</Badge></TD>
                {mesh && <TD>{m ? <Badge tone={m.tone} className="whitespace-normal">{m.text}</Badge> : "–"}</TD>}
              </TR>
            );
          })}
        </TBody>
      </Table>
    </Card>
  );
}

/** Each group's aero balance in both (API 1.28): the share of its downforce or lift on the front axle, in % (its
 *  difference in points), and each axle's share of it, in N, as the forces are compared: b's difference from a, its
 *  noise and its verdict, and in a mesh study whether it moves less between the meshes than it swings. None unless
 *  both have their axles set and moments in their forces: the warnings say so where only one has. */
function BalanceCard({ doc, hues }: { doc: Comparison; hues: Map<string, Hue> }) {
  const mesh = doc.kind === "mesh";
  const word = doc.vertical === "downforce" ? "downforce" : "lift";
  const unit = forceUnit(doc);
  const rows = doc.groups.flatMap((g) => {
    const b = g.balance;
    if (!b) return [];
    const parts = ([
      ["share", "On the front axle (%)", b.share, 100],
      ["front", `Front axle (${unit})`, b.front, 1],
      ["rear", `Rear axle (${unit})`, b.rear, 1],
    ] as const).flatMap(([key, label, x, k]) => (x ? [{ key, label, x, k }] : []));
    return parts.map((f, i) => ({ g, ...f, first: i === 0, span: parts.length }));
  });
  if (!rows.length) return null;
  const { a, b } = doc;
  const same = a.axles && b.axles && (["front", "wheelbase", "ground"] as const).every((k) => a.axles![k] === b.axles![k]);
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>Aero balance</CardTitle>
        <CardDescription>
          How each run&apos;s {word} splits between its axles: b&apos;s less a&apos;s, as for the forces.
        </CardDescription>
        <CardMore>
          The share on the front axle is of its {word}, a ratio of the window&apos;s means; its difference and noise are
          in points: from 25.0&nbsp;% to 23.5&nbsp;% is −1.5 points. The front and rear axles&apos; shares are
          {inCoefficients(doc) ? <> each axle&apos;s <Symbols text="ClA" />, in m² (over its own run&apos;s q),</> : " in N,"}{" "}
          from its moments about the front tyres&apos; line on the ground, so its drag&apos;s pitching moment counts.
          {same ? " Both runs' axles are the same." : " Each run's balance is about its own axles."}
          {mesh && " Between the meshes: whether each moves less than it swings."}
        </CardMore>
      </CardHeader>
      <Table aria-label="Aero balance">
        <THead>
          <TR className="hover:bg-transparent">
            <TH>Force group</TH>
            <TH>What</TH>
            <TH className="hidden text-right sm:table-cell">a</TH>
            <TH className="hidden text-right sm:table-cell">b</TH>
            <TH className="text-right">b − a</TH>
            <TH className="text-right">%</TH>
            <TH className="hidden text-right md:table-cell">Noise</TH>
            <TH>Verdict</TH>
            {mesh && <TH>Between the meshes</TH>}
          </TR>
        </THead>
        <TBody>
          {rows.map(({ g, key, label, x, k, first, span }) => {
            const v = verdictOf(x);
            const m = meshCheck(x);
            return (
              <TR key={`${g.name}:${key}`}>
                {first && <GroupCell g={g} span={span} hue={hueOf(hues, g.name)} />}
                <TD className="whitespace-nowrap">
                  {label}{x.small && <Badge className="ml-2">small</Badge>}
                </TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(x.a * k)}</TD>
                <TD className="hidden text-right tabular-nums sm:table-cell">{formatNumber(x.b * k)}</TD>
                <TD className="text-right font-medium tabular-nums whitespace-nowrap">{signed(x.diff * k)}</TD>
                <TD className="text-right tabular-nums whitespace-nowrap">{signedPercent(x.pct)}</TD>
                <TD className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                  {x.noise == null ? "–" : formatNumber(x.noise * k, 2)}
                </TD>
                <TD><Badge tone={v.tone} className="whitespace-nowrap">{v.text}</Badge></TD>
                {mesh && <TD>{m ? <Badge tone={m.tone} className="whitespace-normal">{m.text}</Badge> : "–"}</TD>}
              </TR>
            );
          })}
        </TBody>
      </Table>
    </Card>
  );
}

/** How the two are meshed, from their dictionaries (API 1.35): each setting that differs, side by side, what was read in
 *  both and found the same, and what couldn't be compared. None for an A/B test's two runs (one mesh and its repair),
 *  or from an older engine. */
function MeshingCard({ doc }: { doc: Comparison }) {
  const m = doc.meshing;
  if (!m) return null;
  const want = doc.kind === "mesh"
    ? "A mesh study changes only the cells, its background cells or its levels, and keeps the domain."
    : "A design comparison wants both meshed the same way, or part of the difference is the mesh's.";
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>How they are meshed</CardTitle>
        <CardDescription>
          {m.differ.length
            ? `Each setting that differs, side by side. ${want}`
            : m.same.length ? "The same in every setting read in both." : "Their dictionaries couldn't be compared."}
        </CardDescription>
        <CardMore>
          <TextWithCode text={"Read from each case's `system/blockMeshDict` and `system/snappyHexMeshDict`: the domain "
            + "(the background box), the background cells, each surface's, refinement region's and feature edge file's "
            + "levels, the cells between levels and the layers. Their cell counts are on each side's line above."} />
        </CardMore>
      </CardHeader>
      {m.differ.length > 0 && (
        <Table aria-label="How they are meshed" className="table-fixed">
          <THead>
            <TR className="hover:bg-transparent">
              {/* wide enough on a phone for a whole word ("Background"): a word breaks only where it can't fit */}
              <TH className="w-[36%] max-sm:px-3 sm:w-[30%]">Setting</TH>
              <TH className="max-sm:px-3">a</TH>
              <TH className="max-sm:px-3">b</TH>
            </TR>
          </THead>
          <TBody>
            {m.differ.map((r, i) => (
              <TR key={`${r.kind}:${r.what}:${i}`}>
                <TD className="align-top font-medium wrap-break-word max-sm:px-3"><CamelCaseName name={r.what} /></TD>
                <TD className="align-top wrap-break-word max-sm:px-3">{keepUnits(r.a)}</TD>
                <TD className="align-top wrap-break-word max-sm:px-3">{keepUnits(r.b)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {(m.same.length > 0 || m.notes.length > 0) && (
        <CardContent className={cn("space-y-1.5 text-[0.8125rem] text-muted-foreground", m.differ.length > 0 && "pt-4")}>
          {m.same.length > 0 && m.differ.length > 0 && <p>The same in both: {andList(m.same)}.</p>}
          {m.same.length > 0 && !m.differ.length && <p>Read in both: {andList(m.same)}.</p>}
          {m.notes.map((n) => <p key={n}>{keepUnits(n)}</p>)}
        </CardContent>
      )}
    </Card>
  );
}

type ChartsProps = {
  doc: Comparison;
  onWindow: (from: number, to: number | null) => void;
  /** the group its charts show, by its place in doc.groups, and asks for another */
  picked: number;
  onPick: (i: number) => void;
};

/** Both runs' forces over their runs (`ha` a's force history, `hb` b's): one chart for each force, a's line solid and
 *  b's dashed, the window shaded; its edges ask for another. The total group's first; a picker gives the others. */
function CompareCharts({ doc, onWindow, picked, onPick, ha, hb }: ChartsProps & {
  ha: UseQueryResult<ForceHistory>; hb: UseQueryResult<ForceHistory>;
}) {
  const id = useId();
  const g = doc.groups[picked] ?? doc.groups[0];
  if (!g) return null;
  if (ha.isPending || hb.isPending) {
    return (
      <Card className="mb-4 p-5">
        <p role="status" className="text-sm text-muted-foreground">Reading their force histories…</p>
      </Card>
    );
  }
  const ga = ha.data?.groups.find((x) => x.name === g.name);
  const gb = hb.data?.groups.find((x) => x.name === g.nameB);
  if (!ga || !gb) return null;                          // one of them can't chart its forces: the table still says
  const word = doc.vertical === "downforce" ? "Downforce" : "Lift";
  // Compared in coefficients (API 1.35), each run's forces over its own q, as the tables' means are: CdA and ClA, in m².
  const coeffs = inCoefficients(doc) && doc.a.q && doc.b.q ? { a: doc.a.q, b: doc.b.q } : null;
  const unit = coeffs ? "m²" : "N";
  const over = (y: readonly (number | null)[], q: number | undefined) => (q ? y.map((v) => (v == null ? null : v / q)) : y);
  const w = doc.window;
  const band: Band | undefined = w?.from != null ? { from: w.from, to: w.to, label: "averaged", onChange: onWindow } : undefined;
  const t0 = Math.min(ga.t[0] ?? 0, gb.t[0] ?? 0);
  const t1 = Math.max(ga.t.at(-1) ?? 0, gb.t.at(-1) ?? 0);
  const transient = doc.a.transient;
  const hue = hueOf(groupHues(doc.groups), g.name);
  const vertical = word.toLowerCase();
  // both runs' shares of it on the front axle, where both have one
  const [sa, sb] = [frontShares(ga), frontShares(gb)];
  const shares = doc.vertical && sa && sb ? { a: sa, b: sb } : null;
  // Each run's mean over the window, dotted across it: b's difference from a, drawn.
  const levels = (ya: number | null | undefined, yb: number | null | undefined): Level[] => (w?.from == null ? [] : ([
    ["a", ya, hue], ["b", yb, NEUTRAL],
  ] as const).flatMap(([tag, y, h]) => (y == null ? [] : [{
    name: `${tag}'s ${WINDOW_MEAN}`, y, from: w.from!, to: w.to, stroke: h.stroke, fill: h.fill,
  }])));
  // A chart of `what` (a force, or the share on the front axle), `as` the coefficient it is drawn as, if one.
  const chart = (what: string, unit: string, label: string, ya: readonly (number | null)[], yb: readonly (number | null)[],
                 lv: Level[], running?: { a: readonly (number | null)[]; b: readonly (number | null)[] }, as?: string) => (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm font-medium">
        {what}{as && <>, as <Symbols text={as} /></>} ({unit})
      </figcaption>
      <LineChart height={220} label={`${label}${as ? ` as ${as}` : ""} in both runs, in ${unit}`} band={band}
        yFrom={t1 > t0 ? t0 + (t1 - t0) / 10 : undefined}
        xLabel={transient ? "time (s)" : "iteration"} xFormat={transient ? timeNumber : formatInt}
        empty={running ? `No share: their ${vertical} is under ${SHARE_MIN * 100}\u00a0% of their drag`
          : `No ${what.toLowerCase()} written`} levels={lv}
        series={[
          { name: doc.a.case, stroke: hue.stroke, swatch: hue.swatch, smooth: true, x: ga.t, y: ya,
            running: running?.a, runningName: running ? RUNNING_SHARE : undefined },
          { name: doc.b.case, stroke: NEUTRAL.stroke, swatch: NEUTRAL.swatch, dashed: true, smooth: true, x: gb.t, y: yb,
            running: running?.b, runningName: running ? RUNNING_SHARE : undefined },
        ]} />
    </figure>
  );
  const share = g.balance?.share;
  return (
    <Card className="mb-4">
      <CardHeader className="block">
        <CardTitle>Both runs&apos; forces</CardTitle>
        <CardDescription>
          {g.total ? "The total group's" : `The ${g.name} group's`} forces over each run,{" "}
          {coeffs ? <>as <Symbols text="CdA" /> and <Symbols text="ClA" /> in m² (each over its own run&apos;s q)</> : "in N"}
          {shares ? `, and the share of its ${vertical} on the front axle, in %.` : "."}
        </CardDescription>
        {(band || shares) && (
          <CardMore>
            {band && "The shaded part is the window both are averaged over: drag its edges, or move them with the arrow "
              + "keys, to average over another."}
            {band && shares && " "}
            {shares && `Each share's line is its front axle's running mean over its ${vertical}'s, as its share over the `
              + `window is a ratio of the window's means. It has no value where its ${vertical} is under `
              + `${SHARE_MIN * 100}\u00a0% of its drag.`}
          </CardMore>
        )}
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          {doc.groups.length > 1 && (
            <div className="w-full max-w-xs space-y-1.5">
              <label htmlFor={`${id}-group`} className="block text-sm font-medium">Force group</label>
              <select id={`${id}-group`} className={FIELD} value={doc.groups.indexOf(g)}
                onChange={(e) => onPick(Number(e.target.value))}>
                {doc.groups.map((x, i) => <option key={x.name} value={i}>{x.total ? `${x.name} (total)` : x.name}</option>)}
              </select>
            </div>
          )}
          <div className="min-w-0 space-y-1.5">
            <ul aria-label="Runs" className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem]">
              <li className="flex min-w-0 items-center gap-2"><LineSwatch tag="a" hue={hue} /><span className="wrap-anywhere">a: {doc.a.case}</span></li>
              <li className="flex min-w-0 items-center gap-2"><LineSwatch tag="b" hue={hue} /><span className="wrap-anywhere">b: {doc.b.case}</span></li>
            </ul>
            <ChartKey label="Lines">
              <KeyItem kind="faint" stroke={hue.stroke}>each run&apos;s values</KeyItem>
              <KeyItem stroke={hue.stroke}>their running mean</KeyItem>
              {band && <KeyItem kind="level" stroke={hue.stroke}>each run&apos;s {WINDOW_MEAN}</KeyItem>}
            </ChartKey>
          </div>
        </div>
        <div className={cn("grid gap-6 lg:grid-cols-2", shares && "2xl:grid-cols-3")}>
          {chart("Drag", unit, `Drag of ${g.name}`, over(ga.drag, coeffs?.a), over(gb.drag, coeffs?.b),
            levels(g.drag?.a, g.drag?.b), undefined, coeffs ? "CdA" : undefined)}
          {doc.vertical && chart(word, unit, `${word} of ${g.name}`, over(ga.vertical, coeffs?.a),
            over(gb.vertical, coeffs?.b), levels(g.vertical?.a, g.vertical?.b), undefined, coeffs ? "ClA" : undefined)}
          {shares && chart(SHARE_CHART, "%", `The share of ${g.name}'s ${vertical} on the front axle`, shares.a.y,
            shares.b.y, levels(share && share.a * 100, share && share.b * 100), { a: shares.a.running, b: shares.b.running })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Each running mean is of {formatInt(meanWidth(Math.max(ga.t.length, gb.t.length)))} values in a row, or fewer
          for the shorter run. Each chart&apos;s scale fits the values after the longer run&apos;s first tenth: larger
          ones before it run off its edges.
        </p>
      </CardContent>
    </Card>
  );
}

/** Two cases' charts: each one's force history (GET /results/{case}/forces). */
function CaseCharts(props: ChartsProps) {
  const ha = useForceHistory(props.doc.a.case);
  const hb = useForceHistory(props.doc.b.case);
  return <CompareCharts {...props} ha={ha} hb={hb} />;
}

/** An A/B test's charts: its two runs' force histories (GET /abtests/{name}/forces?side=base|fixed, API 1.26), its
 *  original mesh's as a and its repaired mesh's as b. An engine before API 1.26 has none: it is told so. */
function AbtestCharts({ abtest, ...props }: ChartsProps & { abtest: string }) {
  const ha = useAbtestForces(abtest, "base");
  const hb = useAbtestForces(abtest, "fixed");
  const old = [ha, hb].some((h) => {
    const e = h.isError ? asEngineError(h.error) : null;
    return e?.code === "not-found" && e.message.startsWith("no such API route");
  });
  if (old) {
    return (
      <Card className="mb-4 p-5">
        <p className="text-sm font-semibold">Your engine can&apos;t chart an A/B test&apos;s runs yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          It is older than these charts (it speaks API 1.25). Update Mesh Doctor on your computer to see both runs&apos;
          forces here, and move the window by dragging its edges; the table above compares them already.
        </p>
      </Card>
    );
  }
  return <CompareCharts {...props} ha={ha} hb={hb} />;
}

/** The last comparison's numbers, dimmed while another window is averaged. */
function Dim({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <div className={cn("transition-opacity", busy && "opacity-60")} aria-busy={busy || undefined}>{children}</div>;
}

/** Why there is nothing to show: a case or A/B test it hasn't, two it won't compare (bad-request), nothing to average
 *  yet or a window it can't take (not-ready), or a comparison the demo didn't record (unavailable). */
function Refused({ code, message, demo }: { code: string; message: string; demo: boolean }) {
  const title = code === "unavailable" && demo ? "Not in the demo"
    : code === "not-ready" ? "Nothing to compare yet" : code === "not-found" ? "Nothing to compare" : "Can't compare these";
  return (
    <Card className="mb-4 p-5" role="status">
      <div className="flex gap-3">
        <Hourglass className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">
            {keepUnits(message.charAt(0).toUpperCase() + message.slice(1))}
          </p>
        </div>
      </div>
    </Card>
  );
}

export function ComparePage() {
  const { mode } = useEngine();
  const to = useAppPath();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ask = askOf(params);
  const q = useComparison(ask);
  const doc = q.data;
  const e = q.isError ? asEngineError(q.error) : null;
  useTitle(doc ? `Compare ${doc.a.case} and ${doc.b.case}` : "Compare");
  // The group its charts show, by its place (null: the first one's), and asks for another: a's lines, and its swatches
  // on the sides, are in its colour.
  const [picked, setPicked] = useState<number | null>(null);

  const sub = [
    doc ? KIND_TEXT[doc.kind] : "Two runs' results over the same window",
    mode === "demo" && "recorded demo",
  ].filter((x): x is string => typeof x === "string");
  const header = (
    <PageHeader
      title={doc ? `${doc.a.case} against ${doc.b.case}` : ask.abtest != null ? `${ask.abtest}'s two runs` : "Compare"}
      description={sub.join(" · ")}
      actions={(
        <Button variant="secondary" asChild>
          {ask.abtest != null
            ? <Link to={to(`/abtests/${encodeURIComponent(ask.abtest)}`)}><ArrowLeft />A/B test</Link>
            : <Link to={to("/results")}><ArrowLeft />Results</Link>}
        </Button>
      )}
    />
  );
  // The forms start again from the address when it changes (Back, another pair, or Their judges' window).
  const pick = ask.abtest == null ? <PickCard key={`${ask.a}:${ask.b}:${ask.mesh}`} ask={ask} /> : null;
  const windowCard = <CompareWindow key={`${ask.from}:${ask.to}`} ask={ask} doc={doc} />;

  if (!named(ask)) {
    return (
      <>
        {header}
        {pick}
        <Card>
          <EmptyState icon={ArrowLeftRight} title={ask.a ? `Pick a case to compare with ${ask.a}` : "Pick two cases to compare"}>
            Both are averaged over the same window, and each force&apos;s difference is said to be real or inside the
            noise. Another case of the same design meshed at another size makes a mesh study.
          </EmptyState>
        </Card>
      </>
    );
  }
  if (!doc) {
    if (e?.code === "not-found" && e.message.startsWith("no such API route")) {
      return (
        <>
          {header}
          <Card>
            <EmptyState icon={ArrowLeftRight} title="Your engine can't compare runs yet">
              It is older than the Compare screen (it speaks API 1.24 or older). Update Mesh Doctor on your computer,
              then compare two runs here. Each case&apos;s own results are on the{" "}
              <Link to={to("/results")} className={LINK}>Results screen</Link>.
            </EmptyState>
          </Card>
        </>
      );
    }
    const asked = ask.from != null || ask.to != null;
    const said = e && ["bad-request", "not-found", "not-ready", "unavailable"].includes(e.code);
    return (
      <>
        {header}
        {said ? <Refused code={e.code} message={e.message} demo={mode === "demo"} />
          : q.isError ? <ErrorPanel className="mb-4" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
            : (
              <Card className="mb-4 p-5">
                <p role="status" className="text-sm text-muted-foreground">Comparing their forces…</p>
              </Card>
            )}
        {asked && windowCard}
        {pick}
      </>
    );
  }

  // The charts' window, asked for in the address: an end let go at the shorter run's end, where the window ends anyway,
  // isn't kept there.
  const onWindow = (from: number, upTo: number | null) => void navigate(to(comparePagePath({
    ...ask, from, to: upTo != null && upTo < Math.min(doc.a.end, doc.b.end) ? upTo : null,
  })));
  // a's total group first, or the group a's balance is of where the total has none, so the balance is charted
  const car = doc.groups[0]?.balance ? -1 : doc.groups.findIndex((g) => g.balance && g.name === doc.a.balanceGroup);
  const shown = doc.groups[picked ?? Math.max(0, car)] ?? doc.groups[0];
  const hues = groupHues(doc.groups);
  const charts = { doc, onWindow, picked: shown ? doc.groups.indexOf(shown) : 0, onPick: setPicked };
  return (
    <>
      {header}
      {q.isError && (
        <ErrorPanel compact className="mb-4" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      )}
      {doc.warnings.length > 0 && <Warnings warnings={doc.warnings} />}
      <SidesCard doc={doc} links={ask.abtest == null} hue={hueOf(hues, shown?.name)} />
      {doc.window && windowCard}
      <Dim busy={q.isPlaceholderData}>
        <DifferencesCard doc={doc} hues={hues} />
        <BalanceCard doc={doc} hues={hues} />
      </Dim>
      <MeshingCard doc={doc} />
      {ask.abtest == null ? (
        <>
          <CaseCharts {...charts} />
          <ComparePicturesCard a={doc.a.case} b={doc.b.case} />
        </>
      ) : <AbtestCharts abtest={ask.abtest} {...charts} />}
      {pick}
    </>
  );
}
