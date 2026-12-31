'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';

import './SplitText.css';

export interface SplitSegment {
  text: string;
  accent?: boolean;
}

export interface SplitTextProps {
  children?: React.ReactNode;
  segments?: SplitSegment[];
  tag?: string;
  className?: string;
  style?: CSSProperties;
  stagger?: number;
  duration?: number;
  delay?: number;
  reveal?: 'words' | 'chars' | 'none';
}

export default function SplitText({
  children,
  segments,
  tag = 'h1',
  className = '',
  style,
  stagger = 0.06,
  duration = 0.6,
  delay = 0,
  reveal = 'words'
}: SplitTextProps) {
  const reduce = useReducedMotion();
  const [items, setItems] = useState<{ id: string; content: React.ReactNode; accent?: boolean }[]>([]);
  const Tag = tag as React.ElementType;

  useEffect(() => {
    if (!segments && !children) {
      setItems([]);
      return;
    }

    const prepared: { id: string; content: React.ReactNode; accent?: boolean }[] = [];

    if (segments) {
      segments.forEach((seg, si) => {
        const words = seg.text.split(/\s+/);
        words.forEach((word, wi) => {
          prepared.push({
            id: `w-${si}-${wi}`,
            content: seg.accent ? <em className="text-accent" key={wi}>{word}</em> : word,
            accent: seg.accent
          });
          if (wi < words.length - 1) {
            prepared.push({ id: `s-${si}-${wi}`, content: ' ' });
          }
        });
      });
    } else {
      const text = String(children);
      const words = text.split(/\s+/);
      words.forEach((word, wi) => {
        prepared.push({ id: `w-${wi}`, content: word });
        if (wi < words.length - 1) {
          prepared.push({ id: `s-${wi}`, content: ' ' });
        }
      });
    }

    setItems(prepared);
  }, [segments, children, reveal]);

  if (reveal === 'none' || reduce || items.length === 0) {
    return (
      <Tag className={`split-text${className ? ` ${className}` : ''}`} style={style}>
        {children ?? segments?.map((seg) => (
          <span key={seg.text}>{seg.text}</span>
        ))}
      </Tag>
    );
  }

  return (
    <Tag
      className={`split-text${className ? ` ${className}` : ''}`}
      style={style}
      aria-label={segments ? segments.map((s) => s.text).join(' ') : String(children ?? '')}
    >
      {items.map((item, i) => (
        <motion.span
          key={item.id}
          className={`split-text__item${item.accent ? ' split-text__item--accent' : ''}`}
          aria-hidden={true}
          initial={{ opacity: 0, y: 0.5 * (reveal === 'words' ? 1 : 0.15) }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            delay: delay + i * stagger,
            duration,
            ease: [0.22, 1, 0.36, 1]
          }}
        >
          {item.content}
        </motion.span>
      ))}
    </Tag>
  );
}
