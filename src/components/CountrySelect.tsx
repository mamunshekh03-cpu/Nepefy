import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import { COUNTRIES } from '../lib/countries';
import { useClickOutside } from './SelectDropdown';

interface CountrySelectProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  hasError?: boolean;
}

export const CountrySelect: React.FC<CountrySelectProps> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'Select Country / Region',
  hasError = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useClickOutside(containerRef, open, () => setOpen(false));

  useEffect(() => {
    if (disabled) {
      setOpen(false);
    }
  }, [disabled]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }, [open]);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase() === q ||
        (c.aliases && c.aliases.toLowerCase().includes(q))
    );
  }, [query]);

  const matchedMeta = useMemo(
    () => COUNTRIES.find((c) => c.name.toLowerCase() === value.trim().toLowerCase()),
    [value]
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`w-full h-10 px-3 text-sm border rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
          disabled
            ? 'bg-[#000000] text-[#a1a5b4] border-[#16181f] cursor-default'
            : hasError
            ? 'bg-[#ff3b3b]/10 text-[#f4f5f7] border-[#ff3b3b] hover:border-[#ff3b3b]'
            : open
            ? 'bg-[#030304] text-[#f4f5f7] border-[#ffb732]'
            : 'bg-[#030304] text-[#f4f5f7] border-[#16181f] hover:border-[#0a0b0e]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe className="w-3.5 h-3.5 text-[#a1a5b4] shrink-0" />
          {value ? (
            <span className="truncate font-medium text-[#f4f5f7]">
              {value}
              {matchedMeta ? (
                <span className="ml-1.5 text-xs font-mono-tabular text-[#a1a5b4]">
                  ({matchedMeta.code})
                </span>
              ) : null}
            </span>
          ) : (
            <span className="truncate text-[#a1a5b4]">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#a1a5b4] shrink-0 transition-transform ${
            open ? 'rotate-180 text-[#ffb732]' : ''
          }`}
        />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#000000] border border-[#16181f] rounded-lg shadow-2xl z-50 overflow-hidden">
          <div className="p-2 border-b border-[#16181f] flex items-center gap-2 bg-[#030304]">
            <Search className="w-3.5 h-3.5 text-[#a1a5b4] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search country (e.g. Bangladesh, US, UK)..."
              className="w-full text-xs bg-transparent text-[#f4f5f7] placeholder:text-[#a1a5b4] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[#a1a5b4] hover:text-[#f4f5f7]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {value && !query && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#a1a5b4] hover:bg-[#030304] hover:text-[#f4f5f7] border-b border-[#16181f]"
              >
                Clear selection
              </button>
            )}

            {filteredCountries.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#a1a5b4]">
                No matching countries found.
              </div>
            ) : (
              filteredCountries.map((item) => {
                const active = item.name.toLowerCase() === value.trim().toLowerCase();
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      onChange(item.name);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#030304] transition-colors ${
                      active ? 'bg-[#ffb732]/12 text-[#ffb732] font-semibold' : 'text-[#f4f5f7]'
                    }`}
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono-tabular text-[#a1a5b4]">{item.code}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#ffb732]" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
