// SPDX-License-Identifier: GPL-3.0-or-later
// The sets of pictures of the flow in the engine's workspace (GET /pictures, API 1.17), newest first: each one's case,
// what it pictures (a written time, or a transient run's mean flow), its kinds and how many pictures it has, and the
// job making one now. Make pictures… starts a picture job (MakePictures.tsx); a set opens on its own page
// (PictureSet.tsx), and a run's page lists its own sets (RunPicturesCard). While a picture job waits or runs, the
// sets are asked for every 3 s. Its rows as every list's (listRow.tsx): a set's case and what it is, its state, how many
// pictures it has, when it was made and Open last; on a phone each set is a card in that order.
import { CircleCheck, Image, ImagePlus, Play } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { When } from "@/components/shared/When";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { JobStateBadge } from "@/components/shared/badges";
import { ACTION, NUMBERS, ROW_NAME_LINK, RowCard, RowName, TIME } from "@/components/shared/listRow";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardMore } from "@/components/shared/More";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useAppPath } from "@/engine/context";
import { asEngineError } from "@/engine/errors";
import { useJobs, usePictureSets } from "@/engine/hooks";
import type { PictureSetBrief } from "@/engine/types";
import { formatCount, formatRelative } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { MakePicturesDialog } from "./MakePictures";
import { kindsText, makingPictures, setHeading, setPath, setShown, setTitle } from "./pictureSets";

const LINK = "font-medium text-primary underline-offset-4 hover:underline";

/** What a set's state is: the state of the job making it, or Made; a set made again by a job that failed or was
 * cancelled says so beside it (the pictures made before are still there). */
function SetState({ s }: { s: PictureSetBrief }) {
  const shown = setShown(s);
  if (shown === "making") return <JobStateBadge state={s.job?.state ?? "running"} />;
  if (shown !== "made") return <JobStateBadge state={shown} />;
  return (
    <Badge tone="success">
      <CircleCheck aria-hidden />
      Made
    </Badge>
  );
}

/** A set's second line: its kinds, and how its last job to make it again ended when that didn't work. */
function about(s: PictureSetBrief): string {
  const again = s.made && (s.job?.state === "failed" || s.job?.state === "cancelled")
    ? ` · made again: its job ${s.job.state === "failed" ? "failed" : "was cancelled"}` : "";
  return `${kindsText(s.kinds)}${again}`;
}

/** An engine without the picture routes (before API 1.17) answers not-found. */
const tooOld = (q: { isError: boolean; error: unknown }) => q.isError && asEngineError(q.error).code === "not-found";

function NoPicturesYet({ onStart }: { onStart: () => void }) {
  const to = useAppPath();
  return (
    <EmptyState
      icon={Image}
      title="No pictures yet"
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={onStart}><ImagePlus aria-hidden /> Make pictures…</Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to={to("/solve")}><Play aria-hidden /> Go to Solve</Link>
          </Button>
        </div>
      )}
    >
      Make a set of a solved run, or of a case of yours with a result: ParaView draws its flow on the engine&apos;s
      computer, and the set shows here once its job has made it. A run&apos;s page on the Solve screen makes them too.
    </EmptyState>
  );
}

