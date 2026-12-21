// Light formatting for the text typed into the site's boxes: notes, tips,
// descriptions, to-dos. What is stored stays plain text; this only changes how
// it is shown, so nothing has to be migrated and a box that is never formatted
// looks exactly as before.
//
// Lines:   "- " "* " "+ " or "• " → bullet, two spaces or a tab in front per level
//          "1. " or "1) "          → numbered item
//          "[ ] " / "[x] "         → checkbox item (also after a bullet: "- [x] ")
//          "# " "## " "### "       → heading
//          "> "                    → quote
//          "---"                   → divider
// Inline:  **bold**  *italic*  _italic_  ~~struck~~  `code`  [label](link)
//          and bare web addresses become links.
//
// Everything is built as React elements, never as HTML, so nothing typed can
// run as markup.

import { Fragment, type ReactNode } from "react";
import { cleanLink } from "@/lib/goals";
import { trimTrailing } from "@/components/LinkifiedText";

const DEFAULT_LINK =
  "text-emerald-400 underline decoration-emerald-400/40 underline-offset-2 hover:decoration-emerald-400 wrap-anywhere";

// One pass finds the earliest inline mark; the groups say which one it was.
const INLINE_RE = new RegExp(
  [
    "`([^`\\n]+)`", // 1 code
    "\\[([^\\]\\n]+)\\]\\(((?:https?:\\/\\/|www\\.)[^\\s)]+)\\)", // 2 label, 3 address
    "\\*\\*(?!\\s)(.+?)\\*\\*", // 4 bold
    "~~(?!\\s)(.+?)~~", // 5 struck
    "(?<![\\w*])\\*(?![\\s*])(.+?)(?<!\\s)\\*(?![\\w*])", // 6 italic
    "(?<!\\w)_(?![\\s_])(.+?)(?<!\\s)_(?!\\w)", // 7 italic
    "\\b(?:https?:\\/\\/|www\\.)[^\\s<>\"]+", // bare address (whole match)
  ].join("|"),
  "g"
);

function stop(e: React.MouseEvent) {
  // The text around a link may open an editor on tap; the link only opens the link.
  e.stopPropagation();
}

