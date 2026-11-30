"use client";

// Whether this device receives reminders at all, on a goal's Info tab. Which
// to-dos remind you, and when, is set on each to-do.

import { useEffect, useState } from "react";
import { BellOff, BellRing, Send, Smartphone } from "lucide-react";
import { deviceStatus, disablePush, enablePush, sendTestPush, type DeviceStatus } from "@/lib/push";

const Label = ({ children }: { children: React.ReactNode }) => (
  <div className="text-[9px] font-black uppercase tracking-wider text-zinc-700 mb-2">{children}</div>
);

const chip =
  "px-2.5 py-1 bg-zinc-900/50 border border-zinc-800 text-zinc-500 text-[10px] font-bold uppercase transition-colors";
const chipHover = "hover:border-emerald-500/30 hover:text-emerald-400";
// --- this device ------------------------------------------------------------

const STATUS_TEXT: Record<DeviceStatus, string> = {
  unsupported: "This browser cannot receive notifications.",
  "needs-install":
    "On iPhone, reminders only reach the installed app: tap Share, then Add to Home Screen, and open Genesis from there.",
  denied: "Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.",
  off: "This device does not receive reminders yet.",
  on: "This device receives reminders, even with the app closed.",
};

export function DeviceReminders({ adminKey }: { adminKey: string }) {
  const [status, setStatus] = useState<DeviceStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [devices, setDevices] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const look = () =>
      deviceStatus()
        .then((s) => live && setStatus(s))
        .catch(() => live && setStatus("unsupported"));

    look();
    // Coming back to the app re-checks, so the panel never shows a stale "off"
    // from the moment before the service worker was ready.
    const onVisible = () => {
      if (document.visibilityState === "visible") look();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", look);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", look);
    };
  }, []);

  useEffect(() => {
    if (!adminKey) return;
    let live = true;
    fetch("/api/push", { headers: { "x-admin-key": adminKey }, cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!live) return;
        if (typeof d?.devices === "number") setDevices(d.devices);
        if (d && d.configured === false) setNote({ text: "Push is not set up on the server yet (VAPID keys missing).", bad: true });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [adminKey, status]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      setNote({ text: (err as Error).message || "Something went wrong.", bad: true });
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    act(async () => {
      const s = await enablePush(adminKey);
      setStatus(s);
      if (s === "on") setNote({ text: "Done. Send a test to check it arrives." });
    });

  const turnOff = () => act(async () => setStatus(await disablePush(adminKey)));

  const test = () =>
    act(async () => {
      const r = await sendTestPush(adminKey);
      setNote(
        r.sent
          ? { text: `Sent to ${r.sent} device${r.sent === 1 ? "" : "s"}.` }
          : { text: "No device took the test. Turn reminders off and on again here.", bad: true }
      );
    });

  if (!status) return null;

  return (
    <div>
      <Label>
        <span className="inline-flex items-center gap-1.5">
          <Smartphone size={9} /> Notifications on this device
        </span>
      </Label>
      <div className="p-3 border border-zinc-800 bg-zinc-900/30 space-y-2.5">
        <p className={`text-[10px] leading-relaxed ${status === "on" ? "text-emerald-500/90" : "text-zinc-500"}`}>
          {STATUS_TEXT[status]}
          {devices !== null && devices > 0 && (
            <span className="text-zinc-700">
              {" "}
              ({devices} device{devices === 1 ? "" : "s"} signed up.)
            </span>
          )}
        </p>
        {status === "off" && (
          <button
            onClick={turnOn}
            disabled={busy}
            className="w-full py-2 inline-flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider border bg-emerald-500/10 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/20 transition-colors disabled:opacity-50"
          >
            <BellRing size={11} /> {busy ? "Turning on…" : "Turn on for this device"}
          </button>
        )}
        {status === "on" && (
          <div className="flex gap-1">
            <button onClick={test} disabled={busy} className={`flex-1 inline-flex items-center justify-center gap-1.5 ${chip} ${chipHover} disabled:opacity-50`}>
              <Send size={10} /> Send test
            </button>
            <button
              onClick={turnOff}
              disabled={busy}
              className={`inline-flex items-center gap-1.5 ${chip} hover:border-red-500/30 hover:text-red-400 disabled:opacity-50`}
            >
              <BellOff size={10} /> Turn off
            </button>
          </div>
        )}
        {note && <p className={`text-[10px] ${note.bad ? "text-red-400" : "text-zinc-500"}`}>{note.text}</p>}
      </div>
    </div>
  );
}
