export const OAUTH_VERIFIER_KEY = "watermark.oauth-verifier.v1";
export const APP_OAUTH_REDIRECT_URI = "photowatermarker://auth/callback";

const BASE64_URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function encodeBase64Url(bytes: Uint8Array): string {
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];

    encoded += BASE64_URL_ALPHABET[first >> 2];
    encoded +=
      BASE64_URL_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    if (second !== undefined) {
      encoded +=
        BASE64_URL_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    }
    if (third !== undefined) {
      encoded += BASE64_URL_ALPHABET[third & 0x3f];
    }
  }
  return encoded;
}
