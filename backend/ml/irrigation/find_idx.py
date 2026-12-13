import sys
content = open('train.py','r',encoding='utf-8').read()
target = '    with open(metadata_path, "w", encoding="utf-8") as f:\n        json.dump(metadata, f, indent=2)\n\n    return metadata'
idx = content.find(target)
with open('debug_idx2.txt', 'w') as f:
    f.write(str(idx))
