import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// U28 choice 7: sending what Fennl can't read, in the background, at most once a day a device.

const client = { acting: false, getStatus: () => ({ phase: "idle" }) };
vi.mock("../sync/useSync", () => ({ activeSyncClient: () => client }));

type Report = { release: string; gaps: { wording: string }[] };
let fetchMock: ReturnType<typeof vi.fn>;
let report: (typeof import("./reportReadingGaps"))["reportReadingGaps"];

const boil = (n: number) => ({ directions: [{ text: `Boil hard for ${n}:30.`, heading: false }] });
const sent = (): Report[] =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
const wordings = () => sent().flatMap((r) => r.gaps.map((g) => g.wording));

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
  vi.resetModules();
  client.acting = false;
  fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("localStorage", memoryStorage());
  ({ reportReadingGaps: report } = await import("./reportReadingGaps"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sending what Fennl can't read", () => {
  it("gathers saves close together into one report after a quiet moment", async () => {
    report([boil(1)]);
    report([boil(2)]);
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(wordings()).toEqual(["Boil hard for 1:30.", "Boil hard for 2:30."]);
  });

  it("sends a wording once a day", async () => {
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("remembers a wording only once the server took it", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps to once a day when the device's storage can't be used", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while an admin acts as someone", async () => {
    client.acting = true;
    report([boil(1)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("paces a big import under the server's limit and sends it all", async () => {
    const recipes = Array.from({ length: 2_000 }, (_, i) => boil(i));
    for (let i = 0; i < recipes.length; i += 25) report(recipes.slice(i, i + 25));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(20);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(new Set(wordings()).size).toBe(2_000);
    expect(sent().every((r) => r.gaps.length <= 50)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(40);
  });
});
