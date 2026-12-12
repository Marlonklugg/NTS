import { useCallback, useEffect, useState } from "react";
import { apiGet } from "../lib/api";

export function usePoll<T>(url: string | null, intervalMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(!!url);
  const [error, setError] = useState<string | null>(null);

  const fetchNow = useCallback(async () => {
    if (!url) return;
    try {
      setError(null);
      const res = await apiGet<T>(url);
      setData(res);
    } catch (err: any) {
      setError(err.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    if (!url) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchNow();
    if (intervalMs > 0) {
      const id = window.setInterval(fetchNow, intervalMs);
      return () => window.clearInterval(id);
    }
  }, [url, intervalMs, fetchNow]);

  return { data, loading, error, refetch: fetchNow };
}
