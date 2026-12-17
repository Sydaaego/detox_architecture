import assert from 'node:assert/strict';
import test from 'node:test';

assert.ok(process.env.HILING_TEST_ORIGIN, 'Set HILING_TEST_ORIGIN to the local M0 test server');
const origin = new URL(process.env.HILING_TEST_ORIGIN);
assert.ok(['http:', 'https:'].includes(origin.protocol) && origin.port);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname), 'Use the local test instance');
assert.equal(origin.pathname, '/');
assert.equal(origin.username + origin.password + origin.search + origin.hash, '');
const ready = process.env.HILING_EXPECT_READY ?? 'yes';
assert.ok(['yes', 'no'].includes(ready));

async function request(path, method = 'GET') {
  return fetch(new URL(path, origin), {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(5000)
  });
}

for (const path of ['/api/health', '/api/ready']) {
  const running = path === '/api/health';
  const unavailable = !running && ready === 'no';
  const expectedStatus = unavailable ? 503 : 200;
  test(path + ' returns only public operational data', async () => {
    const response = await request(path);
    assert.equal(response.status, expectedStatus);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/i);
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/i);
    assert.equal(response.headers.has('set-cookie'), false);
    const data = await response.json();
    if (running) {
      assert.deepEqual(Object.keys(data).sort(), ['build', 'status']);
      assert.equal(data.status, 'ok');
      assert.match(data.build, /^[a-zA-Z0-9._-]{1,80}$/);
      if (process.env.HILING_EXPECT_BUILD) assert.equal(data.build, process.env.HILING_EXPECT_BUILD);
    } else {
      assert.deepEqual(data, { status: unavailable ? 'unavailable' : 'ready' });
    }
  });

  test(path + ' HEAD reports the same status without body', async () => {
    const response = await request(path, 'HEAD');
    assert.equal(response.status, expectedStatus);
    assert.equal(await response.text(), '');
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/i);
    assert.equal(response.headers.has('set-cookie'), false);
  });

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    test(path + ' rejects ' + method, async () => {
      const response = await request(path, method);
      assert.equal(response.status, 405);
    });
  }
}
