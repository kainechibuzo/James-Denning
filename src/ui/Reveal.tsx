'use client';

import AnimatedContent from './AnimatedContent';

export interface RevealProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  trigger?: 'mount' | 'view';
  delay?: number;
  distance?: number;
  duration?: number;
  threshold?: number;
  blur?: number;
  once?: boolean;
  stagger?: number;
  container?: string;
}

export default function Reveal({
  children,
  className = '',
  style,
  trigger = 'view',
  delay = 0,
  distance = 28,
  duration = 0.9,
  threshold = 0.15,
  blur = 0,
  once = true,
  stagger = 0,
  container
}: RevealProps) {
  return (
    <AnimatedContent
      trigger={trigger}
      delay={delay}
      distance={distance}
      duration={duration}
      stagger={stagger}
      threshold={threshold}
      blur={blur}
      once={once}
      type="slide"
      container={container}
      className={className}
      style={style}
    >
      {children}
    </AnimatedContent>
  );
}
