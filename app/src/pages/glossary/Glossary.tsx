// SPDX-License-Identifier: GPL-3.0-or-later
// The glossary: the words a newcomer meets first, in plain words. The text is docs/glossary.md's (terms.ts, kept equal
// to the doc by a test); each word is a section with GitHub's anchor for its heading, which the app's screens link to
// where they first use the word (Term.tsx).
import { PublicFooter, PublicHeader } from "@/components/layout/PublicChrome";
import { PageHeader } from "@/components/shared/page";
import { useTitle } from "@/lib/useTitle";
import { aboutPage } from "@/pages/docs/entries";
import { DocSectionsView } from "@/pages/docs/DocSections";
import { DocText } from "@/pages/docs/DocText";
import { GLOSSARY, INTRO } from "./terms";

export function Glossary() {
  useTitle("Glossary", aboutPage("/glossary"));
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        <PageHeader title="Glossary" description={<DocText text={INTRO} />} />
        <DocSectionsView sections={GLOSSARY} source="glossary.md" />
      </main>
      <PublicFooter />
    </div>
  );
}
