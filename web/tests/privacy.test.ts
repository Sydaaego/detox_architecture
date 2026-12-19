import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Privacy, YandexKms, type RecordContext } from '../src/server/privacy';

const row: RecordContext = { ownerId: randomUUID(), recordId: randomUUID(), field: 'message' };
const sample = 'Синтетическое сообщение А\nпроверка 🪴';
const phone = '+12025550123';
const token = 'isolated-test-token';
const index = { version: 'v1', key: randomBytes(32) };
const failure = 'Privacy operation failed';
const create = (transport: typeof fetch) => new YandexKms({ iamToken: async () => token, transport });

// Isolated protocol peer. It retains synthetic keys for these tests only.
function fixture() {
  const state = { version: 'one', outage: false };
  const keys = new Map<string, { keyId: string; versionId: string; aad: string; value: string }>();
  const requests: { url: string; init: RequestInit }[] = [];
  const transport: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    requests.push({ url, init });
    if (state.outage) return new Response('unavailable', { status: 503 });
    const match = /^https:\/\/kms\.yandex\/kms\/v1\/keys\/([\w-]+):(generateDataKey|decrypt)$/.exec(url);
    if (!match) return new Response(null, { status: 404 });
    const keyId = match[1]!;
    const data = JSON.parse(String(init.body));
    if (match[2] === 'generateDataKey') {
      const value = randomBytes(32).toString('base64');
      const ciphertext = randomBytes(60).toString('base64');
      keys.set(ciphertext, { keyId, versionId: state.version, aad: data.aadContext, value });
      return Response.json({ keyId, versionId: state.version, dataKeyPlaintext: value, dataKeyCiphertext: ciphertext });
    }
    const key = keys.get(data.ciphertext);
    if (!key || key.keyId !== keyId || key.aad !== data.aadContext) return new Response(null, { status: 400 });
    return Response.json({ keyId, versionId: key.versionId, plaintext: key.value });
  };
  const kms = create(transport);
  const privacy = new Privacy({ kms, keyId: 'original', indexes: [index] });
  return { kms, privacy, transport, requests, keys, state };
}

