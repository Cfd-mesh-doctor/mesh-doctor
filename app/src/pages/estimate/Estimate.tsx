// SPDX-License-Identifier: GPL-3.0-or-later
// The size estimator: will a case fit in memory, how long will the solve take, what would a cloud machine
// cost? Rough answers from measured runs, worked out in the page (no engine needed, nothing is sent). The
// fields live in the address, so an estimate can be bookmarked or shared as a link (its Copy link button copies one).
// The app's own estimator (pages/app/Estimator.tsx) is the same form with the engine's memory and cores filled in.
import { Check, Cloud, Cpu, Laptop, Link2, MemoryStick, RotateCcw, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { PublicFooter, PublicHeader } from "@/components/layout/PublicChrome";
import { PageHeader, StatTile } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { ADDRESS_FIELD } from "@/lib/addressField";
import { formatCellCount, formatInt } from "@/lib/format";
import { useCopy } from "@/lib/useCopy";
import { useTitle } from "@/lib/useTitle";
import { aboutPage } from "@/pages/docs/entries";
import { cn } from "@/lib/utils";
import {
  CLOUD_VM, DEFAULTS, HEADROOM, LIMITS, SIMSCALE, coreHours, duration, estimate, gigabytes, money, parseField,
  type EstimateInput, type Field,
} from "@/estimate/estimate";

const FIELDS: { key: Field; param: string; label: string; unit: string; hint: string }[] = [
  { key: "cells", param: "cells", label: "Mesh size", unit: "million cells", hint: "The cell count checkMesh prints, in millions." },
  { key: "iterations", param: "iters", label: "Iterations", unit: "iterations", hint: "Steady car and wheel cases needed 1000 to 1500 or more to settle." },
  { key: "ram", param: "ram", label: "Memory for OpenFOAM", unit: "GB",
    hint: "On Windows, what WSL may use: about 26\u00a0GB on a 32\u00a0GB PC. On Linux, the computer's memory." },
  { key: "cores", param: "cores", label: "Solver ranks on this computer", unit: "ranks", hint: "Physical cores, not threads." },
  { key: "price", param: "price", label: "Cloud machine price", unit: "$ per hour", hint: "12 vCPU, 96\u00a0GB; $0.84 is a custom N2 on Google Cloud at list price." },
];

const range = (k: Field) => {
  const { min, max, integer } = LIMITS[k];
  return `Enter ${integer ? "a whole number" : "a number"} from ${min} to ${formatInt(max)}.`;
};

export function Estimate() {
  useTitle("Size estimator", aboutPage("/estimate"));
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        <PageHeader
          title="Size estimator"
          description={
            "Will a case fit in your computer's memory, how long will the solve take, and what would a cloud machine " +
            "cost? Rough answers (±30\u00a0%) from measured runs, worked out in this page: nothing is sent anywhere."
          }
        />
        <EstimateForm defaults={DEFAULTS} about="The address keeps these, so a link brings the estimate back."
          reset="Back to the example" />
      </main>
      <PublicFooter />
    </div>
  );
}

