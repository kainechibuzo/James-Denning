'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

import './AnimatedContent.css';

gsap.registerPlugin(ScrollTrigger);

type RevealType = 'slide' | 'blur' | 'fade';

export interface AnimatedContentProps {
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
  trigger?: 'mount' | 'view' | 'hover';
  distance?: number;
  duration?: number;
  stagger?: number;
  delay?: number;
  threshold?: number;
  once?: boolean;
  type?: RevealType;
  blur?: number;
  container?: string;
}

export default function AnimatedContent({
  children,
  className = '',
  style,
  trigger = 'view',
  distance = 40,
  duration = 0.8,
  stagger = 0,
  delay = 0,
  threshold = 0.1,
  once = true,
  type = 'slide',
  blur = 0,
  container
}: AnimatedContentProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    let scroller: any = window;
    if (container) {
      const c = document.getElementById(container);
      if (c) scroller = c;
    }

    const isMountTrigger = trigger === 'mount';
    const children = Array.from(el.children);
    const useStagger = stagger && stagger > 0 && children.length > 1;
    const targets = useStagger ? children : [el];

    if (reduce) {
      targets.forEach((target) => {
        gsap.set(target, { opacity: 1, y: 0, filter: 'none' });
      });
      return undefined;
    }

    // Set initial state immediately to prevent flash
    targets.forEach((target) => {
      gsap.set(target, {
        opacity: 0,
        y: type === 'slide' ? distance : 0,
        filter: type === 'blur' ? `blur(${blur}px)` : 'none',
      });
    });

    const ctx = gsap.context(() => {
      targets.forEach((target, i) => {
        const childDelay = delay + (useStagger ? i * stagger : 0);

        gsap.to(target, {
          opacity: 1,
          y: 0,
          filter: 'none',
          duration,
          delay: childDelay,
          ease: 'power3.out',
          ...(isMountTrigger
            ? {}
            : {
                scrollTrigger: {
                  trigger: el,
                  scroller,
                  start: `top ${100 - threshold * 100}%`,
                  end: 'bottom top',
                  toggleActions: once ? 'play none none none' : 'play none reverse none',
                  once,
                },
              }),
        });
      });
    });

    return () => ctx.revert();
  }, [trigger, distance, duration, stagger, delay, threshold, once, type, blur, container]);

  return (
    <div
      ref={wrapRef}
      className={`animated-content${className ? ` ${className}` : ''}`}
      style={style}
    >
      {children}
    </div>
  );
}
