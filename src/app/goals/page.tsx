"use client";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Tag, Clock, Activity, Hash, Box, Trash2, Plus, Terminal, ListChecks, Timer, ArrowUpDown, Lock, Snail, Plane, Keyboard } from "lucide-react";
import { AddGoalForm } from "@/components/AddGoalForm";
import { GoalDetailModal } from "@/components/GoalDetailModal";
import { GoalBoard } from "@/components/GoalBoard";
import { RichText } from "@/components/RichText";
import {
  type Goal, type GoalOp, type SubGoal,
  DONE_TTL_MS, activeSubgoals, withoutPrivateSubs, withoutSubLinks, formatClock, formatCountdown, subCountdown, timerEndsAt, timerRemaining, timerRunning,
} from "@/lib/goals";
import { useGoalSync, type SyncState } from "@/lib/useGoalSync";
import { playChime, sendNotification } from "@/lib/notify";
import { useLocalReminders } from "@/lib/useLocalReminders";
import { SortableList, useSortableItem } from "@/components/Sortable";
import { ensurePush } from "@/lib/push";
import { isPageKey } from "@/lib/keys";
import { goalHref, opensElsewhere } from "@/lib/goalUrl";
import { useGoalUrl } from "@/lib/useGoalUrl";

const BASE_TITLE = "GOALS";

/** Every button in the row under the search box: one size for all of them. */
const headerBtn =
  "flex items-center justify-center gap-1.5 px-4 py-2.5 sm:min-w-[8.5rem] text-[11px] sm:text-sm font-bold uppercase border transition-colors";

interface GoalItemProps {
  g: Goal;
  isAdmin: boolean;
  nukeGoal: (id: string) => void;
  onOpen: (id: string) => void;
}

