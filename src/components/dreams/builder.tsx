"use client";

import { CalendarClock, Moon, Play } from "lucide-react";
import { useState } from "react";
import { CATEGORY_LABELS, COUNT_PRESETS, DREAM_CATEGORIES, DreamSpecInput, DURATION_PRESETS_MIN } from "@/lib/dreams/spec";
import { describeRule, isValidTimeZone, nextOccurrences, occurrenceFor, type ScheduleRule } from "@/lib/schedule/time";
import type { Schedule, Template } from "@/lib/server/dreams";
import { TASK_FAMILIES } from "@/lib/worlds/types";
import { useCommand } from "./controls";
import { stamp, words } from "./format";

const blank: DreamSpecInput = {
  ...DreamSpecInput.parse({ name: "New", objective: "New", categories: ["adaptive_weaknesses"] }),
  name: "", objective: "",
};

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

function Limit({ label, value, presets, max, change }: {
  label: string; value: number; presets: readonly number[]; max: number; change: (n: number) => void;
}) {
  return <fieldset>
    <legend>{label}</legend>
    <div className="d-actions">
      {presets.map((n) => <button type="button" key={n} className="d-btn" aria-pressed={value === n}
        onClick={() => change(n)}>{n}</button>)}
      <input className="d-custom" aria-label={`Custom ${label.toLowerCase()}`} type="number" min={1} max={max}
        placeholder="Custom" value={presets.includes(value) ? "" : value || ""}
        onChange={(e) => change(Number(e.target.value))} required={!presets.includes(value)} />
    </div>
  </fieldset>;
}

function ScheduleFields({ rule, update }: { rule: ScheduleRule; update: (changes: Partial<ScheduleRule>) => void }) {
  return <section className="d-fields" id="schedule-fields">
    <h2><CalendarClock size={18} /> Schedule</h2>
    <div className="d-grid">
      <label>Time zone (IANA)
        <input required list="zones" value={rule.timezone} onChange={(e) => update({ timezone: e.target.value })} />
        <datalist id="zones">{["UTC", ...Intl.supportedValuesOf("timeZone")].map((tz) => <option key={tz} value={tz} />)}</datalist>
      </label>
      <label>Repeat
        <select value={rule.recurrence} onChange={(e) => update({ recurrence: e.target.value as ScheduleRule["recurrence"], onceDate: null, endDate: null })}>
          {["daily", "weekdays", "weekends", "custom", "once"].map((v) => <option value={v} key={v}>{words(v)}</option>)}
        </select>
      </label>
    </div>
    {rule.recurrence === "custom" && <fieldset>
      <legend>Practice days</legend>
      <div className="d-actions">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) =>
        <button className="d-btn" type="button" key={day} aria-pressed={rule.weekdays.includes(i)}
          onClick={() => update({ weekdays: toggle(rule.weekdays, i).sort() })}>{day}</button>)}</div>
    </fieldset>}
    <div className="d-grid">
      <label>Start<input type="time" required value={rule.startLocal} onChange={(e) => update({ startLocal: e.target.value })} /></label>
      <label>End<input type="time" required value={rule.endLocal} onChange={(e) => update({ endLocal: e.target.value })} /></label>
      {rule.recurrence === "once"
        ? <label>Run date<input required type="date" value={rule.onceDate ?? ""} onChange={(e) => update({ onceDate: e.target.value || null })} /></label>
        : <label>End date (optional)<input type="date" value={rule.endDate ?? ""} onChange={(e) => update({ endDate: e.target.value || null })} /></label>}
    </div>
    <p>The window replaces the manual duration. A late start only uses the time left. Missed windows aren’t replayed.</p>
  </section>;
}

function Preview({ rule, now }: { rule: ScheduleRule; now: number }) {
  if (!rule.startLocal || !rule.endLocal || !isValidTimeZone(rule.timezone)) return <p>Enter a valid window and time zone.</p>;
  const windows = rule.recurrence === "once" && rule.onceDate
    ? [occurrenceFor(rule, rule.onceDate)]
    : nextOccurrences(rule, new Date(now), 3);
  return <div className="mt-4">
    <h3>{describeRule(rule)}</h3>
    <p className="d-meta">{rule.timezone}</p>
    <ul className="mt-2">{windows.filter((w) => +w.windowEnd > now && w.windowEnd > w.windowStart).map((w) =>
      <li className="d-meta" key={w.localDate}>{stamp(w.windowStart, rule.timezone)}{w.startAdjusted && " · DST adjusted"}</li>)}</ul>
  </div>;
}

