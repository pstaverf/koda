import { RefreshCw, X } from "lucide-react";
import { strings } from "../strings.js";
import { usePwaStore } from "../store/pwa.js";

export const PwaUpdateBanner = () => {
  const updateReady = usePwaStore((state) => state.updateReady);
  const applyUpdate = usePwaStore((state) => state.applyUpdate);
  const dismissUpdate = usePwaStore((state) => state.dismissUpdate);

  if (!updateReady) {
    return null;
  }

  return (
    <aside className="pwa-banner glass-strong" role="status">
      <span className="pwa-banner-text">
        <strong>{strings.pwa.updateTitle}</strong>
        <span className="text-tertiary">{strings.pwa.updateText}</span>
      </span>
      <button type="button" className="pwa-banner-action" onClick={applyUpdate}>
        <RefreshCw size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>{strings.pwa.update}</span>
      </button>
      <button type="button" className="pwa-banner-close" onClick={dismissUpdate} aria-label={strings.common.dismiss}>
        <X size={18} strokeWidth={1.9} aria-hidden="true" />
      </button>
    </aside>
  );
};
