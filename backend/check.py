import sys
f=open('app/main.py','r',encoding='utf-8')
c=f.read()
f.close()
t='   return result\n\n@app.get("/api/v1/irrigation/{field_id}/status")'
i=c.find(t)
print(i)