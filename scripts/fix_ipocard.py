with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'r', encoding='utf-8') as f:
    src = f.read()

close_seq = '    </article>\n  );\n'
end_marker = '\nconst LotApplyModal'

article_end = src.find(close_seq)
if article_end == -1:
    print("article_end not found"); exit(1)

after_start = article_end + len(close_seq)
end_idx = src.find(end_marker, after_start)
if end_idx == -1:
    print("end_marker not found"); exit(1)

orphaned = src[after_start:end_idx]
print(f"Orphaned block: {len(orphaned)} chars, first 80: {repr(orphaned[:80])}")

# Remove orphaned block
src = src[:after_start] + src[end_idx:]

with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'w', encoding='utf-8') as f:
    f.write(src)

print("Done — orphaned old IpoCard body removed")