/** The fields and the answers. A field missing from the address means its value in `defaults`. */
export function EstimateForm({ defaults, about, reset }: { defaults: EstimateInput; about: ReactNode; reset: string }) {
  const [params, setParams] = useSearchParams();
  const text = (f: (typeof FIELDS)[number]) => params.get(f.param) ?? String(defaults[f.key]);
  const values = FIELDS.map((f) => [f.key, parseField(f.key, text(f))] as const);
  const input = values.every(([, v]) => v != null)
    ? (Object.fromEntries(values) as unknown as EstimateInput)
    : null;
  const result = input ? estimate(input) : null;
  const changed = FIELDS.some((f) => params.has(f.param));

  const set = (f: (typeof FIELDS)[number], value: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === String(defaults[f.key])) next.delete(f.param);
      else next.set(f.param, value);
      return next;
    }, ADDRESS_FIELD);

  // A link to this estimate on the site's own estimator, which anyone can open, with or without an engine: each field
  // whose value isn't the example's, in the form's order. The app's form thus spells out its computer's values.
  const link = () => {
    const q = new URLSearchParams();
    for (const f of FIELDS) if (text(f) !== String(DEFAULTS[f.key])) q.set(f.param, text(f));
    const search = q.toString();
    return new URL(`/estimate${search ? `?${search}` : ""}`, window.location.origin).href;
  };

  // grid-cols-1, not the default: a wide table then scrolls inside its card instead of widening the page
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <AnswerLine input={input} result={result} />
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Your case</CardTitle>
            <CardDescription>{about}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {FIELDS.map((f) => {
            const bad = parseField(f.key, text(f)) == null;
            const integer = LIMITS[f.key].integer;
            return (
              <div key={f.key}>
                <label htmlFor={`est-${f.key}`} className="text-[0.8125rem] font-medium">{f.label}</label>
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    id={`est-${f.key}`}
                    value={text(f)}
                    onChange={(e) => set(f, e.target.value)}
                    inputMode={integer ? "numeric" : "decimal"}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={bad || undefined}
                    aria-describedby={`est-${f.key}-hint`}
                    className={cn("w-28 tabular-nums", bad && "border-danger")}
                  />
                  <span className="text-sm text-muted-foreground">{f.unit}</span>
                </div>
                <p id={`est-${f.key}-hint`} className={cn("mt-1 text-xs", bad ? "text-danger" : "text-muted-foreground")}>
                  {bad ? range(f.key) : f.hint}
                </p>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2 print:hidden">
            <CopyLink link={link} />
            {changed && (
              <Button variant="secondary" size="sm"
                onClick={() => setParams(new URLSearchParams(), { replace: true, preventScrollReset: true })}>
                <RotateCcw /> {reset}
              </Button>
            )}
          </div>
          {/* On paper, where the buttons can't be pressed: the link, to open the estimate again. */}
          <p className="hidden text-xs break-all text-muted-foreground print:block">Open this estimate again at {link()}</p>
        </CardContent>
      </Card>

      {!input || !result ? (
        <Card className="p-5 text-sm text-muted-foreground" role="status">
          Fill in every field with a number in range to see the estimate.
        </Card>
      ) : (
        <Results input={input} result={result} />
      )}
    </div>
  );
}

/**
 * The answer in a line, above the fields where the answers come under them (below lg): on a phone they are two screens
 * down, so this one follows what you type in sight of it. It says what the tiles say: whether the biggest step fits in
 * the memory, and the solve's time here and on a cloud machine. Three lines' room, its text in the middle, so the
 * fields under it stay put as it changes (under 375 px wide, the answer where the solve fits and its meshing doesn't
 * takes a line more); from lg up, the answers are beside the fields and it isn't shown.
 */
function AnswerLine({ input: i, result: e }: { input: EstimateInput | null; result: ReturnType<typeof estimate> | null }) {
  const box = "flex min-h-[5.375rem] flex-col justify-center px-4 py-3 text-sm text-pretty lg:hidden";
  if (!i || !e) {
    return (
      <Card className={cn(box, "text-muted-foreground")}>
        <p>Fill in every field with a number in range to see the estimate.</p>
      </Card>
    );
  }
  const here = duration(e.local.seconds);
  const cloud = `${duration(e.cloud.seconds)} and ${money(e.cloud.cost)} on a cloud machine`;
  const verdict = e.peak.fits ? `Fits in ${i.ram}\u00a0GB.`
    : e.local.fits ? `The solve fits in ${i.ram}\u00a0GB, ${e.peak.label} doesn't.` : `Too big for ${i.ram}\u00a0GB.`;
  const times = !e.local.fits ? `About ${cloud}.`
    : `${here.startsWith("under") ? "Under 1\u00a0min" : `About ${here}`} on this computer, or ${cloud}.`;
  const Icon = e.peak.fits ? Check : TriangleAlert;
  return (
    <Card className={box}>
      <div className="flex items-start gap-2.5">
        <Icon className={cn("mt-0.5 size-4 shrink-0", e.peak.fits ? "text-success" : "text-danger")} aria-hidden />
        <p><span className="font-semibold">{verdict}</span> {times}</p>
      </div>
    </Card>
  );
}

/** Copies `link()`, read on the click, so the link has the fields as they are then. It comes first, so it stays where
 *  it is as the reset button comes and goes. */
function CopyLink({ link }: { link: () => string }) {
  const { copied, copy } = useCopy();
  return (
    <Button variant="secondary" size="sm" onClick={() => void copy(link())}>
      {copied ? <Check className="text-success" /> : <Link2 />} {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

function Results({ input: i, result: e }: { input: EstimateInput; result: ReturnType<typeof estimate> }) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatTile label="Biggest memory need" value={gigabytes(e.peak.gb)} icon={MemoryStick}
          hint={`${e.peak.label}; ${e.peak.fits ? "fits in" : "too big for"} ${i.ram}\u00a0GB`}
          tone={e.peak.fits ? "success" : "danger"} />
        <StatTile label="Solve on this computer" value={duration(e.local.seconds)} icon={Laptop}
          hint={`${formatInt(i.cores)} ranks; ${e.local.fits ? "fits in memory" : "does not fit in memory"}`}
          tone={e.local.fits ? undefined : "danger"} />
        <StatTile label="Solve on a cloud machine" value={duration(e.cloud.seconds)} icon={Cloud}
          hint={`about ${money(e.cloud.cost)} at ${money(i.price)} an hour`} />
        <StatTile label="SimScale Community plan" value={`${coreHours(e.simscale.coreHours)} core h`} icon={Cpu}
          hint={e.simscale.tooBig ? `above its limit of about ${SIMSCALE.maxCells}\u00a0M cells` : "meshing and solving"}
          tone={e.simscale.tooBig ? "warning" : undefined} />
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Memory, step by step</CardTitle>
            <CardDescription>
              For {formatCellCount(i.cells * 1e6)}. A step fits when it needs less than {HEADROOM * 100}&nbsp;% of
              the {i.ram}&nbsp;GB, leaving room for Windows and the rest.
            </CardDescription>
          </div>
        </CardHeader>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Step</TH>
              <TH className="text-right">Needs</TH>
              <TH>With {i.ram}&nbsp;GB</TH>
            </TR>
          </THead>
          <TBody>
            {e.memory.map((s) => (
              <TR key={s.key}>
                <TD>
                  <span className="font-medium">{s.label}</span>
                  <span className="block text-xs text-muted-foreground">{s.note}</span>
                </TD>
                <TD className="text-right whitespace-nowrap tabular-nums">{gigabytes(s.gb)}</TD>
                <TD className="whitespace-nowrap">
                  <MemoryBar share={s.gb / i.ram} fits={s.fits} />
                  <span className={cn("text-[0.8125rem] font-medium", s.fits ? "text-success" : "text-danger")}>
                    {s.fits ? "fits" : "too big"}
                  </span>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader><CardTitle>Time and cost</CardTitle></CardHeader>
        <CardContent className="divide-y divide-border pt-0">
          <Row icon={Laptop} title={`On this computer, ${formatInt(i.cores)} ranks`} value={duration(e.local.seconds)}
            note={"Measured on a laptop-class CPU: a 0.84\u00a0M-cell Ahmed body ran at about 1.3\u00a0s per iteration on 6 ranks."}
            warn={!e.local.fits && `The solver needs ${gigabytes(e.memory[1]!.gb)}, more than ${HEADROOM * 100}\u00a0% of ` +
              `${i.ram}\u00a0GB: use a cloud machine or a smaller mesh.`} />
          <Row icon={Cloud} title={`Cloud machine, ${CLOUD_VM.vcpus} vCPU and ${CLOUD_VM.ram}\u00a0GB, ${CLOUD_VM.ranks} ranks`}
            value={`${duration(e.cloud.seconds)}, ${money(e.cloud.cost)}`}
            note={`At ${money(i.price)} an hour, with about ${CLOUD_VM.setupSeconds / 60}\u00a0min to install, download, ` +
              "decompose and upload. Measured on a 31\u00a0M-cell car at 67\u00a0s per iteration."}
            warn={!e.cloud.decomposeFits && `decomposePar needs about ${gigabytes(e.cloud.decomposeGB)}, more than ` +
              "the machine can give: decompose on a computer with more memory first, or use a bigger machine."} />
          <Row icon={Cpu} title="SimScale Community plan" value={`${coreHours(e.simscale.coreHours)} core hours`}
            note={`Meshing plus ${formatInt(i.iterations)} iterations, from 3.8 to 10\u00a0M-cell runs.`}
            warn={e.simscale.tooBig && `Above about ${SIMSCALE.maxCells}\u00a0M cells the plan's solver ran out of memory: ` +
              "trim the mesh."} />
        </CardContent>
      </Card>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Every number comes from a real run: OpenFOAM 14, incompressible steady k-omega SST on snappyHexMesh meshes.
        Treat them as ±30&nbsp;%: the CPU, the mesh quality and the function objects all change the time.
      </p>
    </div>
  );
}

/** A step's share of the memory. Its colours are kept on paper too: a browser leaves out backgrounds when printing
 *  unless the page asks for them. */
function MemoryBar({ share, fits }: { share: number; fits: boolean }) {
  return (
    <span className="relative mr-2 hidden h-2 w-24 rounded-full bg-surface-2 align-middle ring-1 ring-border ring-inset [print-color-adjust:exact] sm:inline-block" aria-hidden>
      <span className={cn("absolute inset-y-0 left-0 rounded-full", fits ? "bg-success" : "bg-danger")}
        style={{ width: `${Math.min(1, share) * 100}%` }} />
      <span className="absolute -inset-y-0.5 w-px bg-muted-foreground" style={{ left: `${HEADROOM * 100}%` }} />
    </span>
  );
}

function Row({ icon: Icon, title, value, note, warn }: {
  icon: LucideIcon; title: string; value: string; note: string; warn: string | false;
}) {
  return (
    <div className="flex gap-3 py-3 first:pt-0 last:pb-0">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-sm font-semibold tabular-nums">about {value}</p>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
        {warn && <Warn>{warn}</Warn>}
      </div>
    </div>
  );
}

function Warn({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 flex gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-foreground">
      <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
