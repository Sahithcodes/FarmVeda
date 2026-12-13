with open(r'C:\\Users\\venka\\all works\\Infosys\\src\\services\\apiClient.ts', 'rb') as f:
    content = f.read()

idx = content.find(b'preferred_language')
if idx >= 0:
    print('Context (bytes):')
    print(content[idx:idx+100])
