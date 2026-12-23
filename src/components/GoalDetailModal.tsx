"use client";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { DropZone, SortableList, useSortableItem } from "@/components/Sortable";
import { SwipeToDelete } from "@/components/SwipeToDelete";
import { AutoGrowText } from "@/components/AutoGrowText";
import {
  X, Tag, Clock, Activity, Timer, AlertTriangle, Pencil, Check,
  SlidersHorizontal, Play, Pause, RotateCcw, Hourglass,
  CalendarClock, Trash2, Lock, Eye, CheckCheck, Hammer, Snail, ArrowRightLeft, ExternalLink, Link2, Bell,
} from "lucide-react";
import {
  type Goal, type GoalOp, type GoalPatch, type SubGoal,
  formatCountdown, formatClock, formatDuration, formatTimeLeft, hoursFromNow,
  subClearsAt, timerRemaining, timerRunning, timerFinished, toggleSubDone, lateText,
  formatSlot, linkLabel, parseLinks, remindAt, remindText, shortLink, slotState, subCountdown, subLinks, subTime, withSubLinks,
} from "@/lib/goals";
import { requestNotifPermission } from "@/lib/notify";
import { isPageKey, isSaveCombo } from "@/lib/keys";
import { RichText, continueList, FORMAT_HINT } from "@/components/RichText";
import type { SyncState } from "@/lib/useGoalSync";
import { DeviceReminders } from "@/components/ReminderSettings";
import { DateTimeInput, WhenInput, type When } from "@/components/DateTimeInput";

// --- shared bits ------------------------------------------------------------

const Label = ({ children }: { children: React.ReactNode }) => (
  <div className="text-[9px] font-black uppercase tracking-wider text-zinc-700 mb-2">{children}</div>
);

const chip =
  "px-2.5 py-1 bg-zinc-900/50 border border-zinc-800 text-zinc-500 text-[10px] font-bold uppercase transition-colors";
const chipHover = "hover:border-emerald-500/30 hover:text-emerald-400";

/** How long a deleted to-do can be brought back. */
const UNDO_MS = 5000;

const DEADLINE_PRESETS = [
  { label: "1h", hours: 1 },
  { label: "3h", hours: 3 },
  { label: "6h", hours: 6 },
  { label: "12h", hours: 12 },
  { label: "24h", hours: 24 },
  { label: "2d", hours: 48 },
  { label: "1w", hours: 168 },
];

const TIME_UNITS = [
  { value: "m", label: "minutes", seconds: 60 },
  { value: "h", label: "hours", seconds: 3600 },
  { value: "d", label: "days", seconds: 86400 },
] as const;
type TimeUnit = (typeof TIME_UNITS)[number]["value"];

/** The biggest unit a duration fits into evenly, so 7200s reads as "2 hours". */
const splitDuration = (seconds: number): { amount: string; unit: TimeUnit } => {
  for (const u of [...TIME_UNITS].reverse()) {
    if (seconds >= u.seconds && seconds % u.seconds === 0) return { amount: String(seconds / u.seconds), unit: u.value };
  }
  return { amount: String(Math.max(1, Math.round(seconds / 60))), unit: "m" };
};

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

const fmtDateTime = (iso: string, withYear = false) =>
  `${new Date(iso).toLocaleDateString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  })} at ${new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`;

const field =
  "bg-black border border-zinc-800 px-3 py-2 text-xs outline-none focus:border-emerald-500/50 text-zinc-300 font-mono";
const clearBtn =
  "px-3 py-2 border border-zinc-800 bg-zinc-900/50 text-zinc-500 text-[10px] font-bold uppercase transition-colors hover:border-red-500/30 hover:text-red-400 disabled:opacity-30 disabled:pointer-events-none";

// --- one to-do --------------------------------------------------------------

const hoursText = (minutes?: number) => (typeof minutes === "number" ? String(+(minutes / 60).toFixed(2)) : "");

interface SubgoalItemProps {
  sg: SubGoal;
  isAdmin: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onChange: (next: SubGoal) => void;
  onRemove: () => void;
}

