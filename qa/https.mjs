// Isolated loopback fixture only. Supply the test CA through NODE_EXTRA_CA_CERTS.
import assert from 'node:assert/strict'
const {DEPOT_QA_FIXTURE,DEPOT_URL,DEPOT_USERNAME:username,DEPOT_PASSWORD:password}=process.env
assert(DEPOT_QA_FIXTURE==='1' && username && password && process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
const server=new URL(DEPOT_URL)
assert(server.protocol==='https:' && server.hostname==='127.0.0.1' && server.origin===DEPOT_URL)
const call=(path,options={})=>fetch(server.origin+'/api/v1/'+path,{redirect:'error',...options})
assert.equal((await call('health/ready')).status,200)
const status=await (await call('auth/status')).json()
assert(status.local)
const headers={'X-Depot-UI':'1','Content-Type':'application/json',Origin:server.origin}
const login=await call(status.setup?'auth/setup':'auth/login',{method:'POST',headers,body:JSON.stringify({username,password})})
assert.equal(login.status,204)
const cookie=login.headers.getSetCookie().find(s=>s.startsWith('DEPOT_SESSION_'+(server.port||443)+'='))
assert(cookie&&cookie.includes('Secure')&&cookie.includes('HttpOnly')&&cookie.includes('SameSite=Strict'),'Cookie flags missing')
headers.Cookie=cookie.split(';')[0]
try{
 const data=await (await call('operations',{headers})).json()
 assert(data.https && data.certificateExpires && data.ready && data.port===Number(server.port||443))
 if(process.env.DEPOT_EXPECT_MODE) assert.equal(data.mode,process.env.DEPOT_EXPECT_MODE)
 assert.equal((await call('operations')).status,401)
 const denied=await call('auth/logout',{headers:{...headers,Origin:'https://127.0.0.1:1'},method:'POST'})
 assert.equal(denied.status,403)
 assert.equal((await call('operations',{headers})).status,200)
 console.log('TLS, origin, admin status and Secure cookie OK',data.mode,data.version)
}finally{
 assert.equal((await call('auth/logout',{method:'POST',headers})).status,204)
}
