// SPDX-License-Identifier: GPL-3.0-or-later
// Starting a study from the app (API 1.36): a template with settings, its mesh size, the setting to vary and its
// values (2 to 20, each in the setting's range and each once, solved in the order given), the template's other
// settings, the iteration each case is solved to, the processes each solve takes and the study's name, whose cases are
// <name>-1 to <name>-n; then POST /jobs (a `study` job) and the study's own page. And going on with a study that ended
// before each case was solved: its name alone, and its processes. The demo can't start jobs: it gives the command.
import { FastForward, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { CopyCommand } from "@/components/shared/CopyCommand";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { Button } from "@/components/ui/button";
import { DialogActions, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input, Segmented } from "@/components/ui/misc";
import { useAppPath, useEngine } from "@/engine/context";
import { useCases, useJobs, useMachine, useStartJob, useStudies, useTemplates, IDLE_POLL_MS } from "@/engine/hooks";
import { JOB_KIND_LABEL, isActive, type StudyBrief, type TemplateSize } from "@/engine/types";
import { formatCellCount, keepUnits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { changedSettings, checkSetting, rangeText, settingsOf } from "./caseStart";
import { FIELD, GB, JobDialog, Note, StartButton } from "./dialogParts";
import { SettingField } from "./NewCase";
import { stepMemory } from "./repairStart";
import { busyWhy, firstWhy, FIX, onStart, WAIT } from "./startWhy";
import {
  MAX_ITERS, MAX_NP, STUDY_NP, STUDY_TO, checkStudyName, parseValues, spanText, studyCommand, suggestStudyName,
  suggestValues, wholeProblem,
} from "./studyView";

/** The Start a study dialog. It is made afresh each time it opens, so nothing picked or typed last time stays. */
export function StartStudyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <JobDialog open={open} onOpenChange={onOpenChange}>
      <StartStudyForm />
    </JobDialog>
  );
}

