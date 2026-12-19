import { randomInt } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

export type WrappedKey = { keyId: string; versionId: string; ciphertext: string };
export interface KeyProvider {
  // The caller owns the returned buffer and erases it after one operation.
  generate(keyId: string, context: Buffer): Promise<{ key: Buffer; wrapped: WrappedKey }>;
  decrypt(wrapped: WrappedKey, context: Buffer): Promise<Buffer>;
}

export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,50}$/.test(id);
}

export function bytes(value: unknown, limit: number, exact?: number): Buffer {
  if (typeof value !== 'string' || value.length > limit || value.length === 0)
    throw Error('Invalid encoded data');
  const decoded = Buffer.from(value, 'base64');
  if (decoded.toString('base64') !== value || (exact !== undefined && decoded.length !== exact)) {
    decoded.fill(0);
    throw Error('Invalid encoded data');
  }
  return decoded;
}

// https://yandex.cloud/ru/docs/kms/api-ref/SymmetricCrypto/generateDataKey
// https://yandex.cloud/ru/docs/kms/api-ref/SymmetricCrypto/decrypt
// Only the opaque context digest and a wrapped data key leave this process.
export class YandexKms implements KeyProvider {
  readonly #token: () => Promise<string>;
  readonly #transport: typeof fetch;

  constructor(options: { iamToken: () => Promise<string>; transport?: typeof fetch }) {
    this.#token = options.iamToken;
    this.#transport = options.transport ?? fetch;
  }

  async #request(keyId: string, method: 'generateDataKey' | 'decrypt', body: Record<string, string>) {
    if (!validId(keyId)) throw Error('Invalid key identifier');
    const url = 'https://kms.yandex/kms/v1/keys/' + keyId + ':' + method;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await pause(randomInt(80, 161));
      const token = await this.#token();
      if (typeof token !== 'string' || !token || /\s/.test(token)) break;
      // Two attempts and backoff must fit the server's 5 s idle transaction budget.
      const signal = AbortSignal.timeout(1800);
      let response: Response;
      try {
        response = await this.#transport(url, {
          method: 'POST', redirect: 'error', cache: 'no-store', signal,
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
      } catch {
        // A lost response can be retried. No record has been written at this point.
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        if ([408, 429, 500, 502, 503, 504].includes(response.status)) continue;
        break;
      }
      const result = await response.json();
      if (result?.keyId !== keyId || !validId(result.versionId)) break;
      return result;
    }
    throw Error('KMS unavailable');
  }

  async generate(keyId: string, context: Buffer) {
    try {
      const result = await this.#request(keyId, 'generateDataKey', {
        aadContext: context.toString('base64'), dataKeySpec: 'AES_256'
      });
      bytes(result.dataKeyCiphertext, 8192);
      return {
        wrapped: { keyId, versionId: result.versionId, ciphertext: result.dataKeyCiphertext },
        key: bytes(result.dataKeyPlaintext, 44, 32)
      };
    } catch {
      // Neither transport errors, IAM supplier errors nor response bodies are diagnostics.
      throw Error('KMS unavailable');
    }
  }

  async decrypt(wrapped: WrappedKey, context: Buffer) {
    try {
      bytes(wrapped.ciphertext, 8192);
      const result = await this.#request(wrapped.keyId, 'decrypt', {
        aadContext: context.toString('base64'), ciphertext: wrapped.ciphertext
      });
      // KMS infers the historical version from the wrapped key.
      if (result.versionId !== wrapped.versionId) throw Error('Mismatched key version');
      return bytes(result.plaintext, 44, 32);
    } catch {
      throw Error('KMS unavailable');
    }
  }
}
