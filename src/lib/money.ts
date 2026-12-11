// Recurring money: subscriptions and fixed bills, the cards they come out of,
// and the arithmetic that turns "€8.99 a month" into "€108 a year". Below
// that, the monthly budget, the expenses that bring it down, and Klarna.
//
// Amounts are whole cents. Money in floating point drifts, and a budget that
// drifts is worse than no budget.
//
// Same operation model as goals and habits: one change touches one record, and
// every operation can be sent again safely.

export type Cycle = "weekly" | "fourweekly" | "monthly" | "quarterly" | "yearly" | "custom";
export type Status = "active" | "paused" | "cancelled";
export type Verdict = "keep" | "unsure" | "cut";

export const DEFAULT_CURRENCY = "EUR";

export interface PaymentCard {
  id: string;
  /** What you call it: "Revolut", "N26 main", "PayPal". */
  label: string;
  /** Last four digits, for telling two cards apart. Never the full number. */
  last4?: string;
  /** One of CARD_COLOURS. */
  colour: string;
  notes?: string;
}

export interface Expense {
  id: string;
  name: string;
  /** Whole cents, so €8.99 is 899. */
  amount: number;
  /** ISO currency code. Mixed currencies are totalled separately, never converted. */
  currency: string;
  cycle: Cycle;
  /** Days between charges when cycle is "custom". */
  everyDays?: number;
  /** A date a charge falls on, as YYYY-MM-DD. Later charges are counted from it. */
  anchor: string;
  /** Which card or account it leaves from. */
  cardId?: string;
  /** Free text: streaming, phone, rent, insurance. */
  category?: string;
  status: Status;
  /** A free trial that turns into a real charge on this date. */
  trialEndsAt?: string;
  url?: string;
  notes?: string;
  /** When you last decided it was worth keeping. */
  reviewedAt?: string;
  verdict?: Verdict;
  /** When it was cancelled, so the page can total what you stopped paying. */
  cancelledAt?: string;
}

export const CARD_COLOURS = ["cyan", "emerald", "purple", "orange", "pink", "yellow"] as const;

export const CYCLES: { value: Cycle; label: string; perYear: number }[] = [
  { value: "weekly", label: "Weekly", perYear: 52 },
  // Gyms such as Basic-Fit: 13 charges a year, a couple of days earlier each month.
  { value: "fourweekly", label: "Every 4 weeks", perYear: 13 },
  { value: "monthly", label: "Monthly", perYear: 12 },
  { value: "quarterly", label: "Quarterly", perYear: 4 },
  { value: "yearly", label: "Yearly", perYear: 1 },
  { value: "custom", label: "Every N days", perYear: 0 },
];

// --- operations -------------------------------------------------------------

export interface ExpensePatch {
  name?: string;
  amount?: number;
  currency?: string;
  cycle?: Cycle;
  everyDays?: number;
  anchor?: string;
  /** Empty string clears it. */
  cardId?: string;
  category?: string;
  status?: Status;
  trialEndsAt?: string;
  url?: string;
  notes?: string;
  reviewedAt?: string;
  verdict?: Verdict;
}

export type ExpenseOp =
  | { type: "add"; expense: Expense }
  | { type: "remove"; id: string }
  | { type: "patch"; id: string; set: ExpensePatch }
  | { type: "order"; ids: string[] };

export type CardOp =
  | { type: "add"; card: PaymentCard }
  | { type: "remove"; id: string }
  | { type: "patch"; id: string; set: Partial<Omit<PaymentCard, "id">> }
  | { type: "order"; ids: string[] };

const isStr = (v: unknown): v is string => typeof v === "string";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string => isStr(v) && DATE_RE.test(v);
const isCents = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100_000_000;