function StartStudyForm() {
  const { mode } = useEngine();
  const to = useAppPath();
  const navigate = useNavigate();
  const templates = useTemplates();
  const cases = useCases();
  const studies = useStudies(IDLE_POLL_MS);
  const jobs = useJobs();
  const machine = useMachine();
  const start = useStartJob();
  const id = useId();
  const demo = mode === "demo";

  // Only a template with settings has one to vary.
  const list = (templates.data?.items ?? []).filter((t) => settingsOf(t).length > 0);
  const [picked, setPicked] = useState<string | null>(null);
  const template = list.find((t) => t.name === picked) ?? list[0] ?? null;
  const [sized, setSized] = useState<TemplateSize["name"] | null>(null);
  const size = template?.sizes.find((s) => s.name === sized) ?? template?.sizes.find((s) => s.name === template.size)
    ?? template?.sizes[0] ?? null;
  const defs = settingsOf(template);
  const [varied, setVaried] = useState<string | null>(null);
  const setting = defs.find((s) => s.name === varied) ?? defs.find((s) => s.name === "clearance") ?? defs[0] ?? null;
  // The values as typed: five around the setting's own until you type others; another setting starts from its own.
  const [typedValues, setTypedValues] = useState<string | null>(null);
  const valuesTyped = typedValues ?? (setting ? suggestValues(setting).join(", ") : "");
  const parsed = setting ? parseValues(valuesTyped, setting) : { values: [], problem: null };
  // The other settings, each as typed: the template's own until you type another.
  const [typedSettings, setTypedSettings] = useState<Record<string, string>>({});
  const others = defs.filter((s) => s.name !== setting?.name).map((s) => {
    const typed = typedSettings[s.name] ?? String(s.default);
    return { s, typed, ...checkSetting(s, typed) };
  });
  const othersProblem = others.find((x) => x.problem)?.problem ?? null;
  const changed = changedSettings(others.map((x) => x.s),
    Object.fromEntries(others.map((x) => [x.s.name, x.problem ? null : x.value])));
  const [typedTo, setTypedTo] = useState(String(STUDY_TO));
  const [typedNp, setTypedNp] = useState(String(STUDY_NP));
  const toProblem = wholeProblem(typedTo, "The iteration to solve each case to is", 1, MAX_ITERS);
  const npProblem = wholeProblem(typedNp, "The processes for each solve are", 1, MAX_NP);
  // The name follows the template and the setting until you type one of your own.
  const studyNames = (studies.data?.items ?? []).map((s) => s.name);
  const caseNames = cases.data?.items ?? [];
  const n = Math.max(parsed.values.length, 1);
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = typedName ?? (template && setting ? suggestStudyName(template.name, setting.name, n, studyNames, caseNames) : "");
  const nameProblem = cases.data ? checkStudyName(name, n, studyNames, caseNames) : null;

  const memory = stepMemory("snappy", size?.cells ?? null, machine.data);
  const busy = jobs.data?.items.find((j) => isActive(j.state));
  const problem = parsed.problem || othersProblem || toProblem || npProblem || nameProblem;
  const ready = !demo && !!template && !!size && !!setting && !!cases.data && !problem && !busy && !start.isPending;
  const why = firstWhy([
    [!template || !cases.data, WAIT],
    [problem, FIX],
    [busy, busyWhy(busy)],
  ]);
  const plan = template && size && setting && !problem ? {
    name, template, size: size.name, setting: setting.name, values: parsed.values, settings: changed,
    to: Number(typedTo), np: Number(typedNp),
  } : null;

  const submit = () => {
    if (!ready || !plan) return;
    const params = {
      name: plan.name, template: plan.template.name, size: plan.size, setting: plan.setting, values: [...plan.values],
      ...(Object.keys(changed).length ? { settings: changed } : {}), to: plan.to, np: plan.np,
    };
    start.mutate(
      { kind: "study", params },
      { onSuccess: () => { void navigate(to(`/studies/${encodeURIComponent(plan.name)}`)); } },
    );
  };

  return (
    <form onSubmit={onStart(ready, submit)} noValidate>
      <DialogTitle>Start a study</DialogTitle>
      <DialogDescription>
        The engine makes and solves a case for each value of one setting, one after another: each an ordinary run,
        named after the study. The study&apos;s page then draws how <span className="sym">ClA</span> and{" "}
        <span className="sym">CdA</span> change with the setting, with the noise of each.
      </DialogDescription>

      {templates.isError ? (
        <ErrorPanel compact className="mt-4" error={templates.error} onRetry={() => templates.refetch()}
          retrying={templates.isFetching} />
      ) : templates.isPending ? (
        <p role="status" className="mt-5 text-sm text-muted-foreground">Asking the engine for its templates…</p>
      ) : !template || !size || !setting ? (
        <div className="mt-5">
          <Note tone="info">
            No template here has settings to vary. A study needs one, as the wheel and wing has: its speed, wing angle,
            ground clearance and tyre sink.
          </Note>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-template`} className="text-sm font-medium">Template</label>
            <select id={`${id}-template`} className={FIELD} value={template.name}
              onChange={(e) => { setPicked(e.target.value); setVaried(null); setTypedValues(null); setTypedSettings({}); }}>
              {list.map((t) => <option key={t.name} value={t.name}>{t.label}</option>)}
            </select>
            {template.sizes.length > 1 && (
              <div className="pt-1">
                <Segmented label="Mesh" value={size.name} onChange={setSized}
                  options={template.sizes.map((s) => ({ value: s.name, label: s.label }))} />
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              <span className="tabular-nums">About {formatCellCount(size.cells)}</span> a case: {keepUnits(size.about)}.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${id}-setting`} className="text-sm font-medium">The setting it varies</label>
            <select id={`${id}-setting`} className={FIELD} value={setting.name}
              onChange={(e) => { setVaried(e.target.value); setTypedValues(null); }}>
              {defs.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${id}-values`} className="text-sm font-medium">Its values, in {setting.unit === "°" ? "degrees" : setting.unit}</label>
            <Input id={`${id}-values`} value={valuesTyped} onChange={(e) => setTypedValues(e.target.value)}
              inputMode="decimal" autoComplete="off" spellCheck={false}
              aria-invalid={parsed.problem ? true : undefined} aria-describedby={`${id}-values-hint`}
              className={cn("tabular-nums", parsed.problem && "border-danger")} />
            <p id={`${id}-values-hint`} className={cn("text-xs", parsed.problem ? "text-danger" : "text-muted-foreground")}>
              {parsed.problem ?? `${spanText(parsed.values, setting.unit)}, solved in this order; apart by commas, 2 to 20 of them, ${rangeText(setting)}.`}
            </p>
          </div>

          {others.length > 0 && (
            <fieldset className="space-y-3">
              <legend className="mb-1.5 text-sm font-medium">Its other settings, the same for each case</legend>
              {others.map((x) => (
                <SettingField key={`${template.name}:${x.s.name}`} id={`${id}-setting-${x.s.name}`} s={x.s}
                  typed={x.typed} problem={x.problem}
                  onChange={(value) => setTypedSettings((t) => ({ ...t, [x.s.name]: value }))} />
              ))}
              <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={() => setTypedSettings({})}
                disabled={others.every((x) => x.typed === String(x.s.default))}>
                <RotateCcw aria-hidden /> The template&apos;s own values
              </Button>
            </fieldset>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-to`} className="text-sm font-medium">Solve each case to iteration</label>
              <Input id={`${id}-to`} value={typedTo} onChange={(e) => setTypedTo(e.target.value.trim())} inputMode="numeric"
                autoComplete="off" aria-invalid={toProblem ? true : undefined} aria-describedby={`${id}-to-hint`}
                className={cn("w-28 tabular-nums", toProblem && "border-danger")} />
              <p id={`${id}-to-hint`} className={cn("text-xs", toProblem ? "text-danger" : "text-muted-foreground")}>
                {toProblem ?? "Steady: 2,000 is the engine's own."}
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-np`} className="text-sm font-medium">Processes for each solve</label>
              <Input id={`${id}-np`} value={typedNp} onChange={(e) => setTypedNp(e.target.value.trim())} inputMode="numeric"
                autoComplete="off" aria-invalid={npProblem ? true : undefined} aria-describedby={`${id}-np-hint`}
                className={cn("w-20 tabular-nums", npProblem && "border-danger")} />
              <p id={`${id}-np-hint`} className={cn("text-xs", npProblem ? "text-danger" : "text-muted-foreground")}>
                {npProblem ?? "Cores the solver runs on at once."}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${id}-name`} className="text-sm font-medium">Name of the study</label>
            <Input id={`${id}-name`} value={name} onChange={(e) => setTypedName(e.target.value.trim())}
              disabled={!cases.data} placeholder={cases.data ? undefined : "…"} autoComplete="off" spellCheck={false}
              aria-invalid={nameProblem ? true : undefined} aria-describedby={`${id}-name-hint`}
              className={cn("font-mono text-[0.8125rem]", nameProblem && "border-danger")} />
            <p id={`${id}-name-hint`} className={cn("text-xs", nameProblem ? "text-danger" : "text-muted-foreground")}>
              {nameProblem ?? `Its cases are ${name}-1 to ${name}-${n} in the engine's cases folder.`}
            </p>
          </div>

          <div className="space-y-2">
            {memory && (memory.fits ? (
              <Note tone="ok">
                A case&apos;s mesh needs about <GB value={memory.need} /> of memory; {demo ? "the demo engine's" : "your engine's"} computer
                has <GB value={memory.have} />{memory.limited ? " (its RAM limit)" : ""}.
              </Note>
            ) : (
              <Note tone="warn">
                A case&apos;s mesh needs about <GB value={memory.need} /> of memory, more than {demo ? "the demo engine's" : "your engine's"}{" "}
                computer can give it: the engine refuses a mesh that won&apos;t fit in its free memory.
              </Note>
            ))}
            <Note tone="info">
              The engine checks the disk for every case before it starts, and holds the one big job&apos;s place from the
              first case to the last: other jobs wait until the study ends.
            </Note>
            {busy && !demo && (
              <Note tone="warn">
                {JOB_KIND_LABEL[busy.kind] ?? busy.kind} {busy.name} is {busy.state === "queued" ? "waiting to start" : "running"}.
                The engine runs one big job at a time, to keep memory safe: start the study when it has finished.
              </Note>
            )}
          </div>

          {demo && plan && (
            <div className="space-y-2 rounded-lg border border-border bg-surface-2/50 p-3">
              <p className="text-[0.8125rem]">
                The demo can&apos;t start jobs. With your own engine paired, Start study runs this on your computer; in a
                WSL or Linux terminal, this command does the same:
              </p>
              <CopyCommand command={studyCommand(plan)} />
            </div>
          )}
        </div>
      )}

      {start.isError && <ErrorPanel compact className="mt-4" error={start.error} />}

      <DialogActions>
        {demo ? (
          <DialogClose asChild>
            <Button variant="secondary">Close</Button>
          </DialogClose>
        ) : (
          <>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <StartButton ready={ready} pending={start.isPending} why={why}>
              <SlidersHorizontal aria-hidden />
              {start.isPending ? "Starting…" : "Start study"}
            </StartButton>
          </>
        )}
      </DialogActions>
    </form>
  );
}

