'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'motion/react';

import './EdgeGlow.css';

export interface EdgeGlowProps {
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
  color?: string;
  intensity?: number;
  size?: number;
}

export default function EdgeGlow({
  children,
  className = '',
  style,
  color = 'var(--accent)',
  intensity = 0.35,
  size = 120
}: EdgeGlowProps) {
  const reduce = useReducedMotion();
  const [point, setPoint] = useState({ x: 0, y: 0 });
  const [inside, setInside] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      setPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      setInside(true);
    };
    const onEnter = () => setInside(true);
    const onLeave = () => setInside(false);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  const glowStyle: Record<string, string> = {
    '--eg-x': `${point.x}px`,
    '--eg-y': `${point.y}px`,
    '--eg-color': color,
    '--eg-intensity': `${intensity}`,
    '--eg-size': `${size}px`
  };

  if (reduce || !inside) {
    return (
      <div ref={ref} className={`edge-glow${className ? ` ${className}` : ''}`} style={style}>
        {children}
      </div>
    );
  }

  return (
    <div ref={ref} className={`edge-glow${className ? ` ${className}` : ''}`} style={style}>
      <div
        className="edge-glow__glow"
        style={{
          ...glowStyle,
          opacity: inside ? 1 : 0,
          transition: reduce
            ? 'opacity 0s'
            : 'opacity 0.25s cubic-bezier(0.22, 1, 0.36, 1)'
        }}
      ></div>
      {children}
    </div>
  );
}
