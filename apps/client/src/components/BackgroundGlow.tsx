import { lazy, Suspense, useEffect, useState } from "react";
import { isReducedMotion, isReducedTransparency, useAppearanceStore } from "../store/appearance.js";

const ShaderBackdrop = lazy(() => import("./ShaderBackdrop.js"));

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const scheduleIdle = (task: () => void): (() => void) => {
  const idle = window as IdleWindow;
  if (typeof idle.requestIdleCallback === "function") {
    const handle = idle.requestIdleCallback(task, { timeout: 2000 });
    return () => idle.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(task, 600);
  return () => window.clearTimeout(handle);
};

export const BackgroundGlow = () => {
  const motion = useAppearanceStore((state) => state.motion);
  const transparency = useAppearanceStore((state) => state.transparency);
  const shaderHidden = isReducedMotion(motion) || isReducedTransparency(transparency);
  const [shaderReady, setShaderReady] = useState(false);

  useEffect(() => {
    if (shaderHidden) {
      setShaderReady(false);
      return;
    }
    return scheduleIdle(() => setShaderReady(true));
  }, [shaderHidden]);

  return (
    <div className="ambient" aria-hidden="true">
      {shaderReady ? (
        <span className="ambient-shader">
          <Suspense fallback={null}>
            <ShaderBackdrop />
          </Suspense>
        </span>
      ) : null}
      <span className="ambient-orb ambient-orb-blue" />
      <span className="ambient-orb ambient-orb-violet" />
      <span className="ambient-orb ambient-orb-teal" />
      <span className="ambient-grain" />
    </div>
  );
};