const GoalItem = ({ g, isAdmin, nukeGoal, onOpen }: GoalItemProps) => {
  const { handle, setNodeRef, style, isDragging, enabled: canDrag } = useSortableItem(g.id);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 4000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  const subgoals: SubGoal[] = g.subgoals ?? [];
  const doneCount = subgoals.filter((s) => s.completed).length;
  const active = activeSubgoals(g);
  const running = subgoals.find((s) => timerRunning(s.timer));
  // Open to-dos whose due time has passed. The page redraws every minute, so
  // the sticker turns up on its own once one runs late.
  const overdue = subgoals.filter((s) => !s.completed && subCountdown(s)?.overdue);

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...handle}
      onClick={() => onOpen(g.id)}
      className={`group bg-[#0a0a0a] border p-8 transition-colors shadow-xl relative overflow-hidden cursor-pointer ${
        isDragging ? "border-emerald-500 shadow-2xl shadow-black/60" : ""
      } ${
        active.length ? "border-amber-500/25 hover:border-amber-400" : "border-zinc-800 hover:border-emerald-500"
      }`}
    >
      {active.length > 0 && <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-amber-400/80" />}

      {isAdmin && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirmDelete) nukeGoal(g.id);
            else setConfirmDelete(true);
          }}
          title={confirmDelete ? "Click again to delete" : "Delete goal"}
          className={`absolute top-4 right-4 z-20 transition-colors ${
            confirmDelete
              ? "text-red-500 text-[10px] font-black uppercase tracking-wider border border-red-500/50 bg-red-500/10 px-2 py-1"
              : "text-zinc-800 hover:text-red-500"
          }`}
        >
          {confirmDelete ? "Delete?" : <Trash2 size={18} />}
        </button>
      )}
      <div className="absolute top-0 right-0 p-2 opacity-10 group-hover:opacity-100 transition-opacity">
        <Hash size={12} className="text-emerald-500" />
      </div>

      <div className="flex flex-wrap items-start gap-2 mb-8 mt-2">
        <div className="inline-flex flex-none items-center gap-2 px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded text-zinc-500 text-[10px] font-black uppercase tracking-widest group-hover:border-emerald-500/30 group-hover:text-emerald-500 transition-colors w-fit max-w-full">
          <Tag size={10} />
          <span className="whitespace-normal break-words">{g.project}</span>
        </div>
        {overdue.length > 0 && (
          <div
            title={`Overdue: ${overdue.map((s) => s.text).join(", ")}`}
            className="relative z-20 inline-flex flex-none items-center gap-1.5 px-2 py-0.5 -rotate-2 bg-orange-300/[0.07] text-orange-200/70 border border-orange-300/20 rounded-full text-[10px] font-bold lowercase tracking-wider"
          >
            <Snail size={11} />
            {overdue.length > 1 ? `${overdue.length} running late` : "running late"}
          </div>
        )}
        {g.private && (
          <div
            title="Only visible with the admin key"
            className="relative z-20 inline-flex flex-none items-center gap-1.5 px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded text-zinc-500 text-[10px] font-black uppercase tracking-widest"
          >
            <Lock size={10} />
            Private
          </div>
        )}
        <div className="flex items-center gap-2 text-zinc-700 text-[10px] font-bold whitespace-nowrap ml-auto">
          <Clock size={12} /> {g.date}
        </div>
      </div>

      <div className="mb-4">
        <h3 className="text-xl md:text-2xl font-bold uppercase tracking-tight text-zinc-100 group-hover:text-white transition-colors leading-tight break-words">
          {/* A real link stretched over the whole card, so it can be opened in a
              new tab or copied. A plain click still opens the goal in place.
              It lets go while the card is dragged: the click that ends a drag
              would otherwise follow it. */}
          <a
            href={goalHref(g.id)}
            draggable={false}
            onClick={(e) => {
              if (opensElsewhere(e)) e.stopPropagation();
              else e.preventDefault();
            }}
            // Enter opens the link; on the card itself it picks the card up.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.stopPropagation();
            }}
            className={`after:absolute after:inset-0 after:z-10 after:content-[''] ${isDragging ? "pointer-events-none" : ""}`}
          >
            {g.task}
          </a>
        </h3>
      </div>

      {isAdmin && g.description && (
        // Links in the description sit above the card's own.
        <div className="text-sm text-zinc-600 mb-6 leading-relaxed max-h-[3.25em] overflow-hidden [&_a]:relative [&_a]:z-20">
          <RichText text={g.description} />
        </div>
      )}

      {g.deadline && (
        <div className="mb-6">
          {(() => {
            const countdown = formatCountdown(g.deadline);
            return (
              <div className={`flex items-center gap-2 text-xs font-bold ${
                countdown.overdue ? "text-red-400" : countdown.urgent ? "text-yellow-400" : "text-zinc-500"
              }`}>
                <Timer size={14} />
                <span>{countdown.text}</span>
              </div>
            );
          })()}
        </div>
      )}

      {active.length > 0 && (
        <div className="mb-6 flex items-start gap-2.5">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)] motion-safe:animate-pulse" />
          <div className="min-w-0 flex-1">
            <div className="text-[9px] font-black uppercase tracking-widest text-amber-500/80 mb-0.5">Working on</div>
            <div className="text-xs text-zinc-400 truncate">
              {active[0].text}
              {active.length > 1 && <span className="text-zinc-600"> +{active.length - 1} more</span>}
            </div>
          </div>
          {running?.timer && (
            <span className="text-[11px] font-bold font-mono text-amber-300 motion-safe:animate-pulse shrink-0">
              {formatClock(timerRemaining(running.timer))}
            </span>
          )}
        </div>
      )}

      {subgoals.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase mb-2">
            <span className="flex items-center gap-1.5 text-zinc-600">
              <ListChecks size={12} />
              To-dos
            </span>
            <span className={doneCount === subgoals.length ? 'text-emerald-400' : 'text-zinc-600'}>
              {doneCount}/{subgoals.length}
            </span>
          </div>
          <div className="h-1 bg-zinc-900 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${(doneCount / subgoals.length) * 100}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex justify-between items-center border-t border-zinc-900 pt-6">
        <div className={`flex items-center gap-2 px-3 py-1 rounded text-[10px] font-black uppercase tracking-wider border ${
          g.priority === 'High'
            ? 'bg-red-500/10 text-red-500 border-red-500/20'
            : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
        }`}>
          <Activity size={10} />
          Lvl_{g.priority}
        </div>
        <span className="text-[10px] text-zinc-800 font-mono">REF_{g.id}</span>
      </div>
    </div>
  );
};

