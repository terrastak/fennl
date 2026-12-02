import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRELOAD_BUDGET_BYTES, type PhotoCache } from "./cache";
import { CoverPreloader } from "./preload";

/** A photo store that holds what it was asked to fetch, each fetch finished by the test. */
function fakeStore(preloadedBytes = 0) {
  const held = new Set<string>();
  const fetching: { hash: string; finish: () => void }[] = [];
  let bytes = preloadedBytes;
  const store = {
    held: () => ({ hashes: new Set(held), preloadedBytes: bytes }),
    preload: (hash: string) =>
      new Promise<number>((resolve) => {
        fetching.push({
          hash,
          finish: () => {
            held.add(hash);
            bytes += 1000;
            resolve(1000);
          },
        });
      }),
  } as unknown as PhotoCache;
  return { store, fetching, held };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("covers fetched ahead (U34)", () => {
  beforeEach(() => {
    vi.stubGlobal("document", { visibilityState: "visible" });
    vi.stubGlobal("navigator", { onLine: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("two at a time, in order, each once, skipping those already here", async () => {
    const { store, fetching, held } = fakeStore();
    held.add("b");
    const loader = new CoverPreloader(
      () => store,
      () => false,
    );
    loader.plan(["a", "b", "c", "d"]);
    expect(fetching.map((f) => f.hash)).toEqual(["a", "c"]);
    fetching[0]!.finish();
    await settle();
    expect(fetching.map((f) => f.hash)).toEqual(["a", "c", "d"]);
    loader.plan(["a", "c", "d"]);
    expect(fetching).toHaveLength(3);
  });

  it("a recipe the pointer rests on goes first", async () => {
    const { store, fetching } = fakeStore();
    const loader = new CoverPreloader(
      () => store,
      () => false,
    );
    loader.plan(["a", "b", "c"]);
    loader.soon("z");
    fetching[0]!.finish();
    await settle();
    expect(fetching.map((f) => f.hash)).toEqual(["a", "b", "z"]);
  });

  it("stops at the budget, though a resting pointer still fetches", () => {
    const { store, fetching } = fakeStore(PRELOAD_BUDGET_BYTES);
    const loader = new CoverPreloader(
      () => store,
      () => false,
    );
    loader.plan(["a", "b"]);
    expect(fetching).toHaveLength(0);
    loader.soon("z");
    expect(fetching.map((f) => f.hash)).toEqual(["z"]);
  });

  it("fetches nothing while paused, hidden, offline or saving data", () => {
    const { store, fetching } = fakeStore();
    let importing = true;
    const loader = new CoverPreloader(
      () => store,
      () => importing,
    );
    loader.plan(["a"]);
    expect(fetching).toHaveLength(0);
    importing = false;
    vi.stubGlobal("document", { visibilityState: "hidden" });
    loader.pump();
    vi.stubGlobal("document", { visibilityState: "visible" });
    vi.stubGlobal("navigator", { onLine: true, connection: { saveData: true } });
    loader.pump();
    expect(fetching).toHaveLength(0);
    vi.stubGlobal("navigator", { onLine: true });
    loader.pump();
    expect(fetching.map((f) => f.hash)).toEqual(["a"]);
  });
});