const SubgoalItem = ({
  sg, isAdmin, expanded, onToggleExpanded, onChange, onRemove,
}: SubgoalItemProps) => {
  const { handle, setNodeRef, style, isDragging, enabled: canDrag } = useSortableItem(sg.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(sg.text);
  const [timeAmount, setTimeAmount] = useState(() => (sg.timer ? splitDuration(sg.timer.duration).amount : ""));
  const [timeUnit, setTimeUnit] = useState<TimeUnit>(() => (sg.timer ? splitDuration(sg.timer.duration).unit : "m"));
  const [linkDraft, setLinkDraft] = useState("");
  const [linkBad, setLinkBad] = useState(false);
  /** The row's list of links, for a to-do with more than one. */
  const [showLinks, setShowLinks] = useState(false);
  /** How many tabs the browser stopped on the last "Open all". */
  const [blockedTabs, setBlockedTabs] = useState(0);
  /** The reminder box, in hours: "" is no reminder. */
  const [remindDraft, setRemindDraft] = useState(() => hoursText(sg.remind));

  const running = timerRunning(sg.timer);
  const finished = timerFinished(sg.timer);
  const remaining = sg.timer ? timerRemaining(sg.timer) : 0;
  const cd = subCountdown(sg);
  const slotNow = sg.slot ? slotState(sg.slot) : null;
  const links = subLinks(sg);
  const time = subTime(sg);
  const reminding = typeof sg.remind === "number" && !!time && !sg.completed;
  const isActive = !!sg.active && !sg.completed;

  const commitText = () => {
    const text = draft.trim();
    setEditing(false);
    if (text && text !== sg.text) onChange({ ...sg, text });
    else setDraft(sg.text);
  };

  const toggleDone = () => {
    if (!isAdmin) return;
    onChange(toggleSubDone(sg));
  };

  const toggleActive = () => {
    if (!isAdmin || sg.completed) return;
    const next: SubGoal = { ...sg };
    if (isActive) delete next.active;
    else next.active = true;
    onChange(next);
  };

  const applyTimer = () => {
    const amount = Number(timeAmount);
    if (!(amount > 0)) return;
    const unit = TIME_UNITS.find((u) => u.value === timeUnit) ?? TIME_UNITS[0];
    const duration = Math.max(60, Math.round(amount * unit.seconds));
    onChange({ ...sg, timer: { duration, remaining: duration } });
  };

  const startPause = () => {
    if (!isAdmin || !sg.timer) return;
    if (running) {
      onChange({ ...sg, timer: { duration: sg.timer.duration, remaining: timerRemaining(sg.timer) } });
      return;
    }
    requestNotifPermission();
    const from = finished ? sg.timer.duration : sg.timer.remaining;
    onChange({
      ...sg,
      active: true,
      timer: { duration: sg.timer.duration, remaining: from, startedAt: new Date().toISOString() },
    });
  };

  const clearTimer = () => {
    const next = { ...sg };
    delete next.timer;
    setTimeAmount("");
    onChange(next);
  };

  // One time for the to-do: a moment, or a slot when it has an end. Picking
  // one replaces the other.
  const setWhen = (when: When | null) => {
    const next = { ...sg };
    delete next.deadline;
    delete next.slot;
    delete next.allDay;
    if (when?.slot) next.slot = when.slot;
    else if (when?.at) {
      next.deadline = when.at;
      if (when.allDay) next.allDay = true;
    }
    onChange(armed(next));
  };

  /** Notes that the reminder was just set up, so a moment already past is not sent. */
  const armed = (next: SubGoal): SubGoal => {
    if (next.remind === undefined) {
      delete next.remindSince;
      return next;
    }
    return { ...next, remindSince: new Date().toISOString() };
  };

  /** Minutes for what is typed in hours ("1", "0.5", ".25", "2,5"), or null when it is not a number. */
  const draftMinutes = (() => {
    const text = remindDraft.trim().replace(",", ".");
    const hours = text ? Number(text) : NaN;
    return hours >= 0 && hours <= 24 * 30 ? Math.round(hours * 60) : null;
  })();

  // A number of hours typed in is kept, and turns the reminder on; anything
  // else puts back what was there.
  const commitRemind = () => {
    if (draftMinutes === null) {
      setRemindDraft(hoursText(sg.remind));
      return;
    }
    setRemindDraft(hoursText(draftMinutes));
    if (draftMinutes !== sg.remind) onChange(armed({ ...sg, remind: draftMinutes }));
  };

  /** On uses the hours in the box (an hour when it is empty); off keeps them there for next time. */
  const toggleRemind = () => {
    if (sg.remind === undefined) {
      const minutes = draftMinutes ?? 60;
      setRemindDraft(hoursText(minutes));
      onChange(armed({ ...sg, remind: minutes }));
      return;
    }
    const next = { ...sg };
    delete next.remind;
    onChange(armed(next));
  };

  // The options open with an empty link box, not what was typed in it last time.
  const toggleOptions = () => {
    if (!expanded) {
      setLinkDraft("");
      setLinkBad(false);
      setRemindDraft(hoursText(sg.remind));
    }
    onToggleExpanded();
  };

  // Adds what is in the link box: one link, or several pasted together. Only
  // the ones that are not links stay in the box, to be fixed.
  const addLinks = () => {
    if (!linkDraft.trim()) return;
    const { links: typed, bad } = parseLinks(linkDraft);
    const fresh = typed.filter((l, i) => !links.includes(l) && typed.indexOf(l) === i);
    if (fresh.length) onChange(withSubLinks(sg, [...links, ...fresh]));
    if (bad) {
      setLinkDraft(linkDraft.split(/\s+/).filter((part) => part && !parseLinks(part).links.length).join(" "));
      setLinkBad(true);
      return;
    }
    setLinkDraft("");
    setLinkBad(false);
  };

  const removeLink = (href: string) => {
    const rest = links.filter((l) => l !== href);
    if (rest.length < 2) setShowLinks(false);
    onChange(withSubLinks(sg, rest));
  };

  // One tab per link. Browsers usually let a click open only one, so the
  // rest may be stopped; then say how to let them through.
  const openAll = () => {
    let blocked = 0;
    for (const href of links) {
      const tab = window.open(href, "_blank");
      if (tab) tab.opener = null;
      else blocked++;
    }
    setBlockedTabs(blocked);
  };

  // The whole row is what you hold to move it. A key press only starts a move
  // when the row itself has focus, never from the text box or a button in it.
  const { onKeyDown: dragKey, ...dragHandle } = handle as { onKeyDown?: (e: React.KeyboardEvent) => void };
  const rowHandle = canDrag && isAdmin && !editing
    ? {
        ...dragHandle,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.target === e.currentTarget) dragKey?.(e);
        },
      }
    : {};

  return (
    <li
      ref={setNodeRef}
      data-todo={sg.id}
      style={style}
      {...rowHandle}
      className={`group relative border transition-colors ${
        isDragging ? "border-emerald-500/50 shadow-lg shadow-black/40" : ""
      } ${
        sg.completed
          ? "bg-zinc-900/30 border-zinc-800"
          : isActive
            ? "bg-amber-500/[0.04] border-zinc-800 hover:border-amber-500/30"
            : "bg-zinc-900/50 border-zinc-800 hover:border-zinc-700"
      }`}
    >
      {isActive && <span className="absolute z-10 left-0 top-0 bottom-0 w-[2px] bg-amber-400 motion-safe:animate-pulse" />}

      <div className="flex items-stretch">

        <SwipeToDelete onDelete={onRemove} disabled={!isAdmin || editing || isDragging} className="bg-[#0a0a0a]">
        <div className={`flex items-start gap-1 p-2 pl-2.5 ${isActive ? "bg-amber-500/[0.04]" : "bg-zinc-900/50"}`}>

        <button
          onClick={toggleDone}
          disabled={!isAdmin}
          className={`shrink-0 h-9 w-9 grid place-items-center font-mono text-sm transition-colors ${isAdmin ? "cursor-pointer" : "cursor-default"}`}
          title={sg.completed ? "Mark as not done" : "Mark as done"}
          aria-label={sg.completed ? "Mark as not done" : "Mark as done"}
        >
          <span className={sg.completed ? "text-emerald-500" : "text-zinc-700 hover:text-zinc-500"}>
            [{sg.completed ? <span className="text-emerald-400">■</span> : <span className="text-zinc-800">&nbsp;</span>}]
          </span>
        </button>

        <div className="flex-1 min-w-0 py-1.5 pl-1">
          {editing ? (
            <AutoGrowText
              value={draft}
              onChange={setDraft}
              onSubmit={commitText}
              onBlur={commitText}
              onCancel={() => {
                setDraft(sg.text);
                setEditing(false);
              }}
              autoFocus
              aria-label="To-do text"
              className="w-full bg-black border border-zinc-700 px-2 py-1 text-sm text-white font-mono outline-none focus:border-emerald-500/50"
            />
          ) : (
            <span
              onClick={() => {
                if (!isAdmin) return;
                setDraft(sg.text);
                setEditing(true);
              }}
              className={`block text-sm font-mono break-words leading-snug ${
                isAdmin ? "cursor-text hover:text-white" : ""
              } ${sg.completed ? "text-zinc-600 line-through" : isActive ? "text-zinc-200" : "text-zinc-400"}`}
            >
              {sg.private && (
                <Lock size={10} className="inline -mt-0.5 mr-1.5 text-zinc-600" aria-label="Only you can see this" />
              )}
              <RichText text={sg.text} inlineOnly />
            </span>
          )}

          {(sg.timer || cd || sg.slot) && !editing && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {sg.slot && slotNow && (
                <span
                  title={`${fmtDateTime(sg.slot.start)} until ${sg.slot.end.slice(11, 16)}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[10px] font-bold font-mono ${
                    sg.completed || slotNow === "over"
                      ? "border-zinc-800 text-zinc-700"
                      : slotNow === "now"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                        : "bg-zinc-900/60 border-zinc-800 text-zinc-500"
                  }`}
                >
                  <Clock size={9} />
                  {formatSlot(sg.slot)}
                  {reminding && <Bell size={9} aria-label="Reminder set" />}
                </span>
              )}
              {sg.timer && (
                <button
                  onClick={startPause}
                  disabled={!isAdmin}
                  title={running ? "Pause" : finished ? "Start again" : "Start"}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 border text-[10px] font-bold font-mono transition-colors ${
                    running
                      ? "bg-amber-500/10 border-amber-500/40 text-amber-300"
                      : finished
                        ? "bg-red-500/10 border-red-500/30 text-red-400"
                        : "bg-zinc-900/60 border-zinc-800 text-zinc-500"
                  } ${isAdmin ? "hover:border-amber-500/50 hover:text-amber-300 cursor-pointer" : "cursor-default"}`}
                >
                  {running ? <Pause size={9} /> : finished ? <RotateCcw size={9} /> : <Play size={9} />}
                  <span className={running ? "motion-safe:animate-pulse" : ""}>{formatClock(remaining)}</span>
                  <span className="text-zinc-600">/ {formatDuration(sg.timer.duration)}</span>
                </button>
              )}
              {cd && sg.deadline && (
                <span
                  title={sg.allDay ? `${fmtDay(sg.deadline)}, all day` : fmtDateTime(sg.deadline)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[10px] font-bold font-mono ${
                    sg.completed
                      ? "border-zinc-800 text-zinc-700"
                      : cd.overdue
                        ? "bg-orange-300/[0.06] border-orange-300/20 text-orange-200/70"
                        : cd.urgent
                          ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-400"
                          : "bg-zinc-900/60 border-zinc-800 text-zinc-500"
                  }`}
                >
                  {cd.overdue ? <Snail size={9} /> : <CalendarClock size={9} />}
                  {cd.overdue ? lateText(cd) : cd.text}
                  {reminding && !sg.slot && <Bell size={9} aria-label="Reminder set" />}
                </span>
              )}
            </div>
          )}

          {isAdmin && showLinks && links.length > 1 && !editing && (
            <div className="mt-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {links.map((href) => (
                  <a
                    key={href}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    draggable={false}
                    title={href}
                    className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 border border-zinc-800 bg-zinc-900/60 text-zinc-400 text-[10px] font-bold font-mono transition-colors hover:border-emerald-500/40 hover:text-emerald-400 [-webkit-touch-callout:none]"
                  >
                    <ExternalLink size={9} className="shrink-0" />
                    <span className="truncate max-w-[14rem]">{shortLink(href)}</span>
                  </a>
                ))}
                <button
                  onClick={openAll}
                  className="inline-flex items-center gap-1 px-2 py-0.5 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[10px] font-bold uppercase transition-colors hover:bg-emerald-500/20"
                >
                  Open all {links.length}
                </button>
              </div>
              {blockedTabs > 0 && (
                <p className="mt-1.5 text-[10px] text-zinc-500 leading-snug">
                  Your browser stopped {blockedTabs === 1 ? "1 tab" : `${blockedTabs} tabs`}. Allow pop-ups for this
                  site to open them all at once.
                </p>
              )}
            </div>
          )}
        </div>

        {isAdmin && (
          <div className="flex items-center shrink-0 -mr-1">
            {/* Only there when the to-do has a link, so the rest stay as they are.
                One link opens straight away; several are listed under the text. */}
            {links.length === 1 && (
              <a
                href={links[0]}
                target="_blank"
                rel="noopener noreferrer"
                draggable={false}
                title={`Open ${linkLabel(links[0])}`}
                aria-label={`Open ${linkLabel(links[0])}`}
                className="h-9 w-8 grid place-items-center text-zinc-500 hover:text-emerald-400 transition-colors [-webkit-touch-callout:none]"
              >
                <ExternalLink size={14} />
              </a>
            )}
            {links.length > 1 && (
              <button
                onClick={() => {
                  setShowLinks((open) => !open);
                  setBlockedTabs(0);
                }}
                title={showLinks ? "Hide the links" : `${links.length} links`}
                aria-label={`${links.length} links`}
                aria-expanded={showLinks}
                className={`relative h-9 w-8 grid place-items-center transition-colors ${
                  showLinks ? "text-emerald-400" : "text-zinc-500 hover:text-emerald-400"
                }`}
              >
                <ExternalLink size={14} />
                <span className="absolute top-1 right-0 text-[8px] font-black font-mono leading-none">{links.length}</span>
              </button>
            )}
            {/* Working on it: far from the tick box, so a thumb cannot hit the wrong one. */}
            <button
              onClick={toggleActive}
              title={isActive ? "Stop working on this" : "Working on this"}
              aria-label={isActive ? "Stop working on this" : "Working on this"}
              aria-pressed={isActive}
              className={`h-9 w-9 grid place-items-center transition-colors ${
                isActive ? "text-amber-400" : "text-zinc-700 hover:text-amber-400"
              }`}
            >
              <Hammer size={15} className={isActive ? "motion-safe:animate-pulse" : ""} />
            </button>
            <button
              onClick={toggleOptions}
              title="Time, reminder, timer, links"
              aria-label="To-do options"
              aria-expanded={expanded}
              className={`h-9 w-8 grid place-items-center transition-colors ${expanded ? "text-emerald-400" : "text-zinc-700 hover:text-zinc-300"}`}
            >
              <SlidersHorizontal size={14} />
            </button>
          </div>
        )}
        </div>
        </SwipeToDelete>
      </div>

      <AnimatePresence initial={false}>
        {isAdmin && expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            {/* The row turns off text selection and the long-press menu so a hold
                drags it; the options give both back, or a field here could not be
                pasted into on an iPhone. */}
            <div className="border-t border-zinc-800/80 px-3 py-3 space-y-4 bg-black/40 select-text [-webkit-user-select:text] [-webkit-touch-callout:default]">
              <div>
                <Label>
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock size={9} /> When
                  </span>
                </Label>
                {/* A day and a start time; add an end and it becomes a time slot. */}
                <div className="flex gap-1.5">
                  <WhenInput
                    aria-label="When"
                    value={{ at: sg.deadline, slot: sg.slot, allDay: sg.allDay }}
                    onChange={setWhen}
                    className={`${field} flex-1 min-w-0`}
                  />
                  <button onClick={() => setWhen(null)} disabled={!sg.deadline && !sg.slot} className={clearBtn}>
                    Clear
                  </button>
                </div>
              </div>

              <div>
                <Label>
                  <span className="inline-flex items-center gap-1.5">
                    <Bell size={9} /> Remind me
                  </span>
                </Label>
                <div className="flex items-center gap-2">
                  <button
                    role="switch"
                    aria-checked={sg.remind !== undefined}
                    aria-label="Remind me"
                    onClick={toggleRemind}
                    className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                      sg.remind !== undefined ? "bg-emerald-500/25 border-emerald-500/60" : "bg-zinc-900 border-zinc-700"
                    }`}
                  >
                    <span
                      className={`absolute top-[2px] left-[2px] h-[18px] w-[18px] rounded-full transition-transform ${
                        sg.remind !== undefined ? "translate-x-5 bg-emerald-400" : "bg-zinc-500"
                      }`}
                    />
                  </button>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="1"
                    aria-label="Hours before"
                    value={remindDraft}
                    onChange={(e) => setRemindDraft(e.target.value)}
                    onBlur={commitRemind}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className={`${field} w-16 min-w-0 text-center ${sg.remind === undefined ? "opacity-50" : ""}`}
                  />
                  <span className="text-[10px] font-bold uppercase text-zinc-600">hours before</span>
                </div>
                {/* Read back as it is typed: 0.25 hours is 15 minutes. */}
                {sg.remind !== undefined && (
                  <p className={`mt-1.5 text-[10px] ${draftMinutes !== null && time ? "text-zinc-500" : "text-yellow-500/80"}`}>
                    {draftMinutes === null
                      ? "Type a number of hours, like 1, 0.5 or 0.25."
                      : !time
                        ? `${remindText(draftMinutes)}. Pick a time above, so it knows when.`
                        : remindAt(time, draftMinutes).passed
                          ? `${remindText(draftMinutes)} has already passed, so this one stays quiet.`
                          : `${remindText(draftMinutes)}: ${fmtDateTime(new Date(remindAt(time, draftMinutes).at).toISOString())}.`}
                  </p>
                )}
              </div>

              <div>
                <Label>
                  <span className="inline-flex items-center gap-1.5">
                    <Hourglass size={9} /> Timer
                  </span>
                </Label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    placeholder="25"
                    aria-label="Timer length"
                    value={timeAmount}
                    onChange={(e) => setTimeAmount(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && applyTimer()}
                    className={`${field} w-16 min-w-0`}
                  />
                  <select
                    value={timeUnit}
                    aria-label="Timer unit"
                    onChange={(e) => setTimeUnit(e.target.value as TimeUnit)}
                    className={`${field} flex-1 min-w-0`}
                  >
                    {TIME_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={applyTimer}
                    disabled={!(Number(timeAmount) > 0)}
                    className="px-3 py-2 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[10px] font-bold uppercase transition-colors hover:bg-emerald-500/20 disabled:opacity-30 disabled:pointer-events-none"
                  >
                    Set
                  </button>
                  <button onClick={clearTimer} disabled={!sg.timer} className={clearBtn}>
                    Clear
                  </button>
                </div>
              </div>

              <div>
                <Label>
                  <span className="inline-flex items-center gap-1.5">
                    <Link2 size={9} /> Links
                  </span>
                </Label>
                {links.length > 0 && (
                  <ul className="space-y-1.5 mb-1.5">
                    {links.map((href) => (
                      <li key={href} className="flex gap-1.5">
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={href}
                          className={`${field} flex-1 min-w-0 truncate hover:text-emerald-400`}
                        >
                          {shortLink(href)}
                        </a>
                        <button
                          onClick={() => removeLink(href)}
                          title="Remove this link"
                          aria-label={`Remove ${shortLink(href)}`}
                          className={clearBtn}
                        >
                          <X size={12} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-1.5">
                  {/* A text box, not a url one: it takes several links pasted at once. */}
                  <input
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={links.length ? "Add another link" : "https://..."}
                    aria-label="Add a link"
                    value={linkDraft}
                    onChange={(e) => {
                      setLinkDraft(e.target.value);
                      setLinkBad(false);
                    }}
                    onBlur={addLinks}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      addLinks();
                    }}
                    className={`${field} flex-1 min-w-0`}
                  />
                  <button
                    onClick={addLinks}
                    disabled={!linkDraft.trim()}
                    className="px-3 py-2 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[10px] font-bold uppercase transition-colors hover:bg-emerald-500/20 disabled:opacity-30 disabled:pointer-events-none"
                  >
                    Add
                  </button>
                </div>
                {linkBad && <p className="mt-1.5 text-[10px] text-red-400">That does not look like a link.</p>}
              </div>

              <div>
                <Label>Who can see this to-do</Label>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => {
                      const next = { ...sg };
                      delete next.private;
                      onChange(next);
                    }}
                    aria-pressed={!sg.private}
                    className={`${chip} flex-1 inline-flex items-center justify-center gap-1.5 py-2 ${
                      sg.private ? chipHover : "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                    }`}
                  >
                    <Eye size={12} /> Anyone
                  </button>
                  <button
                    onClick={() => onChange({ ...sg, private: true })}
                    aria-pressed={!!sg.private}
                    className={`${chip} flex-1 inline-flex items-center justify-center gap-1.5 py-2 ${
                      sg.private ? "border-zinc-400/50 text-zinc-100 bg-zinc-100/10" : chipHover
                    }`}
                  >
                    <Lock size={12} /> Only me
                  </button>
                </div>
              </div>

              <div className="flex gap-1.5">
                <button
                  onClick={onRemove}
                  className={`${chip} flex-1 inline-flex items-center justify-center gap-1 py-2 hover:border-rose-400/30 hover:text-rose-300`}
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
};

