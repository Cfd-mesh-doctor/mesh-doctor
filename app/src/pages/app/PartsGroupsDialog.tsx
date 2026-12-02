// SPDX-License-Identifier: GPL-3.0-or-later
// How a case's walls group into parts, set from its Forces per part (POST /parts/{case}/groups, API 1.33): each part a
// name and its walls' names or patterns on them, a wall going to the first part that fits it and one none takes a
// part of its own, with what each part takes said as it is typed, and the walls none takes. Save keeps it in the
// engine's workspace, never in the case, and the card's numbers are grouped by it at once, with no new run; Back to
// guessed parts clears it. The demo can't keep one: it says so, and gives the command that does the same in a terminal.
import { ArrowDown, ArrowUp, Eraser, Plus, Save, Trash2 } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { CopyCommand } from "@/components/shared/CopyCommand";
import { ErrorPanel } from "@/components/shared/ErrorPanel";
import { Button } from "@/components/ui/button";
import { DialogActions, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/misc";
import { useEngine } from "@/engine/context";
import { usePartsGroups } from "@/engine/hooks";
import type { Parts } from "@/engine/types";
import { focusFirstWrong } from "@/lib/firstWrong";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { JobDialog, StartButton } from "./dialogParts";
import {
  GROUPS_MAX, groupingCommand, groupingOf, groupingProblems, rowsOf, takenBy, takesText, typed, wallsText, type PartRow,
} from "./partsGrouping";
import { FIX } from "./startWhy";

/** The dialog that groups a case's walls into parts: its form is made afresh each time it opens, from its grouping as
 *  its forces per part are grouped now. */
export function PartsGroupsDialog({ doc, open, onOpenChange }: {
  doc: Parts; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  return (
    <JobDialog open={open} onOpenChange={onOpenChange} wide>
      {open && <GroupsForm doc={doc} done={() => onOpenChange(false)} />}
    </JobDialog>
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function GroupsForm({ doc, done }: { doc: Parts; done: () => void }) {
  const id = useId();
  const { mode } = useEngine();
  const demo = mode === "demo";
  const save = usePartsGroups();
  const [rows, setRows] = useState<PartRow[]>(() => {
    const start = rowsOf(doc);
    return start.length ? start.map((r, key) => ({ key, ...r })) : [{ key: 0, name: "", patterns: "" }];
  });
  // A field says what's wrong with it once something is typed in it, or once Save was pressed.
  const [tried, setTried] = useState(false);
  const walls = useMemo(() => doc.patches.filter((p) => p.model).map((p) => p.name), [doc]);
  const check = groupingProblems(rows);
  const body = groupingOf(rows);
  const { takes, left } = takenBy(rows, walls);
  const shown = (r: PartRow, k: "name" | "patterns") => (tried || r[k].trim() !== "" ? check.rows.get(r.key)?.[k] : undefined);
  const labelOf = (r: PartRow) => r.name.trim() || `Part ${rows.indexOf(r) + 1}`;
  // Why Save waits: no part yet, too many, or the first part's problem, or, once its field says it, to fix what's marked.
  const bad = rows.find((r) => check.rows.has(r.key));
  const problem = bad && check.rows.get(bad.key);
  const why = check.none ? "Give it a part first: a name, and its walls' names or patterns."
    : check.many ? `At most ${GROUPS_MAX} parts: remove ${rows.filter(typed).length - GROUPS_MAX}.`
      : bad && problem ? (shown(bad, "name") || shown(bad, "patterns") ? FIX
        : `${labelOf(bad)}: ${lowerFirst(problem.name ?? problem.patterns ?? "")}`)
        : undefined;
  const nameId = (key: number) => `${id}-${key}-name`;
  const focus = (target: string) => document.getElementById(target)?.focus();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    flushSync(() => setTried(true));            // every field says what's wrong with it, before the focus moves
    if (demo || save.isPending) return;
    if (!body) {
      // to the field to fix, which says what's wrong; with no part typed, to the first one's name
      if (!focusFirstWrong(form)) focus(rows[0] ? nameId(rows[0].key) : `${id}-add`);
      return;
    }
    save.mutate({ name: doc.case, groups: body }, { onSuccess: done });
  }

  const set = (key: number, k: "name" | "patterns", v: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [k]: v } : r)));
  const add = () => {
    if (rows.length >= GROUPS_MAX) return;
    const key = rows.reduce((m, r) => Math.max(m, r.key), -1) + 1;
    flushSync(() => setRows((rs) => [...rs, { key, name: "", patterns: "" }]));
    focus(nameId(key));
  };
  const remove = (i: number) => {
    const after = rows.filter((_, j) => j !== i);
    flushSync(() => setRows(after));
    const to = after[i] ?? after[i - 1];
    focus(to ? nameId(to.key) : `${id}-add`);
  };
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    const r = rows[i];
    if (!r || j < 0 || j >= rows.length) return;
    const rs = [...rows];
    [rs[i], rs[j]] = [rs[j]!, r];
    flushSync(() => setRows(rs));
    focus(`${id}-${r.key}-${by < 0 ? "up" : "down"}`); // its row moved: the focus stays on the button pressed
  };

  return (
    <form onSubmit={submit} noValidate aria-label={`Parts of ${doc.case}`}>
      <DialogTitle>Parts of {doc.case}</DialogTitle>
      <DialogDescription>
        Its walls grouped into parts by their names, for its forces per part. A wall goes to the first part with a
        wall&apos;s name or pattern that fits it, in any case: * for any characters, ? for one. Kept in the
        engine&apos;s workspace, not in the case; its numbers are grouped again at once, with no new run.
      </DialogDescription>
      <div className="mt-4 space-y-3">
        <ol className="space-y-3" aria-label={`Its parts, in order: a wall goes to the first that fits it`}>
          {rows.map((r, i) => {
            const label = labelOf(r);
            const nameBad = shown(r, "name");
            const patternsBad = shown(r, "patterns");
            const move1 = (by: -1 | 1, off: boolean, Icon: typeof ArrowUp, word: string) => (
              <Button type="button" variant="ghost" size="icon-sm" id={`${id}-${r.key}-${word}`}
                aria-label={`Move ${label} ${word}`} aria-disabled={off || undefined} onClick={() => move(i, by)}>
                <Icon aria-hidden />
              </Button>
            );
            return (
              <li key={r.key} className="rounded-lg border border-border p-3">
                <div className="mb-1 flex items-center gap-1">
                  <span className="mr-auto text-xs font-medium text-muted-foreground">Part {i + 1}</span>
                  {move1(-1, i === 0, ArrowUp, "up")}
                  {move1(1, i === rows.length - 1, ArrowDown, "down")}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${label}`} onClick={() => remove(i)}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor={nameId(r.key)} className="block text-sm font-medium">
                      Name<span className="sr-only"> of part {i + 1}</span>
                    </label>
                    <Input id={nameId(r.key)} value={r.name} autoComplete="off" placeholder="Front wing"
                      onChange={(e) => set(r.key, "name", e.target.value)}
                      aria-invalid={nameBad ? true : undefined}
                      aria-describedby={nameBad ? `${id}-${r.key}-name-bad` : undefined}
                      className={cn("w-full", nameBad && "border-danger")} />
                    {nameBad && <p id={`${id}-${r.key}-name-bad`} className="text-xs text-danger">{nameBad}</p>}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor={`${id}-${r.key}-patterns`} className="block text-sm font-medium">
                      Walls or patterns<span className="sr-only"> of part {i + 1}</span>
                    </label>
                    <Input id={`${id}-${r.key}-patterns`} value={r.patterns} autoComplete="off" spellCheck={false}
                      autoCapitalize="none" placeholder="fw_main, fw_flap*"
                      onChange={(e) => set(r.key, "patterns", e.target.value)}
                      aria-invalid={patternsBad ? true : undefined} aria-describedby={`${id}-${r.key}-takes`}
                      className={cn("w-full font-mono text-[0.8125rem]", patternsBad && "border-danger")} />
                    <p id={`${id}-${r.key}-takes`}
                      className={cn("text-xs wrap-anywhere", patternsBad ? "text-danger" : "text-muted-foreground")}>
                      {patternsBad ?? takesText(typed(r) ? takes.get(r.key) : undefined)}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="secondary" size="sm" id={`${id}-add`}
          aria-disabled={rows.length >= GROUPS_MAX || undefined} onClick={add}>
          <Plus aria-hidden />Add a part
        </Button>
        <p className="text-[0.8125rem] text-muted-foreground wrap-anywhere">
          {left.length
            ? `Each wall no part takes is a part of its own: ${wallsText(left, 12)}.`
            : walls.length ? `Every wall is in a part: ${formatCount(walls.length, "wall")}.` : "Its model has no wall."}
        </p>
        {demo && (
          <div className="space-y-2 rounded-lg border border-border bg-surface-2/50 p-3">
            <p className="text-[0.8125rem]">
              The demo can&apos;t keep a grouping. With your own engine paired, Save keeps it in its workspace; in a
              WSL or Linux terminal, this command does the same:
            </p>
            <CopyCommand command={groupingCommand(doc.case, body)} />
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
            {doc.grouping === "set" && (
              <Button type="button" variant="ghost" className="sm:mr-auto" disabled={save.isPending}
                onClick={() => save.mutate({ name: doc.case, clear: true }, { onSuccess: done })}>
                <Eraser aria-hidden />Back to guessed parts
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