export function isExpenseOp(op: unknown): op is ExpenseOp {
  if (!op || typeof op !== "object") return false;
  const o = op as Record<string, unknown>;
  switch (o.type) {
    case "add": {
      const e = o.expense as Expense | undefined;
      return !!e && typeof e === "object" && isStr(e.id) && isCents(e.amount) && isDate(e.anchor);
    }
    case "remove":
      return isStr(o.id);
    case "patch":
      return isStr(o.id) && !!o.set && typeof o.set === "object";
    case "order":
      return Array.isArray(o.ids) && o.ids.every(isStr);
    default:
      return false;
  }
}

export function isCardOp(op: unknown): op is CardOp {
  if (!op || typeof op !== "object") return false;
  const o = op as Record<string, unknown>;
  switch (o.type) {
    case "add": {
      const c = o.card as PaymentCard | undefined;
      return !!c && typeof c === "object" && isStr(c.id) && isStr(c.label);
    }
    case "remove":
      return isStr(o.id);
    case "patch":
      return isStr(o.id) && !!o.set && typeof o.set === "object";
    case "order":
      return Array.isArray(o.ids) && o.ids.every(isStr);
    default:
      return false;
  }
}

function reorderById<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const ordered: T[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  return [...ordered, ...items.filter((i) => !seen.has(i.id))];
}

function cleanExpense(e: Expense): Expense {
  const cycle: Cycle = CYCLES.some((c) => c.value === e.cycle) ? e.cycle : "monthly";
  return {
    ...e,
    name: String(e.name ?? "").trim().slice(0, 80) || "Untitled",
    amount: isCents(e.amount) ? Math.round(e.amount) : 0,
    currency: isStr(e.currency) && e.currency.length === 3 ? e.currency.toUpperCase() : DEFAULT_CURRENCY,
    cycle,
    everyDays: cycle === "custom" ? Math.max(1, Math.round(Number(e.everyDays) || 30)) : undefined,
    anchor: isDate(e.anchor) ? e.anchor : todayLocal(),
    status: e.status === "paused" || e.status === "cancelled" ? e.status : "active",
  };
}

export function applyExpenseOps(list: Expense[], ops: ExpenseOp[]): Expense[] {
  let next = Array.isArray(list) ? [...list] : [];

  for (const op of ops) {
    if (!isExpenseOp(op)) continue;

    if (op.type === "add") {
      const clean = cleanExpense(op.expense);
      const i = next.findIndex((e) => e.id === clean.id);
      if (i === -1) next.push(clean);
      else next[i] = clean;
      continue;
    }

    if (op.type === "remove") {
      next = next.filter((e) => e.id !== op.id);
      continue;
    }

    if (op.type === "order") {
      next = reorderById(next, op.ids);
      continue;
    }

    const i = next.findIndex((e) => e.id === op.id);
    if (i === -1) continue;

    const set = op.set;
    const e: Expense = { ...next[i] };
    if (isStr(set.name) && set.name.trim()) e.name = set.name.trim().slice(0, 80);
    if (isCents(set.amount)) e.amount = Math.round(set.amount);
    if (isStr(set.currency) && set.currency.length === 3) e.currency = set.currency.toUpperCase();
    if (isStr(set.cycle) && CYCLES.some((c) => c.value === set.cycle)) e.cycle = set.cycle as Cycle;
    if (typeof set.everyDays === "number") e.everyDays = Math.max(1, Math.round(set.everyDays));
    if (isDate(set.anchor)) e.anchor = set.anchor;
    if (isStr(set.cardId)) {
      if (set.cardId) e.cardId = set.cardId;
      else delete e.cardId;
    }
    if (isStr(set.category)) {
      const c = set.category.trim().slice(0, 40);
      if (c) e.category = c;
      else delete e.category;
    }
    if (isStr(set.url)) {
      if (set.url) e.url = set.url.slice(0, 300);
      else delete e.url;
    }
    if (isStr(set.notes)) {
      const n = set.notes.trim().slice(0, 300);
      if (n) e.notes = n;
      else delete e.notes;
    }
    if (isStr(set.trialEndsAt)) {
      if (isDate(set.trialEndsAt)) e.trialEndsAt = set.trialEndsAt;
      else delete e.trialEndsAt;
    }
    if (isStr(set.reviewedAt) && isDate(set.reviewedAt)) e.reviewedAt = set.reviewedAt;
    if (isStr(set.verdict) && ["keep", "unsure", "cut"].includes(set.verdict)) e.verdict = set.verdict as Verdict;
    if (isStr(set.status) && ["active", "paused", "cancelled"].includes(set.status)) {
      e.status = set.status as Status;
      // Stopping something is worth dating, so the page can show what you saved.
      if (e.status === "cancelled") e.cancelledAt = e.cancelledAt ?? todayLocal();
      else delete e.cancelledAt;
    }
    next[i] = e;
  }

  return next;
}

