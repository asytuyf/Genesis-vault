"use client";

// A month calendar, each day a subscription is charged lit up in that
// subscription's colour.

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type Expense, chargesInPeriod, dayDate, formatMoney, todayLocal } from "@/lib/money";
import { brandLook, tint } from "@/lib/brands";
import { BrandIcon } from "@/components/BrandIcon";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

type Charge = { expense: Expense; date: string };

function Month({
  year,
  month,
  today,
  byDay,
  picked,
  onPick,
}: {
  year: number;
  month: number;
  today: string;
  byDay: Map<string, Charge[]>;
  picked: string | null;
  onPick: (day: string) => void;
}) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  // Weeks start on Monday.
  const lead = (first.getDay() + 6) % 7;

  return (
    <div className="min-w-0">
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {WEEKDAYS.map((w, i) => (
          <div key={i} className="text-center text-[9px] font-black text-zinc-700 pb-1">
            {w}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = keyOf(year, month, i + 1);
          const charges = byDay.get(day) ?? [];
          const colors = charges.map((c) => brandLook(c.expense.name, c.expense.category).color);
          const color = colors[0] ?? null;
          const past = day < today;
          const isToday = day === today;
          // Two on one day share the square, split down the middle.
          const fill =
            colors.length > 1
              ? `linear-gradient(135deg, ${colors.map((c, k) => `${tint(c, 0.85)} ${(k / colors.length) * 100}% ${((k + 1) / colors.length) * 100}%`).join(", ")})`
              : color
                ? `radial-gradient(circle at 50% 40%, ${tint(color, 0.95)}, ${tint(color, 0.7)})`
                : undefined;
          return (
            <button
              key={day}
              type="button"
              disabled={charges.length === 0}
              onClick={() => onPick(day)}
              title={charges.map((c) => c.expense.name).join(", ") || undefined}
              className={`aspect-square flex items-center justify-center border text-xs sm:text-sm font-black tabular-nums transition-all ${
                charges.length ? "cursor-pointer hover:scale-105" : "cursor-default"
              } ${past && charges.length ? "opacity-50" : ""} ${
                color ? "text-black" : isToday ? "text-white" : past ? "text-zinc-700" : "text-zinc-500"
              }`}
              style={{
                borderColor: picked === day ? "#fff" : color ?? (isToday ? "#a1a1aa" : "#1c1c1f"),
                backgroundImage: fill,
                // The glow: a soft halo around the square, like a lit sign.
                boxShadow: color
                  ? `0 0 ${past ? 6 : 14}px ${tint(color, past ? 0.35 : 0.7)}, 0 0 ${past ? 12 : 30}px ${tint(color, past ? 0.15 : 0.35)}, inset 0 0 8px rgba(255,255,255,0.25)`
                  : undefined,
              }}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One month at a time, every charge lit on its day. Arrows move between months; tap a day to see what it is. */
export function PaymentCalendar({ subscriptions, today = todayLocal() }: { subscriptions: Expense[]; today?: string }) {
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [ty, tm] = today.split("-").map(Number);
  const shownMonth = new Date(ty, tm - 1 + offset, 1);
  const y = shownMonth.getFullYear();
  const m = shownMonth.getMonth();
  const start = keyOf(y, m, 1);
  const end = keyOf(y, m, new Date(y, m + 1, 0).getDate());

  const byDay = new Map<string, Charge[]>();
  for (const e of subscriptions) {
    for (const date of chargesInPeriod(e, start, end)) {
      byDay.set(date, [...(byDay.get(date) ?? []), { expense: e, date }]);
    }
  }
  const shown = picked ? byDay.get(picked) ?? [] : [];
  const go = (by: number) => {
    setOffset(offset + by);
    setPicked(null);
  };
  const arrow = "p-1.5 border border-zinc-800 text-zinc-500 hover:text-cyan-400 hover:border-cyan-500/40 transition-colors";

  return (
    <div className="p-4 sm:p-5 border border-zinc-800 bg-[#0a0a0a]">
      <div className="flex items-center gap-2 mb-4">
        <button type="button" onClick={() => go(-1)} aria-label="Previous month" className={arrow}>
          <ChevronLeft size={14} />
        </button>
        <button
          type="button"
          onClick={() => go(-offset)}
          disabled={offset === 0}
          className="flex-1 text-center text-xs font-black uppercase tracking-[0.2em] text-zinc-300 disabled:cursor-default"
          title={offset === 0 ? undefined : "Back to this month"}
        >
          {shownMonth.toLocaleDateString([], { month: "long", year: "numeric" })}
        </button>
        <button type="button" onClick={() => go(1)} aria-label="Next month" className={arrow}>
          <ChevronRight size={14} />
        </button>
      </div>
      <Month year={y} month={m} today={today} byDay={byDay} picked={picked} onPick={(d) => setPicked(d === picked ? null : d)} />
      {picked && shown.length > 0 && (
        <div className="mt-4 pt-4 border-t border-zinc-900 space-y-2">
          <div className="text-[10px] font-black uppercase tracking-wider text-zinc-500">{dayDate(picked)}</div>
          {shown.map((c) => {
            const look = brandLook(c.expense.name, c.expense.category);
            return (
              <div key={c.expense.id} className="flex items-center gap-3">
                <BrandIcon look={look} size="sm" />
                <span className="min-w-0 flex-1 text-sm font-bold text-zinc-200 wrap-break-word">{c.expense.name}</span>
                <span className="text-sm font-black whitespace-nowrap" style={{ color: look.color }}>
                  {formatMoney(c.expense.amount, c.expense.currency)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