describe('I09 | envelope encryption with an isolated KMS transport', () => {
  it.each([
    ['name', 'Участник Примеров'], ['phone', phone], ['email', 'unknown@example.invalid'],
    ['birthDate', '2000-02-29'], ['providerSubject', 'test-subject-id'], ['message', sample],
    ['profile', '{"source":"synthetic-profile"}'], ['plan', '{"action":"checkIn"}']
  ] as const)('protects %s without sending the value or raw identifiers to KMS', async (field, value) => {
    const { privacy, requests, keys } = fixture();
    const context = { ...row, field };
    const record = await privacy.seal(context, value);
    expect(await privacy.open(context, record)).toBe(value);
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(privacy)).toBe('{}');
    for (const secret of [row.ownerId, row.recordId, value, Buffer.from(value).toString('base64'), ...Array.from(keys.values(), k => k.value)]) {
      expect(record).not.toContain(secret);
      expect(JSON.stringify(requests)).not.toContain(secret);
    }
    expect(record).not.toContain(token);
    for (const { init } of requests) {
      expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    const [generate, decrypt] = requests.map(r => JSON.parse(String(r.init.body)));
    expect(generate).toEqual({ aadContext: decrypt.aadContext, dataKeySpec: 'AES_256' });
    expect(Buffer.from(generate.aadContext, 'base64')).toHaveLength(32);
    expect(decrypt).toEqual({ aadContext: generate.aadContext, ciphertext: JSON.parse(record)[3] });
  });

  it('encrypts each write with an independent data key and nonce, including concurrent writes', async () => {
    const { privacy, keys } = fixture();
    const entries = await Promise.all(Array.from({ length: 32 }, () => privacy.seal(row, sample)));
    expect(keys.size).toBe(32);
    for (const position of [3, 4, 5, 6]) expect(new Set(entries.map(e => JSON.parse(e)[position])).size).toBe(32);
    for (const entry of entries) expect(await privacy.open(row, entry)).toBe(sample);
  });

  it('rejects a different owner, row or field even if the KMS peer ignores the context', async () => {
    const { privacy, kms } = fixture();
    const encrypted = await privacy.seal(row, sample);
    const wrong: RecordContext[] = [
      { ...row, ownerId: randomUUID() }, { ...row, recordId: randomUUID() }, { ...row, field: 'name' }
    ];
    for (const other of wrong) await expect(privacy.open(other, encrypted)).rejects.toThrow(failure);
    const decrypt = kms.decrypt.bind(kms);
    const key = vi.spyOn(kms, 'decrypt');
    await privacy.open(row, encrypted);
    const context = key.mock.calls[0]![1];
    key.mockImplementation(wrapped => decrypt(wrapped, context));
    for (const other of wrong) await expect(privacy.open(other, encrypted)).rejects.toThrow(failure);
  });

  it.each([0, 1, 2, 3, 4, 5, 6])('rejects tampering at envelope position %i', async position => {
    const { privacy, requests } = fixture();
    const encrypted = await privacy.seal(row, sample);
    const parsed = JSON.parse(encrypted);
    if (position === 0) parsed[0]++;
    else if (position < 3) parsed[position] = 'unlisted';
    else {
      const buf = Buffer.from(parsed[position], 'base64');
      buf[0] = buf[0]! ^ 1;
      parsed[position] = buf.toString('base64');
    }
    await expect(privacy.open(row, JSON.stringify(parsed))).rejects.toThrow(failure);
    if (position <= 1) expect(requests).toHaveLength(1);
  });

  it('rejects malformed or oversized input before contacting KMS', async () => {
    const { privacy, requests } = fixture();
    for (const value of ['', '\ud800', 'a'.repeat(1024 * 1024 + 1)])
      await expect(privacy.seal(row, value)).rejects.toThrow(failure);
    for (const value of [sample, '{}', '[1]', 'null', '[]', 'a'.repeat(1500000)])
      await expect(privacy.open(row, value)).rejects.toThrow(failure);
    await expect(privacy.seal({ ...row, ownerId: phone }, sample)).rejects.toThrow(failure);
    expect(requests).toHaveLength(0);
  });

  it('keeps old ciphertext recoverable through outage, primary version rotation and key migration', async () => {
    const { kms, privacy, state } = fixture();
    const old = await privacy.seal(row, sample);
    state.outage = true;
    await expect(privacy.open(row, old)).rejects.toThrow(failure);
    await expect(privacy.seal(row, sample)).rejects.toThrow(failure);
    await expect(privacy.rotate(row, old)).rejects.toThrow(failure);
    state.outage = false;
    state.version = 'two';
    expect(await privacy.open(row, old)).toBe(sample);
    expect(JSON.parse(await privacy.rotate(row, old))[2]).toBe('two');
    const rotating = new Privacy({ kms, keyId: 'next', previousKeyIds: ['original'], indexes: [index] });
    const migrated = await rotating.rotate(row, old);
    const current = new Privacy({ kms, keyId: 'next', indexes: [index] });
    await expect(current.open(row, old)).rejects.toThrow(failure);
    expect(await current.open(row, migrated)).toBe(sample);
    await expect(current.open({ ...row, ownerId: randomUUID() }, migrated)).rejects.toThrow(failure);
  });

  it('retries one lost response on generate and decrypt', async () => {
    const { transport } = fixture();
    let attempts = 0;
    const kms = create(async (url, init) => {
      const response = await transport(url, init);
      if (++attempts % 2) throw Error('lost response');
      return response;
    });
    const privacy = new Privacy({ kms, keyId: 'active', indexes: [index] });
    expect(await privacy.open(row, await privacy.seal(row, sample))).toBe(sample);
    expect(attempts).toBe(4);
  });

  it('does not log upstream bodies, tokens, contacts or identity values on error', async () => {
    const secret = [token, phone, sample].join(' ');
    const transport = vi.fn(async () => new Response(secret, { status: 403 }));
    const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')];
    try {
      for (const kms of [create(transport), new YandexKms({ transport, iamToken: async () => { throw Error(secret); } })]) {
        const privacy = new Privacy({ kms, keyId: 'key', indexes: [index] });
        const error = await privacy.seal(row, sample).catch((e: Error) => e);
        expect(error).toBeInstanceOf(Error);
        expect(String(error)).toBe('Error: ' + failure);
        expect(JSON.stringify(error)).toBe('{}');
        expect(error).not.toHaveProperty('cause');
      }
      expect(transport).toHaveBeenCalledTimes(1);
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    } finally {
      for (const log of logs) log.mockRestore();
    }
  });

  it.each([
    { keyId: 'other' }, { versionId: '' }, { dataKeyPlaintext: 'YQ==' },
    { dataKeyCiphertext: 'invalid!' }, { dataKeyPlaintext: undefined }
  ])('rejects malformed successful KMS responses %j', async patch => {
    const kms = create(async () => Response.json({
      keyId: 'trusted', versionId: 'ok', dataKeyPlaintext: randomBytes(32).toString('base64'),
      dataKeyCiphertext: randomBytes(70).toString('base64'), ...patch
    }));
    const privacy = new Privacy({ kms, keyId: 'trusted', indexes: [index] });
    await expect(privacy.seal(row, sample)).rejects.toThrow(failure);
  });

  it('erases temporary keys on success and GCM failure', async () => {
    const { kms, privacy } = fixture();
    const generate = vi.spyOn(kms, 'generate');
    const decrypt = vi.spyOn(kms, 'decrypt');
    const encrypted = await privacy.seal(row, sample);
    await privacy.open(row, encrypted);
    const altered = JSON.parse(encrypted);
    altered[5] = Buffer.alloc(16).toString('base64');
    await expect(privacy.open(row, JSON.stringify(altered))).rejects.toThrow(failure);
    expect((await generate.mock.results[0]!.value).key).toEqual(Buffer.alloc(32));
    for (const result of decrypt.mock.results) expect(await result.value).toEqual(Buffer.alloc(32));
  });
});

