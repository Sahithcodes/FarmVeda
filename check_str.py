with open(r'C:\\Users\\venka\\all works\\Infosys\\src\\services\\apiClient.ts', 'r', encoding='utf-8') as f:
    content = f.read()

idx = content.find('preferred_language')
if idx >= 0:
    print('Context:')
    print(repr(content[idx:idx+100]))
