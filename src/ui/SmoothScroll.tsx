'use client';

import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

/**
 * Lenis smooth scroll wrapper. Integrates Lenis with the GSAP ticker so
 * ScrollTrigger stays in sync. Disabled when prefers-reduced-motion is set.
 *
 * Mount only once per page — landing page only, not the app shell.
 */
export default function SmoothScroll() {
  const lenisRef = useRef<Lenis | null>(null);
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (reduce) return undefined;

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
      syncTouch: false,
      wheelMultiplier: 0.8,
      touchMultiplier: 0.8,
      infinite: false,
      autoRaf: true,
      respectReducedMotion: true,
    });
    lenisRef.current = lenis;

    // Refresh ScrollTrigger when Lenis scrolls
    lenis.on('scroll', () => ScrollTrigger.refresh());

    return () => {
      ScrollTrigger.scrollerProxy(document.body);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [reduce]);

  return null;
}
