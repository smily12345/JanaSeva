const test=require('node:test');
const assert=require('node:assert/strict');
const app=require('../src/app');

let server,base;
test.before(async()=>{server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${server.address().port}`;});
test.after(async()=>{if(server)await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));});

test('health endpoint returns a consistent success envelope',async()=>{
 const response=await fetch(`${base}/health`);assert.equal(response.status,200);assert.deepEqual(await response.json(),{success:true,data:{status:'ok'}});
});

test('private grievance APIs reject unauthenticated requests',async()=>{
 const response=await fetch(`${base}/api/grievances`);assert.equal(response.status,401);assert.equal((await response.json()).success,false);
});

test('transcription endpoint requires citizen authentication',async()=>{
 const response=await fetch(`${base}/api/transcription`,{method:'POST'});assert.equal(response.status,401);assert.deepEqual(await response.json(),{success:false,error:{message:'Authentication required'}});
});

test('registration validates input before touching the database',async()=>{
 const response=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'invalid',password:'short'})});
 assert.equal(response.status,400);const body=await response.json();assert.equal(body.success,false);assert.ok(body.error.details.length>0);
});