export function applyCardOps(list: PaymentCard[], ops: CardOp[]): PaymentCard[] {
  let next = Array.isArray(list) ? [...list] : [];

  for (const op of ops) {
    if (!isCardOp(op)) continue;

    if (op.type === "add") {
      const card: PaymentCard = {
        ...op.card,
        label: String(op.card.label ?? "").trim().slice(0, 40) || "Card",
        last4: isStr(op.card.last4) ? op.card.last4.replace(/\D/g, "").slice(-4) : undefined,
        colour: (CARD_COLOURS as readonly string[]).includes(op.card.colour) ? op.card.colour : "cyan",
      };
      const i = next.findIndex((c) => c.id === card.id);
      if (i === -1) next.push(card);
      else next[i] = card;
      continue;
    }

    if (op.type === "remove") {
      next = next.filter((c) => c.id !== op.id);
      continue;
    }

    if (op.type === "order") {
      next = reorderById(next, op.ids);
      continue;
    }

    const i = next.findIndex((c) => c.id === op.id);
    if (i === -1) continue;
    const card = { ...next[i] };
    if (isStr(op.set.label) && op.set.label.trim()) card.label = op.set.label.trim().slice(0, 40);
    if (isStr(op.set.last4)) card.last4 = op.set.last4.replace(/\D/g, "").slice(-4) || undefined;
    if (isStr(op.set.colour) && (CARD_COLOURS as readonly string[]).includes(op.set.colour)) card.colour = op.set.colour;
    if (isStr(op.set.notes)) {
      const n = op.set.notes.trim().slice(0, 200);
      if (n) card.notes = n;
      else delete card.notes;
    }
    next[i] = card;
  }

  return next;
}

// --- dates ------------------------------------------------------------------

export const todayLocal = (now: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

export const daysBetween = (to: string, from: string): number =>
  Math.round((Date.parse(`${to}T00:00:00`) - Date.parse(`${from}T00:00:00`)) / 86400000);

const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return todayLocal(d);
};

const addMonths = (date: string, months: number): string => {
  const d = new Date(`${date}T00:00:00`);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  // A charge anchored on the 31st lands on the last day of a shorter month.
  if (d.getDate() < day) d.setDate(0);
  return todayLocal(d);
};

/** The step from one charge to the next. */
const step = (e: Expense, date: string): string => {
  switch (e.cycle) {
    case "weekly":
      return addDays(date, 7);
    case "fourweekly":
      return addDays(date, 28);
    case "quarterly":
      return addMonths(date, 3);
    case "yearly":
      return addMonths(date, 12);
    case "custom":
      return addDays(date, Math.max(1, e.everyDays ?? 30));
    default:
      return addMonths(date, 1);
  }
};

/**
 * The next charge on or after `from`, worked out from the anchor date.
 * Nothing is stored or rewritten as dates pass, so the page is always current
 * even if it has not been opened for a month.
 */
export function nextCharge(e: Expense, from: string = todayLocal()): string {
  if (e.status === "cancelled") return e.anchor;
  let date = e.anchor;
  let guard = 0;
  while (daysBetween(date, from) < 0 && guard++ < 2000) date = step(e, date);
  return date;
}

/** Every charge falling in [from, to], for the upcoming list. */
export function chargesBetween(e: Expense, from: string, to: string): string[] {
  if (e.status !== "active") return [];
  const out: string[] = [];
  let date = nextCharge(e, from);
  let guard = 0;
  while (daysBetween(to, date) >= 0 && guard++ < 400) {
    out.push(date);
    date = step(e, date);
  }
  return out;
}

