
import sys

with open('app/main.py', 'r', encoding='utf-8') as f:
    content = f.read()

# Find the section to replace - second occurrence (multi-field endpoint)
search_text = '        # Determine response based on ML inference result'
positions = []
start = 0
while True:
    idx = content.find(search_text, start)
    if idx == -1:
        break
    positions.append(idx)
    start = idx + 1

print('Found', len(positions), 'occurrences at:', positions)

for i, pos in enumerate(positions):
    print(f'--- Occurrence {i+1} ---')
    print(content[pos:pos+200])
    print()

