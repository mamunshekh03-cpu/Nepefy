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
            ? 'bg-[#12161C] text-[#848E9C] border-[#2B3139] cursor-default'
            : hasError
            ? 'bg-[#F6465D]/10 text-[#EAECEF] border-[#F6465D] hover:border-[#F6465D]'
            : open
            ? 'bg-[#1E2329] text-[#EAECEF] border-[#F7A600]'
            : 'bg-[#1E2329] text-[#EAECEF] border-[#2B3139] hover:border-[#474D57]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe className="w-3.5 h-3.5 text-[#848E9C] shrink-0" />
          {value ? (
            <span className="truncate font-medium text-[#EAECEF]">
              {value}
              {matchedMeta ? (
                <span className="ml-1.5 text-xs font-mono-tabular text-[#848E9C]">
                  ({matchedMeta.code})
                </span>
              ) : null}
            </span>
          ) : (
            <span className="truncate text-[#707A8A]">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#848E9C] shrink-0 transition-transform ${
            open ? 'rotate-180 text-[#F7A600]' : ''
          }`}
        />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#161A1E] border border-[#2B3139] rounded-lg shadow-2xl z-50 overflow-hidden">
          <div className="p-2 border-b border-[#2B3139] flex items-center gap-2 bg-[#1E2329]">
            <Search className="w-3.5 h-3.5 text-[#848E9C] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search country (e.g. Bangladesh, US, UK)..."
              className="w-full text-xs bg-transparent text-[#EAECEF] placeholder:text-[#707A8A] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[#848E9C] hover:text-[#EAECEF]"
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
                className="w-full px-3 py-1.5 text-left text-xs text-[#848E9C] hover:bg-[#1E2329] hover:text-[#EAECEF] border-b border-[#2B3139]"
              >
                Clear selection
              </button>
            )}

            {filteredCountries.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#848E9C]">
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
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#1E2329] transition-colors ${
                      active ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold' : 'text-[#EAECEF]'
                    }`}
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono-tabular text-[#848E9C]">{item.code}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#F7A600]" />}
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