// --- totals -----------------------------------------------------------------

const PER_YEAR: Record<Exclude<Cycle, "custom">, number> = {
  weekly: 52,
  fourweekly: 13,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
};

/** What one expense costs in a year, in cents. */
export function yearlyCost(e: Expense): number {
  if (e.cycle === "custom") return Math.round((e.amount * 365.25) / Math.max(1, e.everyDays ?? 30));
  return e.amount * PER_YEAR[e.cycle];
}

/** What one expense costs in an average month, in cents. */
export const monthlyCost = (e: Expense): number => Math.round(yearlyCost(e) / 12);

/** Totals per currency, since nothing is converted behind your back. */
export function totalsByCurrency(expenses: Expense[]): { currency: string; monthly: number; yearly: number }[] {
  const map = new Map<string, { monthly: number; yearly: number }>();
  for (const e of expenses) {
    if (e.status !== "active") continue;
    const row = map.get(e.currency) ?? { monthly: 0, yearly: 0 };
    row.monthly += monthlyCost(e);
    row.yearly += yearlyCost(e);
    map.set(e.currency, row);
  }
  return [...map.entries()]
    .map(([currency, v]) => ({ currency, ...v }))
    .sort((a, b) => b.yearly - a.yearly);
}

/** What each card carries per month, heaviest first. */
export function monthlyByCard(
  expenses: Expense[],
  cards: PaymentCard[]
): { card: PaymentCard | null; currency: string; monthly: number; count: number }[] {
  const map = new Map<string, { cardId: string; currency: string; monthly: number; count: number }>();
  for (const e of expenses) {
    if (e.status !== "active") continue;
    const key = `${e.cardId ?? ""}:${e.currency}`;
    const row = map.get(key) ?? { cardId: e.cardId ?? "", currency: e.currency, monthly: 0, count: 0 };
    row.monthly += monthlyCost(e);
    row.count += 1;
    map.set(key, row);
  }
  return [...map.values()]
    .map((r) => ({
      card: cards.find((c) => c.id === r.cardId) ?? null,
      currency: r.currency,
      monthly: r.monthly,
      count: r.count,
    }))
    .sort((a, b) => b.monthly - a.monthly);
}

/** Yearly cost of everything cancelled this year: what you stopped paying. */
export function cutThisYear(expenses: Expense[], now: Date = new Date()): { currency: string; yearly: number }[] {
  const year = now.getFullYear();
  const map = new Map<string, number>();
  for (const e of expenses) {
    if (e.status !== "cancelled" || !e.cancelledAt) continue;
    if (new Date(`${e.cancelledAt}T00:00:00`).getFullYear() !== year) continue;
    map.set(e.currency, (map.get(e.currency) ?? 0) + yearlyCost(e));
  }
  return [...map.entries()].map(([currency, yearly]) => ({ currency, yearly }));
}

/** Days after which an untouched subscription is worth a second look. */
export const REVIEW_AFTER_DAYS = 90;

export function needsReview(e: Expense, today: string = todayLocal()): boolean {
  if (e.status !== "active") return false;
  if (e.verdict === "unsure" || e.verdict === "cut") return true;
  if (!e.reviewedAt) return true;
  return daysBetween(today, e.reviewedAt) >= REVIEW_AFTER_DAYS;
}

// --- display ----------------------------------------------------------------

export function formatMoney(cents: number, currency: string = DEFAULT_CURRENCY): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** "in 3 days", "today", "tomorrow", "4 days ago". */
export function whenLabel(date: string, today: string = todayLocal()): string {
  const days = daysBetween(date, today);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 0) return `in ${days} days`;
  return `${Math.abs(days)} days ago`;
}

export const cycleLabel = (e: Expense): string =>
  e.cycle === "custom" ? `every ${e.everyDays ?? 30} days` : CYCLES.find((c) => c.value === e.cycle)!.label.toLowerCase();

