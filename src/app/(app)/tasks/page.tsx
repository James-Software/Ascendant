import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { listTasks, targetLabels, taskPage } from "@/lib/server/tasks";
import { Empty, PageHeader, secondary } from "@/components/settings/surface";
import { ACTIVE_TASKS, dollars, inference, TaskStatus, Time } from "@/components/tasks/presentation";
import { TaskRefresh } from "@/components/tasks/task-controls";

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const page = taskPage((await searchParams).page);
  const { tasks, hasMore } = await listTasks(user.id, page);

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader label="Activity" title="Tasks" description="See what Ascendant did, what it stopped, and the evidence behind each outcome."
        action={<Link href="/settings/spending" className={secondary}>Spending and safety</Link>} />
      <TaskRefresh active={tasks.some((task) => ACTIVE_TASKS.has(task.status))} />
      {tasks.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {tasks.map((task) => (
            <li key={task.id}>
              <Link href={`/tasks/${task.id}`} className="group grid gap-2 px-2 py-4 hover:bg-hover sm:grid-cols-[minmax(0,1fr)_10rem_10rem_1rem] sm:items-center sm:gap-5 sm:px-3">
                <div className="min-w-0">
                  <p className="font-medium break-words group-hover:text-accent">{task.title}</p>
                  <p className="mt-1 text-xs text-fg-3">{targetLabels[task.target_kind]} · <Time value={task.created_at} compact /></p>
                </div>
                <div className="flex items-center gap-2 sm:block"><TaskStatus status={task.status} /><p className="text-xs text-fg-3 sm:mt-1">{task.evidence_count} {task.evidence_count === 1 ? "event" : "events"}</p></div>
                <div className="text-xs text-fg-2 tabular-nums">
                  {task.target_kind !== "organizer_target" || task.verified
                    ? <p>{dollars(task.settled_minor, task.currency)} recorded settlement</p>
                    : <p>Settlement unverified</p>}
                  <p>{inference(task.inference_micros)} recorded inference</p>
                </div>
                <span className="hidden text-fg-3 sm:inline" aria-hidden="true">↗</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <Empty title={page === 1 ? "No tasks yet" : "No tasks on this page"} description="Delegated work and safety demos will appear here." />}
      {(page > 1 || hasMore) && <nav aria-label="Task pages" className="mt-5 flex gap-3">
        {page > 1 && <Link href={page === 2 ? "/tasks" : `/tasks?page=${page - 1}`} className={secondary}>Newer</Link>}
        {hasMore && <Link href={`/tasks?page=${page + 1}`} className={secondary}>Older</Link>}
      </nav>}
    </div>
  );
}
