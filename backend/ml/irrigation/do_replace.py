import sys
content = open('train.py','r',encoding='utf-8').read()
target = '    with open(metadata_path, "w", encoding="utf-8") as f:\n        json.dump(metadata, f, indent=2)\n\n    return metadata'
new_text = open('new_text.txt','r',encoding='utf-8').read()
idx = content.find(target)
if idx >= 0:
    new_content = content[:idx] + new_text + content[idx + len(target):]
    open('train.py','w',encoding='utf-8').write(new_content)
    with open('replace_result.txt','w') as f:
        f.write('SUCCESS: replaced at ' + str(idx) + ', new length ' + str(len(new_content)))
else:
    with open('replace_result.txt','w') as f:
        f.write('FAILED: target not found')
