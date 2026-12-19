import { useEffect, useRef, useState } from "react";
import { parseSnapshot, type Snapshot } from "./analytics";

export function useMonitor() {
  const [data, setData] = useState<Snapshot>();
  const [synced, setSynced] = useState<Date>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [interval, setIntervalMs] = useState(5000);
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    let next: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    let disposed = false;

    function cancel() {
      clearTimeout(next);
      request?.abort();
      request = undefined;
    }

    async function load() {
      if (disposed || request || document.hidden) return;
      clearTimeout(next);
      if (!navigator.onLine) {
        setError("Offline");
        return;
      }
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 15000);
      setBusy(true);
      try {
        const res = await fetch("/api/givy-live", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const snapshot = parseSnapshot(await res.json());
        if (request !== controller) return;
        setData(snapshot);
        setSynced(new Date());
        setError("");
      } catch {
        if (request === controller) setError(navigator.onLine ? "Sinkronisasi gagal" : "Offline");
      } finally {
        clearTimeout(timeout);
        if (request === controller) {
          request = undefined;
          setBusy(false);
          if (interval && !document.hidden && navigator.onLine) next = setTimeout(load, interval);
        }
      }
    }

    function visibility() {
      if (document.hidden || !navigator.onLine) {
        cancel();
        setBusy(false);
        if (!navigator.onLine) setError("Offline");
      } else if (interval) void load();
      else setError(prev => (prev === "Offline" ? "Belum disinkronkan" : prev));
    }

    refresh.current = load;
    if (interval) void load();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", visibility);
    window.addEventListener("offline", visibility);
    return () => {
      disposed = true;
      cancel();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", visibility);
      window.removeEventListener("offline", visibility);
    };
  }, [interval]);

  return {
    data,
    synced,
    busy,
    error,
    interval,
    refresh: () => refresh.current(),
    changeInterval(ms: number) {
      if (ms !== interval) {
        setBusy(false);
        setIntervalMs(ms);
      }
    },
  };
}
