/**
 * OriginFill — AES-256-GCM Encryption Module
 * Uses Web Crypto API for all cryptographic operations.
 * Default: a key generated on install, kept in the extension's own storage (web pages and
 * content scripts never get it).
 * Optional: user-defined passphrase via PBKDF2 key derivation.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillEncryption = (() => {
  'use strict';

  /** @type {CryptoKey|null} The key in use */
  let _cachedKey = null;

  /** @type {string} The key's own bytes, to notice when the stored key is another one */
  let _cachedSecret = '';

  /** @type {Promise<CryptoKey>|null} The key, while it's being loaded or created */
  let _loading = null;

  // ─── Utility: Convert between ArrayBuffer and Base64 ──────────

  /**
   * ArrayBuffer → Base64 string
   * @param {ArrayBuffer} buffer
   * @returns {string}
   */
  function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  /**
   * Base64 string → ArrayBuffer
   * @param {string} base64
   * @returns {ArrayBuffer}
   */
  function base64ToBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  /**
   * Generate cryptographically random bytes.
   * @param {number} length - Number of bytes
   * @returns {Uint8Array}
   */
  function getRandomBytes(length) {
    return crypto.getRandomValues(new Uint8Array(length));
  }

  // ─── Key Management ────────────────────────────────────────────

  /**
   * Generate a new random AES-256-GCM key.
   * @returns {Promise<CryptoKey>}
   */
  async function generateKey() {
    return crypto.subtle.generateKey(
      { name: OriginFillCrypto.ALGORITHM, length: OriginFillCrypto.KEY_LENGTH },
      true,  // extractable — needed to store it
      OriginFillCrypto.KEY_USAGE
    );
  }

  /**
   * Derive an AES-256-GCM key from a user passphrase using PBKDF2.
   * @param {string} passphrase - User-provided passphrase
   * @param {Uint8Array} salt - 16-byte salt
   * @returns {Promise<CryptoKey>}
   */
  async function deriveKeyFromPassphrase(passphrase, salt) {
    // Import passphrase as raw key material
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    // Derive AES key via PBKDF2
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: OriginFillCrypto.PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: OriginFillCrypto.ALGORITHM, length: OriginFillCrypto.KEY_LENGTH },
      false, // not extractable — passphrase can re-derive it
      OriginFillCrypto.KEY_USAGE
    );
  }

  /**
   * Export a CryptoKey to JWK format for storage.
   * @param {CryptoKey} key
   * @returns {Promise<JsonWebKey>}
   */
  async function exportKey(key) {
    return crypto.subtle.exportKey('jwk', key);
  }

  /**
   * Import a CryptoKey from JWK format.
   * @param {JsonWebKey} jwk
   * @returns {Promise<CryptoKey>}
   */
  async function importKey(jwk) {
    return crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: OriginFillCrypto.ALGORITHM, length: OriginFillCrypto.KEY_LENGTH },
      true,
      OriginFillCrypto.KEY_USAGE
    );
  }

  const KEY = OriginFillStorageKeys.ENCRYPTION_KEY;

  /**
   * Run a task while no other part of the extension (worker, popup, settings page) runs one
   * with the same name.
   * @param {string} name
   * @param {() => Promise<any>} task
   * @returns {Promise<any>}
   */
  function oneAtATime(name, task) {
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    return locks ? locks.request(name, task) : Promise.resolve().then(task);
  }

  /**
   * The key everything is encrypted with: the stored one, or a new one on a fresh install.
   * On install the worker and the settings page both ask for it at once; they have to end up
   * with the same key, or what one saves the other can never open.
   *
   * @param {string} [passphrase] - Optional user passphrase (advanced mode)
   * @returns {Promise<CryptoKey>}
   */
  function initializeKey(passphrase) {
    if (_cachedKey) return Promise.resolve(_cachedKey);
    if (!_loading) {
      _loading = oneAtATime('originfill-encryption-key', () => loadOrCreateKey(passphrase))
        .finally(() => { _loading = null; });
    }
    return _loading;
  }

  async function loadOrCreateKey(passphrase) {
    if (passphrase) {
      _cachedKey = await deriveKeyFromPassphrase(passphrase, await passphraseSalt());
      return _cachedKey; // Not stored: the passphrase gives it again
    }

    let jwk = await storedKey();
    if (!jwk) {
      jwk = await exportKey(await generateKey());
      await chrome.storage.local.set({ [KEY]: jwk });
      OriginFillLogger.success('New encryption key generated and stored');
    }
    return useKey(jwk);
  }

  async function useKey(jwk) {
    _cachedKey = await importKey(jwk);
    _cachedSecret = jwk.k;
    return _cachedKey;
  }

  /** The key in storage. Early versions also kept a copy for the browser session. */
  async function storedKey() {
    const { [KEY]: local } = await chrome.storage.local.get(KEY);
    if (local) return local;
    const { [KEY]: session } = await chrome.storage.session.get(KEY).catch(() => ({}));
    if (session) await chrome.storage.local.set({ [KEY]: session });
    return session || null;
  }

  async function passphraseSalt() {
    const { originfill_enc_salt: stored } = await chrome.storage.local.get('originfill_enc_salt');
    if (stored) return new Uint8Array(base64ToBuffer(stored));
    const salt = getRandomBytes(OriginFillCrypto.SALT_LENGTH);
    await chrome.storage.local.set({ originfill_enc_salt: bufferToBase64(salt.buffer) });
    return salt;
  }

  // ─── Encrypt / Decrypt ─────────────────────────────────────────

  /**
   * Encrypt a plaintext string using AES-256-GCM.
   * @param {string} plaintext - Data to encrypt
   * @returns {Promise<string>} Base64-encoded JSON string: { iv, ciphertext }
   */
  async function encrypt(plaintext) {
    const key = await initializeKey();
    const iv = getRandomBytes(OriginFillCrypto.IV_LENGTH);
    const encoded = new TextEncoder().encode(plaintext);

    const cipherBuffer = await crypto.subtle.encrypt(
      { name: OriginFillCrypto.ALGORITHM, iv },
      key,
      encoded
    );

    const result = {
      iv: bufferToBase64(iv.buffer),
      ct: bufferToBase64(cipherBuffer)
    };

    return btoa(JSON.stringify(result));
  }

  /**
   * Decrypt AES-256-GCM encrypted data.
   * @param {string} encryptedBase64 - Base64-encoded JSON string from encrypt()
   * @returns {Promise<string>} Decrypted plaintext
   */
  async function decrypt(encryptedBase64) {
    const { iv, ct } = JSON.parse(atob(encryptedBase64));
    const open = async (key) => new TextDecoder().decode(await crypto.subtle.decrypt(
      { name: OriginFillCrypto.ALGORITHM, iv: new Uint8Array(base64ToBuffer(iv)) }, key, base64ToBuffer(ct)
    ));

    const key = await initializeKey();
    try {
      return await open(key);
    } catch (error) {
      // This page may hold a key that isn't the stored one (any more)
      const jwk = _cachedSecret ? await storedKey() : null;
      if (!jwk || jwk.k === _cachedSecret) throw error;
      return open(await useKey(jwk));
    }
  }

  /**
   * Encrypt a JavaScript object (serializes to JSON first).
   * @param {Object} data
   * @returns {Promise<string>} Encrypted base64 string
   */
  async function encryptObject(data) {
    return encrypt(JSON.stringify(data));
  }

  /**
   * Decrypt to a JavaScript object.
   * @param {string} encryptedBase64
   * @returns {Promise<Object>} Decrypted object
   */
  async function decryptObject(encryptedBase64) {
    const json = await decrypt(encryptedBase64);
    return JSON.parse(json);
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    initializeKey,
    encrypt,
    decrypt,
    encryptObject,
    decryptObject,
    oneAtATime,
    // Exposed for testing
    _test: {
      bufferToBase64,
      base64ToBuffer,
      generateKey,
      exportKey,
      importKey,
      deriveKeyFromPassphrase
    }
  });
})();
