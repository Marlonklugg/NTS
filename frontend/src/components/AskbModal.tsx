import React, { useEffect, useRef, useState } from "react";
import { X, Send } from "lucide-react";
import { apiPost } from "../lib/api";
import { useTradingStore } from "../store/tradingStore";

export const AskbModal: React.FC = () => {
  const askbOpen = useTradingStore((s) => s.askbOpen);
  const askbSymbol = useTradingStore((s) => s.askbSymbol);
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);

  const targetSymbol = askbSymbol || activeSymbol;
  const [question, setQuestion] = useState("Summarize scalp setup, float/dilution risk, key levels & latest catalysts.");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ mode: string; answer: string; symbol: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [pos, setPos] = useState({ x: 140, y: 70 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const runQuery = async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiPost("/api/askb", { symbol: targetSymbol, question: q });
      setResult(res);
    } catch (err: any) {
      setError(err.message || "ASKB request failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (askbOpen) {
      runQuery(question);
    }
  }, [askbOpen, targetSymbol]);

  if (!askbOpen) return null;

  const onMouseDownHeader = (e: React.MouseEvent) => {
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(0, dragRef.current.origX + (ev.clientX - dragRef.current.startX)),
        y: Math.max(28, dragRef.current.origY + (ev.clientY - dragRef.current.startY)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      style={{ left: pos.x, top: pos.y }}
      className="askb-modal fixed z-50 w-[640px] max-w-[92vw] bg-[#121212] border border-[#FF9900] flex flex-col"
    >
      <div
        onMouseDown={onMouseDownHeader}
        className="h-7 bg-[#0A0A0A] border-b border-[#262626] px-2 flex items-center justify-between cursor-move"
      >
        <div className="flex items-center gap-2">
          <span className="text-[#FF9900] font-bold">ASKB (Beta) by Bloomberg AI</span>
          <span className="px-1 bg-[#0D2B45] text-[#00C8FF] text-[10px] font-bold">{targetSymbol}</span>
          {result?.mode && (
            <span className="text-[10px] text-[#7A7A7A]">{result.mode}</span>
          )}
        </div>
        <button onClick={() => setAskbOpen(false)} className="text-[#7A7A7A] hover:text-white">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-2 flex gap-1.5 border-b border-[#262626] bg-black">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runQuery(question)}
          className="flex-1 h-6 bg-[#0A0A0A] border border-[#262626] px-2 text-white outline-none focus:border-[#FF9900]"
        />
        <button
          onClick={() => runQuery(question)}
          disabled={loading}
          className="px-2.5 h-6 bg-[#FF9900] text-black font-bold flex items-center gap-1 disabled:opacity-50"
        >
          <Send className="w-3 h-3" />
          <span>ASK</span>
        </button>
      </div>

      <div className="p-2.5 max-h-[340px] overflow-auto bg-black text-[11px] leading-relaxed whitespace-pre-wrap">
        {loading ? (
          <div className="text-[#FF9900]">QUERYING LIVE FUNDAMENTALS, LEVELS & NEWS FOR {targetSymbol}...</div>
        ) : error ? (
          <div className="text-[#FF3333]">ERROR: {error}</div>
        ) : result ? (
          <div className="text-white">{result.answer}</div>
        ) : null}
      </div>
    </div>
  );
};
