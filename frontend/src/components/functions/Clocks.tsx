import React, { useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { usePoll } from "../../hooks/usePoll";
import { fmtCountdown } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { MarketSessionInfo } from "../../types";
import { FunctionComponentProps } from "./registry";

interface NtsRoutineMilestone {
  hhmm: string;
  mins: number;
  endMins: number;
  tone: "amber" | "green" | "red" | "cyan";
  message: string;
}

const NTS_SCHEDULE: NtsRoutineMilestone[] = [
  {
    hhmm: "09:58",
    mins: 9 * 60 + 58,
    endMins: 10 * 60,
    tone: "amber",
    message: "PREMARKET ALERT: US PREMARKET OPENS IN 2 MINUTES",
  },
  {
    hhmm: "10:00",
    mins: 10 * 60,
    endMins: 15 * 60 + 28,
    tone: "cyan",
    message: "US PREMARKET OPEN — RUN NTS SCANNER & CATALYST CHECK",
  },
  {
    hhmm: "15:28",
    mins: 15 * 60 + 28,
    endMins: 15 * 60 + 30,
    tone: "amber",
    message: "MARKET OPEN ALERT: NASDAQ OPENS IN 2 MINUTES — NO BLIND OPEN FOMO, WAIT FOR CONFIRMATION",
  },
  {
    hhmm: "15:30",
    mins: 15 * 60 + 30,
    endMins: 21 * 60 + 45,
    tone: "green",
    message: "NASDAQ REGULAR OPEN — WATCH PMH BREAKOUTS & VWAP RECLAIMS",
  },
  {
    hhmm: "21:45",
    mins: 21 * 60 + 45,
    endMins: 22 * 60 + 15,
    tone: "red",
    message: "SESSION CLOSE WARNING — FLATTEN ALL INTRADAY POSITIONS (NO OVERNIGHT HOLDS)",
  },
];

function formatClockZone(now: Date, timeZone: string, mode: "DE" | "NY") {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;

  const hh = parseInt(map.hour || "0", 10) % 24;
  const mm = parseInt(map.minute || "0", 10);
  const ss = map.second || "00";
  const tzRaw = (map.timeZoneName || "").toUpperCase();

  let tzLabel = tzRaw;
  let germanShort = "MEZ";
  if (mode === "DE") {
    const isDst = tzRaw.includes("+2") || tzRaw === "CEST" || tzRaw === "MESZ";
    tzLabel = isDst ? "CEST / MESZ" : "CET / MEZ";
    germanShort = isDst ? "MESZ" : "MEZ";
  } else {
    const isDst = tzRaw.includes("-4") || tzRaw === "EDT";
    tzLabel = isDst ? "EDT" : "EST";
  }

  return {
    timeStr: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${ss}`,
    dateStr: `${(map.weekday || "").toUpperCase()} ${(map.month || "").toUpperCase()} ${map.day || ""}`,
    minutesOfDay: hh * 60 + mm,
    tzLabel,
    germanShort,
  };
}

const Clocks: React.FC<FunctionComponentProps> = () => {
  const { data: polledSession } = usePoll<MarketSessionInfo>("/api/session", 15000);
  const wsSession = useTradingStore((s) => s.wsStatus.session);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const sessionSyncRef = useRef<{ session: MarketSessionInfo; fetchedAt: number } | null>(null);

  const activeSession = polledSession || wsSession;

  useEffect(() => {
    if (activeSession) {
      sessionSyncRef.current = { session: activeSession, fetchedAt: Date.now() };
    }
  }, [activeSession]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const nowDate = new Date(nowMs);
  const de = formatClockZone(nowDate, "Europe/Berlin", "DE");
  const ny = formatClockZone(nowDate, "America/New_York", "NY");

  const synced = sessionSyncRef.current;
  const remainingSeconds = synced
    ? Math.max(0, synced.session.seconds_to_next - Math.floor((nowMs - synced.fetchedAt) / 1000))
    : activeSession?.seconds_to_next ?? 0;

  // Determine active NTS routine alert from German CET/CEST clock
  const activeAlert =
    NTS_SCHEDULE.find((m) => de.minutesOfDay >= m.mins && de.minutesOfDay < m.endMins) || null;
  const nextMilestone =
    NTS_SCHEDULE.find((m) => de.minutesOfDay < m.mins) || NTS_SCHEDULE[0];

  const bannerToneCls = !activeAlert
    ? "bg-[#121212] border-[#262626] text-[#A3A3A3]"
    : activeAlert.tone === "red"
    ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
    : activeAlert.tone === "green"
    ? "bg-[#041A0B] border-[#00FF66] text-[#00FF66]"
    : activeAlert.tone === "cyan"
    ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
    : "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]";

  const phase = activeSession?.phase || "CLOSED";

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden panel-cq">
      {/* Active NTS Daily Routine Alert Banner */}
      <div className={`px-2 py-1 border-b flex items-start gap-1.5 shrink-0 ${bannerToneCls}`}>
        <BellRing className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="font-mono font-bold text-[9.5px] leading-tight">
            {activeAlert
              ? `${activeAlert.hhmm} ${de.germanShort} · ${activeAlert.message}`
              : `OFF-SESSION (${phase}) · NEXT ${nextMilestone.hhmm} ${de.germanShort}: ${nextMilestone.message}`}
          </div>
        </div>
      </div>

      {/* Scrollable Clocks & 5-Point NTS Routine Schedule */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-1.5 flex flex-col gap-1.5">
        {/* Synchronized Germany (CET/CEST) & New York (EST/EDT) Clocks */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(135px,1fr))] gap-1 min-w-0 shrink-0">
          <div className="px-2 py-1.5 bg-[#0A0A0A] border border-[#262626] flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="font-sans font-bold text-[9.5px] text-[#00C8FF] truncate">GERMANY</span>
              <span className="px-1 bg-[#121212] border border-[#262626] font-mono text-[8.5px] text-[#A3A3A3] shrink-0">
                {de.tzLabel}
              </span>
            </div>
            <div className="font-mono text-[14px] font-bold text-white tabular-nums leading-tight">
              {de.timeStr}
            </div>
            <div className="font-mono text-[8.5px] text-[#7A7A7A]">{de.dateStr}</div>
          </div>

          <div className="px-2 py-1.5 bg-[#0A0A0A] border border-[#262626] flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="font-sans font-bold text-[9.5px] text-[#FF9900] truncate">NEW YORK</span>
              <span className="px-1 bg-[#121212] border border-[#262626] font-mono text-[8.5px] text-[#A3A3A3] shrink-0">
                {ny.tzLabel}
              </span>
            </div>
            <div className="font-mono text-[14px] font-bold text-[#FF9900] tabular-nums leading-tight">
              {ny.timeStr}
            </div>
            <div className="font-mono text-[8.5px] text-[#7A7A7A]">
              T-{activeSession ? fmtCountdown(remainingSeconds) : "--:--:--"}
            </div>
          </div>
        </div>

        {/* NTS German Session Routine Checkpoints */}
        <div className="bg-[#080808] border border-[#262626] divide-y divide-[#191919] text-[9px]">
          {NTS_SCHEDULE.map((m) => {
            const isCurrent = activeAlert?.hhmm === m.hhmm;
            return (
              <div
                key={m.hhmm}
                className={`px-1.5 py-1 flex items-start gap-1.5 ${
                  isCurrent ? "bg-[#161200] text-[#FF9900] font-bold" : "text-[#8C8C8C]"
                }`}
              >
                <span className="font-mono text-[#00C8FF] font-bold shrink-0">
                  {m.hhmm} {de.germanShort}
                </span>
                <span className="font-sans leading-tight">{m.message}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Clocks;
