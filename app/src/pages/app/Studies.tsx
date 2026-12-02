// SPDX-License-Identifier: GPL-3.0-or-later
// Every study in the engine's workspace (API 1.36), newest first: a template's cases over the values of one of its
// settings, solved one after another, as a race car's ride height or wing angle is swept to find where its downforce
// peaks. Each row says what it varies, its state and how many of its cases are solved, and opens the study's page
// (Study.tsx), live while it runs. Start a study starts one (StartStudy.tsx). Its rows as every list's (listRow.tsx); on
// a phone each study is a card in that order. An engine older than API 1.36 has no studies: the screen says so.
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { TextWithCode } from "@/components/shared/InlineCode";
import { When } from "@/components/shared/When";
import { StudyStateBadge } from "@/components/shared/badges";
import { ACTION, NUMBERS, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath, useEngine } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { ACTIVE_POLL_MS, IDLE_POLL_MS, useJobs, useStudies, useTemplates } from "@/engine/hooks";
import { isActive, type StudyBrief } from "@/engine/types";
import { formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { settingsOf } from "./caseStart";
import { StartStudyDialog } from "./StartStudy";
import { spanText } from "./studyView";

/** For an engine from before API 1.36, which has no studies. */
export const OLD_ENGINE_STUDIES = "Your engine is older than this page and can't run studies yet. Update Mesh Doctor "
  + "(`git pull` in its folder) and restart the engine.";

function NoStudiesYet({ canStart, onStart, demo }: { canStart: boolean; onStart: () => void; demo: boolean }) {
  return (
    <EmptyState
      icon={SlidersHorizontal}
      title="No studies yet"
      action={canStart && (
        <Button size="sm" onClick={onStart}><SlidersHorizontal aria-hidden /> Start a study…</Button>
      )}
    >
      A study solves a template&apos;s cases over the values of one of its settings, one after another: the wheel and
      wing&apos;s ground clearance from 30 to 80&nbsp;mm, say. Each case is an ordinary run, and the study&apos;s page
      draws how <span className="sym">ClA</span> and <span className="sym">CdA</span> change with the setting, with the
      noise of each and where <span className="sym">ClA</span> is highest.
      {demo && " The demo's runs are of the Ahmed body, which has no settings to vary, so it has no studies."}
    </EmptyState>
  );
}

export function Studies() {
  useTitle("Studies");
  const to = useAppPath();
  const { mode } = useEngine();
  const jobs = useJobs();
  const busy = jobs.data?.items.some((j) => j.kind === "study" && isActive(j.state)) ?? false;
  const list = useStudies(busy ? ACTIVE_POLL_MS : IDLE_POLL_MS);
  const templates = useTemplates();
  const labels = new Map((templates.data?.items ?? []).map((t) => [t.name, t.label]));
  const canStart = (templates.data?.items ?? []).some((t) => settingsOf(t).length > 0);
  const [starting, setStarting] = useState(false);
  const old = list.isError && asEngineError(list.error).code === "not-found";
  const rows = list.data?.items ?? [];
  const phone = usePhone();

  /** A study's name, its link; what it varies; its state; and how many of its cases are solved. */
  const parts = (s: StudyBrief) => {
    const path = `/studies/${encodeURIComponent(s.name)}`;
    const solved = s.points.filter((p) => p.state === "done").length;
    return {
      path,
      name: <Link to={to(path)} className={ROW_NAME_LINK}>{s.name}</Link>,
      line: `${labels.get(s.template) ?? s.template} · ${s.label.toLowerCase()}, ${spanText(s.values, s.unit)}`,
      badge: <StudyStateBadge state={s.state} />,
      solved: `${solved} of ${s.points.length}`,
    };
  };

  return (
    <>
      <PageHeader
        title="Studies"
        description="Each study solves a template's cases over the values of one setting, one after another: how the downforce and the drag change with it, and where the downforce peaks."
        more={
          <>
            A study&apos;s cases are named after it, <code className="font-mono text-[0.8125rem]">name-1</code>,{" "}
            <code className="font-mono text-[0.8125rem]">name-2</code> and so on, each an ordinary run on the Solve screen.
            It holds the engine&apos;s one big job&apos;s place from its first case to its last. Stopped, cancelled or
            failed part way, it goes on from its page: the cases solved are kept.
          </>
        }
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            {list.data && (
              <span className="text-[0.8125rem] text-muted-foreground">
                Updated {formatRelative(new Date(list.dataUpdatedAt).toISOString())}
              </span>
            )}
            {canStart && !old && (rows.length > 0 || list.isError) && (
              <Button onClick={() => setStarting(true)}><SlidersHorizontal aria-hidden /> Start a study…</Button>
            )}
          </div>
        )}
      />
      <StartStudyDialog open={starting} onOpenChange={setStarting} />
      {list.isError && !old && (
        <ErrorPanel className="mb-6" error={list.error} onRetry={() => list.refetch()} retrying={list.isFetching} />
      )}
      <Card>
        {old ? (
          <EmptyState icon={SlidersHorizontal} title="No studies on this engine">
            <TextWithCode text={OLD_ENGINE_STUDIES} />
          </EmptyState>
        ) : list.isPending ? (
          <TableSkeleton rows={3} cols={4} />
        ) : !rows.length ? (
          list.isError ? <EmptyState icon={SlidersHorizontal} title="The studies didn't load" />
            : <NoStudiesYet canStart={canStart} onStart={() => setStarting(true)} demo={mode === "demo"} />
        ) : phone ? (
          <ul className="divide-y divide-border" aria-label="Studies">
            {rows.map((s) => {
              const p = parts(s);
              return (
                <RowCard key={s.name} name={p.name} line={p.line} badge={p.badge}
                  facts={[`${p.solved} solved`, <>made <When iso={s.created} /></>]} />
              );
            })}
          </ul>
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Study</TH>
                <TH>State</TH>
                <TH className={cn(NUMBERS, "hidden sm:table-cell")}>Cases solved</TH>
                <TH className="hidden md:table-cell">Made</TH>
                <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((s) => {
                const p = parts(s);
                const running = s.state === "running";
                return (
                  <TR key={s.name}>
                    <TD><RowName name={p.name} line={p.line} /></TD>
                    <TD>{p.badge}</TD>
                    <TD className={cn(NUMBERS, "hidden text-[0.8125rem] sm:table-cell")}>{p.solved}</TD>
                    <TD className={cn(TIME, "hidden md:table-cell")}><When iso={s.created} /></TD>
                    <TD className={cn(ACTION, "hidden sm:table-cell")}>
                      <Button variant="link" size="sm" asChild>
                        <Link to={to(p.path)} aria-label={`${running ? "Follow" : "Open"} the study ${s.name}`}>
                          {running ? "Follow" : "Open"}
                        </Link>
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