describe('contact search during index migration', () => {
  it('normalizes international numbers, keeps email local-part case, rotates without losing lookup', () => {
    const { kms, privacy } = fixture();
    const active = { version: 'v2', key: randomBytes(32) };
    const both = new Privacy({ kms, keyId: 'original', indexes: [active, index] });
    const [current, previous] = both.contactIndexes('phone', '+1 (202) 555-0123');
    expect(previous).toBe(privacy.contactIndexes('phone', phone)[0]);
    expect(current).toMatch(/^v2\.[a-zA-Z0-9_-]{43}$/);
    expect(current!.slice(3)).not.toEqual(previous!.slice(3));
    expect(current).not.toContain(phone);
    expect(both.contactIndexes('phone', '+12025550124')).not.toContain(current);
    const email = both.contactIndexes('email', 'User@EXAMPLE.invalid');
    expect(email).toEqual(both.contactIndexes('email', 'User@example.invalid'));
    expect(email).not.toEqual(both.contactIndexes('email', 'user@example.invalid'));
  });

  it.each(['', '2025550123', '+0100', '+1x23', '+1234567890123456'])('rejects ambiguous contact %s', invalid => {
    expect(() => fixture().privacy.contactIndexes('phone', invalid)).toThrow('Invalid contact');
  });

  it('rejects ambiguous key rings and URL fragments', () => {
    const { kms } = fixture();
    for (const indexes of [[], [index, index], [{ ...index, key: randomBytes(31) }]]) {
      expect(() => new Privacy({ kms, keyId: 'test', indexes })).toThrow();
    }
    expect(() => new Privacy({ kms, keyId: '../key', indexes: [index] })).toThrow();
  });
});
