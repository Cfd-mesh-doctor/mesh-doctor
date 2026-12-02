// SPDX-License-Identifier: GPL-3.0-or-later
// Is the box big enough? A case's domain against its model (GET /domain/{case}, API 1.34), a part of its own page
// (CasePage.tsx, #domain), where it is checked before a run, and of its results page (CaseResults.tsx), whose forces
// it bears on: the blockage against its usual limit, the room ahead, behind, beside and above in model lengths against
// theirs, the ground under the model and each wheel against the road, with the engine's plain warnings and notes and
// what it read; on a phone a card per measure. The engine only reads the case, so it needs no job.
import { Box } from "lucide-react";
import { ToneBadge } from "@/components/shared/badges";
import { NUMBERS, ROW_NAME, RowCard } from "@/components/shared/listRow";
import { More } from "@/components/shared/More";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useDomain } from "@/engine/hooks";
import { formatNumber, keepUnits } from "@/lib/format";
import { usePhone } from "@/lib/usePhone";
import { LINE, Part, Unloaded, Warnings } from "./casePart";
import { domainBadge, domainLine, domainRows, sourceLine } from "./domainView";

/** A case's domain check: each measure against its usual limit with its state, the engine's warnings and notes, and
 *  what it read; a case it can't check (2D, or no domain or model to read) says why. `id`: a place a link leads to (its
 *  case's page's #domain). */
export function DomainCheck({ name, id }: { name: string; id?: string }) {
  const q = useDomain(name);
  const phone = usePhone();
  const doc = q.data;
  const rows = doc ? domainRows(doc) : [];
  const read = doc ? sourceLine(doc) : null;
  const lim = doc?.limits;
  const label = `Domain size of ${name}`;
  return (
    <Part
      id={id}
      icon={Box}
      title="Domain size"
      badge={doc ? <ToneBadge shown={domainBadge(doc)} /> : undefined}
      line={doc ? domainLine(doc) ?? undefined : undefined}
    >
      {q.isPending ? <p className={LINE}>…</p>
        : q.isError ? <Unloaded error={q.error} what="domain size checks" since="1.34" />
          : doc && (
            <>
              {rows.length > 0 && (phone ? (
                <ul aria-label={label} className="-mx-5 divide-y divide-border border-y border-border">
                  {rows.map((r) => (
                    <RowCard key={r.key} opens={false} name={<span className={ROW_NAME}>{r.what}</span>}
                      badge={<ToneBadge shown={r.state} />} facts={[r.value, `usual: ${r.usual}`]} />
                  ))}
                </ul>
              ) : (
                <div className="-mx-5">
                  <Table aria-label={label}>
                    <THead className="border-t">
                      <TR className="hover:bg-transparent">
                        <TH>Measure</TH>
                        <TH>State</TH>
                        <TH>Usual</TH>
                        <TH className={NUMBERS}>This case</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {rows.map((r) => (
                        <TR key={r.key}>
                          <TD className={ROW_NAME}>{r.what}</TD>
                          <TD><ToneBadge shown={r.state} /></TD>
                          <TD>{r.usual}</TD>
                          <TD className={NUMBERS}>{r.value}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              ))}
              <Warnings items={doc.warnings} />
              {doc.notes.map((n) => <p key={n} className={LINE}>{keepUnits(n)}</p>)}
              {read && <p className={LINE}>{read}</p>}
              {rows.length > 0 && lim && (
                <More label="How to read it">
                  L is the model&apos;s length along the flow, and the room around it is in model lengths: from its front
                  to the inlet (ahead), from its back to the outlet (behind), to the nearer side (beside: a half
                  model&apos;s symmetry plane is left out) and to the top (above). The usual least is{" "}
                  {formatNumber(lim.ahead)}&nbsp;L ahead, {formatNumber(lim.behind)}&nbsp;L behind,{" "}
                  {formatNumber(lim.beside)}&nbsp;L beside and {formatNumber(lim.above)}&nbsp;L above, so that the air
                  meets the model as it would in the open and its wake leaves the domain whole. Blockage: its frontal
                  area as a share of the domain&apos;s cross-section; over {formatNumber(lim.blockage)}&nbsp;% the sides
                  and top squeeze the air past it, so its forces read high. A model less than half its length above the
                  floor feels the ground: the floor should move with the air, as a road does under a car, and each
                  wheel&apos;s tread with it, unless the run is to match a wind tunnel&apos;s fixed floor. The model is
                  read from the surfaces its snappyHexMeshDict makes walls of (else the walls checkMesh lists), the box
                  from the mesh (else its blockMeshDict); the case is only read.
                </More>
              )}
            </>
          )}
    </Part>
  );
}
