import { useEffect, useRef } from "react";
import { renderUmamiGlobe, type UmamiGlobeOptions } from "../client/index";

export type { UmamiGlobeOptions, UmamiGlobeInstance, GlobeData, GlobeMarker } from "../client/index";

export interface UmamiGlobeProps extends UmamiGlobeOptions {
  className?: string;
  style?: React.CSSProperties;
}

/**
 * React visitor globe component.
 *
 * ```tsx
 * import { UmamiGlobe } from "umami-maps/react";
 *
 * <UmamiGlobe endpoint="/api/visitor-globe" size={250} dark />
 * ```
 */
export function UmamiGlobe({ className, style, ...options }: UmamiGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Re-create the globe only when visual options change
  const { endpoint, size, dark, rotateSpeed } = options;

  // biome-ignore lint/correctness/useExhaustiveDependencies: options object is intentionally read from a ref
  useEffect(() => {
    if (!containerRef.current) return;
    const instance = renderUmamiGlobe(containerRef.current, optionsRef.current);
    return () => instance.destroy();
  }, [endpoint, size, dark, rotateSpeed]);

  return <div ref={containerRef} className={className} style={style} />;
}
