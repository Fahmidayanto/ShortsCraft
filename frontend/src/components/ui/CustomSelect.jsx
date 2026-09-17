import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { gsap } from 'gsap';
import './CustomSelect.css';

/**
 * CustomSelect - Reusable Dropdown Component powered by GSAP Stagger Waterfall (Prototype 02)
 *
 * Features:
 * - GSAP timeline with elastic overshoot (ease: "back.out(1.8)") on open
 * - Staggered cascade entrance for individual list items (0.035s)
 * - Reverse elastic exit on close (duration: 0.16s, ease: "power2.in")
 * - Full ARIA keyboard navigation (ArrowUp/Down, Enter, Space, Escape, Tab)
 * - Click-outside listener & active checkmark indicator
 * - Dual input support: accepts `options` prop OR nested `<option>` children
 */
export default function CustomSelect({
  value,
  onChange,
  options,
  children,
  placeholder = 'Select option',
  prefixIcon,
  className = '',
  triggerClassName = '',
  menuClassName = '',
  align = 'left',
  size = 'md',
  disabled = false,
  fullWidth = false,
  title,
  name,
  'aria-label': ariaLabel,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const tlRef = useRef(null);
  const generatedId = useId();

  // Normalize options from either `options` prop or `<option>` children
  const parsedOptions = React.useMemo(() => {
    if (Array.isArray(options)) {
      return options.map((opt) => {
        if (typeof opt === 'object' && opt !== null) {
          return {
            value: opt.value,
            label: opt.label !== undefined ? opt.label : String(opt.value),
            icon: opt.icon,
            disabled: opt.disabled,
          };
        }
        return { value: opt, label: String(opt) };
      });
    }

    if (children) {
      return React.Children.toArray(children)
        .filter((child) => React.isValidElement(child) && child.type === 'option')
        .map((child) => ({
          value: child.props.value !== undefined ? child.props.value : child.props.children,
          label: child.props.children,
          disabled: child.props.disabled,
        }));
    }

    return [];
  }, [options, children]);

  // Current selected option
  const selectedOption = parsedOptions.find((opt) => String(opt.value) === String(value));
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  // Handle open/close GSAP animation
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;

    if (isOpen) {
      if (tlRef.current) tlRef.current.kill();

      gsap.set(menu, {
        display: 'block',
        autoAlpha: 1,
        scaleY: 0.8,
        scaleX: 0.95,
        y: -8,
      });

      const items = menu.querySelectorAll('.custom-select-item');
      gsap.set(items, { autoAlpha: 0, y: -10 });

      tlRef.current = gsap.timeline();
      tlRef.current
        .to(menu, {
          scaleY: 1,
          scaleX: 1,
          y: 0,
          duration: 0.28,
          ease: 'back.out(1.8)',
        })
        .to(
          items,
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.2,
            stagger: 0.035,
            ease: 'power2.out',
          },
          '-=0.15'
        );
    } else {
      if (tlRef.current) tlRef.current.kill();

      tlRef.current = gsap.timeline();
      tlRef.current.to(menu, {
        autoAlpha: 0,
        y: -8,
        scale: 0.95,
        duration: 0.16,
        ease: 'power2.in',
        onComplete: () => {
          if (menu) {
            menu.style.display = 'none';
          }
        },
      });
    }

    return () => {
      if (tlRef.current) tlRef.current.kill();
    };
  }, [isOpen]);

  // Click outside to dismiss
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Option selection
  const handleSelect = (opt) => {
    if (opt.disabled) return;

    if (onChange) {
      const syntheticEvent = {
        target: { value: opt.value, name: name || '' },
        currentTarget: { value: opt.value, name: name || '' },
        value: opt.value,
      };
      onChange(syntheticEvent, opt.value);
    }

    setIsOpen(false);
    if (triggerRef.current) {
      triggerRef.current.focus();
    }
  };

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (disabled) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else if (focusedIndex >= 0 && focusedIndex < parsedOptions.length) {
        handleSelect(parsedOptions[focusedIndex]);
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        if (triggerRef.current) triggerRef.current.focus();
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setFocusedIndex(0);
      } else {
        setFocusedIndex((prev) => (prev < parsedOptions.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setFocusedIndex(parsedOptions.length - 1);
      } else {
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : parsedOptions.length - 1));
      }
    } else if (e.key === 'Tab') {
      if (isOpen) {
        setIsOpen(false);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`custom-select-container ${isOpen ? 'is-open' : ''} ${fullWidth ? 'full-width' : ''} ${className}`}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || title}
        title={title}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`custom-select-trigger ${size === 'sm' ? 'size-sm' : ''} ${isOpen ? 'is-open' : ''} ${triggerClassName}`}
      >
        <span className="custom-select-trigger-content">
          {prefixIcon && <span className="custom-select-prefix-icon">{prefixIcon}</span>}
          {selectedOption && selectedOption.icon && (
            <span className="custom-select-prefix-icon">{selectedOption.icon}</span>
          )}
          <span className="custom-select-label-text">{displayLabel}</span>
        </span>
        <ChevronDown size={size === 'sm' ? 13 : 14} className="custom-select-chevron" />
      </button>

      <ul
        ref={menuRef}
        role="listbox"
        aria-label={ariaLabel || title || 'Options'}
        id={`select-menu-${generatedId}`}
        className={`custom-select-dropdown ${align === 'right' ? 'align-right' : ''} ${
          size === 'sm' ? 'size-sm' : ''
        } ${menuClassName}`}
      >
        {parsedOptions.map((opt, index) => {
          const isSelected = String(opt.value) === String(value);
          const isFocused = index === focusedIndex;

          return (
            <li
              key={`${opt.value}-${index}`}
              role="option"
              aria-selected={isSelected}
              className={`custom-select-item ${isSelected ? 'is-selected' : ''} ${
                isFocused ? 'is-focused' : ''
              } ${opt.disabled ? 'disabled' : ''}`}
              onClick={() => handleSelect(opt)}
              onMouseEnter={() => setFocusedIndex(index)}
            >
              <span className="custom-select-item-content">
                {opt.icon && <span className="custom-select-prefix-icon">{opt.icon}</span>}
                <span>{opt.label}</span>
              </span>
              {isSelected && <Check size={13} className="custom-select-check" strokeWidth={2.5} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

