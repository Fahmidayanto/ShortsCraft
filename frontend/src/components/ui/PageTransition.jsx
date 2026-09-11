import React, { useRef, useEffect } from 'react';
import { gsap } from 'gsap';

/**
 * PageTransition - GSAP Kinetic Directional Waterfall (Prototype 02)
 *
 * Wraps view panes and animates page transitions whenever `activeKey` changes:
 * - Smooth container slide & fade (y: 12px -> 0px, opacity: 0 -> 1)
 * - Header & title elastic pop (ease: "back.out(1.5)")
 * - Waterfall cascade on content cards, summary cards, and grid items (stagger: 0.035s, ease: "power3.out")
 * - Automatic animation cleanup via `gsap.context()` to prevent memory leaks and style thrashing
 */
export default function PageTransition({ activeKey, children, className = '' }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ctx = gsap.context(() => {
      // Find prominent sub-elements to apply kinetic waterfall stagger
      const header = container.querySelector(
        'h1, h2, .view-header, .history-summary, .eyebrow'
      );
      const cards = container.querySelectorAll(
        '.card, .mock-card, .history-feature, .history-card, .opus-clip-card, .cal-card, .social-card, article, .grid > div'
      );

      // 1. Container fluid entrance
      gsap.fromTo(
        container,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out' }
      );

      // 2. Header micro-elastic pop
      if (header) {
        gsap.fromTo(
          header,
          { opacity: 0, y: -8 },
          { opacity: 1, y: 0, duration: 0.28, ease: 'back.out(1.5)', delay: 0.04 }
        );
      }

      // 3. Staggered card waterfall cascade (cap at 16 to keep 60 FPS)
      if (cards && cards.length > 0) {
        const targetCards = Array.from(cards).slice(0, 16);
        gsap.fromTo(
          targetCards,
          { opacity: 0, y: 16 },
          {
            opacity: 1,
            y: 0,
            duration: 0.28,
            stagger: 0.035,
            ease: 'power3.out',
            delay: 0.07,
            clearProps: 'transform,opacity',
          }
        );
      }
    }, containerRef);

    return () => ctx.revert();
  }, [activeKey]);

  return (
    <div ref={containerRef} className={`page-transition-viewport ${className}`}>
      {children}
    </div>
  );
}

