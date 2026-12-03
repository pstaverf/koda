import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { Group, Mesh } from "three";

const arms = [
  { position: [-0.26, 0, 0] as const, rotation: [0, 0, 0.18] as const, size: [0.26, 1.42, 0.32] as const, color: "#5EA8FF" },
  { position: [0.16, 0.36, 0] as const, rotation: [0, 0, 0.7] as const, size: [0.24, 0.86, 0.3] as const, color: "#7C6CFF" },
  { position: [0.14, -0.32, 0] as const, rotation: [0, 0, -0.62] as const, size: [0.24, 0.94, 0.3] as const, color: "#38D6C4" }
];

const Mark = () => {
  const group = useRef<Group>(null);
  const meshes = useRef<Mesh[]>([]);

  useFrame((state, delta) => {
    const current = group.current;
    if (current === null) {
      return;
    }
    current.rotation.y += delta * 0.55;
    current.rotation.x = Math.sin(state.clock.elapsedTime * 0.4) * 0.12;
    current.position.y = Math.sin(state.clock.elapsedTime * 0.9) * 0.06;
    meshes.current.forEach((mesh, index) => {
      mesh.rotation.z += Math.sin(state.clock.elapsedTime * 0.6 + index) * delta * 0.02;
    });
  });

  return (
    <group ref={group}>
      {arms.map((arm, index) => (
        <mesh
          key={arm.color}
          ref={(mesh) => {
            if (mesh !== null) {
              meshes.current[index] = mesh;
            }
          }}
          position={[...arm.position]}
          rotation={[...arm.rotation]}
          castShadow
        >
          <boxGeometry args={[...arm.size]} />
          <meshPhysicalMaterial
            color={arm.color}
            roughness={0.18}
            metalness={0.55}
            clearcoat={1}
            clearcoatRoughness={0.15}
            emissive={arm.color}
            emissiveIntensity={0.12}
          />
        </mesh>
      ))}
    </group>
  );
};

type KodaMark3DProps = {
  height?: number;
  className?: string;
};

const KodaMark3D = ({ height = 200, className }: KodaMark3DProps) => (
  <div className={["mark-3d", className].filter(Boolean).join(" ")} style={{ height }} aria-hidden="true">
    <Canvas camera={{ position: [0, 0, 3.1], fov: 38 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.75} />
      <directionalLight position={[3, 4, 5]} intensity={1.8} color="#ffffff" />
      <pointLight position={[-3, -1.5, 2.5]} intensity={2.4} color="#38D6C4" />
      <pointLight position={[2.5, 2, 2]} intensity={1.6} color="#7C6CFF" />
      <Mark />
    </Canvas>
  </div>
);

export default KodaMark3D;