// --- the goal window --------------------------------------------------------

interface GoalDetailModalProps {
  goal: Goal;
  isAdmin: boolean;
  /** The admin key, for signing this device up for reminders. */
  adminKey: string;
  syncState: SyncState;
  onOps: (ops: GoalOp[]) => void;
  onRetrySync: () => void;
  onClose: () => void;
  /** The to-do whose options are open. It is part of the page's address. */
  todoId: string | null;
  onOpenTodo: (id: string | null) => void;
  /** Every goal on the page, for moving a to-do from this one to another. */
  goals?: Goal[];
}

/** Where a dragged to-do is dropped to send it to another goal. */
const MOVE_ZONE = "move-to-another-goal";

/** The note that floats in after a delete or a move, with its way back. */
interface Notice {
  key: string;
  icon: "deleted" | "moved";
  text: string;
  undo: GoalOp[];
}

export const GoalDetailModal = ({
  goal, isAdmin, adminKey, syncState, onOps, onRetrySync, onClose, todoId, onOpenTodo, goals = [],
}: GoalDetailModalProps) => {
  const [tab, setTab] = useState<"tasks" | "done" | "info">(() =>
    // A link to a to-do that has been ticked off since opens where it went.
    goal.subgoals?.some((sg) => sg.id === todoId && sg.completed) ? "done" : "tasks"
  );
  const all = useMemo(() => goal.subgoals ?? [], [goal.subgoals]);
  // The working list holds what is still to do; finished ones move next door.
  const subgoals = useMemo(() => all.filter((sg) => !sg.completed), [all]);
  const finished = useMemo(
    () => all.filter((sg) => sg.completed).sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")),
    [all]
  );


  const [newSubgoal, setNewSubgoal] = useState("");

  // Opened by a link to one to-do: bring it into view, once.
  const linkedTodo = useRef(todoId);
  useEffect(() => {
    if (!linkedTodo.current) return;
    document.querySelector(`[data-todo="${CSS.escape(linkedTodo.current)}"]`)?.scrollIntoView({ block: "center" });
  }, []);

  const [title, setTitle] = useState(goal.task);
  const [editingTitle, setEditingTitle] = useState(false);
  const [project, setProject] = useState(goal.project);
  const [editingProject, setEditingProject] = useState(false);
  const [description, setDescription] = useState(goal.description ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  // Escape leaves the description as it was: the blur that follows must not save it.
  const descriptionCancelled = useRef(false);
  const [showDeadlineInput, setShowDeadlineInput] = useState(false);
  const newTodoRef = useRef<HTMLTextAreaElement>(null);

  // Drafts are filled in when editing starts, so what is on screen the rest of
  // the time is always the saved value.
  const startEditingTitle = () => {
    if (!isAdmin) return;
    setTitle(goal.task);
    setEditingTitle(true);
  };
  const startEditingProject = () => {
    if (!isAdmin) return;
    setProject(goal.project);
    setEditingProject(true);
  };
  const startEditingDescription = () => {
    if (!isAdmin) return;
    descriptionCancelled.current = false;
    setDescription(goal.description ?? "");
    setEditingDescription(true);
  };

  // Keep the clocks moving while any time-box runs.
  const anyRunning = subgoals.some((sg) => timerRunning(sg.timer));
  // Held in state rather than read during render, so the clocks tick without
  // the component reading the wall clock while React is drawing it.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyRunning && tab !== "done") return;
    const i = setInterval(() => setNow(Date.now()), anyRunning ? 1000 : 60000);
    return () => clearInterval(i);
  }, [anyRunning, tab]);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // While a field is focused, Escape belongs to that field, and while a
      // date picker is open, to the picker.
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (document.querySelector("[data-picker]")) return;
      onClose();
    };
    // Capture phase, so the check happens before React clears the focused field.
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = "unset";
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  // Keys while nothing is being typed: 1, 2 and 3 for the tabs, N to write a
  // new to-do.
  useEffect(() => {
    const tabs = ["tasks", "done", "info"] as const;
    const onKey = (e: KeyboardEvent) => {
      if (!isPageKey(e)) return;
      const t = tabs[Number(e.key) - 1];
      if (t) {
        setTab(t);
      } else if (e.key.toLowerCase() === "n" && isAdmin) {
        e.preventDefault();
        setTab("tasks");
        // The field is only there on the To-dos tab, so wait for it to show.
        setTimeout(() => newTodoRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAdmin]);

  const patch = useCallback(
    (set: GoalPatch) => {
      if (!isAdmin) return;
      onOps([{ type: "patch", id: goal.id, set }]);
    },
    [goal.id, isAdmin, onOps]
  );

  const changeSubgoal = useCallback(
    (next: SubGoal) => {
      if (!isAdmin) return;
      const ops: GoalOp[] = [{ type: "sub", id: goal.id, sub: next }];
      // One clock at a time: starting this one pauses any other that is running.
      if (next.timer?.startedAt) {
        for (const sg of subgoals) {
          if (sg.id !== next.id && sg.timer?.startedAt) {
            ops.push({
              type: "sub",
              id: goal.id,
              sub: { ...sg, timer: { duration: sg.timer.duration, remaining: timerRemaining(sg.timer) } },
            });
          }
        }
      }
      onOps(ops);
    },
    [goal.id, isAdmin, onOps, subgoals]
  );

  /** Unfinished order first, finished ones kept behind it. */
  const withFinished = (ids: string[]) => [...ids, ...finished.map((sg) => sg.id)];

  const reorderSubgoals = (ids: string[]) => {
    if (!isAdmin) return;
    onOps([{ type: "subOrder", id: goal.id, ids: withFinished(ids) }]);
  };

  const addSubgoal = () => {
    const text = newSubgoal.trim();
    if (!text || !isAdmin) return;
    onOps([{ type: "sub", id: goal.id, sub: { id: Date.now().toString(), text, completed: false } }]);
    setNewSubgoal("");
  };

  const restoreSubgoal = (sg: SubGoal) => {
    if (!isAdmin) return;
    const next: SubGoal = { ...sg, completed: false };
    delete next.completedAt;
    onOps([{ type: "sub", id: goal.id, sub: next }]);
  };

  // The last delete or move, held for a few seconds so a swipe that went too
  // far, or a goal picked by mistake, can be taken back.
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeSeq = useRef(0);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [notice]);

  const removeSubgoal = (subId: string) => {
    if (!isAdmin) return;
    const sub = all.find((sg) => sg.id === subId);
    onOpenTodo(null);
    onOps([{ type: "subRemove", id: goal.id, subId }]);
    if (sub) {
      setNotice({
        key: `del-${sub.id}-${++noticeSeq.current}`,
        icon: "deleted",
        text: "Deleted",
        undo: [
          { type: "sub", id: goal.id, sub },
          { type: "subOrder", id: goal.id, ids: all.map((sg) => sg.id) },
        ],
      });
    }
  };

  const undoNotice = () => {
    if (!notice || !isAdmin) return;
    onOps(notice.undo);
    setNotice(null);
  };

  // Moving a to-do to another goal: drop it on the strip that appears at the
  // top while dragging, and a list of goals opens to pick from.
  const otherGoals = useMemo(() => goals.filter((g) => g.id !== goal.id), [goals, goal.id]);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const moving = movingId ? all.find((sg) => sg.id === movingId) : undefined;

  const moveSubgoal = (sub: SubGoal, target: Goal) => {
    if (!isAdmin) return;
    setMovingId(null);
    onOpenTodo(null);
    // Added to the new goal before it leaves this one, in the same save, and
    // put at the top of its list there: it is what you are thinking about now.
    // Naming only this one keeps the rest of that list in its own order.
    onOps([
      { type: "sub", id: target.id, sub },
      { type: "subOrder", id: target.id, ids: [sub.id] },
      { type: "subRemove", id: goal.id, subId: sub.id },
    ]);
    setNotice({
      key: `move-${sub.id}-${++noticeSeq.current}`,
      icon: "moved",
      text: `Moved to ${target.task}`,
      undo: [
        { type: "sub", id: goal.id, sub },
        { type: "subOrder", id: goal.id, ids: all.map((sg) => sg.id) },
        { type: "subRemove", id: target.id, subId: sub.id },
      ],
    });
  };

  const done = finished.length;
  const progress = all.length ? (done / all.length) * 100 : 0;
  const activeCount = subgoals.filter((sg) => sg.active).length;
  const goalCd = goal.deadline ? formatCountdown(goal.deadline) : null;

  const sync: Record<SyncState, { text: string; cls: string }> = {
    synced: { text: "● SYNCED", cls: "text-emerald-600" },
    syncing: { text: "◌ SYNCING", cls: "text-amber-400 motion-safe:animate-pulse" },
    unsaved: { text: "○ QUEUED", cls: "text-zinc-500" },
    error: { text: "! UNSENT_KEPT_ON_DEVICE", cls: "text-red-400" },
    rejected: { text: "! ADMIN_KEY_REJECTED", cls: "text-red-400" },
    stale: { text: "○ NOT_REFRESHED · RETRYING", cls: "text-yellow-500/80" },
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      data-sheet
      className="fixed inset-0 z-[600] flex items-end md:items-center justify-center md:p-4"
    >
      <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={onClose} />

      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="pwa-sheet relative bg-[#0a0a0a] border border-zinc-800 w-full md:max-w-lg h-[92dvh] md:h-auto md:max-h-[85vh] overflow-hidden font-mono z-[610] flex flex-col"
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 z-[620] text-zinc-500 hover:text-emerald-400 transition-colors bg-[#0a0a0a]/80 backdrop-blur-sm rounded-full p-1"
        >
          <X size={20} />
        </button>

        {/* header */}
        <div className="px-5 pt-5 border-b border-zinc-800 shrink-0">
          {editingTitle && isAdmin ? (
            <div className="flex items-center gap-2 mb-3 w-[90%]">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") {
                    setTitle(goal.task);
                    setEditingTitle(false);
                  }
                }}
                onBlur={() => {
                  setEditingTitle(false);
                  patch({ task: title });
                }}
                autoFocus
                className="flex-1 bg-black border border-zinc-800 px-3 py-2 text-lg font-bold uppercase tracking-tight text-white outline-none focus:border-emerald-500/50 font-mono"
              />
              <span className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                <Check size={16} />
              </span>
            </div>
          ) : (
            <h2
              onClick={startEditingTitle}
              className={`text-lg md:text-xl font-bold uppercase tracking-tight text-white leading-tight group flex items-start gap-2 mb-3 w-[90%] ${
                isAdmin ? "cursor-pointer hover:text-emerald-100" : ""
              }`}
            >
              <span className="break-words">{goal.task}</span>
              {isAdmin && (
                <Pencil size={14} className="opacity-0 group-hover:opacity-100 text-emerald-400 transition-opacity shrink-0 mt-1" />
              )}
            </h2>
          )}

          <div className="flex flex-wrap items-center gap-2 mb-4">
            {editingProject && isAdmin ? (
              <div className="flex items-center">
                <span className="flex items-center px-2 py-1 bg-black border border-zinc-800 border-r-0">
                  <Tag size={10} className="text-zinc-600" />
                </span>
                <input
                  type="text"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      setProject(goal.project);
                      setEditingProject(false);
                    }
                  }}
                  onBlur={() => {
                    setEditingProject(false);
                    patch({ project });
                  }}
                  autoFocus
                  className="bg-black border border-zinc-800 px-2 py-1 text-[10px] font-black uppercase text-emerald-400 outline-none focus:border-emerald-500/50 w-28 font-mono"
                />
              </div>
            ) : (
              <button
                onClick={startEditingProject}
                className={`flex items-center gap-2 ${chip} font-black group ${isAdmin ? `${chipHover} cursor-pointer` : "cursor-default"}`}
              >
                <Tag size={10} />
                {goal.project}
                {isAdmin && <Pencil size={8} className="opacity-0 group-hover:opacity-100 text-emerald-400 transition-opacity" />}
              </button>
            )}

            <span className={`flex items-center gap-2 ${chip} text-zinc-600`}>
              <Clock size={10} /> {goal.date}
            </span>

            {goal.private && (
              <span className={`flex items-center gap-2 ${chip} font-black`} title="Hidden unless the admin key is entered">
                <Lock size={10} /> Private
              </span>
            )}

            <span
              className={`flex items-center gap-2 px-2.5 py-1 border text-[10px] font-black uppercase ${
                goal.priority === "High"
                  ? "bg-red-500/10 text-red-400 border-red-500/30"
                  : goal.priority === "Medium"
                    ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/30"
                    : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
              }`}
            >
              <Activity size={10} /> {goal.priority}
            </span>

            {goalCd && goal.deadline && (
              <button
                onClick={() => {
                  if (!isAdmin) return;
                  setTab("info");
                  setShowDeadlineInput(true);
                }}
                title={fmtDateTime(goal.deadline)}
                className={`flex items-center gap-1.5 px-2.5 py-1 border text-[10px] font-bold font-mono ${
                  goalCd.overdue
                    ? "bg-red-500/10 text-red-400 border-red-500/30"
                    : goalCd.urgent
                      ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/30"
                      : "bg-zinc-900/50 text-zinc-500 border-zinc-800"
                }`}
              >
                {goalCd.overdue ? <AlertTriangle size={10} /> : <Timer size={10} />}
                {goalCd.text}
              </button>
            )}
          </div>

          <div className="flex -mb-px">
            {(
              [
                { key: "tasks", label: "To-dos", meta: subgoals.length ? `${subgoals.length}` : "" },
                { key: "done", label: "Done", meta: done ? `${done}` : "" },
                { key: "info", label: "Info", meta: "" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`relative px-4 py-2.5 text-[11px] font-black uppercase tracking-widest border-b-2 transition-colors ${
                  tab === t.key ? "text-emerald-400 border-emerald-500" : "text-zinc-600 border-transparent hover:text-zinc-400"
                }`}
              >
                {t.label}
                {t.key === "info" && !isAdmin && <Lock size={9} className="inline ml-1.5 -mt-0.5" />}
                {t.meta && (
                  <span className={`ml-2 font-mono ${tab === t.key ? "text-emerald-600" : "text-zinc-700"}`}>{t.meta}</span>
                )}
                {t.key === "tasks" && activeCount > 0 && (
                  <span className="absolute top-2 right-0 h-1.5 w-1.5 rounded-full bg-amber-400 motion-safe:animate-pulse" />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* body */}
        {/* The Mac's own scrollbar, not a custom-styled one: Safari on a
            computer scrolls a box with a styled scrollbar the slow way, and
            dragged rows inside it shimmered. The phone never styles it. */}
        <motion.div layoutScroll className="flex-1 overflow-y-auto overscroll-contain [color-scheme:dark]">
          {tab === "tasks" ? (
            <SortableList
              ids={subgoals.map((sg) => sg.id)}
              onReorder={reorderSubgoals}
              enabled={isAdmin && subgoals.length > 0}
              layout="list"
              swipeRows
              dropZoneId={otherGoals.length ? MOVE_ZONE : undefined}
              onDropZone={(id) => setMovingId(id)}
              onDragStateChange={setDraggingId}
              // What follows the pointer while a to-do is dragged: a copy of its
              // row, drawn above the window so the list can scroll under it.
              renderOverlay={(id) => {
                const sg = subgoals.find((s) => s.id === id);
                if (!sg) return null;
                return (
                  <div className="h-full flex items-start gap-1 p-2 pl-2.5 border border-emerald-500/60 bg-zinc-900 shadow-2xl shadow-black/70 cursor-grabbing font-mono">
                    <span className="shrink-0 h-9 w-9 grid place-items-center text-sm text-zinc-700">[&nbsp;]</span>
                    <span className="flex-1 min-w-0 py-1.5 pl-1 text-sm text-zinc-200 break-words leading-snug">{sg.text}</span>
                  </div>
                );
              }}
            >
            <div className="p-5">
              {isAdmin && otherGoals.length > 0 && (
                // Pinned to the top of the list while it scrolls, taking no
                // room until a drag begins.
                <div className="sticky top-0 z-30 h-0 -mx-5 -mt-5 mb-5">
                  <DropZone id={MOVE_ZONE} active={!!draggingId}>
                    {(isOver, ref) => (
                      <div
                        ref={ref}
                        className={`absolute inset-x-0 top-0 h-[72px] flex items-center justify-center gap-2 border-b-2 border-dashed text-[11px] font-black uppercase tracking-wider transition-all duration-150 ${
                          draggingId ? "opacity-100" : "opacity-0 pointer-events-none"
                        } ${
                          isOver
                            ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                            : "bg-[#0a0a0a]/95 border-emerald-500/30 text-emerald-500/70"
                        }`}
                      >
                        <ArrowRightLeft size={14} />
                        {isOver ? "Let go to pick a goal" : "Drop here to move to another goal"}
                      </div>
                    )}
                  </DropZone>
                </div>
              )}

              {all.length > 0 && (
                <div className="mb-5">
                  <div className="flex justify-between text-[10px] font-bold uppercase mb-2">
                    <span className="text-zinc-600">Progress</span>
                    <span className={done === all.length ? "text-emerald-400" : "text-zinc-500"}>
                      {Math.round(progress)}%
                    </span>
                  </div>
                  <div className="h-1 bg-zinc-900 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-emerald-500"
                      initial={false}
                      animate={{ width: `${progress}%` }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>
              )}

              {subgoals.length === 0 ? (
                <div className="text-zinc-700 text-sm py-10 text-center border border-dashed border-zinc-800 uppercase">
                  {done > 0 ? "All_Done" : "No_To-Dos_Yet"}
                  {isAdmin && (
                    <div className="mt-2 text-[10px] text-zinc-800 normal-case">
                      {done > 0 ? "Nothing left to do here." : "Add the first one below."}
                    </div>
                  )}
                </div>
              ) : (
                  <ul className="space-y-1">
                    {subgoals.map((sg) => (
                      <SubgoalItem
                        key={sg.id}
                        sg={sg}
                        isAdmin={isAdmin}
                        expanded={todoId === sg.id}
                        onToggleExpanded={() => onOpenTodo(todoId === sg.id ? null : sg.id)}
                        onChange={changeSubgoal}
                        onRemove={() => removeSubgoal(sg.id)}
                      />
                    ))}
                  </ul>
              )}

              {isAdmin && subgoals.length > 1 && (
                <div className="mt-3 text-[9px] text-zinc-800 uppercase tracking-wider">
                  <span className="md:hidden">Hold a to-do, then drag to move it (up to the top for another goal) · swipe left to delete</span>
                  <span className="hidden md:inline">Drag a to-do up or down to move it, to the top for another goal · drag it left to delete</span>
                </div>
              )}
            </div>
            </SortableList>
          ) : tab === "done" ? (
            <div className="p-5">
              {finished.length === 0 ? (
                <div className="text-zinc-700 text-sm py-10 text-center border border-dashed border-zinc-800 uppercase">
                  Nothing_Finished_Yet
                  <div className="mt-2 text-[10px] text-zinc-800 normal-case">
                    Ticked to-dos rest here for a day before they clear. Untick one to bring it back.
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-4 text-[10px] text-zinc-700 uppercase tracking-wider">
                    <CheckCheck size={12} className="text-emerald-700" />
                    Clears a day after you tick it · untick to bring back · swipe left to delete
                  </div>
                  <ul className="space-y-1">
                    {finished.map((sg) => {
                      const clearsAt = subClearsAt(sg);
                      return (
                        <li key={sg.id} className="border border-zinc-800">
                          <SwipeToDelete onDelete={() => removeSubgoal(sg.id)} disabled={!isAdmin} className="bg-[#0a0a0a]">
                          <div className="flex items-start gap-2 p-2.5 pl-2 bg-zinc-900/30">
                          <button
                            onClick={() => restoreSubgoal(sg)}
                            disabled={!isAdmin}
                            title="Untick to put it back on the list"
                            aria-label="Mark as not done"
                            className={`shrink-0 -my-1.5 -ml-1 h-9 w-9 grid place-items-center font-mono text-sm text-emerald-500 ${
                              isAdmin ? "cursor-pointer hover:text-zinc-500" : "cursor-default"
                            }`}
                          >
                            <span>[<span className="text-emerald-400">■</span>]</span>
                          </button>
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-mono text-zinc-600 line-through break-words leading-snug">
                              {sg.text}
                            </span>
                            <span className="block text-[10px] text-zinc-700 font-mono mt-1">
                              {clearsAt ? `clears in ${formatTimeLeft(clearsAt - now)}` : "clears within a day"}
                            </span>
                          </span>
                          </div>
                          </SwipeToDelete>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          ) : !isAdmin ? (
            <div className="p-5">
              <div className="border border-dashed border-zinc-800 py-12 px-6 text-center">
                <Lock size={20} className="mx-auto text-zinc-700 mb-4" />
                <div className="text-[11px] font-black uppercase tracking-[0.2em] text-zinc-500">Private</div>
                <p className="mt-3 text-xs text-zinc-700 leading-relaxed max-w-xs mx-auto">
                  Notes, deadline and priority for this goal are locked. Enter the admin key in the
                  menu to read them.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-5 space-y-5">
              {isAdmin && (
                <div>
                  <Label>Who can see this goal</Label>
                  <div className="flex gap-1">
                    <button
                      onClick={() => patch({ private: false })}
                      className={`flex-1 py-2 inline-flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider border transition-all ${
                        goal.private
                          ? "bg-zinc-900/30 text-zinc-600 border-zinc-800 hover:border-zinc-700 hover:text-zinc-500"
                          : "bg-emerald-500/20 text-emerald-400 border-emerald-500/50"
                      }`}
                    >
                      <Eye size={11} /> Anyone
                    </button>
                    <button
                      onClick={() => patch({ private: true })}
                      className={`flex-1 py-2 inline-flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider border transition-all ${
                        goal.private
                          ? "bg-zinc-100/10 text-zinc-100 border-zinc-400/50"
                          : "bg-zinc-900/30 text-zinc-600 border-zinc-800 hover:border-zinc-700 hover:text-zinc-500"
                      }`}
                    >
                      <Lock size={11} /> Only me
                    </button>
                  </div>
                  <p className="mt-2 text-[10px] text-zinc-700 leading-relaxed">
                    {goal.private
                      ? "This goal is left out of the page for anyone without the admin key, and it disappears here the moment you lock admin mode."
                      : "Everyone who opens the site can see this goal, though its notes stay private."}
                  </p>
                </div>
              )}

              {isAdmin && (
                <div>
                  <Label>Priority Level</Label>
                  <div className="flex gap-1">
                    {["Low", "Medium", "High"].map((p) => (
                      <button
                        key={p}
                        onClick={() => patch({ priority: p })}
                        className={`flex-1 py-2 text-[10px] font-black uppercase tracking-wider border transition-all ${
                          goal.priority === p
                            ? p === "High"
                              ? "bg-red-500/20 text-red-400 border-red-500/50"
                              : p === "Medium"
                                ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/50"
                                : "bg-emerald-500/20 text-emerald-400 border-emerald-500/50"
                            : "bg-zinc-900/30 text-zinc-600 border-zinc-800 hover:border-zinc-700 hover:text-zinc-500"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <Label>Description</Label>
                {editingDescription && isAdmin ? (
                  <div className="space-y-2">
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Add a description..."
                      autoFocus
                      onKeyDown={(e) => {
                        // ⌘+Enter saves, Escape puts back what was there.
                        if (isSaveCombo(e)) {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === "Escape") {
                          descriptionCancelled.current = true;
                          setDescription(goal.description ?? "");
                          setEditingDescription(false);
                        } else {
                          continueList(e, setDescription);
                        }
                      }}
                      onBlur={() => {
                        if (descriptionCancelled.current) return;
                        setEditingDescription(false);
                        patch({ description });
                      }}
                      className="w-full bg-black border border-zinc-800 px-3 py-2.5 text-sm text-zinc-300 outline-none focus:border-emerald-500/50 resize-y min-h-[6rem] font-mono placeholder:text-zinc-700"
                    />
                    <p className="text-[10px] text-zinc-600 font-mono">{FORMAT_HINT}</p>
                    <button
                      onClick={() => {
                        setEditingDescription(false);
                        patch({ description });
                      }}
                      className="px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold uppercase hover:bg-emerald-500/20 transition-colors"
                    >
                      Done
                    </button>
                  </div>
                ) : goal.description ? (
                  <div
                    onClick={startEditingDescription}
                    className={`relative text-sm text-zinc-400 leading-relaxed p-3 pr-6 bg-zinc-900/30 border border-zinc-800 group ${
                      isAdmin ? "cursor-pointer hover:border-zinc-700 transition-colors" : ""
                    }`}
                  >
                    <RichText text={goal.description} />
                    {isAdmin && <Pencil size={10} className="absolute top-3 right-2.5 opacity-0 group-hover:opacity-100 text-emerald-400 transition-opacity" />}
                  </div>
                ) : isAdmin ? (
                  <button
                    onClick={startEditingDescription}
                    className="w-full p-3 border border-dashed border-zinc-800 text-zinc-700 hover:border-emerald-500/30 hover:text-emerald-400 text-[10px] font-bold uppercase transition-colors"
                  >
                    + Add description
                  </button>
                ) : (
                  <div className="p-3 border border-zinc-800 text-zinc-700 text-sm italic">No description</div>
                )}
              </div>

              <div>
                <Label>Deadline</Label>
                {showDeadlineInput && isAdmin ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1">
                      {DEADLINE_PRESETS.map((p) => (
                        <button key={p.label} onClick={() => patch({ deadline: hoursFromNow(p.hours) })} className={`${chip} ${chipHover}`}>
                          +{p.label}
                        </button>
                      ))}
                    </div>
                    <DateTimeInput
                      type="datetime-local"
                      value={goal.deadline || ""}
                      onChange={(v) => patch({ deadline: v })}
                      className="w-full bg-black border border-zinc-800 px-3 py-2.5 text-sm outline-none focus:border-emerald-500/50 text-zinc-300 font-mono"
                    />
                    {goal.deadline && <div className="text-[10px] text-zinc-600 font-mono">{fmtDateTime(goal.deadline, true)}</div>}
                    <div className="flex gap-2">
                      <button
                        onClick={() => setShowDeadlineInput(false)}
                        className="flex-1 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold uppercase hover:bg-emerald-500/20 transition-colors"
                      >
                        Done
                      </button>
                      <button
                        onClick={() => {
                          patch({ deadline: "" });
                          setShowDeadlineInput(false);
                        }}
                        className="px-3 py-1.5 bg-red-500/10 border border-red-500/30 text-red-400 text-[10px] font-bold uppercase hover:bg-red-500/20 transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                ) : goal.deadline && goalCd ? (
                  <div
                    onClick={() => isAdmin && setShowDeadlineInput(true)}
                    className={`p-3 border group transition-colors ${
                      goalCd.overdue
                        ? "bg-red-500/10 border-red-500/30"
                        : goalCd.urgent
                          ? "bg-yellow-500/10 border-yellow-500/30"
                          : "bg-zinc-900/30 border-zinc-800"
                    } ${isAdmin ? "cursor-pointer hover:border-zinc-700" : ""}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        {goalCd.overdue ? (
                          <AlertTriangle size={16} className="text-red-400" />
                        ) : (
                          <Timer size={16} className={goalCd.urgent ? "text-yellow-400" : "text-emerald-400"} />
                        )}
                        <span
                          className={`text-sm font-bold font-mono ${
                            goalCd.overdue ? "text-red-400" : goalCd.urgent ? "text-yellow-400" : "text-emerald-400"
                          }`}
                        >
                          {goalCd.text}
                        </span>
                        <span className="text-[10px] text-zinc-600 uppercase">{goalCd.overdue ? "overdue" : "remaining"}</span>
                      </div>
                      {isAdmin && <Pencil size={12} className="text-zinc-700 opacity-0 group-hover:opacity-100 transition-opacity" />}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono">{fmtDateTime(goal.deadline)}</div>
                  </div>
                ) : isAdmin ? (
                  <button
                    onClick={() => setShowDeadlineInput(true)}
                    className="w-full p-3 border border-dashed border-zinc-800 text-zinc-700 hover:border-emerald-500/30 hover:text-emerald-400 text-[10px] font-bold uppercase transition-colors flex items-center justify-center gap-2"
                  >
                    <Timer size={12} /> Add deadline
                  </button>
                ) : (
                  <div className="p-3 border border-zinc-800 text-zinc-700 text-sm italic">No deadline set</div>
                )}
              </div>

              <DeviceReminders adminKey={adminKey} />

              <div className="text-[10px] text-zinc-800 font-mono pt-2">REF_{goal.id}</div>
            </div>
          )}
        </motion.div>

        {/* Picking the goal a to-do moves to. */}
        <AnimatePresence>
          {moving && isAdmin && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-[640] flex flex-col bg-black/80 backdrop-blur-sm"
              onClick={() => setMovingId(null)}
            >
              <motion.div
                initial={{ y: 24, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 24, opacity: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                onClick={(e) => e.stopPropagation()}
                className="mt-auto max-h-[75%] flex flex-col bg-[#0a0a0a] border-t border-emerald-500/30"
              >
                <div className="px-5 pt-4 pb-3 border-b border-zinc-800">
                  <div className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-500/80 mb-1">Move to</div>
                  <div className="text-sm font-mono text-zinc-300 line-clamp-2 break-words">{moving.text}</div>
                </div>
                <ul className="flex-1 overflow-y-auto overscroll-contain divide-y divide-zinc-900">
                  {otherGoals.map((g) => {
                    const open = (g.subgoals ?? []).filter((sg) => !sg.completed).length;
                    return (
                      <li key={g.id}>
                        <button
                          onClick={() => moveSubgoal(moving, g)}
                          className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-emerald-500/5 active:bg-emerald-500/10 transition-colors"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block font-bold uppercase tracking-tight text-zinc-100 truncate">{g.task}</span>
                            <span className="flex items-center gap-1.5 text-[10px] text-zinc-600 uppercase">
                              <Tag size={9} /> {g.project}
                              {g.private && <><Lock size={9} className="ml-1" /> Private</>}
                            </span>
                          </span>
                          <span className="text-[10px] font-mono text-zinc-600 shrink-0">{open} open</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button
                  onClick={() => setMovingId(null)}
                  className="pwa-sheet-bottom shrink-0 px-5 py-3.5 border-t border-zinc-800 text-[11px] font-black uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
                >
                  Cancel
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* A small pill outside the window, so it never covers the list:
            centred in the strip above the sheet on a phone (the menu button
            steps aside while a sheet is open), under the window on a computer.
            It drops in from the edge it sits against and floats back out. */}
        {typeof document !== "undefined" &&
          createPortal(
            <AnimatePresence>
              {notice && isAdmin && (() => {
                const from = window.matchMedia("(min-width: 768px)").matches ? 16 : -16;
                return (
                  <motion.div
                    key={notice.key}
                    initial={{ opacity: 0, y: from, scale: 0.92, filter: "blur(6px)" }}
                    animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                    exit={{
                      opacity: 0,
                      y: from * 0.6,
                      scale: 0.96,
                      filter: "blur(4px)",
                      transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
                    }}
                    transition={{
                      type: "spring",
                      stiffness: 420,
                      damping: 28,
                      opacity: { duration: 0.2, ease: "easeOut" },
                      filter: { duration: 0.25, ease: "easeOut" },
                    }}
                    role="status"
                    className="fixed left-1/2 -translate-x-1/2 top-[4dvh] -translate-y-1/2 md:top-auto md:bottom-14 md:translate-y-0 z-[700] flex items-center h-9 pl-3.5 pr-1 rounded-full bg-zinc-900/90 backdrop-blur-md border border-emerald-500/50 shadow-[0_8px_30px_rgba(0,0,0,0.5),0_0_24px_rgba(16,185,129,0.15)] text-xs font-mono"
                  >
                    {notice.icon === "moved" ? (
                      <ArrowRightLeft size={12} className="shrink-0 text-zinc-500" />
                    ) : (
                      <Trash2 size={12} className="shrink-0 text-zinc-500" />
                    )}
                    <span className="pl-2 pr-2 text-zinc-300 whitespace-nowrap truncate max-w-[52vw] md:max-w-xs">{notice.text}</span>
                    <button
                      onClick={undoNotice}
                      className="shrink-0 h-7 px-3 rounded-full text-emerald-400 font-bold uppercase tracking-wider hover:bg-emerald-500/10 active:bg-emerald-500/20 transition-colors"
                    >
                      Undo
                    </button>
                  </motion.div>
                );
              })()}
            </AnimatePresence>,
            document.body
          )}

        {/* footer */}
        {isAdmin && (
          <div className="pwa-sheet-bottom p-4 md:p-5 border-t border-zinc-800 space-y-2.5 shrink-0 bg-[#0a0a0a]">
            {tab !== "info" && tab === "tasks" && (
              <div className="flex gap-2">
                <AutoGrowText
                  inputRef={newTodoRef}
                  placeholder="$ add a to-do..."
                  value={newSubgoal}
                  onChange={setNewSubgoal}
                  onSubmit={addSubgoal}
                  maxLines={5}
                  enterKeyHint="enter"
                  aria-label="New to-do"
                  className="flex-1 min-w-0 bg-black border border-zinc-800 px-3 py-2 text-sm outline-none focus:border-emerald-500/50 text-zinc-300 placeholder:text-zinc-700 font-mono"
                />
                <button
                  onClick={addSubgoal}
                  aria-label="Add to-do"
                  className="self-end px-3 py-2 bg-zinc-900 border border-zinc-800 text-zinc-600 hover:text-emerald-400 hover:border-emerald-500/30 transition-colors font-mono text-sm"
                >
                  [+]
                </button>
              </div>
            )}
            <div className="flex items-center justify-between text-[10px] font-bold font-mono uppercase tracking-wider">
              <span className={sync[syncState].cls}>{sync[syncState].text}</span>
              {syncState === "error" ? (
                <button onClick={onRetrySync} className="text-red-400 hover:text-red-300 underline underline-offset-2">
                  Retry now
                </button>
              ) : syncState === "rejected" ? (
                // Retrying with the same key is refused again. Kept here, it
                // sends itself once the key is put right.
                <span className="text-red-400/80 text-right">Lock, re-enter key, unlock</span>
              ) : (
                <span className="text-zinc-800">Saves by itself</span>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