/** "8.99" and "8,99" both mean 899 cents. */
export const parseCents = (text: string): number | null => {
  const clean = text.replace(/[^\d.,-]/g, "").replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
};

/** What goes back in an amount field: "200" for 20000, "8.99" for 899. */
export const centsText = (cents: number): string => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** "3 Nov". */
export const shortDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "short" });

// --- budget, expenses and Klarna -------------------------------------------
//
// The budget is what you live on each month. A budget month runs from one
// payday to the day before the next, because that is the month the money
// actually has to last, whatever the calendar says.
//
// Subscriptions come off it by themselves. Everything else is logged as an
// expense, so what is left goes down as you spend. An expense put on Klarna
// leaves this month alone: it uses up the month's Klarna credit and is paid
// back out of the next month's budget. Ticking it off as paid back only keeps
// track of the Klarna side; the budget already set that money aside. All of
// it is in euro.

export interface Budget {
  id: string;
  /** What comes in each month, in cents. */
  income: number;
  /** Day of the month it arrives. A short month uses its last day. */
  payday: number;
  /** Klarna credit you allow yourself per budget month, in cents. €250 unless changed. */
  klarnaLimit: number;
}

export const DEFAULT_KLARNA_LIMIT = 25000;

export type BudgetOp = { type: "set"; set: Partial<Omit<Budget, "id">> };

export function isBudgetOp(op: unknown): op is BudgetOp {
  if (!op || typeof op !== "object") return false;
  const o = op as Record<string, unknown>;
  return o.type === "set" && !!o.set && typeof o.set === "object";
}

/** The budget is a list of at most one, so it syncs like everything else. */
export function applyBudgetOps(list: Budget[], ops: BudgetOp[]): Budget[] {
  const current = Array.isArray(list) ? list[0] : undefined;
  const budget: Budget = current
    ? { ...current }
    : { id: "budget", income: 0, payday: 1, klarnaLimit: DEFAULT_KLARNA_LIMIT };
  let touched = !!current;

  for (const op of ops) {
    if (!isBudgetOp(op)) continue;
    const set = op.set;
    if (isCents(set.income)) budget.income = Math.round(set.income);
    if (typeof set.payday === "number" && Number.isFinite(set.payday)) {
      budget.payday = Math.min(31, Math.max(1, Math.round(set.payday)));
    }
    if (isCents(set.klarnaLimit)) budget.klarnaLimit = Math.round(set.klarnaLimit);
    touched = true;
  }

  return touched ? [budget] : [];
}

/** One thing you spent money on. */
export interface Spend {
  id: string;
  /** Whole cents. */
  amount: number;
  /** Where the money went: "Lidl", "bus", "cinema". */
  where: string;
  /** YYYY-MM-DD. */
  date: string;
  /** Put on Klarna: paid back out of next month's budget instead of this one. */
  klarna?: boolean;
  /** Klarna only: the day you paid it back to Klarna. */
  paid?: string;
  /** The subscription this was a one-off payment for ("Pay once"). */
  sub?: string;
  /** Klarna only: a whole month's Klarna entered as one amount, not a single purchase. */
  total?: boolean;
}

/** Changing an expense sends it again whole, so "add" also replaces. */
export type SpendOp = { type: "add"; spend: Spend } | { type: "remove"; id: string };

export function isSpendOp(op: unknown): op is SpendOp {
  if (!op || typeof op !== "object") return false;
  const o = op as Record<string, unknown>;
  if (o.type === "remove") return isStr(o.id);
  if (o.type !== "add") return false;
  const s = o.spend as Spend | undefined;
  return !!s && typeof s === "object" && isStr(s.id) && isCents(s.amount) && isDate(s.date);
}

