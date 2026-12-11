"use client";

// This month and next as two small calendars, each day a subscription is
// charged lit in that subscription's colour.

import { useState } from "react";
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
  const title = first.toLocaleDateString([], { month: "long", year: "numeric" });

  return (
    <div className="min-w-0">
      <div className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400 mb-2">{title}</div>
      <div className="grid grid-cols-7 gap-1">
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
          const color = charges[0] ? brandLook(charges[0].expense.name, charges[0].expense.category).color : null;
          const past = day < today;
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              disabled={charges.length === 0}
              onClick={() => onPick(day)}
              title={charges.map((c) => c.expense.name).join(", ") || undefined}
              className={`relative aspect-square flex flex-col items-center justify-center border text-[11px] font-bold tabular-nums transition-colors ${
                past ? "opacity-40" : ""
              } ${charges.length ? "cursor-pointer" : "cursor-default"} ${
                isToday ? "text-white" : charges.length ? "text-zinc-100" : "text-zinc-600"
              }`}
              style={{
                borderColor: picked === day ? "#fff" : color ? tint(color, 0.55) : isToday ? "#52525b" : "#18181b",
                backgroundColor: color ? tint(color, 0.18) : "transparent",
              }}
            >
              {i + 1}
              {charges.length > 0 && (
                <span className="absolute bottom-[3px] flex gap-[2px]">
                  {charges.slice(0, 3).map((c) => (
                    <span
                      key={c.expense.id}
                      className="w-1 h-1 rounded-full"
                      style={{ backgroundColor: brandLook(c.expense.name, c.expense.category).color }}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** This month and next, with every charge marked on its day. Tap a day to see what it is. */
export function PaymentCalendar({ subscriptions, today = todayLocal() }: { subscriptions: Expense[]; today?: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [y, m] = today.split("-").map(Number);
  const start = keyOf(y, m - 1, 1);
  const end = keyOf(new Date(y, m + 1, 0).getFullYear(), new Date(y, m + 1, 0).getMonth(), new Date(y, m + 1, 0).getDate());

  const byDay = new Map<string, Charge[]>();
  for (const e of subscriptions) {
    for (const date of chargesInPeriod(e, start, end)) {
      byDay.set(date, [...(byDay.get(date) ?? []), { expense: e, date }]);
    }
  }
  const shown = picked ? byDay.get(picked) ?? [] : [];
  const next = new Date(y, m, 1);

  return (
    <div className="p-4 sm:p-5 border border-zinc-800 bg-[#0a0a0a]">
      <div className="grid gap-6 md:grid-cols-2">
        <Month year={y} month={m - 1} today={today} byDay={byDay} picked={picked} onPick={(d) => setPicked(d === picked ? null : d)} />
        <Month
          year={next.getFullYear()}
          month={next.getMonth()}
          today={today}
          byDay={byDay}
          picked={picked}
          onPick={(d) => setPicked(d === picked ? null : d)}
        />
      </div>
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
