import sys
f=open('app/main.py','r',encoding='utf-8')
c=f.read()
f.close()
lines = c.splitlines()
for i, line in enumerate(lines):
  if i > 620 and i < 650:
    print(f'Line {i+1}: {line}')