export function applySpendOps(list: Spend[], ops: SpendOp[]): Spend[] {
  let next = Array.isArray(list) ? [...list] : [];

  for (const op of ops) {
    if (!isSpendOp(op)) continue;

    if (op.type === "remove") {
      next = next.filter((s) => s.id !== op.id);
      continue;
    }

    const clean: Spend = {
      id: op.spend.id,
      amount: Math.round(op.spend.amount),
      where: String(op.spend.where ?? "").trim().slice(0, 80) || "Something",
      date: op.spend.date,
      ...(op.spend.klarna === true
        ? {
            klarna: true,
            ...(isDate(op.spend.paid) ? { paid: op.spend.paid } : {}),
            ...(op.spend.total === true ? { total: true } : {}),
          }
        : {}),
      ...(isStr(op.spend.sub) && op.spend.sub ? { sub: op.spend.sub.slice(0, 40) } : {}),
    };
    const i = next.findIndex((s) => s.id === clean.id);
    if (i === -1) next.push(clean);
    else next[i] = clean;
  }

  return next;
}

/** Expenses from `from` to `to`, newest first. */
export const spendingBetween = (spending: Spend[], from: string, to: string): Spend[] =>
  spending
    .filter((s) => s.date >= from && s.date <= to)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

const monthsApart = (from: string, to: string): number => {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/**
 * Every charge from `from` to `to`, both included. Unlike chargesBetween this
 * also counts back from the anchor: a cost entered by its next date was
 * charged before that date too. Nothing counts before a free trial ends.
 */
export function chargesInPeriod(e: Expense, from: string, to: string): string[] {
  if (e.status !== "active") return [];
  const months = e.cycle === "monthly" ? 1 : e.cycle === "quarterly" ? 3 : e.cycle === "yearly" ? 12 : 0;
  const days = e.cycle === "weekly" ? 7 : e.cycle === "fourweekly" ? 28 : Math.max(1, e.everyDays ?? 30);
  // Each date is worked out from the anchor itself, so the 31st stays the 31st.
  const at = (k: number) => (months ? addMonths(e.anchor, k * months) : addDays(e.anchor, k * days));
  let k = months
    ? Math.floor(monthsApart(e.anchor, from) / months) - 1
    : Math.floor(daysBetween(from, e.anchor) / days) - 1;

  const out: string[] = [];
  for (let guard = 0; guard < 400; guard++, k++) {
    const date = at(k);
    if (date > to) break;
    if (date >= from && (!e.trialEndsAt || date >= e.trialEndsAt)) out.push(date);
  }
  return out;
}

/**
 * The last few charges before today and the next few from today, for checking
 * a schedule while it is being set up. Counts as if it were being paid now.
 */
export function chargeTimeline(
  e: Expense,
  today: string = todayLocal(),
  before = 3,
  after = 4
): { past: string[]; next: string[] } {
  const all = chargesInPeriod({ ...e, status: "active", trialEndsAt: undefined }, addMonths(today, -40), addMonths(today, 40));
  return {
    past: all.filter((d) => d < today).slice(-before),
    next: all.filter((d) => d >= today).slice(0, after),
  };
}

/** Payday in a month (0-based, may run past December), held to the month's last day. */
const paydayIn = (year: number, month: number, payday: number): string => {
  const first = new Date(year, month, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return todayLocal(new Date(first.getFullYear(), first.getMonth(), Math.min(payday, last)));
};

/** The budget month holding `today`, or the one `offset` months on. */
export function budgetPeriod(
  payday: number,
  today: string = todayLocal(),
  offset = 0
): { start: string; end: string; nextPayday: string } {
  const [year, month] = today.split("-").map(Number);
  let m = month - 1;
  if (today < paydayIn(year, m, payday)) m -= 1;
  m += offset;
  const nextPayday = paydayIn(year, m + 1, payday);
  return { start: paydayIn(year, m, payday), end: addDays(nextPayday, -1), nextPayday };
}

// --- Klarna payments ----------------------------------------------------------
//
// Klarna is kept like an account, one budget month at a time: what you put on
// it that month, and the payments that pay it back. Payments come in as many
// separate sums as you like, whenever each pay-later falls due, and each one
// says which month it pays back.

export interface KlarnaPayment {
  id: string;
  /** Whole cents. */
  amount: number;
  /** The day you paid, YYYY-MM-DD. */
  date: string;
  /** Any day inside the budget month whose Klarna this pays back. */
  for: string;
}

export type KlarnaPaymentOp = { type: "add"; payment: KlarnaPayment } | { type: "remove"; id: string };

export function isKlarnaPaymentOp(op: unknown): op is KlarnaPaymentOp {
  if (!op || typeof op !== "object") return false;
  const o = op as Record<string, unknown>;
  if (o.type === "remove") return isStr(o.id);
  if (o.type !== "add") return false;
  const p = o.payment as KlarnaPayment | undefined;
  return !!p && typeof p === "object" && isStr(p.id) && isCents(p.amount) && isDate(p.date) && isDate(p.for);
}

export function applyKlarnaPaymentOps(list: KlarnaPayment[], ops: KlarnaPaymentOp[]): KlarnaPayment[] {
  let next = Array.isArray(list) ? [...list] : [];
  for (const op of ops) {
    if (!isKlarnaPaymentOp(op)) continue;
    if (op.type === "remove") {
      next = next.filter((p) => p.id !== op.id);
      continue;
    }
    const clean: KlarnaPayment = {
      id: op.payment.id,
      amount: Math.round(op.payment.amount),
      date: op.payment.date,
      for: op.payment.for,
    };
    const i = next.findIndex((p) => p.id === clean.id);
    if (i === -1) next.push(clean);
    else next[i] = clean;
  }
  return next;
}

/**
 * Every payment, plus Klarna expenses ticked off as paid back before payments
 * existed: each of those counts as one payment of its full amount.
 */
export const withTicked = (spending: Spend[], payments: KlarnaPayment[]): KlarnaPayment[] => [
  ...payments,
  ...spending
    .filter((s) => s.klarna && s.paid)
    .map((s) => ({ id: `ticked:${s.id}`, amount: s.amount, date: s.paid!, for: s.date })),
];

export interface KlarnaMonth {
  start: string;
  end: string;
  /** Put on Klarna in this budget month. */
  used: number;
  /** Paid back towards it so far. */
  paid: number;
  /** Still to pay back. Below zero if more was paid than used. */
  left: number;
  /** Purchases logged one by one, newest first. */
  purchases: Spend[];
  /** The month's Klarna entered as one amount, on top of the purchases. */
  lump?: Spend;
}

/** The one record holding a month's Klarna total, so setting it again replaces it. */
export const klarnaTotalId = (monthStart: string): string => `klarna-total-${monthStart}`;

/** Klarna month by month: this month, last month, and any older month still not paid off. */
export function klarnaMonths(
  spending: Spend[],
  payments: KlarnaPayment[],
  payday: number,
  today: string = todayLocal()
): { current: KlarnaMonth; last: KlarnaMonth; earlier: KlarnaMonth[] } {
  const months = new Map<string, KlarnaMonth>();
  const month = (date: string): KlarnaMonth => {
    const { start, end } = budgetPeriod(payday, date);
    let m = months.get(start);
    if (!m) {
      m = { start, end, used: 0, paid: 0, left: 0, purchases: [] };
      months.set(start, m);
    }
    return m;
  };

  const current = month(today);
  const last = month(budgetPeriod(payday, today, -1).start);
  for (const s of spending) {
    if (!s.klarna) continue;
    const m = month(s.date);
    m.used += s.amount;
    if (s.total) m.lump = s;
    else m.purchases.push(s);
  }
  for (const p of withTicked(spending, payments)) month(p.for).paid += p.amount;

  for (const m of months.values()) {
    m.left = m.used - m.paid;
    m.purchases.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }
  const earlier = [...months.values()].filter((m) => m.start < last.start && m.left > 0).sort((a, b) => a.start.localeCompare(b.start));
  return { current, last, earlier };
}

// --- the month's plan ---------------------------------------------------------

export interface MonthPlan {
  start: string;
  end: string;
  nextPayday: string;
  income: number;
  /** Subscriptions charged in the budget month. */
  subscriptions: number;
  /** Last month's Klarna still unpaid when this month began: it comes out of this one. */
  klarnaBack: number;
  /** This month's own Klarna, already paid back this month. */
  klarnaEarly: number;
  /** Expenses paid with your own money this month. */
  spent: number;
  /** What is left, going down with every expense. */
  left: number;
  /** Put on Klarna this month. */
  klarnaUsed: number;
}

/** The budget month holding `today`, worked out from scratch. */
export function monthPlan(
  budget: Budget,
  subscriptions: Expense[],
  spending: Spend[],
  today: string = todayLocal(),
  payments: KlarnaPayment[] = []
): MonthPlan {
  const { start, end, nextPayday } = budgetPeriod(budget.payday, today);
  const last = budgetPeriod(budget.payday, today, -1);
  const inThis = (date: string) => date >= start && date <= end;
  const inLast = (date: string) => date >= last.start && date <= last.end;

  let subs = 0;
  for (const e of subscriptions) {
    if (e.currency === DEFAULT_CURRENCY) subs += chargesInPeriod(e, start, end).length * e.amount;
  }

  let spent = 0;
  let klarnaUsed = 0;
  let lastUsed = 0;
  for (const s of spending) {
    if (!s.klarna) {
      if (inThis(s.date)) spent += s.amount;
    } else if (inThis(s.date)) {
      klarnaUsed += s.amount;
    } else if (inLast(s.date)) {
      lastUsed += s.amount;
    }
  }

  // Paid towards last month before this month began came out of last month's
  // money. Paid towards this month already, out of this one's.
  let paidBefore = 0;
  let klarnaEarly = 0;
  for (const p of withTicked(spending, payments)) {
    if (inLast(p.for) && p.date < start) paidBefore += p.amount;
    else if (inThis(p.for) && inThis(p.date)) klarnaEarly += p.amount;
  }
  const klarnaBack = Math.max(0, lastUsed - paidBefore);

  return {
    start,
    end,
    nextPayday,
    income: budget.income,
    subscriptions: subs,
    klarnaBack,
    klarnaEarly,
    spent,
    left: budget.income - subs - klarnaBack - klarnaEarly - spent,
    klarnaUsed,
  };
}

// --- what is coming up ------------------------------------------------------

/**
 * The next real charge on or after `from`: after a free trial ends, and worked
 * out for a subscription that is switched off too (the day it would be).
 */
export function nextPayment(e: Expense, from: string = todayLocal()): string | null {
  const start = e.trialEndsAt && e.trialEndsAt > from ? e.trialEndsAt : from;
  return chargesInPeriod({ ...e, status: "active" }, start, addDays(start, 800))[0] ?? null;
}

/** Every charge in the next `days` days, soonest first. */
export function upcomingCharges(
  subscriptions: Expense[],
  today: string = todayLocal(),
  days = 30
): { expense: Expense; date: string }[] {
  const to = addDays(today, days);
  const out: { expense: Expense; date: string }[] = [];
  for (const e of subscriptions) for (const date of chargesInPeriod(e, today, to)) out.push({ expense: e, date });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.expense.name.localeCompare(b.expense.name));
}

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** When it is charged, in words: "monthly on the 7th", "yearly on 3 Mar", "weekly on Fridays". */
export function scheduleLabel(e: Expense): string {
  const d = new Date(`${e.anchor}T00:00:00`);
  switch (e.cycle) {
    case "monthly":
      return `monthly on the ${ordinal(d.getDate())}`;
    case "yearly":
      return `yearly on ${shortDate(e.anchor)}`;
    case "weekly":
      return `weekly on ${d.toLocaleDateString([], { weekday: "long" })}s`;
    case "fourweekly":
      return `every 4 weeks, on ${d.toLocaleDateString([], { weekday: "long" })}s`;
    case "quarterly":
      return "every 3 months";
    default:
      return `every ${e.everyDays ?? 30} days`;
  }
}

/** "Fri 7 Nov". */
export const dayDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