function inline(text: string, link: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const start = m.index ?? 0;
    if (start < at) continue;
    const k = `${key}-${n++}`;
    let node: ReactNode;
    let end = start + m[0].length;

    if (m[1] !== undefined) {
      node = (
        <code key={k} className="px-1 py-px bg-black/60 border border-zinc-800 text-[0.92em] text-orange-300 font-mono">
          {m[1]}
        </code>
      );
    } else if (m[2] !== undefined) {
      const href = cleanLink(m[3]);
      node = href ? (
        <a key={k} href={href} target="_blank" rel="noopener noreferrer" onClick={stop} className={link}>
          {inline(m[2], link, k)}
        </a>
      ) : (
        m[0]
      );
    } else if (m[4] !== undefined) {
      node = (
        <strong key={k} className="font-bold text-zinc-100">
          {inline(m[4], link, k)}
        </strong>
      );
    } else if (m[5] !== undefined) {
      node = (
        <s key={k} className="opacity-60">
          {inline(m[5], link, k)}
        </s>
      );
    } else if (m[6] !== undefined || m[7] !== undefined) {
      node = <em key={k}>{inline((m[6] ?? m[7])!, link, k)}</em>;
    } else {
      // A bare address: sentence punctuation after it is not part of it.
      const shown = trimTrailing(m[0]);
      const href = cleanLink(shown);
      if (!href) continue;
      end = start + shown.length;
      node = (
        <a key={k} href={href} target="_blank" rel="noopener noreferrer" onClick={stop} className={link}>
          {shown}
        </a>
      );
    }

    if (start > at) out.push(text.slice(at, start));
    out.push(node);
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const BULLETS = ["•", "◦", "▪"];
const ITEM_RE = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
const CHECK_RE = /^\[( |x|X)\]\s+(.*)$/;

const depthOf = (indent: string) => Math.min(Math.floor(indent.replace(/\t/g, "  ").length / 2), 6);

export function RichText({
  text,
  linkClassName = DEFAULT_LINK,
  inlineOnly = false,
  className = "",
}: {
  text: string;
  linkClassName?: string;
  /** Bold, links and the like only, for one-line things such as a to-do. */
  inlineOnly?: boolean;
  className?: string;
}) {
  if (inlineOnly) return <Fragment>{inline(text, linkClassName)}</Fragment>;

  const blocks: ReactNode[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\s+$/, "");

    if (line === "") {
      blocks.push(<div key={i} className="h-[0.6em]" aria-hidden />);
      return;
    }

    if (/^\s*([-*_])(\s*\1){2,}$/.test(line)) {
      blocks.push(<hr key={i} className="my-2 border-zinc-800" />);
      return;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const size = ["text-[1.15em]", "text-[1.05em]", "text-[1em]"][heading[1].length - 1];
      blocks.push(
        <div key={i} className={`${size} font-bold text-zinc-100 mt-1.5 first:mt-0`}>
          {inline(heading[2], linkClassName, `h${i}`)}
        </div>
      );
      return;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      blocks.push(
        <div key={i} className="border-l-2 border-zinc-700 pl-2.5 italic opacity-80">
          {inline(quote[1], linkClassName, `q${i}`)}
        </div>
      );
      return;
    }

    // A checkbox on its own line, or behind a bullet.
    const item = line.match(ITEM_RE);
    const checkSource = item && !/\d/.test(item[2]) ? item[3] : line.trimStart();
    const check = checkSource.match(CHECK_RE);
    if (check) {
      const done = check[1] !== " ";
      const indent = item ? item[1] : (line.match(/^\s*/)?.[0] ?? "");
      blocks.push(
        <div key={i} className="flex gap-2" style={{ paddingLeft: `${depthOf(indent) * 1.25}em` }}>
          <span className={`shrink-0 select-none font-mono ${done ? "text-emerald-400" : "text-zinc-600"}`}>
            {done ? "☑" : "☐"}
          </span>
          <span className={`min-w-0 ${done ? "line-through opacity-60" : ""}`}>
            {inline(check[2], linkClassName, `c${i}`)}
          </span>
        </div>
      );
      return;
    }

    if (item) {
      const depth = depthOf(item[1]);
      const numbered = /\d/.test(item[2]);
      blocks.push(
        <div key={i} className="flex gap-2" style={{ paddingLeft: `${depth * 1.25}em` }}>
          <span className={`shrink-0 select-none text-zinc-500 ${numbered ? "min-w-[1.25em] text-right tabular-nums" : ""}`}>
            {numbered ? item[2].replace(")", ".") : BULLETS[depth % 3]}
          </span>
          <span className="min-w-0">{inline(item[3], linkClassName, `l${i}`)}</span>
        </div>
      );
      return;
    }

    blocks.push(<div key={i}>{inline(line, linkClassName, `p${i}`)}</div>);
  });

  return <div className={`space-y-0.5 wrap-anywhere ${className}`}>{blocks}</div>;
}

/**
 * For a textarea's onKeyDown: Enter on a list line starts the next item with
 * the same bullet (or the next number, or an empty checkbox), and Enter on an
 * empty item ends the list. Returns true when it handled the key.
 */
export function continueList(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  setValue: (v: string) => void
): boolean {
  if (e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return false;
  const el = e.currentTarget;
  const { value, selectionStart, selectionEnd } = el;
  if (selectionStart !== selectionEnd) return false;

  const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const before = value.slice(lineStart, selectionStart);
  const m = before.match(/^(\s*)([-*+•]|\d+[.)])(\s+)(\[[ xX]\]\s+)?(.*)$/);
  if (!m) return false;

  e.preventDefault();
  const [, indent, marker, gap, box, rest] = m;
  let next: string;
  let caret: number;

  if (rest.trim() === "") {
    // Empty item: drop its marker and leave the list.
    next = value.slice(0, lineStart) + value.slice(selectionStart);
    caret = lineStart;
  } else {
    const num = marker.match(/^(\d+)([.)])$/);
    const nextMarker = num ? `${Number(num[1]) + 1}${num[2]}` : marker;
    const insert = `\n${indent}${nextMarker}${gap}${box ? "[ ] " : ""}`;
    next = value.slice(0, selectionStart) + insert + value.slice(selectionEnd);
    caret = selectionStart + insert.length;
  }

  setValue(next);
  requestAnimationFrame(() => {
    el.selectionStart = el.selectionEnd = caret;
  });
  return true;
}

/** Short reminder shown under a box that accepts formatting. */
export const FORMAT_HINT = "- or * for bullets · 1. numbers · [ ] checkbox · **bold** · *italic*";