/** The keys the page answers to, listed under the goals. `admin` ones only work unlocked. */
const SHORTCUTS: { title: string; keys: { keys: string[]; does: string; admin?: boolean }[] }[] = [
  {
    title: "Goals page",
    keys: [
      { keys: ["N"], does: "New goal", admin: true },
      { keys: ["/"], does: "Search" },
      { keys: ["B"], does: "Cards or board" },
    ],
  },
  {
    title: "Inside a goal",
    keys: [
      { keys: ["1", "2", "3"], does: "To-dos, Done, Info" },
      { keys: ["N"], does: "Add a to-do", admin: true },
      { keys: ["Esc"], does: "Close" },
    ],
  },
  {
    title: "While typing",
    keys: [
      { keys: ["⌘/Ctrl", "Enter"], does: "Save" },
      { keys: ["Esc"], does: "Cancel or close the form" },
    ],
  },
];

const SYNC_CHIP: Record<SyncState, { text: string; cls: string }> = {
  synced: { text: "● SYNCED", cls: "text-emerald-600 border-emerald-500/20" },
  syncing: { text: "◌ SYNCING", cls: "text-amber-400 border-amber-500/30 motion-safe:animate-pulse" },
  unsaved: { text: "○ QUEUED", cls: "text-zinc-500 border-zinc-800" },
  error: { text: "! UNSENT_KEPT_ON_DEVICE", cls: "text-red-400 border-red-500/30" },
  rejected: { text: "! ADMIN_KEY_REJECTED", cls: "text-red-400 border-red-500/30" },
  stale: { text: "○ NOT_REFRESHED · RETRYING", cls: "text-yellow-500/80 border-yellow-500/25" },
};