/** Going on with a study that ended before each of its cases was solved: a case solved is kept, one stopped part way
 *  is continued, and one that failed or whose making didn't finish is made again; on its own processes, or others. */
export function GoOnDialog({ open, onOpenChange, study }: {
  open: boolean; onOpenChange: (open: boolean) => void; study: StudyBrief;
}) {
  return (
    <JobDialog open={open} onOpenChange={onOpenChange}>
      <GoOnForm study={study} onDone={() => onOpenChange(false)} />
    </JobDialog>
  );
}

function GoOnForm({ study, onDone }: { study: StudyBrief; onDone: () => void }) {
  const { mode } = useEngine();
  const jobs = useJobs();
  const start = useStartJob();
  const id = useId();
  const demo = mode === "demo";
  const [typedNp, setTypedNp] = useState(String(study.np));
  const npProblem = wholeProblem(typedNp, "The processes for each solve are", 1, MAX_NP);
  const busy = jobs.data?.items.find((j) => isActive(j.state));
  const left = study.points.filter((p) => p.state !== "done").length;
  const ready = !demo && !npProblem && !busy && !start.isPending;
  const why = firstWhy([[npProblem, FIX], [busy, busyWhy(busy)]]);
  const np = Number(typedNp);
  const submit = () => {
    if (!ready) return;
    start.mutate({ kind: "study", params: { name: study.name, ...(np === study.np ? {} : { np }) } },
      { onSuccess: onDone });
  };
  return (
    <form onSubmit={onStart(ready, submit)} noValidate>
      <DialogTitle>Go on with {study.name}</DialogTitle>
      <DialogDescription>
        The engine solves its {left === 1 ? "case" : `${left} cases`} left, one after another: a case solved is kept, one
        stopped part way goes on from where it stopped, and one that failed, or whose mesh wasn&apos;t finished, is made
        again.
      </DialogDescription>
      <div className="mt-5 space-y-1.5">
        <label htmlFor={`${id}-np`} className="text-sm font-medium">Processes for each solve</label>
        <Input id={`${id}-np`} value={typedNp} onChange={(e) => setTypedNp(e.target.value.trim())} inputMode="numeric"
          autoComplete="off" aria-invalid={npProblem ? true : undefined} aria-describedby={`${id}-np-hint`}
          className={cn("w-20 tabular-nums", npProblem && "border-danger")} />
        <p id={`${id}-np-hint`} className={cn("text-xs", npProblem ? "text-danger" : "text-muted-foreground")}>
          {npProblem ?? `Its own is ${study.np}.`}
        </p>
      </div>
      {demo && <p className="mt-4 text-[0.8125rem] text-muted-foreground">The demo can&apos;t start jobs.</p>}
      {start.isError && <ErrorPanel compact className="mt-4" error={start.error} />}
      <DialogActions>
        <DialogClose asChild>
          <Button variant="secondary">{demo ? "Close" : "Cancel"}</Button>
        </DialogClose>
        {!demo && (
          <StartButton ready={ready} pending={start.isPending} why={why}>
            <FastForward aria-hidden />
            {start.isPending ? "Starting…" : "Go on"}
          </StartButton>
        )}
      </DialogActions>
    </form>
  );
}
