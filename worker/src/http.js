import { HttpError } from "./http-error.js";

/** JSON responses, CORS headers for the website's origin, and request bodies. */
export class Http {
  static MAX_BODY = 4096;
  /** Sent with every response. */
  static BASE_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

  /** The CORS headers for this request, or {} when its origin isn't allowed. */
  static cors(request, allowedOrigins) {
    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins.includes(origin)) return {};
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
  }

  static json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...Http.BASE_HEADERS, ...headers },
    });
  }

  static empty(status = 204, headers = {}) {
    return new Response(null, { status, headers: { ...Http.BASE_HEADERS, ...headers } });
  }

  /**
   * The request body as an object, or null when it isn't a JSON object. Throws 415 unless the
   * request says it is JSON, and 413 for more than MAX_BODY bytes (checked from Content-Length
   * before reading, and again while reading for bodies sent without one).
   */
  static async body(request) {
    const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") throw new HttpError(415, "Send JSON (Content-Type: application/json).");
    const length = request.headers.get("Content-Length");
    if (length !== null && !(Number(length) <= Http.MAX_BODY)) throw new HttpError(413, "Request too large.");
    const text = await Http.#readText(request);
    try {
      const data = JSON.parse(text);
      return data && typeof data === "object" && !Array.isArray(data) ? data : null;
    } catch {
      return null;
    }
  }

  /** The body as text, stopping (413) once it passes MAX_BODY bytes. */
  static async #readText(request) {
    if (!request.body) return "";
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > Http.MAX_BODY) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, "Request too large.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
    return new TextDecoder().decode(bytes);
  }

  /** The token from "Authorization: Bearer <token>", or null. */
  static bearer(request) {
    const m = /^Bearer\s+(\S+)$/.exec(request.headers.get("Authorization") || "");
    return m ? m[1] : null;
  }
}
