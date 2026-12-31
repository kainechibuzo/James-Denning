'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';

import './SplitText.css';

export interface SplitTextProps {
  children?: React.ReactNode;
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
  tag = 'h1',
  className = '',
  style,
  stagger = 0.06,
  duration = 0.6,
  delay = 0,
  reveal = 'words'
}: SplitTextProps) {
  const reduce = useReducedMotion();
  const [items, setItems] = useState<{ id: string; content: React.ReactNode }[]>([]);
  const Tag = tag as React.ElementType;

  useEffect(() => {
    if (!children) {
      setItems([]);
      return;
    }
    const text = String(children);
    const prepared: { id: string; content: React.ReactNode }[] = [];
    if (reveal === 'chars') {
      for (let i = 0; i < text.length; i++) {
        prepared.push({ id: `c-${i}`, content: text[i] });
      }
    } else {
      const words = text.split(/\s+/);
      for (let i = 0; i < words.length; i++) {
        prepared.push({ id: `w-${i}`, content: <span key={i}>{words[i]}</span> });
        if (i < words.length - 1) {
          prepared.push({ id: `s-${i}`, content: ' ' });
        }
      }
    }
    setItems(prepared);
  }, [children, reveal]);

  if (reveal === 'none' || reduce || items.length === 0) {
    return (
      <Tag className={`split-text${className ? ` ${className}` : ''}`} style={style}>
        {children}
      </Tag>
    );
  }

  return (
    <Tag className={`split-text${className ? ` ${className}` : ''}`} style={style}>
      {items.map((item, i) => (
        <motion.span
          key={item.id}
          className="split-text__item"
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
