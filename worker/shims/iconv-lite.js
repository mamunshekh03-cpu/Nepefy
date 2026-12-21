// Minimal UTF-8 iconv-lite shim for Cloudflare Workers (avoids Node stream patching in raw-body).
import { Buffer } from 'node:buffer';

const iconv = {
  encodingExists(enc) {
    const n = String(enc || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return n === 'utf8' || n === 'ascii' || n === 'latin1' || n === 'iso88591';
  },
  decode(buf, enc) {
    const n = String(enc || 'utf-8').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (n === 'latin1' || n === 'iso88591') return Buffer.from(buf).toString('latin1');
    return Buffer.from(buf).toString('utf8');
  },
  encode(str, enc) {
    const n = String(enc || 'utf-8').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (n === 'latin1' || n === 'iso88591') return Buffer.from(String(str), 'latin1');
    return Buffer.from(String(str), 'utf8');
  },
  getDecoder() {
    const td = new TextDecoder('utf-8');
    return {
      write: (buf) => td.decode(buf, { stream: true }),
      end: () => td.decode(),
    };
  },
  getEncoder() {
    return {
      write: (str) => Buffer.from(String(str), 'utf8'),
      end: () => Buffer.alloc(0),
    };
  },
  enableStreamingAPI() {},
  extendNodeEncodings() {},
};

export default iconv;
export const { encodingExists, decode, encode, getDecoder, getEncoder, enableStreamingAPI, extendNodeEncodings } = iconv;
