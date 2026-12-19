import http from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const socketPath='/bridge/review.sock';
const host='127.0.0.1:45831';
async function probe(path,status,headers={}) {
  const request=http.get({socketPath,headers:{host,...headers},path,timeout:5000});
  const response=await new Promise((ok,fail)=>request.on('response',ok).on('error',fail));
  assert.equal(response.statusCode,status,path);
  const chunks=[];
  for await (const data of response) chunks.push(data);
  return Buffer.concat(chunks).toString();
}
const key=readFileSync('/bridge/operator.html','utf8').match(/operator#([0-9a-f]{64})"/)?.[1];
assert.ok(key);
await probe('/api/ready',200);
await probe('/beta',200);
await probe('/channel',403);
await probe('/api/v1/plan',401);
await probe('/beta',403,{host:'wrong.invalid'});
assert.ok(JSON.parse(await probe('/channel',200,{'x-review':key})).invite);
console.log('PASS ready 200, beta 200, no operator key 403, anonymous plan 401, foreign host 403, isolated invitation');
