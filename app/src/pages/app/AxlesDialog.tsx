// SPDX-License-Identifier: GPL-3.0-or-later
// A case's axles, set on its own page (POST /cases/{case}/axles, API 1.28): where its front axle is along the flow
// axis (where its front tyres touch the ground), its wheelbase and where its ground is, in metres in the case's own
// axes, with a car seen from the side that shows what each one is and where it is measured. Its results then give its
// aero balance: how its downforce or lift splits between the axles, the share on the front axle and its centre of
// pressure, from the moments its forces function objects write. The engine keeps them in its workspace, never in the
// case; Clear forgets them. The demo can't set them: it says so, and gives the command that does the same in a
// terminal.
import { Eraser, Save } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { CopyCommand } from "@/components/shared/CopyCommand";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { Button } from "@/components/ui/button";
import { DialogActions, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/misc";
import { useEngine } from "@/engine/context";
import { useAxles } from "@/engine/hooks";
import { focusFirstWrong } from "@/lib/firstWrong";
import { cn } from "@/lib/utils";
import {
  axlesCommand, axlesOf, axlesProblems, axlesText, coordText, metres, rearOf, type Axes, type AxlesKey, type AxlesText,
} from "./axles";
import { JobDialog, StartButton } from "./dialogParts";
import { FIX } from "./startWhy";

/** A case's axles as GET /cases gives them. */
export interface CaseAxles {
  front: number;
  wheelbase: number;
  ground: number;
}

/**
 * A car from the side, the flow coming from the left: its front axle where its front tyres touch the ground, its
 * wheelbase from there to its rear axle, downstream, and the ground under its tyres, each with the value typed (a ?
 * where it isn't typed yet). The rear axle's place needs the case's axes, from its results. Its words are larger on
 * a phone, where the picture is drawn smaller.
 */
export function AxlesPicture({ axes, front, wheelbase, ground }: {
  axes: Axes | null; front: number | null; wheelbase: number | null; ground: number;
}) {
  const x = axes?.flow ?? "x", z = axes?.up ?? "z";
  const rear = front != null && wheelbase != null && axes ? rearOf(front, wheelbase, axes) : null;
  const [fx, rx, gy, r] = [95, 215, 100, 14];         // the axles' places, the ground's, and the wheels' radius
  return (
    <svg viewBox="0 0 360 142" role="img"
      className="block h-auto w-full max-w-md text-[0.6875rem] max-sm:text-[0.8125rem]"
      aria-label={`A car from the side, the flow coming from the left: its front axle is where its front tyres touch the ground, along ${x}; its rear axle is a wheelbase downstream; the ground is the line under its tyres, at a height along ${z}.`}>
      <g className="stroke-muted-foreground" strokeWidth={1.5} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 58h30m-5-4 5 4-5 4" />
        <path d="M6 74h30m-5-4 5 4-5 4" />
      </g>
      <text x={6} y={46} className="fill-muted-foreground">flow</text>
      {/* an open-wheel car: its front wing near the ground, its body with the cockpit, its rear wing up high */}
      <g className="fill-surface-2 stroke-muted-foreground" strokeWidth={1.25} strokeLinejoin="round">
        <rect x={24} y={89} width={44} height={5} rx={1.5} />
        <path d="M40 84 L64 76 L128 70 L142 56 L160 50 L168 64 L236 68 L242 84 Z" />
        <path d="M238 68 L242 41" fill="none" />
        <rect x={226} y={35} width={36} height={6} rx={1.5} />
      </g>
      <circle cx={fx} cy={gy - r} r={r} className="fill-surface stroke-foreground" strokeWidth={2} />
      <circle cx={rx} cy={gy - r} r={r} className="fill-surface stroke-foreground" strokeWidth={2} />
      <line x1={4} x2={356} y1={gy} y2={gy} className="stroke-foreground" strokeWidth={1.5} />
      <text x={356} y={gy - 6} textAnchor="end" className="fill-muted-foreground">ground, {z} = {coordText(ground)}</text>
      {/* the wheelbase, above the car, from axle to axle */}
      <g className="stroke-primary" strokeWidth={1.5}>
        <line x1={fx} x2={rx} y1={24} y2={24} />
        <line x1={fx} x2={fx} y1={18} y2={gy} strokeDasharray="3 3" />
        <line x1={rx} x2={rx} y1={18} y2={gy} strokeDasharray="3 3" />
      </g>
      <text x={(fx + rx) / 2} y={15} textAnchor="middle" className="fill-foreground font-medium">
        wheelbase{wheelbase != null ? ` ${coordText(wheelbase)}` : ""}
      </text>
      {/* where the tyres touch the ground */}
      <circle cx={fx} cy={gy} r={3.5} className="fill-primary" />
      <circle cx={rx} cy={gy} r={3.5} className="fill-primary" />
      <text x={fx} y={gy + 17} textAnchor="middle" className="fill-foreground font-medium">front axle</text>
      <text x={fx} y={gy + 34} textAnchor="middle" className="fill-muted-foreground">
        {x} = {front != null ? coordText(front) : "?"}
      </text>
      <text x={rx} y={gy + 17} textAnchor="middle" className="fill-foreground font-medium">rear axle</text>
      <text x={rx} y={gy + 34} textAnchor="middle" className="fill-muted-foreground">
        {rear != null ? `${x} = ${coordText(rear)}` : "a wheelbase downstream"}
      </text>
    </svg>
  );
}

/** The dialog that sets a case's axles: its form is made afresh each time it opens. */
export function AxlesDialog({ name, axles, axes, word, open, onOpenChange }: {
  name: string;
  /** its axles, where set */
  axles: CaseAxles | null;
  /** its axes, from its results, where it has some */
  axes: Axes | null;
  /** its vertical force's word: "downforce" or "lift" */
  word: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <JobDialog open={open} onOpenChange={onOpenChange}>
      {open && <AxlesForm name={name} axles={axles} axes={axes} word={word} done={() => onOpenChange(false)} />}
    </JobDialog>
  );
}

function AxlesForm({ name, axles, axes, word, done }: {
  name: string; axles: CaseAxles | null; axes: Axes | null; word: string; done: () => void;
}) {
  const id = useId();
  const { mode } = useEngine();
  const demo = mode === "demo";
  const save = useAxles();
  const [text, setText] = useState<AxlesText>(() => axlesText(axles));
  // A field says what's wrong with it once something is typed in it, or once Save was pressed.
  const [tried, setTried] = useState(false);
  const problems = axlesProblems(text);
  const body = axlesOf(text);
  const shown = (k: AxlesKey) => (tried || text[k].trim() !== "" ? problems[k] : undefined);
  const x = axes?.flow, z = axes?.up;
  const [front, wheelbase] = [metres(text.front), metres(text.wheelbase)];
  const rear = body && axes ? rearOf(body.front, body.wheelbase, axes) : null;
  // Why Save waits: the first field's problem, or, once its field says it, to fix what's marked.
  const first = (["front", "wheelbase", "ground"] as const).find((k) => problems[k]);
  const why = first && (shown(first) ? FIX : problems[first]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    flushSync(() => setTried(true));            // every field says what's wrong with it, before the focus moves
    if (demo || save.isPending) return;
    if (!body) {
      focusFirstWrong(form);                    // to the field to fix, which says what's wrong
      return;
    }
    save.mutate({ name, axles: body }, { onSuccess: done });
  }

  const field = (k: AxlesKey, label: string, hint: string, placeholder?: string) => {
    const bad = shown(k);
    return (
      <div className="space-y-1.5">
        <label htmlFor={`${id}-${k}`} className="block text-sm font-medium">{label}</label>
        <Input id={`${id}-${k}`} value={text[k]} inputMode="decimal" autoComplete="off" placeholder={placeholder}
          onChange={(e) => setText((t) => ({ ...t, [k]: e.target.value }))}
          aria-invalid={bad ? true : undefined} aria-describedby={`${id}-${k}-hint`}
          className={cn("w-full tabular-nums", bad && "border-danger")} />
        <p id={`${id}-${k}-hint`} className={cn("text-xs", bad ? "text-danger" : "text-muted-foreground")}>{bad ?? hint}</p>
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate aria-label={`Axles of ${name}`}>
      <DialogTitle>Axles of {name}</DialogTitle>
      <DialogDescription>
        So its results give its aero balance: how its {word} splits between its axles. In metres, in the case&apos;s
        own axes; kept in the engine&apos;s workspace, not in the case.
      </DialogDescription>
      <div className="mt-4 space-y-4">
        <AxlesPicture axes={axes} front={front} wheelbase={wheelbase != null && wheelbase > 0 ? wheelbase : null}
          ground={metres(text.ground) ?? 0} />
        <div className="grid gap-4 sm:grid-cols-3">
          {field("front", `Front axle${x ? `, ${x}` : ""} (m)`, "Where its front tyres touch the ground.")}
          {field("wheelbase", "Wheelbase (m)", rear != null && x
            ? `Its rear axle at ${x}\u00a0=\u00a0${coordText(rear)}.`
            : "To its rear axle, downstream.")}
          {field("ground", `Ground${z ? `, ${z}` : ""} (m)`, "Its height: empty for 0.", "0")}
        </div>
        {!axes && (
          <p className="text-[0.8125rem] text-muted-foreground">
            The rear axle&apos;s place shows once it has results: they say which way the flow runs.
          </p>
        )}
        {demo && (
          <div className="space-y-2 rounded-lg border border-border bg-surface-2/50 p-3">
            <p className="text-[0.8125rem]">
              The demo can&apos;t set a case&apos;s axles. With your own engine paired, Save keeps them in its workspace;
              in a WSL or Linux terminal, this command does the same:
            </p>
            <CopyCommand command={axlesCommand(name, body)} />
          </div>
        )}
      </div>

      {save.isError && <ErrorPanel compact className="mt-4" error={save.error} />}

      <DialogActions>
        {demo ? (
          <DialogClose asChild>
            <Button variant="secondary">Close</Button>
          </DialogClose>
        ) : (
          <>
            {axles && (
              <Button type="button" variant="ghost" className="sm:mr-auto" disabled={save.isPending}
                onClick={() => save.mutate({ name, clear: true }, { onSuccess: done })}>
                <Eraser aria-hidden />Clear its axles
              </Button>
            )}
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <StartButton ready={body != null && !save.isPending} pending={save.isPending} why={why}>
              <Save aria-hidden />{save.isPending ? "Saving…" : "Save"}
            </StartButton>
          </>
        )}
      </DialogActions>
    </form>
  );
}
