# GENESIS_VAULT 🗄️

> **SYSTEM_STATUS:** ONLINE  
> **SECURITY_LEVEL:** VERIFIED  
> **UPLINKS:** [Live site](https://genesis.insects.ltd) · [Vercel dashboard](https://vercel.com/asytuyfs-projects/genisis-vault) · [Deployments](https://vercel.com/asytuyfs-projects/genisis-vault/deployments) · [Logs](https://vercel.com/asytuyfs-projects/genisis-vault/logs) · [Env vars](https://vercel.com/asytuyfs-projects/genisis-vault/settings/environment-variables)  

An industrial-themed hub for my personal projects and day-to-day tools: goals, a study timer, notes, habits, spending and a command archive. Every page shares the kinetic "MEN AT WORK" hazard frame, and each page can be installed on its own as an app.

## 🗺️ Pages

| Page | Path | App name | What it's for |
|---|---|---|---|
| [Home](#-home) | `/` | GENESIS | Directory of my GitHub projects |
| [Task Forge](#-task-forge--goals) | `/goals` | TASK_FORGE | Goals, their to-dos and reminders |
| [Focus Lab](#-focus-lab--study) | `/study` | FOCUS_LAB | Study timer with a video background |
| [Knowledge Vault](#-knowledge-vault--library) | `/library` | KNOWLEDGE | Notes and tutorials |
| [Tracker](#-tracker--streaks) | `/streaks` | TRACKER | GitHub contributions, habits, pinned links |
| [Spend Control](#-spend-control--spend) | `/spend` | SPEND_CTRL | Budget, subscriptions and Klarna |
| [Command Archive](#-command-archive--archive) | `/archive` | ARCHIVE | Commands worth remembering |

Move between pages with the file-tree menu.

---

### 🏠 Home
*   **Live uplink:** lists my GitHub repositories (forks left out), fetched live from the GitHub API.
*   **Search:** filters by repository name or language.
*   **Holographic stickers:** draggable, with chromatic aberration and physics.

### 🎯 Task Forge — `/goals`
*   **Goals** with deadlines, shown as cards or as one departures board of every to-do (**B** switches; the choice is kept per device).
*   **To-dos** inside each goal: drag to reorder, a **When** field (a day and a start time; add an end and it becomes a time slot), any number of links (opened one by one or all at once) and a time-box countdown that chimes when it runs out.
*   **Reminders per to-do:** switch *Remind me* on and type how many hours before (`1`, `0.5` = 30 min, `0.25` = 15 min). Switching it on never sends one straight away. See [Reminders](#-reminders-push-notifications).
*   Finished to-dos clear themselves a day after they were ticked.
*   Private goals are only shown in [admin mode](#-admin-mode).
*   **Keyboard:** `N` new goal · `/` search · `B` cards or board · inside a goal `1` `2` `3` for To-dos, Done, Info · `⌘/Ctrl + Enter` save · `Esc` close.

### 🧪 Focus Lab — `/study`
*   **Pomodoro timer** with focus and break lengths you set. Reset starts a fresh focus session; **Skip** ends a break early. The countdown shows in the browser tab.
*   **YouTube background:** paste a video or playlist link, or pick a preset. It stays hidden until it plays, so YouTube's buttons never show, and it has volume, mute and next-video controls. Rainbow stars glow brighter as the session runs out.
*   **Widgets:** quick links, session tasks (cleared on refresh) and upcoming goal deadlines, which you can add to and tick off from here.
*   Sessions and minutes studied today are counted per device.

### 📚 Knowledge Vault — `/library`
Notes and tutorials sorted by category. Note text is saved to the database and syncs across devices.

Notes are written in a simplified **Markdown**:

| Type this | You get |
|---|---|
| `# Title`, `## Section`, `### Sub` | headings |
| `**bold**` | **bold** |
| `*italic*` or `_italic_` | *italic* |
| `~~text~~` | ~~struck through~~ |
| `` `code` `` | inline code |
| ```` ``` ```` on its own line, then again to close | code block |
| `- item`, `* item` or `+ item` | bullet point (needs the space after the mark) |
| `  - item` (2 spaces or a tab in front) | indented bullet, one level per 2 spaces |
| `1. item` or `1) item` | numbered item |
| `[text](https://link.com)` | link, opens in a new tab |
| `> text` | quote |
| `---` on its own line | divider |
| `![image](url)` | image |
| `![image\|50%](url)` or `![image\|300](url)` | image at half the note's width, or 300px wide |

**Images:** paste a screenshot or pick a file and it's compressed and inserted for you. These images are stored **only in that browser on that device** (IndexedDB), so they don't sync, and the installed app keeps separate storage from Safari. An image pasted as a web link (`https://…`) shows everywhere.

### 🔥 Tracker — `/streaks`
*   **GitHub contributions** heatmap for any username, by year or period. Tap a day to see what was pushed.
*   **Habits** with a colour and how often they're due, ticked off by day with a Monday-to-Sunday week picker, plus streak stats.
*   **Things to remember** and **pinned links** (shown with each site's icon), both synced between devices.

### 💸 Spend Control — `/spend`
*   **Monthly budget** from the money that comes in and its payday, with what's left.
*   **Upcoming payments**, soonest first, and **subscriptions** with free trials and payment cards.
*   **Klarna:** a monthly credit, payments logged against the oldest month still owing, or a month entered as one total.
*   **Push warnings** three days before a charge, and the day before and the day of a trial turning paid, held until a reasonable hour.
*   Locked unless in [admin mode](#-admin-mode); the API won't send any of it otherwise.

### 📟 Command Archive — `/archive`
Searchable list of commands with a category, a description and a date. They live in [`public/snippets.json`](public/snippets.json); add an entry there to add a command.

---

## 🔑 Admin mode
Editing, private goals and the Spend page need the admin key (`ADMIN_PASSWORD`). Type it in the key field of the file-tree menu to unlock; it's remembered on that device until you lock again. Without it, pages are read-only.

## 📱 Installing as apps
Each page has its own manifest, name and icon, so it can be added to the home screen on its own (on iPhone: Share → *Add to Home Screen*). Moving to another page from the menu stays inside the app.

## 🔔 Reminders (push notifications)
To-dos with a reminder, and upcoming payments, send a push notification to every device that turned notifications on. The app can be closed when they arrive.

*   **Which to-dos:** set on each to-do (*Remind me* switch + hours before). It needs a **When** time to know when.
*   **Which devices:** open any goal → **Info** → *Notifications on this device* → **Turn on**. This is per device. On iPhone, install the page to the Home Screen first and open it from there (iOS 16.4+). A browser tab without push still shows reminders while it stays open.

Each reminder is sent once. One-time setup:

1.  Generate keys: `npx web-push generate-vapid-keys`
2.  Add environment variables in Vercel:
    *   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: from step 1
    *   `VAPID_SUBJECT`: `mailto:you@example.com` or the site's `https://` URL
    *   `CRON_SECRET`: any long random string
3.  Have something call `GET /api/reminders` every 5 minutes with the header `Authorization: Bearer <CRON_SECRET>`, or with `?key=<CRON_SECRET>` in the URL. The Vercel Hobby plan only allows daily crons, so use a free scheduler such as [cron-job.org](https://cron-job.org) or Upstash QStash. On Vercel Pro, a `vercel.json` cron with `"schedule": "*/5 * * * *"` works too; Vercel sends the header by itself.

## 🛠️ Tech stack
*   **Core:** Next.js 16 (App Router), React 19, TypeScript
*   **Styling:** Tailwind CSS v4
*   **Motion:** Framer Motion
*   **Data:** Upstash Redis (goals, habits, notes, links, money, settings)
*   **Push:** Web Push (`web-push`) with a service worker
*   **Icons:** Lucide React & Simple Icons
*   **Hosting:** Vercel, deployed on every push to `main`

## ⚡ Local initialization
```bash
npm install
npm run dev
```

Environment variables (`.env.local`, and in Vercel):

| Variable | Used for |
|---|---|
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | the database |
| `ADMIN_PASSWORD` | the admin key |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET` | push reminders (optional) |

---
*Genesis Vault Storage Unit 01 // Authorized Personnel Only*
