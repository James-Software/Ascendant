import { expect, it, vi } from "vitest";
import type { Job } from "../src/lib/jobs/queue";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  complete: vi.fn(),
  heartbeat: vi.fn(),
  runTask: vi.fn(),
  workerSeen: vi.fn(),
}));

vi.mock(import("../src/lib/jobs/queue"), async (original) => ({ ...await original(), ...mocks }));
vi.mock("../src/lib/live/run-task", () => ({ runTask: mocks.runTask }));

it("renews and completes a live job with the same slot identity that claimed it", async () => {
  const job = { id: "synthetic-worker-job", kind: "task_run", payload: { taskId: "synthetic-task" }, attempts: 1 };
  const exit = new Error("worker exited");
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
  mocks.claim.mockImplementationOnce(async (_pool: Job["pool"], slot: string) => ({ ...job, locked_by: slot }));
  mocks.runTask.mockImplementationOnce(async (_taskId: string, beat: () => Promise<void>) => {
    await beat();
    stop!();
  });

  try {
    await expect(import("../worker/main")).rejects.toBe(exit);
    expect(mocks.claim).toHaveBeenCalledExactlyOnceWith("live", expect.stringMatching(/#live0$/), 120);
    const slot = mocks.claim.mock.calls[0]![1];
    expect(mocks.heartbeat).toHaveBeenCalledExactlyOnceWith(job.id, slot, 120);
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith(job.id, slot);
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});
