import { expect, it, vi } from "vitest";
import type { Job } from "../src/lib/jobs/queue";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  complete: vi.fn(),
  fail: vi.fn(),
  heartbeat: vi.fn(),
  runTask: vi.fn(),
  workerSeen: vi.fn(),
}));

vi.mock(import("../src/lib/jobs/queue"), async (original) => ({ ...await original(), ...mocks }));
vi.mock("../src/lib/live/run-task", () => ({ runTask: mocks.runTask }));
vi.mock("../scripts/load-env", () => ({ loadEnv: vi.fn() }));

it.each([
  { renewed: true, label: "completes a live job with the same slot that claimed it" },
  { renewed: false, label: "stops a live job after losing its lease without retrying it" },
])("$label", async ({ renewed }) => {
  vi.resetModules();
  vi.clearAllMocks();
  const job = { id: "synthetic-worker-job", kind: "task_run", payload: { taskId: "synthetic-task" }, attempts: 1 };
  const exit = new Error("worker exited");
  const continued = vi.fn();
  const originalOn = process.on.bind(process);
  let stop: (() => void) | undefined;
  vi.spyOn(process, "on").mockImplementation((event, listener) => {
    if (event === "SIGTERM") stop = listener;
    else if (event !== "SIGINT") return originalOn(event, listener);
    return process;
  });
  vi.spyOn(process, "exit").mockImplementation(() => { throw exit; });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubEnv("WORKER_POOLS", "live");
  vi.stubEnv("ASCENDANT_LOCAL_TICK", "0");
  vi.useFakeTimers();
  mocks.heartbeat.mockResolvedValueOnce(renewed);
  mocks.claim.mockImplementationOnce(async (_pool: Job["pool"], slot: string) => ({ ...job, locked_by: slot }));
  mocks.runTask.mockImplementationOnce(async (_taskId: string, beat: () => Promise<void>) => {
    try {
      await beat();
      continued();
    } finally {
      stop!();
    }
  });

  try {
    await expect(import("../worker/main")).rejects.toBe(exit);
    expect(mocks.claim).toHaveBeenCalledExactlyOnceWith("live", expect.stringMatching(/#live0$/), 120);
    const slot = mocks.claim.mock.calls[0]![1];
    expect(mocks.heartbeat).toHaveBeenCalledExactlyOnceWith(job.id, slot, 120);
    if (renewed) {
      expect(continued).toHaveBeenCalledOnce();
      expect(mocks.complete).toHaveBeenCalledExactlyOnceWith(job.id, slot);
      expect(mocks.fail).not.toHaveBeenCalled();
    } else {
      expect(continued).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
      expect(mocks.fail).toHaveBeenCalledExactlyOnceWith(
        { ...job, locked_by: slot }, slot, new Error("Worker no longer owns the job lease"), { retryable: false },
      );
    }
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});
