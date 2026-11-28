// SPDX-License-Identifier: GPL-3.0-or-later
// The data hooks: a query watched by a part of the app that doesn't ask yet (the layout's repair runs, for the tour)
// and by a screen that does (Cases) still has its fetch when the screen's first try fails and is tried again, as with
// the engine down for a moment. With a skipToken queryFn for the first, the retry ran with none: "Missing queryFn".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { Transport } from "@/engine/client";
import { EngineContext } from "@/engine/context";
import { EngineError } from "@/engine/errors";
import { makeQueryClient, useAskAgainWhenBack, useCases, useRepairs } from "./hooks";

/** An engine whose first answer to GET /repairs doesn't come (unreachable, which is tried again), and the next does. */
function flaky() {
  const asked: string[] = [];
  const transport: Transport = {
    kind: "engine",
    scope: "test",
    request: async <T,>(_method: string, path: string) => {
      asked.push(path);
      if (path === "/repairs" && asked.filter((p) => p === "/repairs").length === 1) {
        throw new EngineError("unreachable", "The engine isn't answering", 0);
      }
      if (path === "/repairs") return { items: [] } as T;
      throw new EngineError("not-found", `no such API route ${path}`, 404);
    },
  };
  return { transport, asked };
}

/** As the layout does: the repair runs, not asked for while the tour is closed. Its effects run after its child's. */
function Layout({ children }: { children: ReactNode }) {
  useRepairs(false);
  return <>{children}</>;
}

/** As the Cases screen does: the repair runs, asked for. */
function Screen() {
  const q = useRepairs();
  return <p>{q.isError ? `error: ${(q.error as Error).message}` : q.data ? `${q.data.items.length} runs` : "asking"}</p>;
}

describe("the data hooks", () => {
  it("try again with their fetch when another watcher of the query doesn't ask yet", async () => {
    const { transport, asked } = flaky();
    // the app's own query client, which tries again (renderScreen's doesn't)
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <EngineContext.Provider value={{ mode: "engine", base: "/app", transport }}>
          <Layout><Screen /></Layout>
        </EngineContext.Provider>
      </QueryClientProvider>,
    );
    // the retry comes 1 to 2 s after the first try (makeQueryClient's retryDelay)
    expect(await screen.findByText(/^0 runs$|^error:/, {}, { timeout: 8000 })).toHaveTextContent("0 runs");
    expect(screen.queryByText(/Missing queryFn/)).toBeNull();
    expect(asked.filter((p) => p === "/repairs")).toHaveLength(2); // the first try, then the retry
  }, 15_000);

  it("ask again for what failed once the engine answers again, so a screen that didn't load picks up by itself", async () => {
    let down = true;
    const transport: Transport = {
      kind: "engine",
      scope: "test",
      request: async <T,>(_method: string, path: string) => {
        if (down) throw new EngineError("unreachable", "The engine isn't answering", 0);
        if (path === "/") return { version: "1", apiVersion: "1.26", jobKinds: [] } as T; // its info
        if (path === "/cases") return { items: ["wing"] } as T;
        throw new EngineError("not-found", `no such API route ${path}`, 404);
      },
    };
    // Cases asks again only while its list is empty: after a failed first load, never by itself.
    function CasesScreen() {
      useAskAgainWhenBack();
      const q = useCases();
      return <p>{q.data ? q.data.items.join(", ") : q.isError ? "didn't load" : "asking"}</p>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <EngineContext.Provider value={{ mode: "engine", base: "/app", transport }}>
          <CasesScreen />
        </EngineContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("didn't load")).toBeInTheDocument();
    down = false;
    await act(() => client.refetchQueries({ queryKey: ["test", "info"] })); // the engine's info, asked every 20 s
    expect(await screen.findByText("wing")).toBeInTheDocument();
  });
});
