import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { bytes, validId, type KeyProvider, type WrappedKey } from './kms';
export { YandexKms, type KeyProvider, type WrappedKey } from './kms';

const fields = ['name', 'phone', 'email', 'birthDate', 'message', 'providerSubject', 'profile', 'plan', 'labResult'] as const;
export type RecordContext = Readonly<{
  ownerId: string;
  recordId: string;
  field: typeof fields[number];
}>;
type Contact = 'phone' | 'email';
type IndexKey = { version: string; key: Uint8Array };
export type PrivacyConfig = {
  kms: KeyProvider;
  keyId: string;
  previousKeyIds?: readonly string[];
  indexes: readonly IndexKey[];
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const limit = 1024 * 1024;
const encodedLimit = Math.ceil(limit / 3) * 4;

function digest({ ownerId, recordId, field }: RecordContext, keyId: string) {
  if (!uuid.test(ownerId) || !uuid.test(recordId) || !fields.includes(field))
    throw Error('Invalid context');
  const context = ['hiling/data/v1', keyId, ownerId.toLowerCase(), recordId.toLowerCase(), field];
  return createHash('sha256').update(JSON.stringify(context)).digest();
}

// The wrapping key version is returned by KMS, so bind it to the local GCM tag too.
function aad(context: Buffer, wrapped: WrappedKey) {
  return Buffer.from(JSON.stringify([context.toString('base64'), wrapped.versionId, wrapped.ciphertext]));
}

function normalize(kind: Contact, value: string) {
  if (typeof value !== 'string' || value.length > 254) throw Error('Invalid contact');
  if (kind === 'phone') {
    const phone = value.replace(/[ ()-]/g, '');
    if (/^\+[1-9]\d{1,14}$/.test(phone)) return phone;
  }
  if (kind === 'email') {
    const match = /^([^\s@\p{C}]{1,64})@([^\s@\p{C}]+)$/u.exec(value.trim());
    // Mailbox case is provider-specific. Only the domain is case-insensitive.
    if (match) return match[1] + '@' + match[2]!.toLowerCase();
  }
  throw Error('Invalid contact');
}

/**
 * Server only. Authorize the actor, consent and record revision first. Derive
 * context from the trusted owner and row, never from the envelope or request.
 * Persist only the returned text and versioned indexes, atomically.
 */
export class Privacy {
  readonly #kms: KeyProvider;
  readonly #keyId: string;
  readonly #allowed: Set<string>;
  readonly #indexes: IndexKey[];

  constructor({ kms, keyId, previousKeyIds = [], indexes }: PrivacyConfig) {
    this.#kms = kms;
    this.#keyId = keyId;
    this.#allowed = new Set([keyId, ...previousKeyIds]);
    if (![...this.#allowed].every(validId)) throw Error('Invalid key configuration');
    if (!indexes.length || new Set(indexes.map(i => i.version)).size !== indexes.length)
      throw Error('Invalid index configuration');
    this.#indexes = indexes.map(({ version, key }) => {
      if (!validId(version) || !(key instanceof Uint8Array) || key.length !== 32)
        throw Error('Invalid index configuration');
      return { version, key: Buffer.from(key) };
    });
  }

  // Write the first index. Query all versions until the reindex job is complete.
  // This is an equality index, not proof of control over a contact.
  contactIndexes(kind: Contact, value: string): string[] {
    const contact = normalize(kind, value);
    return this.#indexes.map(({ version, key }) => version + '.' +
      createHmac('sha256', key)
        .update(JSON.stringify(['hiling/contact/v1', version, kind, contact]))
        .digest('base64url'));
  }

  async seal(context: RecordContext, text: string): Promise<string> {
    let key: Buffer | undefined;
    try {
      if (typeof text !== 'string' || !text || Buffer.byteLength(text) > limit || /\p{Cs}/u.test(text))
        throw Error('Invalid text');
      const binding = digest(context, this.#keyId);
      const generated = await this.#kms.generate(this.#keyId, binding);
      key = generated.key;
      const { keyId, versionId, ciphertext } = generated.wrapped;
      if (keyId !== this.#keyId || !validId(versionId)) throw Error('Invalid key');
      bytes(ciphertext, 8192);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      cipher.setAAD(aad(binding, generated.wrapped));
      const payload = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return JSON.stringify([1, keyId, versionId, ciphertext, iv.toString('base64'),
        cipher.getAuthTag().toString('base64'), payload.toString('base64')]);
    } catch {
      throw Error('Privacy operation failed');
    } finally {
      key?.fill(0);
    }
  }

  async open(context: RecordContext, envelope: string): Promise<string> {
    let key: Buffer | undefined;
    let plaintext: Buffer | undefined;
    try {
      if (typeof envelope !== 'string' || envelope.length > encodedLimit + 9000)
        throw Error('Invalid envelope');
      const parsed = JSON.parse(envelope);
      if (!Array.isArray(parsed) || parsed.length !== 7 || JSON.stringify(parsed) !== envelope)
        throw Error('Invalid envelope');
      const [version, keyId, versionId, ciphertext, iv, tag, body] = parsed;
      if (version !== 1 || !this.#allowed.has(keyId) || !validId(versionId))
        throw Error('Invalid envelope');
      bytes(ciphertext, 8192);
      const nonce = bytes(iv, 16, 12);
      const authTag = bytes(tag, 24, 16);
      const payload = bytes(body, encodedLimit);
      if (payload.length > limit) throw Error('Invalid envelope');
      const binding = digest(context, keyId);
      const wrapped = { keyId, versionId, ciphertext };
      key = await this.#kms.decrypt(wrapped, binding);
      const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
      decipher.setAAD(aad(binding, wrapped));
      decipher.setAuthTag(authTag);
      plaintext = decipher.update(payload);
      decipher.final(); // Authenticate before releasing any bytes to the caller.
      return plaintext.toString('utf8');
    } catch {
      throw Error('Privacy operation failed');
    } finally {
      plaintext?.fill(0);
      key?.fill(0);
    }
  }

  // Replace the previous value only after success, with an optimistic row revision check.
  async rotate(context: RecordContext, envelope: string): Promise<string> {
    return this.seal(context, await this.open(context, envelope));
  }
}
