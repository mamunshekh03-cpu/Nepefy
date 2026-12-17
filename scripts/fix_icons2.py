with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'r', encoding='utf-8') as f:
    src = f.read()

# Bell icon SVG
bell = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>'
refresh_svg = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>'
trophy = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>'
bookmark = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>'
user = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
chart = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/></svg>'
dice = '<svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="12" height="12" x="2" y="10" rx="2"/><path d="m17.92 14 3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6"/><path d="M6 18h.01"/><path d="M10 14h.01"/><path d="M15 6h.01"/><path d="M18 9h.01"/></svg>'

replacements = [
    # SpecItem icon prop (generic - show nothing, label already explains)
    ('<span style={{display:"none"}} />\n      )}', ''),
    # copy button (line 409 area - copy icon)
    # pipeline step icon (line 987 - done/check)
    # kycVerified badge (line 1007)
    # notify button (line 1474)
    # k.icon in past listings KPI (lines 1970, 2308, 2632) -> chart
    # saved bookmark (line 1990)
    # refresh buttons (lines 3591, 3656)
    # alert button (line 4298)
    # saved button in IpoDetailModal header (line 4713)
]

# More targeted: replace by line context
lines = src.split('\n')
result = []
i = 0
while i < len(lines):
    line = lines[i]
    if '<span style={{display:"none"}} />' in line:
        # Look at context (next line) to decide replacement
        next_line = lines[i+1] if i+1 < len(lines) else ''
        prev_line = lines[i-1] if i > 0 else ''
        
        indent = len(line) - len(line.lstrip())
        pad = ' ' * indent

        if 'Reminder Set' in next_line or 'Remind Me' in next_line or 'Notify Me' in next_line:
            result.append(pad + bell)
        elif 'refreshing' in next_line or 'Syncing' in next_line or 'Refresh' in next_line:
            result.append(pad + refresh_svg)
        elif 'isAlertOn' in next_line or 'Alert Active' in next_line or 'Set Alert' in next_line:
            result.append(pad + bell)
        elif 'kycVerified' in next_line or 'Eligible' in next_line or 'KYC Pending' in next_line:
            result.append('')  # remove — badge text is enough
        elif 'done ?' in prev_line or 'done?' in prev_line or 'check_circle' in prev_line:
            result.append('')  # pipeline step — remove icon, text is label
        elif 'k.icon' in prev_line or ('k.label' in next_line and 'shrink-0' in prev_line):
            result.append(pad + chart)
        elif 'saved ?' in prev_line or 'bookmark' in prev_line:
            result.append(pad + bookmark)
        elif 'casino' in prev_line or 'badge' in prev_line or 'sync' in prev_line or 'content_copy' in prev_line:
            result.append('')
        elif 'Account ID' in next_line:
            result.append(pad + user)
        elif '</button>' in next_line:
            result.append('')  # button with no needed icon
        elif 'icon &&' in prev_line:
            result.append('')
        else:
            result.append('')  # default: remove hidden span
    else:
        result.append(line)
    i += 1

final = '\n'.join(result)

with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'w', encoding='utf-8') as f:
    f.write(final)

print('Done fixing dynamic icons')