export default function DirectiveLog() {
  const [search, setSearch] = useState("");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAddGoalModalOpen, setIsAddGoalModalOpen] = useState(false);
  // The open goal lives in the address: /goals?goal=<id>. A tapped reminder
  // lands here the same way.
  const { goalId: selectedId, todoId, openGoal, openTodo, closeGoal } = useGoalUrl();
  const [, forceUpdate] = useState(0);
  const [sortBy, setSortBy] = useState<"custom" | "newest">("custom");
  // Cards, or every goal's to-dos on one departures board. Remembered per device.
  const [view, setView] = useState<"cards" | "board">("cards");
  const chooseView = useCallback((next: "cards" | "board") => {
    setView(next);
    try {
      window.localStorage.setItem("goals_view", next);
    } catch {}
  }, []);

  const { goals, loading, loadFailed, syncState, queueOps, retrySync, refresh } = useGoalSync(password, isAdmin);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedKey = window.localStorage.getItem("goals_admin_key") || "";
    const savedMode = window.localStorage.getItem("goals_admin_mode") === "1";
    setPassword(savedKey);
    setIsAdmin(!!savedKey && savedMode);
    try {
      if (window.localStorage.getItem("goals_view") === "board") setView("board");
    } catch {}

    const keyHandler = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string") {
        setPassword(detail);
        if (!detail) {
          setIsAdmin(false);
        }
      }
    };

    const modeHandler = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      setIsAdmin(Boolean(detail));
    };

    window.addEventListener("goals-admin-key", keyHandler as EventListener);
    window.addEventListener("goals-admin-mode", modeHandler as EventListener);

    return () => {
      window.removeEventListener("goals-admin-key", keyHandler as EventListener);
      window.removeEventListener("goals-admin-mode", modeHandler as EventListener);
    };
  }, []);

  // With the page already open, a tapped reminder arrives as an event from the
  // service worker instead.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id === "string") openGoal(id);
    };
    window.addEventListener("open-goal", onOpen);
    return () => window.removeEventListener("open-goal", onOpen);
  }, [openGoal]);

  useLocalReminders(goals, isAdmin);

  // Every start, put this device's push subscription back if the browser
  // dropped it. Silent: it never prompts, it only repairs what was already
  // allowed, so reminders stop looking as if they switch themselves off.
  useEffect(() => {
    if (!isAdmin || !password) return;
    ensurePush(password).catch(() => {});
  }, [isAdmin, password]);

  useEffect(() => {
    if (!password && isAdmin) {
      setIsAdmin(false);
    }
  }, [password, isAdmin]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("goals_admin_mode", isAdmin ? "1" : "0");
  }, [isAdmin]);

  // Every running time-box on the page, with the moment it runs out.
  const runningTimers = useMemo(() => {
    const out: { key: string; endsAt: number; sub: string; task: string }[] = [];
    for (const g of goals) {
      for (const sg of g.subgoals ?? []) {
        if (sg.timer?.startedAt && !sg.completed) {
          out.push({
            key: `${g.id}:${sg.id}:${sg.timer.startedAt}`,
            endsAt: timerEndsAt(sg.timer),
            sub: sg.text,
            task: g.task,
          });
        }
      }
    }
    return out;
  }, [goals]);

  // Refresh countdowns: every second while a time-box runs, otherwise every minute.
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const step = () => {
      const live = runningTimers.some((t) => t.endsAt > Date.now());
      timeout = setTimeout(() => {
        forceUpdate((n) => n + 1);
        step();
      }, live ? 1000 : 60000);
    };
    step();
    return () => clearTimeout(timeout);
  }, [runningTimers]);

  // Chime and notify the moment a time-box runs out, even from another tab.
  const firedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const announce = (t: { key: string; sub: string; task: string }) => {
      if (firedRef.current.has(t.key)) return;
      firedRef.current.add(t.key);
      playChime("work");
      sendNotification("Time-box finished", `${t.sub} — ${t.task}`, "/goals/icon.png");
    };

    const timeouts: ReturnType<typeof setTimeout>[] = [];
    for (const t of runningTimers) {
      if (firedRef.current.has(t.key)) continue;
      const ms = t.endsAt - Date.now();
      if (ms <= 0) {
        // Ran out while this page was open: announce it. Older than that (a
        // timer that ended before the page loaded) is marked as already seen.
        if (ms > -2000) announce(t);
        else firedRef.current.add(t.key);
        continue;
      }
      timeouts.push(setTimeout(() => announce(t), ms));
    }
    return () => timeouts.forEach(clearTimeout);
  }, [runningTimers]);

  // Finished sub-tasks clear themselves a day after they were ticked, so a goal
  // shows what is left to do rather than a growing pile of done. Anything that
  // was ticked before this existed gets its day from the first time it is seen.
  useEffect(() => {
    if (!isAdmin) return;

    const sweep = () => {
      const ops: GoalOp[] = [];
      const now = Date.now();
      for (const g of goals) {
        for (const sg of g.subgoals ?? []) {
          if (!sg.completed) continue;
          if (!sg.completedAt) {
            ops.push({ type: "sub", id: g.id, sub: { ...sg, completedAt: new Date().toISOString() } });
          } else if (now - Date.parse(sg.completedAt) > DONE_TTL_MS) {
            ops.push({ type: "subRemove", id: g.id, subId: sg.id });
          }
        }
      }
      if (ops.length) queueOps(ops);
    };

    sweep();
    const i = setInterval(sweep, 5 * 60 * 1000);
    return () => clearInterval(i);
  }, [goals, isAdmin, queueOps]);

  // Put the live countdown in the browser tab.
  useEffect(() => {
    const next = runningTimers.filter((t) => t.endsAt > Date.now()).sort((a, b) => a.endsAt - b.endsAt)[0];
    if (!next) {
      document.title = BASE_TITLE;
      return;
    }
    const paint = () => {
      const left = (next.endsAt - Date.now()) / 1000;
      document.title = left > 0 ? `${formatClock(left)} · ${next.sub}` : `Time's up · ${next.sub}`;
    };
    paint();
    const i = setInterval(paint, 1000);
    // The title is not restored here: this cleanup also runs when you navigate
    // away, and it would overwrite the next page's title.
    return () => clearInterval(i);
  }, [runningTimers]);

  // Locking admin mode hides private goals at once, even though the browser
  // already holds them. Without the key the server never sends them at all.
  const visible = isAdmin ? goals : goals.filter((g) => !g.private).map(withoutPrivateSubs).map(withoutSubLinks);

  // A goal deleted on another device simply stops rendering its window.
  const selectedGoal = selectedId ? visible.find((g) => g.id === selectedId) : undefined;

  // Keys for the page while no window is open: N for a new goal, / to search,
  // B to switch between the cards and the board.
  const windowOpen = !!selectedGoal || isAddGoalModalOpen;
  useEffect(() => {
    if (windowOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isPageKey(e)) return;
      const key = e.key.toLowerCase();
      if (key === "n" && isAdmin) {
        e.preventDefault();
        setIsAddGoalModalOpen(true);
      } else if (key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (key === "b") {
        chooseView(view === "board" ? "cards" : "board");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [windowOpen, isAdmin, view, chooseView]);

  const filtered = visible.filter(g =>
    g.task?.toLowerCase().includes(search.toLowerCase()) ||
    g.project?.toLowerCase().includes(search.toLowerCase())
  );

  const sortedGoals = [...filtered].sort((a, b) =>
    sortBy === "newest" ? new Date(b.date).getTime() - new Date(a.date).getTime() : 0
  );

  // Dragging is only honest while the shown order is the stored one.
  const canRearrange = isAdmin && view === "cards" && sortBy === "custom" && search.trim() === "";

  const reorderGoals = (ids: string[]) => {
    if (!canRearrange) return;
    // Goals are shown newest first and stored oldest first.
    queueOps([{ type: "order", ids: [...ids].reverse() }]);
  };

  const nukeGoal = (idToDelete: string) => {
    if (!isAdmin) return;
    if (selectedId === idToDelete) closeGoal();
    queueOps([{ type: "remove", id: idToDelete }]);
  };

  const addGoal = (goal: Goal) => queueOps([{ type: "add", goal }]);

  const handleOps = (ops: GoalOp[]) => queueOps(ops);

  return (
    <main className="relative min-h-screen bg-[#0d0d0d] text-[#f4f4f5] font-mono overflow-hidden px-4 py-12 pt-14 md:p-24">
      <div className="tv-static fixed inset-0 opacity-[0.03] pointer-events-none" />

      {/* HAZARD BARS */}
      <div className="fixed inset-x-0 top-0 h-[28px] bg-emerald-500 z-[150] flex items-center overflow-hidden border-b-2 border-black">
        <motion.div animate={{ x: [0, -1000] }} transition={{ repeat: Infinity, duration: 20, ease: "linear" }} className="flex whitespace-nowrap text-[12px] font-black text-black tracking-[2em]">
          {[...Array(10)].map((_, i) => <span key={i}>UNDER CONSTRUCTION // MEN AT WORK //</span>)}
        </motion.div>
      </div>
      <div className="fixed inset-x-0 bottom-0 h-[28px] bg-emerald-500 z-[150] flex items-center overflow-hidden border-t-2 border-black">
        <motion.div animate={{ x: [-1000, 0] }} transition={{ repeat: Infinity, duration: 20, ease: "linear" }} className="flex whitespace-nowrap text-[12px] font-black text-black tracking-[2em]">
          {[...Array(10)].map((_, i) => <span key={i}>UNDER CONSTRUCTION // MEN AT WORK //</span>)}
        </motion.div>
      </div>

      <header className="relative z-10 mb-10 md:mb-20 py-6 md:py-10">
        <div className="flex flex-col mb-6 md:mb-10 select-none">
          <h1 className="text-5xl md:text-8xl font-black tracking-tighter text-white leading-[0.85] md:leading-[0.8]">
            TASK
          </h1>
          <h2 className="text-5xl md:text-8xl font-black tracking-tighter text-zinc-700 uppercase leading-[0.85] md:leading-[0.8]">
            _FORGE.
          </h2>
        </div>

        <div className="text-zinc-600 mb-6 md:mb-10 text-[10px] md:text-sm font-black uppercase tracking-wider">
          <div className="flex items-center gap-3 flex-wrap">
            <Terminal size={12} className="shrink-0" />
            <span className="hidden md:inline">Click the top-left menu to open file explorer</span>
            <span className="md:hidden">Tap menu for file explorer</span>
            {canRearrange && (
              <span className="text-[9px] text-zinc-700 normal-case tracking-normal hidden sm:inline">
                Drag a card to reorder
              </span>
            )}
            {isAdmin && syncState !== "synced" && (
              <span className={`px-2 py-0.5 border text-[9px] font-bold ${SYNC_CHIP[syncState].cls}`}>
                {SYNC_CHIP[syncState].text}
              </span>
            )}
          </div>
        </div>

        <div className="relative max-w-md">
          <input
            ref={searchRef}
            type="text"
            placeholder="grep -i 'goals log'..."
            className="w-full bg-transparent border-b-2 border-zinc-900 px-0 py-2 text-sm font-black outline-none focus:border-emerald-400 transition-all uppercase placeholder:text-zinc-800 text-emerald-400"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-6">
          {/* left: how the goals are ordered */}
          <div className="grid grid-cols-2 sm:flex sm:items-center w-full sm:w-auto">
            {(
              [
                { value: "custom", label: "Custom" },
                { value: "newest", label: "Newest" },
              ] as const
            ).map((option, index) => (
              <button
                key={option.value}
                onClick={() => setSortBy(option.value)}
                className={`${headerBtn} ${index === 0 ? "" : "border-l-0"} ${
                  sortBy === option.value
                    ? "bg-emerald-700/30 text-emerald-400 border-emerald-500/30"
                    : "bg-zinc-900/30 text-zinc-600 border-zinc-800 hover:bg-zinc-800/50 hover:text-zinc-400"
                }`}
              >
                {index === 0 && <ArrowUpDown size={12} className="hidden sm:block" />}
                {option.label}
              </button>
            ))}
          </div>

          {/* right: the board, and a new goal -- same size, side by side */}
          <div className={`grid ${isAdmin ? "grid-cols-2" : "grid-cols-1"} sm:flex sm:items-center gap-2 w-full sm:w-auto`}>
            <button
              onClick={() => chooseView(view === "board" ? "cards" : "board")}
              aria-pressed={view === "board"}
              title={view === "board" ? "Back to cards" : "All to-dos on a departures board"}
              className={`${headerBtn} ${
                view === "board"
                  ? "bg-yellow-500/15 text-yellow-400 border-yellow-500/40"
                  : "bg-zinc-900/30 text-zinc-500 border-zinc-800 hover:bg-zinc-800/50 hover:text-yellow-400"
              }`}
            >
              <Plane size={12} className="-rotate-45" />
              Board
            </button>
            {isAdmin && (
              <button
                onClick={() => setIsAddGoalModalOpen(true)}
                className={`${headerBtn} bg-emerald-700/30 text-emerald-400 border-emerald-500/30 hover:bg-emerald-700/50`}
              >
                <Plus size={12} />
                New goal
              </button>
            )}
          </div>
        </div>
      </header>

      <AnimatePresence>
        {isAddGoalModalOpen && isAdmin && (
          <AddGoalForm onAdd={addGoal} onClose={() => setIsAddGoalModalOpen(false)} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedGoal && (
          <GoalDetailModal
            goal={selectedGoal}
            goals={visible}
            isAdmin={isAdmin}
            adminKey={password}
            syncState={syncState}
            onOps={handleOps}
            onRetrySync={retrySync}
            onClose={closeGoal}
            todoId={todoId}
            onOpenTodo={openTodo}
          />
        )}
      </AnimatePresence>

      {loading ? (
        <div className="relative z-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3 pb-20">
          <div className="col-span-full py-20 text-zinc-800 uppercase font-black text-2xl animate-pulse text-center">
            Accessing Manifest...
          </div>
        </div>
      ) : loadFailed ? (
        <div className="relative z-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3 pb-20">
          <div className="col-span-full py-20 text-center border border-dashed border-red-500/30">
            <div className="text-red-400 uppercase font-black text-xl mb-2">Manifest_Unreachable</div>
            <div className="text-zinc-600 text-xs mb-6 normal-case">Your goals are safe on the server. This page could not read them.</div>
            <button
              onClick={() => refresh(true)}
              className="px-4 py-2 border border-zinc-700 text-zinc-400 text-xs font-bold uppercase hover:border-emerald-500/40 hover:text-emerald-400 transition-colors"
            >
              Try again
            </button>
          </div>
        </div>
      ) : sortedGoals.length === 0 ? (
        <div className="relative z-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3 pb-20">
          <div className="col-span-full py-20 text-zinc-800 uppercase font-black text-xl text-center border border-dashed border-zinc-900">
            Zero_Directives_Found
          </div>
        </div>
      ) : view === "board" ? (
        <GoalBoard goals={sortedGoals} isAdmin={isAdmin} onOps={handleOps} onOpen={openGoal} />
      ) : (
        <SortableList
          ids={sortedGoals.map((g) => g.id)}
          onReorder={reorderGoals}
          enabled={canRearrange}
          layout="grid"
        >
          <div className="relative z-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3 pb-20">
            {sortedGoals.map((g) => (
              <GoalItem
                key={g.id}
                g={g}
                isAdmin={isAdmin}
                nukeGoal={nukeGoal}
                onOpen={openGoal}
              />
            ))}
          </div>
        </SortableList>
      )}

      <section className="relative z-10 border-t border-zinc-900 pt-8 pb-10">
        <div className="flex items-center gap-2 mb-5 text-[10px] font-black uppercase tracking-widest text-zinc-600">
          <Keyboard size={12} /> Keyboard shortcuts
        </div>
        <div className="grid gap-8 md:grid-cols-3">
          {SHORTCUTS.map((group) => (
            <div key={group.title}>
              <div className="text-[9px] font-black uppercase tracking-wider text-zinc-700 mb-3">{group.title}</div>
              {/* Two columns, so every "does" in a group lines up after its widest keys. */}
              <ul className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-xs text-zinc-500">
                {group.keys
                  .filter((k) => isAdmin || !k.admin)
                  .map((k) => (
                    <li key={k.does} className="contents">
                      <span className="flex items-center gap-1">
                        {k.keys.map((key) => (
                          <kbd
                            key={key}
                            className="px-1.5 py-0.5 bg-zinc-900 border border-zinc-800 border-b-2 rounded text-[11px] font-bold text-zinc-300 font-mono"
                          >
                            {key}
                          </kbd>
                        ))}
                      </span>
                      <span>{k.does}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className="fixed inset-0 z-0 opacity-[0.02] pointer-events-none flex items-center justify-center">
        <Box size={600} strokeWidth={0.5} />
      </div>
    </main>
  );
}
