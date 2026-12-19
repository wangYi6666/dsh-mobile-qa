/**
 * Redaction helpers for page snapshots stored in run records and delivery documents.
 * Assertions always read the live page data; only recorded snapshots are masked.
 */

const SENSITIVE_KEYS = new Set([
  'idno',
  'idcard',
  'idnumber',
  'phone',
  'phonenumber',
  'mobile',
  'backupphone',
  'socialsecurityno',
  'admissionno',
  'address',
  'realname',
  'name',
  'username',
  'nickname',
  'avatar',
  'avatarurl',
  'avatartext',
  'idhandphoto',
  'photo',
  'photos',
  'proofphoto',
  'casephotos',
  'password',
  'passwd',
  'token',
  'openid',
  'unionid',
  'email',
  'bankcard',
  'cardno',
]);

const SENSITIVE_SUFFIXES = [
  'idno',
  'phone',
  'mobile',
  'password',
  'token',
  'address',
  'realname',
  'avatarurl',
  'avatartext',
  'idhandphoto',
  'proofphoto',
  'socialsecurityno',
  'admissionno',
];

const MASK = '***';

export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_KEYS.has(lower)) return true;
  return SENSITIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function redactSensitive<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        out[key] = item === null || item === undefined ? item : MASK;
      } else {
        out[key] = redactSensitive(item);
      }
    }
    return out as T;
  }
  return value;
}