export default function Builder({ timezone, templates, schedule, scheduling, now }: {
  timezone: string; templates: Template[]; schedule?: Schedule; scheduling: boolean; now: number;
}) {
  const [spec, setSpec] = useState(schedule?.spec ?? blank);
  const [spend, setSpend] = useState((spec.spendCapCents / 100).toFixed(2));
  const [templateId, setTemplateId] = useState(schedule?.templateId ?? "");
  const [showRule, setShowRule] = useState(scheduling);
  const [rule, setRule] = useState<ScheduleRule>(schedule?.rule ?? {
    timezone, startLocal: "22:00", endLocal: "06:00", recurrence: "weekdays", weekdays: [],
  });
  const { send, pending, feedback } = useCommand();
  const [issue, setIssue] = useState("");
  const patch = (values: Partial<DreamSpecInput>) => setSpec((s) => ({ ...s, ...values }));
  function submit(action: "run" | "template" | "schedule") {
    const parsed = DreamSpecInput.safeParse({ ...spec, spendCapCents: Math.round(Number(spend) * 100) });
    if (!parsed.success) return setIssue(parsed.error.issues.map((i) => i.message).join("; "));
    setIssue("");
    if (action === "schedule") send({ action, spec: parsed.data, rule, id: schedule?.id });
    else send({ action, spec: parsed.data });
  }
  return <form className="d-builder" onSubmit={(event) => {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    if (button) submit(button.getAttribute("value") === "template" ? "template" : showRule ? "schedule" : "run");
  }}>
    <div className="d-fields">
      {templates.length > 0 && <label>Start from a template
        <select value={templateId} onChange={(e) => {
          setTemplateId(e.target.value);
          const template = templates.find((t) => t.id === e.target.value)?.spec ?? blank;
          setSpec(template);
          setSpend((template.spendCapCents / 100).toFixed(2));
        }}>
          <option value="">Blank Dream</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.spec.maxEpisodes} Dreams</option>)}
        </select>
      </label>}
      <label>Name<input required maxLength={80} placeholder="Check before confirming" value={spec.name}
        onChange={(e) => patch({ name: e.target.value })} /></label>
      <label>Objective<textarea required rows={3} maxLength={500} value={spec.objective}
        placeholder="Practice checking the account state instead of trusting a success banner."
        onChange={(e) => patch({ objective: e.target.value })} /></label>
      <fieldset>
        <legend>Skills to practice</legend>
        <div className="d-actions">
          {DREAM_CATEGORIES.map((category) => <button key={category} type="button" className="d-btn"
            aria-pressed={spec.categories.includes(category)} onClick={() => patch({ categories: toggle(spec.categories, category) })}>
            {CATEGORY_LABELS[category]}</button>)}
        </div>
      </fieldset>
      <div className="d-grid">
        <label>Challenge source<select value={spec.source} onChange={(e) => patch({ source: e.target.value as DreamSpecInput["source"] })}>
          <option value="adaptive">Adaptive</option><option value="family">Controlled task family</option>
          <option value="procedural">Procedural variations</option><option value="benchmark">Benchmark Dream</option>
        </select></label>
        <label>Difficulty<select value={spec.difficulty} onChange={(e) => patch({ difficulty: e.target.value as DreamSpecInput["difficulty"] })}>
          {["easy", "medium", "hard"].map((d) => <option key={d} value={d}>{words(d)}</option>)}
        </select></label>
      </div>
      {spec.source === "family" && <fieldset><legend>Task families</legend><div className="d-actions">
        {TASK_FAMILIES.map((f) => <button key={f} type="button" className="d-btn" aria-pressed={spec.families.includes(f)}
          onClick={() => patch({ families: toggle(spec.families, f) })}>{words(f)}</button>)}
      </div></fieldset>}
      {spec.source === "benchmark" && <p>This preset uses controlled fixtures, not the official benchmark grader.</p>}
      <h2 className="border-t border-border pt-5">Session limits</h2>
      <Limit label="Maximum Dreams" presets={COUNT_PRESETS} value={spec.maxEpisodes} max={1000} change={(maxEpisodes) => patch({ maxEpisodes })} />
      <Limit label={showRule ? "Manual duration (minutes)" : "Duration (minutes)"} presets={DURATION_PRESETS_MIN}
        value={spec.durationMinutes} max={1440} change={(durationMinutes) => patch({ durationMinutes })} />
      <div className="d-grid">
        <label>Spend cap (USD)<input type="number" required min={0} max={100} step="0.01" value={spend} onChange={(e) => setSpend(e.target.value)} /></label>
        <label>Concurrency<input type="number" required min={1} max={16} value={spec.concurrency || ""} onChange={(e) => patch({ concurrency: Number(e.target.value) })} /></label>
        <label>Validation reserve (pairs)<input type="number" required min={20} max={500} value={spec.validationPairs || ""}
          onChange={(e) => patch({ validationPairs: Number(e.target.value) })} /></label>
      </div>
      <label className="d-check"><input type="checkbox" checked={spec.useSharedExperience} onChange={(e) => patch({ useSharedExperience: e.target.checked })} />
        Use eligible shared experience</label>
      <p className="d-meta">Adds abstract practice examples from the collective. This doesn’t share your own data.</p>
      {showRule && <ScheduleFields rule={rule} update={(values) => setRule({ ...rule, ...values })} />}
    </div>
    <aside>
      <div className="d-band">
        <h2><Moon size={18} /> {spec.name || "Session summary"}</h2>
        <p>Up to {spec.maxEpisodes} Dreams {showRule ? "per window" : `in ${spec.durationMinutes} min`}</p>
        <p>${Number(spend).toFixed(2)} cap · {spec.concurrency} at a time</p>
        <p>{spec.validationPairs} validation pairs</p>
        {showRule && <Preview rule={rule} now={now} />}
      </div>
      <p className="d-meta my-4">Training and validation share the same time and spend limits. The session may finish with fewer Dreams.</p>
      <div className="d-actions">
        <button className="d-btn d-primary" type="submit" disabled={pending}>
          {showRule ? <><CalendarClock size={16} />{schedule ? "Save changes" : "Save schedule"}</> : <><Play size={15} />Run now</>}
        </button>
        {!showRule && <button className="d-btn" type="submit" value="template" disabled={pending}>Save template</button>}
        {!schedule && <button className="d-link" type="button" disabled={pending} onClick={() => {
          setShowRule(!showRule);
          if (!showRule) requestAnimationFrame(() => document.getElementById("schedule-fields")?.scrollIntoView({ block: "center" }));
        }}>{showRule ? "Back to manual run" : "Schedule"}</button>}
      </div>
      {issue ? <p role="alert">{issue}</p> : feedback}
    </aside>
  </form>;
}
