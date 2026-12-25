import fs from 'fs';
const p = 'src/components/WalletFundingView.tsx';
const s = fs.readFileSync(p, 'utf8');
const old = '                />\n              </div>\n\n              {/* 2. Amount */}';
const repl = `                />
                {showRecipientSuggestions && (
                  <div role="listbox" aria-label="Matching recipients" className="relative z-40 mt-2 max-h-72 overflow-y-auto rounded-lg border border-[#1e293b] bg-black shadow-2xl">
                    {recipientSuggestions.map((suggestion, index) => (
                      <button key={suggestion.id || suggestion.email} type="button" role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); selectRecipientSuggestion(suggestion); }} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-[#111827]">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ backgroundColor: RECENT_AVATAR_COLORS[index % RECENT_AVATAR_COLORS.length] }}>
                          {recentRecipientInitials(suggestion.full_name || suggestion.email)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] leading-[18px] font-semibold text-on-surface">
                            {suggestion.full_name || suggestion.email}
                          </span>
                          <span className="block truncate text-[11px] leading-[14px] text-on-surface-variant">
                            {suggestion.email}
                          </span>
                        </span>
                        {suggestion.uid && (
                          <span className="shrink-0 font-mono-tabular text-[10px] tabular-nums text-on-surface-variant">
                            UID {suggestion.uid}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Amount */}`;
console.log('occurrences:', s.split(old).length - 1);
const out = s.split(old).join(repl);
fs.writeFileSync(p, out, 'utf8');
console.log('written, length', out.length);
