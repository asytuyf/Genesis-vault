// A goal, or one of its to-dos, as an address: /goals?goal=<id>&todo=<id>.
// Reminders have always linked to goals this way (see reminders.ts).

import type { MouseEvent } from "react";

export function goalHref(goalId: string | null, todoId?: string | null): string {
  if (!goalId) return "/goals";
  const params = new URLSearchParams({ goal: goalId });
  if (todoId) params.set("todo", todoId);
  return `/goals?${params}`;
}

/** The goal and to-do the address bar points at. */
export function readGoalUrl(): { goalId: string | null; todoId: string | null } {
  const params = new URLSearchParams(window.location.search);
  const goalId = params.get("goal");
  return { goalId, todoId: goalId ? params.get("todo") : null };
}

/** A click the browser should handle itself: a new tab, a new window, a download. */
export const opensElsewhere = (e: MouseEvent) =>
  e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
