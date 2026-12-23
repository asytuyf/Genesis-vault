"use client";

// Which goal is open, kept in the address bar, so a goal (or one to-do in it)
// can be reloaded, bookmarked, or opened in another tab or window.
//
// Opening a goal from the list adds a step to the history, so Back closes it.
// Opening a to-do only rewrites the address: Back should leave the goal, not
// walk through every to-do that was looked at.

import { useCallback, useEffect, useRef, useState } from "react";
import { goalHref, readGoalUrl } from "@/lib/goalUrl";

/** Marks a history step whose previous step is the list itself. */
interface GoalStep {
  goalFromList?: boolean;
}

const step = () => window.history.state as GoalStep | null;

export function useGoalUrl() {
  const [open, setOpen] = useState<{ goalId: string | null; todoId: string | null }>({ goalId: null, todoId: null });
  // Read by the handlers below: closing twice (Escape again while the window
  // fades out) must not go back twice.
  const openRef = useRef(open);

  const show = useCallback((goalId: string | null, todoId: string | null) => {
    openRef.current = { goalId, todoId };
    setOpen(openRef.current);
  }, []);

  // The address is read once the page is up, not while it first renders: after
  // an in-app move the address bar still shows the previous page at that point.
  useEffect(() => {
    const sync = () => {
      if (window.location.pathname !== "/goals") return;
      const { goalId, todoId } = readGoalUrl();
      show(goalId, todoId);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [show]);

  const openGoal = useCallback((goalId: string) => {
    const current = openRef.current.goalId;
    if (current === goalId) return;
    // From one goal straight to another (a tapped reminder), Back still leads
    // to wherever the first one was opened from.
    if (current) window.history.replaceState({ goalFromList: !!step()?.goalFromList }, "", goalHref(goalId));
    else window.history.pushState({ goalFromList: true }, "", goalHref(goalId));
    show(goalId, null);
  }, [show]);

  const openTodo = useCallback((todoId: string | null) => {
    const { goalId } = openRef.current;
    if (!goalId) return;
    window.history.replaceState({ goalFromList: !!step()?.goalFromList }, "", goalHref(goalId, todoId));
    show(goalId, todoId);
  }, [show]);

  const closeGoal = useCallback(() => {
    if (!openRef.current.goalId) return;
    show(null, null);
    // A goal opened by its own link has no list behind it to go back to.
    if (step()?.goalFromList && window.history.length > 1) window.history.back();
    else window.history.replaceState(null, "", goalHref(null));
  }, [show]);

  return { goalId: open.goalId, todoId: open.todoId, openGoal, openTodo, closeGoal };
}