export function Pictures() {
  useTitle("Pictures");
  const to = useAppPath();
  const jobs = useJobs();
  const sets = usePictureSets(makingPictures(jobs.data?.items));
  const [starting, setStarting] = useState(false);
  const old = tooOld(sets);
  const items = sets.data?.items ?? [];
  const phone = usePhone();
  /** A set's case, its link; what the set is; and its state: a table's row or a phone's card. */
  const parts = (s: (typeof items)[number]) => {
    const path = to(setPath(s.case, s.set));
    return {
      path,
      name: <Link to={path} className={ROW_NAME_LINK}>{s.case}</Link>,
      line: `${setHeading(s)} · ${about(s)}`,
      badge: <SetState s={s} />,
    };
  };

  return (
    <>
      <PageHeader
        title="Pictures"
        description="Pictures of a solved case's flow, drawn by ParaView on the engine's computer."
        more={
          <>
            Plane cuts, the vortices and the spots of unphysical pressure, at a written time, or of a transient
            run&apos;s mean flow. They go in the engine&apos;s workspace; the case is only read. A run&apos;s page on
            the <Link to={to("/solve")} className={LINK}>Solve screen</Link> lists its own.
          </>
        }
        actions={
          <>
            {sets.data && (
              <span className="text-[0.8125rem] text-muted-foreground">
                Updated {formatRelative(new Date(sets.dataUpdatedAt).toISOString())}
              </span>
            )}
            <Button size="sm" onClick={() => setStarting(true)} disabled={old}>
              <ImagePlus aria-hidden /> Make pictures…
            </Button>
          </>
        }
      />
      {sets.isError && !old && (
        <ErrorPanel className="mb-6" error={sets.error} onRetry={() => sets.refetch()} retrying={sets.isFetching} />
      )}
      <Card data-tour="pictures">
        {sets.isPending ? (
          <TableSkeleton rows={4} cols={4} />
        ) : old ? (
          <EmptyState icon={Image} title="Your engine can't make pictures yet">
            It is older than the Pictures screen (it speaks API 1.16 or older). Update Mesh Doctor on your computer,
            then make them here.
          </EmptyState>
        ) : !items.length ? (
          // A list that didn't load isn't empty: the message above says why, and no first step is offered.
          sets.isError ? <EmptyState icon={Image} title="The pictures didn't load" /> : <NoPicturesYet onStart={() => setStarting(true)} />
        ) : phone ? (
          // On a phone, a set is a card in the table's order (RowCard) that opens as a whole: its case and what it is,
          // its state beside them, then how many pictures it has and when it was made. Its case alone was its link,
          // 17 px tall.
          <ul className="divide-y divide-border" aria-label="Picture sets">
            {items.map((s) => {
              const p = parts(s);
              return (
                <RowCard key={`${s.case}/${s.set}`} name={p.name} line={p.line} badge={p.badge}
                  facts={[s.count != null && formatCount(s.count, "picture"),
                    s.made ? <>made <When iso={s.made} /></> : "being made"]} />
              );
            })}
          </ul>
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                {/* In every list's order (listRow.tsx); as on the Repairs screen: Pictures shows from md, Made and the
                    link from sm. */}
                <TH>Set</TH>
                <TH>State</TH>
                <TH className={cn(NUMBERS, "hidden md:table-cell")}>Pictures</TH>
                <TH className="hidden sm:table-cell">Made</TH>
                <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {items.map((s) => {
                const p = parts(s);
                const heading = `${s.case}, ${setTitle(s)}`;
                return (
                  <TR key={`${s.case}/${s.set}`}>
                    <TD><RowName name={p.name} line={p.line} /></TD>
                    <TD>{p.badge}</TD>
                    <TD className={cn(NUMBERS, "hidden text-[0.8125rem] md:table-cell")}>{s.count == null ? "–" : s.count}</TD>
                    <TD className={cn(TIME, "hidden sm:table-cell")}>{s.made ? <When iso={s.made} /> : "Being made"}</TD>
                    <TD className={cn(ACTION, "hidden sm:table-cell")}>
                      <Button variant="link" size="sm" asChild>
                        <Link to={p.path} aria-label={`Open the pictures of ${heading}`}>Open</Link>
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <MakePicturesDialog open={starting} onOpenChange={setStarting} />
    </>
  );
}

/**
 * A run's sets of pictures, on its page, in the Pictures screen's rows (listRow.tsx): each one's time, the link to its
 * page, with its kinds under it; its state; how many pictures it has; when it was made; and Open last. On a phone each
 * is a card in that order. Make pictures… makes another of it. An engine without the picture routes says so.
 */
export function RunPicturesCard({ name }: { name: string }) {
  const to = useAppPath();
  const jobs = useJobs();
  const sets = usePictureSets(makingPictures(jobs.data?.items, name), name);
  const [open, setOpen] = useState(false);
  const old = tooOld(sets);
  const items = sets.data?.items ?? [];
  const phone = usePhone();
  /** A set's time, the link to its page; what it is; and its state: a table's row or a phone's card. Its case is the
   *  run's, which the page is of. */
  const parts = (s: PictureSetBrief) => {
    const path = to(setPath(s.case, s.set));
    return { path, name: <Link to={path} className={ROW_NAME_LINK}>{setHeading(s)}</Link>, line: about(s), badge: <SetState s={s} /> };
  };
  return (
    <Card className="mt-4">
      <CardHeader className="flex-wrap">
        <div>
          <CardTitle>Pictures of its flow</CardTitle>
          <CardDescription>Plane cuts, the vortices and the spots of unphysical pressure, at a written time.</CardDescription>
          <CardMore label="How it works">
            ParaView draws them on the engine&apos;s computer. Every set of every case is on the{" "}
            <Link to={to("/pictures")} className={LINK}>Pictures screen</Link>.
          </CardMore>
        </div>
        {!old && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <ImagePlus aria-hidden /> Make pictures…
          </Button>
        )}
      </CardHeader>
      {old || sets.isError || sets.isPending || items.length === 0 ? (
        <CardContent>
          {old ? (
            <p className="text-sm text-muted-foreground">
              Your engine is older than the pictures (it speaks API 1.16 or older): update Mesh Doctor to make them here.
            </p>
          ) : sets.isError ? (
            <ErrorPanel compact error={sets.error} onRetry={() => void sets.refetch()} retrying={sets.isFetching} />
          ) : sets.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">Asking the engine for its pictures…</p>
          ) : (
            <p className="text-sm text-muted-foreground">None yet: Make pictures… draws its flow at its latest written time.</p>
          )}
        </CardContent>
      ) : phone ? (
        // On a phone, a set is a card in the table's order (RowCard) that opens as a whole, as on the Pictures screen:
        // its time and kinds, its state beside them, then how many pictures it has and when it was made.
        <ul className="divide-y divide-border border-t border-border" aria-label="Picture sets">
          {items.map((s) => {
            const p = parts(s);
            return (
              <RowCard key={s.set} name={p.name} line={p.line} badge={p.badge}
                facts={[s.count != null && formatCount(s.count, "picture"),
                  s.made ? <>made <When iso={s.made} /></> : "being made"]} />
            );
          })}
        </ul>
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              {/* As on the Pictures screen: Pictures from md, Made and the link from sm. */}
              <TH>Set</TH>
              <TH>State</TH>
              <TH className={cn(NUMBERS, "hidden md:table-cell")}>Pictures</TH>
              <TH className="hidden sm:table-cell">Made</TH>
              <TH className={cn(ACTION, "hidden sm:table-cell")}><span className="sr-only">Open</span></TH>
            </TR>
          </THead>
          <TBody>
            {items.map((s) => {
              const p = parts(s);
              return (
                <TR key={s.set}>
                  <TD><RowName name={p.name} line={p.line} /></TD>
                  <TD>{p.badge}</TD>
                  <TD className={cn(NUMBERS, "hidden text-[0.8125rem] md:table-cell")}>{s.count == null ? "–" : s.count}</TD>
                  <TD className={cn(TIME, "hidden sm:table-cell")}>{s.made ? <When iso={s.made} /> : "Being made"}</TD>
                  <TD className={cn(ACTION, "hidden sm:table-cell")}>
                    <Button variant="link" size="sm" asChild>
                      <Link to={p.path} aria-label={`Open the pictures of ${s.case}, ${setTitle(s)}`}>Open</Link>
                    </Button>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <MakePicturesDialog open={open} onOpenChange={setOpen} name={name} />
    </Card>
  );
}
