import { ShaderGradient, ShaderGradientCanvas } from "@shadergradient/react";

const ShaderBackdrop = () => (
  <ShaderGradientCanvas
    className="shader-canvas"
    style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    pixelDensity={1}
    pointerEvents="none"
    lazyLoad
  >
    <ShaderGradient
      control="props"
      type="waterPlane"
      animate="on"
      uTime={0}
      uSpeed={0.1}
      uStrength={1.1}
      uDensity={1.2}
      uFrequency={3.4}
      uAmplitude={0.7}
      color1="#2E7DF7"
      color2="#7C6CFF"
      color3="#0A0A11"
      brightness={0.85}
      grain="on"
      lightType="3d"
      envPreset="city"
      reflection={0.12}
      positionX={0}
      positionY={0}
      positionZ={0}
      rotationX={0}
      rotationY={0}
      rotationZ={0}
    />
  </ShaderGradientCanvas>
);

export default ShaderBackdrop;
