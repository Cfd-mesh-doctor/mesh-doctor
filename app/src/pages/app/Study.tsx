// SPDX-License-Identifier: GPL-3.0-or-later
// One study's page (API 1.36): where it is, live while it runs; its plan; how ClA and CdA change with the setting it
// varies, a curve for each force group with each case's noise and where ClA is highest, and whether that is a peak;
// each case with its numbers, its run and its results; and its table for a lap simulation (the engine's CSV). A study
// that ended before each case was solved goes on from here (StartStudy.tsx's GoOnDialog).
import { ArrowLeft, Download, FastForward, ListChecks, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { groupHues, hueOf } from "@/components/charts/palette";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { JudgeBadge, StudyStateBadge } from "@/components/shared/badges";
import { ACTION, NUMBERS, ROW_NAME, ROW_NAME_LINK, RowCard, RowName } from "@/components/shared/listRow";
import { EmptyState, Field, PageHeader } from "@/components/shared/page";
import { Sym, Symbols } from "@/components/shared/Sym";
import { When } from "@/components/shared/When";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress, Segmented } from "@/components/ui/misc";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { api } from "@/engine/client";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useJobs, useStudy, useTemplates } from "@/engine/hooks";
import { isActive, type StudyDetail, type StudyPoint, type Template } from "@/engine/types";
import { formatInt, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { saveFile } from "@/report/save";
import { settingsOf, settingsText, type TemplateSetting } from "./caseStart";
import { percentText } from "./raceNumbers";
import { resultsPagePath } from "./resultsView";
import { GoOnDialog } from "./StartStudy";
import { StudyChart } from "./StudyChart";
import {
  areaWithNoise, canGoOn, cellWithNoise, columnDecimals, curve, groupsOf, isMade, isStudyActive, peakText, settingAt,
  solvedText, spanText, stateText, valuesText,
} from "./studyView";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** A case's line under its name: what failed, or why a solved case has no forces; else nothing. */
const pointWhy = (p: StudyPoint) => p.error ?? p.why ?? null;

export function StudyPage() {
  const { name = "" } = useParams();
  useTitle(`Study ${name}`);
  const to = useAppPath();
  const { transport } = useEngine();
  const jobs = useJobs();
  // The engine lists the newest job first: this study's latest.
  const job = jobs.data?.items.find((j) => j.kind === "study" && j.name === name);
  const starting = !!job && isActive(job.state);
  const q = useStudy(name, starting);
  const study = q.data;
  const templates = useTemplates();
  const template = templates.data?.items.find((t) => t.name === study?.template);
  const [goingOn, setGoingOn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const missing = q.isError && asEngineError(q.error).code === "not-found";

  const download = async () => {
    if (!transport) return;
    setSaving(true);
    setSaveError(null);
    try {
      saveFile(await api.studyTable(transport, name), `${name}.csv`);
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  };

  const solved = study?.points.some((p) => p.forces) ?? false;
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" asChild>
        <Link to={to("/studies")}><ArrowLeft />Studies</Link>
      </Button>
      {job && (
        <Button variant="ghost" asChild>
          <Link to={to(`/jobs?job=${encodeURIComponent(job.id)}`)}><ListChecks />Job details</Link>
        </Button>
      )}
      {study && solved && transport?.blob && (
        <Button variant="secondary" onClick={() => void download()} disabled={saving}>
          <Download />{saving ? "Saving…" : "Table (CSV)"}
        </Button>
      )}
      {study && canGoOn(study) && !starting && (
        <Button onClick={() => setGoingOn(true)}><FastForward />Go on…</Button>
      )}
      {study && <GoOnDialog open={goingOn} onOpenChange={setGoingOn} study={study} />}
    </div>
  );
  const description = study
    ? keepUnits(`${template?.label ?? study.template} · ${study.label.toLowerCase()}, ${spanText(study.values, study.unit)}`)
    : "Study";

  if (!study) {
    return (
      <>
        <PageHeader title={name} description={description} actions={actions} />
        {missing ? (
          <Card>
            {starting ? (
              <EmptyState icon={SlidersHorizontal} title="Starting">
                Its job is {job?.state === "queued" ? "waiting for its turn" : "starting"}: the engine writes the
                study&apos;s plan when its job starts, and its cases show here as each one is made and solved.
              </EmptyState>
            ) : (
              <EmptyState icon={SlidersHorizontal} title={`No study named ${name}`}
                action={<Button variant="secondary" size="sm" asChild><Link to={to("/studies")}>See the studies</Link></Button>}>
                The engine has no study of this name{job ? `: its job ${job.state === "failed" ? "failed" : "was cancelled"} before it began` : ""}.
                An engine older than API 1.36 has no studies at all.
              </EmptyState>
            )}
          </Card>
        ) : q.isError ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} retrying={q.isFetching} />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Asking the engine for the study…</p>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader title={name} description={description} actions={actions} />
      {q.isError && <ErrorPanel className="mb-6" error={q.error} onRetry={() => q.refetch()} retrying={q.isFetching} />}
      {saveError != null && <ErrorPanel className="mb-6" error={saveError} />}
      <div className="space-y-6">
        <Status study={study} template={template} />
        <Curves study={study} range={settingsOf(template).find((s) => s.name === study.setting)} />
        <Cases study={study} />
      </div>
    </>
  );
}

/** Where the study is, and its plan. */
function Status({ study, template }: { study: StudyDetail; template: Template | undefined }) {
  const others = settingsText(settingsOf(template), study.settings);
  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="min-w-0">
          <CardTitle>Where it is</CardTitle>
          <CardDescription>{solvedText(study.points)} · updated <When iso={study.time} /></CardDescription>
        </div>
        <StudyStateBadge state={study.state} />
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm"><Symbols text={stateText(study)} /></p>
        {isStudyActive(study.state) && <Progress value={study.fraction} label="How far the study is" />}
        {study.error && study.state !== "running" && (
          <p className="text-[0.8125rem] text-muted-foreground"><Symbols text={study.error} /></p>
        )}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Template">{template?.label ?? study.template}, {study.size} mesh</Field>
          <Field label="Varies">{study.label}: {valuesText(study.values, study.unit)}</Field>
          <Field label="Its other settings">{others ?? "the template's own"}</Field>
          <Field label="Each case">solved to iteration {formatInt(study.to)} on {study.np} {study.np === 1 ? "process" : "processes"}</Field>
          <Field label="Made"><When iso={study.created} /></Field>
          <Field label={study.finished ? "Ended" : "Started"}>{study.finished ? <When iso={study.finished} /> : study.started ? <When iso={study.started} /> : "not yet"}</Field>
        </dl>
      </CardContent>
    </Card>
  );
}

/** Each force group's curves against the setting, the group picked, and its peak's sentence (`range`: the setting's,
 *  from its template, as far as it goes). */
function Curves({ study, range }: { study: StudyDetail; range: TemplateSetting | undefined }) {
  const groups = groupsOf(study);
  const [picked, setPicked] = useState<string | null>(null);
  const group = groups.find((g) => g.name === picked) ?? groups[0];
  const hues = groupHues(groups);
  const vertical = study.points.find((p) => p.forces)?.forces?.vertical ?? "downforce";
  const cla = group ? curve(study.points, group.name, "ClA") : [];
  const cda = group ? curve(study.points, group.name, "CdA") : [];
  const peak = group ? study.peaks.find((p) => p.group === group.name) : undefined;
  const charts = [
    { measure: "ClA" as const, points: cla, what: `${vertical === "downforce" ? "Downforce" : "Lift"} over the dynamic pressure` },
    { measure: "CdA" as const, points: cda, what: "Drag over the dynamic pressure" },
  ];
  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="min-w-0">
          <CardTitle>How the forces change with {study.label.toLowerCase()}</CardTitle>
          <CardDescription>
            Each case&apos;s mean over its judge&apos;s window, with a bar of ± its noise: how far its mean may still
            move.
          </CardDescription>
        </div>
        {groups.length > 1 && group && (
          <Segmented label="Force group" value={group.name} onChange={setPicked} wrap
            options={groups.map((g) => ({ value: g.name, label: g.total ? `${g.name} (whole model)` : g.name }))} />
        )}
      </CardHeader>
      <CardContent>
        {!group || (!cla.length && !cda.length) ? (
          <p className="text-sm text-muted-foreground">
            No case is solved yet: the curves show here as each one is, the first after its solve ends.
          </p>
        ) : (
          <>
            <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
              {charts.map((c) => (
                <figure key={c.measure} className="min-w-0">
                  <figcaption className="mb-1 text-sm font-medium">
                    <Sym text={c.measure} />: {c.what}
                  </figcaption>
                  <StudyChart points={c.points} values={study.values} measure={c.measure} setting={study.label}
                    unit={study.unit} hue={hueOf(hues, group.name)} group={group.name}
                    peak={c.measure === "ClA" ? peak?.value ?? null : null} />
                </figure>
              ))}
            </div>
            {peak && (
              <p className="mt-2 max-w-3xl text-sm"><Symbols text={peakText(peak, study, group.total, range)} /></p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Each case, in the order of the setting: its run, state and the whole model's numbers. */
function Cases({ study }: { study: StudyDetail }) {
  const to = useAppPath();
  const phone = usePhone();
  const rows = [...study.points].sort((a, b) => a.value - b.value);
  const totalOf = (p: StudyPoint) => p.forces?.groups.find((g) => g.total) ?? p.forces?.groups[0];
  // Each column's means in the same decimals, so their points line up.
  const dCla = columnDecimals(rows.flatMap((p) => totalOf(p)?.ClA?.mean ?? []));
  const dCda = columnDecimals(rows.flatMap((p) => totalOf(p)?.CdA?.mean ?? []));
  const cells = (p: StudyPoint) => {
    const total = totalOf(p);
    const made = isMade(p);
    return {
      name: made
        ? <Link to={to(`/solve/${encodeURIComponent(p.case)}`)} className={ROW_NAME_LINK}>{p.case}</Link>
        : <span className={ROW_NAME}>{p.case}</span>,
      line: keepUnits([settingAt(study, p.value), pointWhy(p)].filter(Boolean).join(" · ")),
      cla: areaWithNoise(total?.ClA),
      cda: areaWithNoise(total?.CdA),
      claCell: cellWithNoise(total?.ClA, dCla),
      cdaCell: cellWithNoise(total?.CdA, dCda),
      front: p.forces?.front ? percentText(p.forces.front.mean / 100) : "–",
      frontCell: p.forces?.front ? p.forces.front.mean.toFixed(1) : "–",
      made,
    };
  };
  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>Its cases</CardTitle>
          <CardDescription>
            In the order of the setting, with the whole model&apos;s numbers; each is an ordinary run, with its own
            results.
          </CardDescription>
        </div>
      </CardHeader>
      {phone ? (
        <ul className="divide-y divide-border border-t border-border" aria-label="Its cases">
          {rows.map((p) => {
            const c = cells(p);
            return (
              <RowCard key={p.case} name={c.name} line={c.line} badge={<StudyStateBadge state={p.state} point />}
                opens={c.made}
                facts={p.forces ? [<><Sym text="ClA" /> {c.cla}</>, <><Sym text="CdA" /> {c.cda}</>, `front ${c.front}`] : []} />
            );
          })}
        </ul>
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Case</TH>
              <TH>State</TH>
              <TH className={NUMBERS}><Sym text="ClA" /> (m²)</TH>
              <TH className={cn(NUMBERS, "hidden md:table-cell")}><Sym text="CdA" /> (m²)</TH>
              <TH className={cn(NUMBERS, "hidden xl:table-cell")}>Front (%)</TH>
              <TH className="hidden xl:table-cell">Judge</TH>
              <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Results</span></TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((p) => {
              const c = cells(p);
              return (
                <TR key={p.case}>
                  <TD><RowName name={c.name} line={c.line} /></TD>
                  <TD><StudyStateBadge state={p.state} point /></TD>
                  <TD className={cn(NUMBERS, "text-[0.8125rem]")}>{c.claCell}</TD>
                  <TD className={cn(NUMBERS, "hidden text-[0.8125rem] md:table-cell")}>{c.cdaCell}</TD>
                  <TD className={cn(NUMBERS, "hidden text-[0.8125rem] xl:table-cell")}>{c.frontCell}</TD>
                  <TD className="hidden xl:table-cell"><JudgeBadge verdict={p.forces?.verdict} /></TD>
                  <TD className={cn(ACTION, "hidden sm:table-cell")}>
                    {p.forces && (
                      <Link to={to(resultsPagePath(p.case))} className={cn(LINK, "text-[0.8125rem]")}
                        aria-label={`Results of ${p.case}`}>Results</Link>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
