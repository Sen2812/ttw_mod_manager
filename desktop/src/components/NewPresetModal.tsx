import { useState } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { X, Copy, FilePlus } from "lucide-react";

export default function NewPresetModal() {
  const t = useT();
  const { showNewPresetModal, setShowNewPresetModal, setPresets, setActivePresetName } = useStore();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createFromCurrent, setCreateFromCurrent] = useState(true);

  if (!showNewPresetModal) return null;

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("newPreset.errorEmpty"));
      return;
    }
    if (trimmed === "Default") {
      setError(t("newPreset.errorReserved"));
      return;
    }
    setIsCreating(true);
    setError(null);
    try {
      const result = await window.api.createPreset(trimmed, createFromCurrent);
      if (!Array.isArray(result)) {
        setError(result.error ?? t("newPreset.errorFailed"));
        return;
      }
      setPresets(result);
      setActivePresetName(trimmed);
      setName("");
      setShowNewPresetModal(false);
    } catch (e: any) {
      setError(e.message || t("newPreset.errorFailed"));
    } finally {
      setIsCreating(false);
    }
  };

  const handleClose = () => {
    if (isCreating) return;
    setError(null);
    setName("");
    setShowNewPresetModal(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="modal-backdrop" onClick={isCreating ? undefined : handleClose} />
      <div className="modal-panel flex flex-col overflow-hidden w-[360px]" role="dialog" aria-modal="true" aria-labelledby="new-preset-title">
        <div className="modal-header">
          <h3 id="new-preset-title" className="flex-1 text-lg font-semibold text-morandi-text">{t("newPreset.title")}</h3>
          <button type="button" onClick={handleClose} disabled={isCreating} className="modal-close-btn" aria-label={t("common.close")}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-4">
          <input
            type="text"
            aria-label={t("newPreset.placeholder")}
            value={name}
            onChange={e => { setName(e.target.value); setError(null); }}
            onKeyDown={e => {
              if (e.key === "Enter") void handleCreate();
              if (e.key === "Escape") handleClose();
            }}
            placeholder={t("newPreset.placeholder")}
            autoFocus
            disabled={isCreating}
            className="input-morandi mb-3"
          />

          <div className="space-y-1">
            <label className="flex items-center gap-2 cursor-pointer py-1">
              <input type="radio" name="preset-source" checked={createFromCurrent} onChange={() => setCreateFromCurrent(true)}
                disabled={isCreating} className="w-4 h-4 text-morandi-accent" />
              <div className="flex items-center gap-1.5">
                <Copy className="w-3.5 h-3.5 text-morandi-text-secondary" />
                <span className="text-sm text-morandi-text">{t("newPreset.copyCurrent")}</span>
              </div>
            </label>
            <label className="flex items-center gap-2 cursor-pointer py-1">
              <input type="radio" name="preset-source" checked={!createFromCurrent} onChange={() => setCreateFromCurrent(false)}
                disabled={isCreating} className="w-4 h-4 text-morandi-accent" />
              <div className="flex items-center gap-1.5">
                <FilePlus className="w-3.5 h-3.5 text-morandi-text-secondary" />
                <span className="text-sm text-morandi-text">{t("newPreset.createEmpty")}</span>
              </div>
            </label>
          </div>

          {error && <p className="text-xs text-morandi-danger mt-3 break-words">{error}</p>}
        </div>
        <div className="modal-footer flex justify-end gap-2">
          <button type="button" onClick={handleClose} disabled={isCreating} className="btn-morandi-ghost">{t("common.cancel")}</button>
          <button type="button" onClick={() => void handleCreate()} disabled={!name.trim() || isCreating} className="btn-morandi">
            {isCreating ? t("newPreset.creating") : t("common.create")}
          </button>
        </div>
      </div>
    </div>
  );
}
