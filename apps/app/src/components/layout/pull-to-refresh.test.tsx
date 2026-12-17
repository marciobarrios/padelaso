import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import useSWR, { SWRConfig, unstable_serialize } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IntlProvider } from "@/test/intl";
import { PullToRefresh } from "./pull-to-refresh";

const fetchers = { matches: vi.fn(), players: vi.fn(), offscreen: vi.fn() };

function Query({ name }: { name: keyof typeof fetchers }) {
  // The hydrator's settings: no revalidation on its own, a long deduping interval.
  const { data } = useSWR([name], () => fetchers[name](), { dedupingInterval: 60_000, revalidateIfStale: false });
  return <p>{`${name}: ${data ?? "…"}`}</p>;
}

function Screen({ offscreen = false }: { offscreen?: boolean }) {
  return (
    <PullToRefresh>
      {offscreen ? <Query name="offscreen" /> : <><Query name="matches" /><Query name="players" /></>}
    </PullToRefresh>
  );
}

function renderScreen() {
  const cache = new Map();
  const view = render(<Screen />, {
    wrapper: ({ children }) => (
      <IntlProvider>
        <SWRConfig value={{ provider: () => cache, shouldRetryOnError: false }}>{children}</SWRConfig>
      </IntlProvider>
    ),
  });
  return { ...view, cache };
}

const refreshButton = () => screen.getByRole("button", { name: "Actualizar" });

beforeEach(() => {
  fetchers.matches.mockReset().mockResolvedValue("1");
  fetchers.players.mockReset().mockResolvedValue("1");
  fetchers.offscreen.mockReset().mockRejectedValue(new Error("offline"));
});

describe("PullToRefresh", () => {
  it("fetches every query on screen again despite the deduping interval, and no other", async () => {
    // A query that failed earlier and left the screen keeps its error in the cache.
    const { rerender, cache } = renderScreen();
    rerender(<Screen offscreen />);
    await waitFor(() => expect(fetchers.offscreen).toHaveBeenCalled());
    rerender(<Screen />);
    await screen.findByText("matches: 1");
    await screen.findByText("players: 1");
    fetchers.matches.mockClear().mockResolvedValue("2");
    fetchers.players.mockClear().mockResolvedValue("2");
    fetchers.offscreen.mockClear();

    fireEvent.click(refreshButton());

    await screen.findByText("matches: 2");
    await screen.findByText("players: 2");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Actualizado"));
    expect(fetchers.matches).toHaveBeenCalledTimes(1);
    expect(fetchers.players).toHaveBeenCalledTimes(1);
    // The off-screen query neither refetched nor failed the refresh with its old error.
    expect(fetchers.offscreen).not.toHaveBeenCalled();
    expect(cache.get(unstable_serialize(["offscreen"]))?.error).toBeTruthy();
  });

  it("keeps the shown data when a query fails, waits for all of them, and can retry", async () => {
    renderScreen();
    await screen.findByText("players: 1");
    let finish!: (value: string) => void;
    fetchers.players.mockRejectedValue(new Error("offline"));
    fetchers.matches.mockReturnValue(new Promise((resolve) => { finish = resolve; }));

    fireEvent.click(refreshButton());
    await act(async () => {});
    expect(refreshButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Actualizando…");

    await act(async () => finish("2"));
    expect(screen.getByRole("status").textContent).toBe("No se pudo actualizar. Inténtalo de nuevo.");
    expect(screen.getByText("players: 1")).toBeTruthy();
    expect(screen.getByText("matches: 2")).toBeTruthy();

    fetchers.players.mockResolvedValue("3");
    fireEvent.click(refreshButton());
    await screen.findByText("players: 3");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Actualizado"));
  });
});
