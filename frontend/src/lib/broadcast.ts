export const WINDOW_ID = Math.random().toString(36).slice(2, 10);

export interface BroadcastMsg {
  sender: string;
  type: "SYNC_STATE";
  patch: Record<string, any>;
}

let channel: BroadcastChannel | null = null;

export function getTerminalChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    channel = new BroadcastChannel("bbg-terminal");
  }
  return channel;
}

export function broadcastUiPatch(patch: Record<string, any>): void {
  const ch = getTerminalChannel();
  if (!ch) return;
  ch.postMessage({
    sender: WINDOW_ID,
    type: "SYNC_STATE",
    patch,
  } satisfies BroadcastMsg);
}
