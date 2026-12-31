'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';

import './Stepper.css';

export type StepperOrientation = 'horizontal' | 'vertical';

export interface StepperProps {
  steps: ReadonlyArray<string>;
  activeIndex?: number;
  orientation?: StepperOrientation;
  className?: string;
  style?: CSSProperties;
}

export default function Stepper({
  steps = [],
  activeIndex: activeIndexProp,
  orientation = 'horizontal',
  className = '',
  style
}: StepperProps) {
  const reduce = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(activeIndexProp ?? 0);
  const trackRef = useRef<HTMLOListElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeIndexProp !== undefined) {
      setActiveIndex(activeIndexProp);
    }
  }, [activeIndexProp]);

  useEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;
    if (!track || !indicator) return;
    const step = track.children[activeIndex] as HTMLElement | undefined;
    if (!step) return;
    const update = () => {
      const rect = track.getBoundingClientRect();
      const stepRect = step.getBoundingClientRect();
      if (orientation === 'horizontal') {
        indicator.style.width = `${stepRect.width}px`;
        indicator.style.height = `${stepRect.height}px`;
        indicator.style.transform = `translateX(${stepRect.left - rect.left}px) translateY(${stepRect.top - rect.top}px)`;
      } else {
        indicator.style.width = `${stepRect.width}px`;
        indicator.style.height = `${stepRect.height}px`;
        indicator.style.transform = `translateX(${stepRect.left - rect.left}px) translateY(${stepRect.top - rect.top}px)`;
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(track);
    return () => ro.disconnect();
  }, [activeIndex, orientation]);

  return (
    <nav
      className={`stepper stepper--${orientation}${className ? ` ${className}` : ''}`}
      style={style}
      role="navigation"
      aria-label="Stepper"
    >
      <ol className="stepper__track" ref={trackRef} aria-orientation={orientation}>
        {steps.map((label, i) => {
          const isActive = i === activeIndex;
          const isCompleted = i < activeIndex;
          return (
            <li
              key={label}
              className={`stepper__step${isActive ? ' stepper__step--active' : ''}${isCompleted ? ' stepper__step--completed' : ''}`}
              role="step"
              aria-current={isActive ? 'step' : undefined}
              data-completed={isCompleted ? '' : undefined}
            >
              <span className="stepper__label">{label}</span>
            </li>
          );
        })}
      </ol>
      <motion.div
        ref={indicatorRef}
        className="stepper__indicator"
        animate={{ x: 0, y: 0 }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 30 }}
      />
    </nav>
  );
}
