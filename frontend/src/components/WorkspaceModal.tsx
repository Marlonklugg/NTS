import React, { useState } from "react";
import { Check, Edit3, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { WIDGET_CATALOG } from "../layouts";
import { useTradingStore } from "../store/tradingStore";
import { WidgetId } from "../types";

export const WorkspaceModal: React.FC = () => {
  const open = useTradingStore((s) => s.workspaceModalOpen);
  const setOpen = useTradingStore((s) => s.setWorkspaceModalOpen);
  const presets = useTradingStore((s) => s.presets);
  const activePresetId = useTradingStore((s) => s.activePresetId);
  const selectPreset = useTradingStore((s) => s.selectPreset);
  const createPreset = useTradingStore((s) => s.createPreset);
  const renamePreset = useTradingStore((s) => s.renamePreset);
  const deletePreset = useTradingStore((s) => s.deletePreset);
  const resetPresets = useTradingStore((s) => s.resetPresets);
  const swapPanelWidget = useTradingStore((s) => s.swapPanelWidget);
  const updateActivePresetGrid = useTradingStore((s) => s.updateActivePresetGrid);
  const customizeMode = useTradingStore((s) => s.customizeMode);
  const setCustomizeMode = useTradingStore((s) => s.setCustomizeMode);
  const pushToast = useTradingStore((s) => s.pushToast);

  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  if (!open) return null;

  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];
  const slots =
    activePreset.mode === "single" && activePreset.singleGrid
      ? activePreset.singleGrid.panels.map((p) => ({ group: "WORKSPACE", ...p }))
      : activePreset.monitors
      ? ([1, 2] as const).flatMap((m) =>
          (activePreset.monitors![m]?.panels || []).map((p) => ({ group: `MON ${m}`, ...p }))
        )
      : [];
  const editableGrid =
    activePreset.mode === "single" && activePreset.singleGrid
      ? activePreset.singleGrid
      : activePreset.monitors?.[2];

  const handleCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    createPreset(trimmed, activePresetId);
    setNewName("");
    pushToast(`WORKSPACE CREATED: ${trimmed.toUpperCase()}`, "green");
  };

  const handleSaveRename = (id: string) => {
    if (editDraft.trim()) {
      renamePreset(id, editDraft.trim());
      pushToast(`RENAMED WORKSPACE → ${editDraft.trim().toUpperCase()}`, "cyan");
    }
    setEditingId(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="askb-modal w-[780px] max-w-[96vw] max-h-[86vh] bg-[#0A0A0A] border border-[#FF9900] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="h-8 bg-[#121212] border-b border-[#262626] px-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-sans font-bold text-[11px] tracking-wider text-[#FF9900] uppercase">
              WORKSPACE LAYOUT MANAGER
            </span>
            <span className="px-1.5 py-0.5 bg-black border border-[#262626] text-[10px] font-mono text-[#00C8FF]">
              PERSISTED IN LOCALSTORAGE
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-[#7A7A7A] hover:text-white p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[270px_minmax(0,1fr)] divide-x divide-[#262626] overflow-hidden">
          {/* Left Column: Preset List & Create */}
          <div className="flex flex-col min-h-0 overflow-hidden bg-black">
            <div className="px-2.5 py-1.5 bg-[#121212] border-b border-[#262626] font-sans font-bold text-[10px] tracking-wider text-[#8C8C8C] uppercase">
              SAVED WORKSPACES ({presets.length})
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#191919]">
              {presets.map((p) => {
                const isActive = p.id === activePresetId;
                const isEditing = editingId === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => !isEditing && selectPreset(p.id)}
                    className={`p-2 cursor-pointer transition-colors ${
                      isActive ? "bg-[#0D2B45] border-l-2 border-l-[#FF9900]" : "hover:bg-[#121212]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            autoFocus
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleSaveRename(p.id)}
                            className="flex-1 min-w-0 h-5 bg-black border border-[#FF9900] px-1 text-[11px] text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveRename(p.id)}
                            className="p-0.5 text-[#00FF66]"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="font-sans font-bold text-[11px] text-white truncate">
                          {p.name}
                        </span>
                      )}

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <span className="px-1 bg-black border border-[#262626] text-[9px] font-mono text-[#00C8FF] uppercase">
                          {p.mode}
                        </span>
                        <button
                          type="button"
                          title="Rename layout"
                          onClick={() => {
                            setEditingId(p.id);
                            setEditDraft(p.name);
                          }}
                          className="p-0.5 text-[#7A7A7A] hover:text-[#FF9900]"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        {!p.builtIn && (
                          <button
                            type="button"
                            title="Delete custom layout"
                            onClick={() => {
                              deletePreset(p.id);
                              pushToast(`DELETED WORKSPACE: ${p.name}`, "amber");
                            }}
                            className="p-0.5 text-[#7A7A7A] hover:text-[#FF3333]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[10px] text-[#7A7A7A] mt-0.5 leading-snug">
                      {p.description}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* New Custom Preset & Reset */}
            <div className="p-2 bg-[#0A0A0A] border-t border-[#262626] flex flex-col gap-1.5 shrink-0">
              <div className="text-[10px] font-sans font-bold tracking-wider text-[#8C8C8C] uppercase">
                CLONE CURRENT AS NEW PRESET
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                  placeholder="Custom layout name..."
                  className="flex-1 min-w-0 h-6 bg-black border border-[#262626] focus:border-[#FF9900] px-1.5 text-[11px] text-white outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreate}
                  className="px-2 h-6 bg-[#FF9900] text-black font-sans font-bold text-[10px] flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>SAVE NEW</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetPresets();
                  pushToast("RESET ALL WORKSPACES TO FACTORY DEFAULTS", "amber");
                }}
                className="w-full h-6 bg-[#121212] border border-[#262626] hover:border-[#FF3333] text-[#A3A3A3] hover:text-[#FF3333] font-sans font-semibold text-[10px] flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RESET DEFAULT LAYOUTS</span>
              </button>
            </div>
          </div>

          {/* Right Column: Customize Widget Slots & Grid */}
          <div className="flex flex-col min-h-0 overflow-hidden bg-[#050505]">
            <div className="px-3 py-1.5 bg-[#121212] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
              <span className="font-sans font-bold text-[10px] tracking-wider text-[#FF9900] uppercase truncate">
                SLOT CONFIGURATION · {activePreset.name}
              </span>
              <button
                type="button"
                onClick={() => setCustomizeMode(!customizeMode)}
                className={`px-2 py-0.5 border text-[10px] font-sans font-bold whitespace-nowrap ${
                  customizeMode
                    ? "bg-[#00FF66] text-black border-[#00FF66]"
                    : "bg-black text-[#00C8FF] border-[#262626] hover:border-[#00C8FF]"
                }`}
              >
                {customizeMode ? "INLINE HEADER EDIT: ON" : "INLINE HEADER EDIT: OFF"}
              </button>
            </div>

            {editableGrid && (
              <div className="px-3 py-2 bg-[#0A0A0A] border-b border-[#262626] grid grid-cols-2 gap-2 shrink-0">
                <label className="flex flex-col gap-0.5 text-[10px] text-[#8C8C8C]">
                  <span className="font-sans font-bold uppercase tracking-wider">MON 2 GRID COLUMNS</span>
                  <input
                    type="text"
                    value={editableGrid.gridTemplateColumns}
                    onChange={(e) =>
                      updateActivePresetGrid(e.target.value, editableGrid.gridTemplateRows)
                    }
                    className="h-6 bg-black border border-[#262626] focus:border-[#FF9900] px-1.5 font-mono text-[10px] text-white outline-none"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-[#8C8C8C]">
                  <span className="font-sans font-bold uppercase tracking-wider">MON 2 GRID ROWS</span>
                  <input
                    type="text"
                    value={editableGrid.gridTemplateRows}
                    onChange={(e) =>
                      updateActivePresetGrid(editableGrid.gridTemplateColumns, e.target.value)
                    }
                    className="h-6 bg-black border border-[#262626] focus:border-[#FF9900] px-1.5 font-mono text-[10px] text-white outline-none"
                  />
                </label>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
              {slots.map((slot) => (
                <div
                  key={slot.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 bg-[#0A0A0A] border border-[#262626]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 bg-[#121212] border border-[#262626] font-mono text-[10px] text-[#00C8FF] shrink-0">
                      {slot.group}
                    </span>
                    <span className="font-mono text-[10px] text-[#7A7A7A] uppercase truncate">
                      {slot.area}
                    </span>
                  </div>

                  <select
                    value={slot.widgetId || "chart"}
                    onChange={(e) => swapPanelWidget(slot.id, e.target.value as WidgetId)}
                    className="w-64 h-6 bg-black border border-[#262626] focus:border-[#FF9900] px-1.5 text-[11px] font-sans text-white outline-none"
                  >
                    {WIDGET_CATALOG.map((w) => (
                      <option key={w.widgetId} value={w.widgetId}>
                        [{w.group}] {w.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
