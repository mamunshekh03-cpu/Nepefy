import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export function useClickOutside<T extends HTMLElement>(
  ref: React.RefObject<T | null>,
  isOpen: boolean,
  onClose: () => void
) {
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const el = ref.current;
      if (!el || !el.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [ref, isOpen, onClose]);
}

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  searchText?: string;
  icon?: React.ReactNode;
}

interface SelectDropdownProps<T extends string | number> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  align?: 'left' | 'right';
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Let the menu grow to fit full option labels instead of matching the trigger width. */
  wideMenu?: boolean;
}

export function SelectDropdown<T extends string | number>({
  value,
  options,
  onChange,
  className = '',
  buttonClassName = '',
  menuClassName = '',
  align = 'left',
  searchable = false,
  searchPlaceholder = 'Search...',
  wideMenu = false,
}: SelectDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useClickOutside(containerRef, open, () => setOpen(false));

  useEffect(() => {
    if (open && searchable) {
      setQuery('');
      // Auto-focus only on desktop: on mobile it pops the keyboard and
      // reflows the page the moment the dropdown opens.
      if (typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches) {
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    }
  }, [open, searchable]);

  const filteredOptions = useMemo(() => {
    if (!searchable) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${String(opt.value)} ${opt.searchText || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query, searchable]);

  const selected = options.find((opt) => opt.value === value) || options[0];

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`flex items-center justify-between gap-2 text-left transition-colors max-lg:min-h-[44px] ${buttonClassName}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected?.icon}
          <span className="truncate">{selected?.label ?? String(value)}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#9B8F79] shrink-0 transition-transform ${open ? 'rotate-180 text-[#F0B90B]' : ''}`}
        />
      </button>

      {open && (
        <>
          {/* Mobile backdrop turns the menu into an accessible bottom sheet. */}
          <button
            type="button"
            aria-label="Close dropdown"
            tabIndex={-1}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[90] cursor-default bg-black/50 lg:hidden"
          />
          <div
            className={`fixed left-3 right-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[95] flex max-h-[60dvh] w-auto flex-col overflow-hidden rounded-2xl border border-[#262626] bg-[#0a0a0a] shadow-2xl lg:absolute lg:bottom-auto lg:top-full lg:z-50 lg:mt-1.5 lg:max-h-[min(60dvh,22rem)] lg:rounded-lg ${
              align === 'right' ? 'lg:right-0 lg:left-auto' : 'lg:left-0 lg:right-auto'
            } ${
              wideMenu ? 'lg:w-max lg:max-w-[min(22rem,calc(100vw_-_1rem))]' : 'lg:w-full'
            }`}
          >
            {searchable && (
              <div className="p-2 border-b border-[#262626] flex items-center gap-2 bg-[#171717] shrink-0">
                <Search className="w-3.5 h-3.5 text-[#9B8F79] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="min-h-[36px] w-full min-w-0 flex-1 text-base lg:min-h-0 lg:text-xs bg-transparent text-[#E2E2EA] placeholder:text-[#9B8F79] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA]"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className={`min-h-0 flex-1 overflow-y-auto py-1 ${menuClassName}`}>
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-[#9B8F79]">No matches found.</div>
              ) : (
                filteredOptions.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full min-h-[44px] px-3 py-2.5 text-left text-[15px] flex items-center justify-between gap-2 hover:bg-[#171717] transition-colors whitespace-nowrap lg:min-h-0 lg:py-2 lg:text-xs ${
                        active ? 'bg-[#F0B90B]/12 text-[#F0B90B] font-semibold' : 'text-[#E2E2EA]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {opt.icon}
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
