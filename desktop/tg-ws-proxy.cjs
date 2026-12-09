'use strict';

const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const net = require('node:net');
const tls = require('node:tls');

const PROTO_TAG_ABRIDGED = Buffer.from([0xef, 0xef, 0xef, 0xef]);
const PROTO_TAG_INTERMEDIATE = Buffer.from([0xee, 0xee, 0xee, 0xee]);
const PROTO_TAG_SECURE = Buffer.from([0xdd, 0xdd, 0xdd, 0xdd]);

const DC_GATEWAYS = Object.freeze({
  1: Object.freeze({ domain: 'kws1.web.telegram.org', wsIps: ['149.154.174.100', '149.154.167.220'], tcpIp: '149.154.175.50' }),
  2: Object.freeze({ domain: 'kws2.web.telegram.org', wsIps: ['149.154.167.220', '149.154.167.99'], tcpIp: '149.154.167.51' }),
  3: Object.freeze({ domain: 'kws3.web.telegram.org', wsIps: ['149.154.174.100', '149.154.167.220'], tcpIp: '149.154.175.100' }),
  4: Object.freeze({ domain: 'kws4.web.telegram.org', wsIps: ['149.154.167.220', '149.154.167.99'], tcpIp: '149.154.167.91' }),
  5: Object.freeze({ domain: 'kws5.web.telegram.org', wsIps: ['149.154.170.100', '149.154.167.220'], tcpIp: '149.154.171.5' }),
  203: Object.freeze({ domain: 'kws2.web.telegram.org', wsIps: ['149.154.167.220'], tcpIp: '91.105.192.100' }),
});

const FRONTING_SNI = 'sprinthost.ru';
const FORBIDDEN_FIRST_FOUR = [
  Buffer.from('HEAD'),
  Buffer.from('POST'),
  Buffer.from('GET '),
  Buffer.from('OPTI'),
  Buffer.from('eeee'),
  Buffer.from('dddd'),
  Buffer.from([0x16, 0x03, 0x01, 0x02]),
];

function parseSecretBuffer(secretHex) {
  const clean = typeof secretHex === 'string' ? secretHex.trim().toLowerCase() : '';
  if (!clean) return Buffer.alloc(0);
  if (/^dd[0-9a-f]{32}$/.test(clean)) {
    return Buffer.from(clean.slice(2), 'hex');
  }
  if (/^[0-9a-f]{32}$/.test(clean)) {
    return Buffer.from(clean, 'hex');
  }
  return Buffer.alloc(0);
}

function generateRelayInit(protoTag, dc, isMedia) {
  let rnd;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    rnd = crypto.randomBytes(64);
    if (rnd[0] === 0xef) continue;
    const head = rnd.subarray(0, 4);
    if (FORBIDDEN_FIRST_FOUR.some((f) => head.equals(f))) continue;
    if (rnd[4] === 0 && rnd[5] === 0 && rnd[6] === 0 && rnd[7] === 0) continue;
    break;
  }

  const encKey = rnd.subarray(8, 40);
  const encIv = rnd.subarray(40, 56);
  const tgEnc = crypto.createCipheriv('aes-256-ctr', encKey, encIv);
  const encryptedRnd = tgEnc.update(rnd); // positions tgEnc at offset 64

  const decRev = Buffer.from(rnd.subarray(8, 56)).reverse();
  const tgDec = crypto.createCipheriv('aes-256-ctr', decRev.subarray(0, 32), decRev.subarray(32, 48));

  const tailPlain = Buffer.alloc(8);
  protoTag.copy(tailPlain, 0, 0, 4);
  tailPlain.writeInt16LE(isMedia ? -dc : dc, 4);
  rnd.subarray(62, 64).copy(tailPlain, 6, 0, 2);

  const relayInit = Buffer.from(rnd);
  for (let i = 0; i < 8; i += 1) {
    const keystreamByte = encryptedRnd[56 + i] ^ rnd[56 + i];
    relayInit[56 + i] = tailPlain[i] ^ keystreamByte;
  }

  return { relayInit, tgEnc, tgDec };
}

function parseClientHandshake(handshake, secretHex = '') {
  if (!Buffer.isBuffer(handshake) || handshake.length < 64) {
    return { ok: false, error: 'Недостаточно данных handshake' };
  }
  const secretBytes = parseSecretBuffer(secretHex);
  const decPrekey = handshake.subarray(8, 40);
  const decIv = handshake.subarray(40, 56);
  const decKey =
    secretBytes.length > 0
      ? crypto.createHash('sha256').update(decPrekey).update(secretBytes).digest()
      : Buffer.from(decPrekey);

  const cltDec = crypto.createCipheriv('aes-256-ctr', decKey, decIv);
  const decrypted = cltDec.update(handshake.subarray(0, 64));

  const protoTag = decrypted.subarray(56, 60);
  const isValidProto =
    protoTag.equals(PROTO_TAG_ABRIDGED) ||
    protoTag.equals(PROTO_TAG_INTERMEDIATE) ||
    protoTag.equals(PROTO_TAG_SECURE);

  if (!isValidProto) {
    return { ok: false, error: 'Неподдерживаемый MTProto obfuscated2 тег' };
  }

  const rawDcIdx = decrypted.readInt16LE(60);
  const isMedia = rawDcIdx < 0;
  let dc = Math.abs(rawDcIdx);
  if (dc >= 10000) dc -= 10000;
  if (dc === 0) dc = 2;

  const rev = Buffer.from(handshake.subarray(8, 56)).reverse();
  const encKey =
    secretBytes.length > 0
      ? crypto.createHash('sha256').update(rev.subarray(0, 32)).update(secretBytes).digest()
      : Buffer.from(rev.subarray(0, 32));
  const encIv = rev.subarray(32, 48);
  const cltEnc = crypto.createCipheriv('aes-256-ctr', encKey, encIv);

  return {
    ok: true,
    protoTag: Buffer.from(protoTag),
    dc,
    isMedia,
    cltDec,
    cltEnc,
  };
}

function splitMtprotoMessages(protoTag, incomingBuf, carryBuf) {
  const buf = carryBuf && carryBuf.length > 0 ? Buffer.concat([carryBuf, incomingBuf]) : incomingBuf;
  const messages = [];
  let offset = 0;

  if (protoTag.equals(PROTO_TAG_ABRIDGED)) {
    while (offset < buf.length) {
      const first = buf[offset];
      const lenByte = first & 0x7f;
      let headerLen = 1;
      let wordLen = lenByte;
      if (lenByte === 0x7f) {
        if (offset + 4 > buf.length) break;
        wordLen = buf[offset + 1] | (buf[offset + 2] << 8) | (buf[offset + 3] << 16);
        headerLen = 4;
      }
      const totalLen = headerLen + wordLen * 4;
      if (totalLen <= headerLen || totalLen > 16 * 1024 * 1024) {
        // Fallback: flush remaining chunk as single message if framing diverges
        messages.push(buf.subarray(offset));
        offset = buf.length;
        break;
      }
      if (offset + totalLen > buf.length) break;
      messages.push(buf.subarray(offset, offset + totalLen));
      offset += totalLen;
    }
  } else {
    while (offset + 4 <= buf.length) {
      const payloadLen = buf.readInt32LE(offset);
      const cleanLen = payloadLen & 0x7fffffff;
      const totalLen = 4 + cleanLen;
      if (cleanLen <= 0 || totalLen > 16 * 1024 * 1024) {
        messages.push(buf.subarray(offset));
        offset = buf.length;
        break;
      }
      if (offset + totalLen > buf.length) break;
      messages.push(buf.subarray(offset, offset + totalLen));
      offset += totalLen;
    }
  }

  return {
    messages,
    carry: offset < buf.length ? Buffer.from(buf.subarray(offset)) : Buffer.alloc(0),
  };
}

function encodeWsFrame(opcode, payload = Buffer.alloc(0)) {
  const len = payload.length;
  const maskKey = crypto.randomBytes(4);
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i += 1) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, maskKey, masked]);
}

function createWsClient({
  ip,
  sni,
  hostHeader,
  rejectUnauthorized = true,
  timeoutMs = 4500,
  tlsImpl = tls,
} = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let upgraded = false;
    let recvBuf = Buffer.alloc(0);
    const wsKey = crypto.randomBytes(16).toString('base64');

    const socket = tlsImpl.connect({
      host: ip,
      port: 443,
      servername: sni,
      rejectUnauthorized,
      ALPNProtocols: ['http/1.1'],
    });
    socket.setNoDelay(true);

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        socket.destroy();
        reject(new Error(`WebSocket таймаут (${ip} / ${sni})`));
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    const emitter = new EventEmitter();
    emitter.ip = ip;
    emitter.sni = sni;
    emitter.closed = false;
    emitter.sendBinary = (buf) => {
      if (!emitter.closed && socket.writable) {
        socket.write(encodeWsFrame(0x02, buf));
      }
    };
    emitter.close = () => {
      if (emitter.closed) return;
      emitter.closed = true;
      try {
        if (socket.writable) socket.write(encodeWsFrame(0x08, Buffer.alloc(0)));
      } catch {
        // ignore
      }
      socket.destroy();
    };

    const pumpFrames = () => {
      while (recvBuf.length >= 2) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const opcode = b0 & 0x0f;
        const isMasked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          const big = recvBuf.readBigUInt64BE(2);
          if (big > BigInt(64 * 1024 * 1024)) {
            emitter.close();
            return;
          }
          payloadLen = Number(big);
          offset = 10;
        }
        const maskLen = isMasked ? 4 : 0;
        if (recvBuf.length < offset + maskLen + payloadLen) return;
        let payload = recvBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (isMasked) {
          const mask = recvBuf.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i += 1) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }
        recvBuf = Buffer.from(recvBuf.subarray(offset + maskLen + payloadLen));

        if (opcode === 0x09) {
          if (socket.writable) socket.write(encodeWsFrame(0x0a, payload));
        } else if (opcode === 0x08) {
          emitter.closed = true;
          socket.destroy();
          emitter.emit('close');
          return;
        } else if (opcode === 0x02 || opcode === 0x01 || opcode === 0x00) {
          emitter.emit('message', payload);
        }
      }
    };

    socket.once('secureConnect', () => {
      const req = [
        'GET /apiws HTTP/1.1',
        `Host: ${hostHeader}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${wsKey}`,
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Protocol: binary',
        '',
        '',
      ].join('\r\n');
      socket.write(req);
    });

    socket.on('data', (chunk) => {
      recvBuf = recvBuf.length > 0 ? Buffer.concat([recvBuf, chunk]) : chunk;
      if (!upgraded) {
        const hdrEnd = recvBuf.indexOf('\r\n\r\n');
        if (hdrEnd === -1) {
          if (recvBuf.length > 16384 && !settled) {
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            reject(new Error('Некорректный HTTP-ответ WebSocket'));
          }
          return;
        }
        const headerText = recvBuf.subarray(0, hdrEnd).toString('latin1');
        recvBuf = Buffer.from(recvBuf.subarray(hdrEnd + 4));
        const statusLine = headerText.split('\r\n')[0] || '';
        if (!/^HTTP\/1\.1\s+101\b/i.test(statusLine)) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            reject(new Error(`WS отказ: ${statusLine || 'нет 101'}`));
          }
          return;
        }
        upgraded = true;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(emitter);
        }
        if (recvBuf.length > 0) pumpFrames();
      } else {
        pumpFrames();
      }
    });

    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      } else {
        emitter.closed = true;
        emitter.emit('close');
      }
    });

    socket.on('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Соединение WebSocket закрыто до upgrade'));
      } else if (!emitter.closed) {
        emitter.closed = true;
        emitter.emit('close');
      }
    });
  });
}

function connectDirectTcp(ip, port = 443, { timeoutMs = 4000, netImpl = net } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const sock = netImpl.connect({ host: ip, port });
    sock.setNoDelay(true);
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sock.destroy();
        reject(new Error(`TCP таймаут (${ip}:${port})`));
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    sock.once('connect', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(sock);
      }
    });
    sock.once('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

async function probeTelegramWs({ timeoutMs = 3500, tlsImpl = tls } = {}) {
  const started = Date.now();
  const checkOne = async (dcNum) => {
    const gw = DC_GATEWAYS[dcNum];
    for (const ip of gw.wsIps) {
      try {
        const ws = await createWsClient({
          ip,
          sni: gw.domain,
          hostHeader: gw.domain,
          rejectUnauthorized: true,
          timeoutMs,
          tlsImpl,
        });
        ws.close();
        return { ok: true, ip, domain: gw.domain, mode: 'ws' };
      } catch {
        // try fronted SNI on the same IP
        try {
          const ws = await createWsClient({
            ip,
            sni: FRONTING_SNI,
            hostHeader: gw.domain,
            rejectUnauthorized: false,
            timeoutMs,
            tlsImpl,
          });
          ws.close();
          return { ok: true, ip, domain: gw.domain, mode: 'ws-fronted' };
        } catch {
          // continue
        }
      }
    }
    return { ok: false, ip: gw.wsIps[0], domain: gw.domain, mode: null };
  };

  const [dc2, dc5] = await Promise.all([checkOne(2), checkOne(5)]);
  const ok = dc2.ok || dc5.ok;
  return {
    ok,
    latencyMs: ok ? Date.now() - started : null,
    dc2,
    dc5,
    error: ok ? null : 'Не удалось открыть WebSocket-шлюз Telegram.',
  };
}

function createTgWsProxy({
  host = '127.0.0.1',
  port = 1443,
  secret = '',
  tlsImpl = tls,
  netImpl = net,
} = {}) {
  let server = null;
  let running = false;
  let boundHost = host;
  let boundPort = Number(port) || 1443;
  let configuredSecret = typeof secret === 'string' ? secret.trim().toLowerCase() : '';
  let startedAt = null;
  let lastError = null;
  let activeConnections = 0;
  let totalConnections = 0;
  let wsConnections = 0;
  let tcpFallbackConnections = 0;
  let failedConnections = 0;
  let bytesUp = 0;
  let bytesDown = 0;

  const openSockets = new Set();
  const routeCache = new Map(); // dc -> { mode, ip, sni, rejectUnauthorized, expiresAt }

  async function openUpstreamForDc(dc) {
    const gw = DC_GATEWAYS[dc] || DC_GATEWAYS[2];
    const cached = routeCache.get(dc);
    const candidates = [];

    if (cached && cached.expiresAt > Date.now()) {
      candidates.push(cached);
    }
    for (const ip of gw.wsIps) {
      candidates.push({ type: 'ws', ip, sni: gw.domain, rejectUnauthorized: true });
    }
    for (const ip of gw.wsIps) {
      candidates.push({ type: 'ws-fronted', ip, sni: FRONTING_SNI, rejectUnauthorized: false });
    }
    candidates.push({ type: 'tcp', ip: gw.tcpIp });

    let lastErr = null;
    for (const cand of candidates) {
      try {
        if (cand.type === 'tcp') {
          const sock = await connectDirectTcp(cand.ip, 443, { timeoutMs: 3500, netImpl });
          return { type: 'tcp', transport: sock, ip: cand.ip };
        }
        const ws = await createWsClient({
          ip: cand.ip,
          sni: cand.sni,
          hostHeader: gw.domain,
          rejectUnauthorized: cand.rejectUnauthorized,
          timeoutMs: 4000,
          tlsImpl,
        });
        routeCache.set(dc, {
          ...cand,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
        return { type: cand.type, transport: ws, ip: cand.ip };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`Нет доступного шлюза для Telegram DC${dc}`);
  }

  function handleClient(clientSock) {
    totalConnections += 1;
    activeConnections += 1;
    openSockets.add(clientSock);
    clientSock.setNoDelay(true);

    let closed = false;
    let initDone = false;
    let socksStage = 0; // 0 = undecided, 1 = wait CONNECT, 2 = wait 64-byte MTProto init (no secret)
    let isSocksConnection = false;
    let initBuf = Buffer.alloc(0);
    let upstream = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeConnections = Math.max(0, activeConnections - 1);
      openSockets.delete(clientSock);
      try {
        clientSock.destroy();
      } catch {
        // ignore
      }
      if (upstream && upstream.transport) {
        try {
          if (upstream.type === 'tcp') {
            upstream.transport.destroy();
          } else {
            upstream.transport.close();
          }
        } catch {
          // ignore
        }
      }
    };

    clientSock.on('error', () => cleanup());
    clientSock.on('close', () => cleanup());

    clientSock.on('data', async (chunk) => {
      if (closed) return;
      if (!initDone) {
        initBuf = initBuf.length > 0 ? Buffer.concat([initBuf, chunk]) : chunk;

        if (socksStage === 0 && initBuf.length >= 2 && initBuf[0] === 0x05) {
          const nMethods = initBuf[1];
          if (initBuf.length < 2 + nMethods) return;
          initBuf = Buffer.from(initBuf.subarray(2 + nMethods));
          isSocksConnection = true;
          socksStage = 1;
          clientSock.write(Buffer.from([0x05, 0x00]));
          if (initBuf.length === 0) return;
        }

        if (socksStage === 1) {
          if (initBuf.length < 7) return;
          const atyp = initBuf[3];
          let reqLen = 0;
          if (atyp === 1) reqLen = 10;
          else if (atyp === 3) reqLen = 7 + initBuf[4];
          else if (atyp === 4) reqLen = 22;
          else {
            cleanup();
            return;
          }
          if (initBuf.length < reqLen) return;
          initBuf = Buffer.from(initBuf.subarray(reqLen));
          socksStage = 2;
          clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          if (initBuf.length < 64) return;
        }

        if (initBuf.length < 64) {
          // Early bail on plain HTTP probes
          if (
            !isSocksConnection &&
            initBuf.length >= 4 &&
            (initBuf.toString('latin1', 0, 4) === 'GET ' ||
              initBuf.toString('latin1', 0, 4) === 'HEAD' ||
              initBuf.toString('latin1', 0, 4) === 'POST')
          ) {
            cleanup();
          }
          return;
        }
        initDone = true;
        clientSock.pause();

        const effectiveSecret = isSocksConnection ? '' : configuredSecret;
        const parsed = parseClientHandshake(initBuf.subarray(0, 64), effectiveSecret);
        const remainderEncrypted = initBuf.subarray(64);
        initBuf = Buffer.alloc(0);

        if (!parsed.ok) {
          failedConnections += 1;
          cleanup();
          return;
        }

        try {
          upstream = await openUpstreamForDc(parsed.dc);
          if (closed) {
            if (upstream.type === 'tcp') upstream.transport.destroy();
            else upstream.transport.close();
            return;
          }

          const { relayInit, tgEnc, tgDec } = generateRelayInit(
            parsed.protoTag,
            parsed.dc,
            parsed.isMedia
          );
          let carryPlain = Buffer.alloc(0);

          const forwardClientChunk = (encBuf) => {
            if (!encBuf || encBuf.length === 0) return;
            bytesUp += encBuf.length;
            const plain = parsed.cltDec.update(encBuf);
            if (upstream.type === 'tcp') {
              upstream.transport.write(tgEnc.update(plain));
              return;
            }
            const split = splitMtprotoMessages(parsed.protoTag, plain, carryPlain);
            carryPlain = split.carry;
            for (const msg of split.messages) {
              upstream.transport.sendBinary(tgEnc.update(msg));
            }
          };

          const forwardUpstreamChunk = (encBuf) => {
            if (closed || !encBuf || encBuf.length === 0) return;
            bytesDown += encBuf.length;
            const plain = tgDec.update(encBuf);
            const reEncrypted = parsed.cltEnc.update(plain);
            if (clientSock.writable) {
              clientSock.write(reEncrypted);
            }
          };

          if (upstream.type === 'tcp') {
            tcpFallbackConnections += 1;
            upstream.transport.write(relayInit);
            upstream.transport.on('data', forwardUpstreamChunk);
            upstream.transport.on('error', cleanup);
            upstream.transport.on('close', cleanup);
          } else {
            wsConnections += 1;
            upstream.transport.sendBinary(relayInit);
            upstream.transport.on('message', forwardUpstreamChunk);
            upstream.transport.on('close', cleanup);
          }

          if (remainderEncrypted.length > 0) {
            forwardClientChunk(remainderEncrypted);
          }

          clientSock.removeAllListeners('data');
          clientSock.on('data', (nextChunk) => {
            if (closed) return;
            try {
              forwardClientChunk(nextChunk);
            } catch {
              cleanup();
            }
          });
          clientSock.resume();
        } catch (err) {
          failedConnections += 1;
          lastError = err ? err.message : 'Ошибка подключения к DC Telegram';
          cleanup();
        }
      }
    });
  }

  function getStatus() {
    const serverAddr = `${boundHost}:${boundPort}`;
    const linkSecret = configuredSecret
      ? configuredSecret.startsWith('dd')
        ? configuredSecret
        : `dd${configuredSecret}`
      : '';
    const secretParam = linkSecret ? `&secret=${encodeURIComponent(linkSecret)}` : '';
    const tgDeepLink = linkSecret
      ? `tg://proxy?server=${boundHost}&port=${boundPort}${secretParam}`
      : `tg://socks?server=${boundHost}&port=${boundPort}`;
    const httpsLink = linkSecret
      ? `https://t.me/proxy?server=${boundHost}&port=${boundPort}${secretParam}`
      : `https://t.me/socks?server=${boundHost}&port=${boundPort}`;
    return {
      running,
      host: boundHost,
      port: boundPort,
      secret: configuredSecret,
      startedAt,
      activeConnections,
      totalConnections,
      wsConnections,
      tcpFallbackConnections,
      failedConnections,
      bytesUp,
      bytesDown,
      lastError,
      proxyUrl: serverAddr,
      tgDeepLink,
      httpsLink,
    };
  }

  function tryListen(targetPort) {
    return new Promise((resolve, reject) => {
      const srv = netImpl.createServer((sock) => handleClient(sock));
      const onError = (err) => {
        srv.close();
        reject(err);
      };
      srv.once('error', onError);
      srv.listen(targetPort, boundHost, () => {
        srv.removeListener('error', onError);
        resolve(srv);
      });
    });
  }

  async function start(opts = {}) {
    if (running) {
      return getStatus();
    }
    if (opts && typeof opts.port === 'number' && opts.port >= 1024 && opts.port <= 65535) {
      boundPort = opts.port;
    }
    if (opts && typeof opts.secret === 'string') {
      configuredSecret = opts.secret.trim().toLowerCase();
    }
    lastError = null;

    let startedSrv = null;
    for (let offset = 0; offset <= 10; offset += 1) {
      const candidatePort = boundPort + offset;
      if (candidatePort > 65535) break;
      try {
        startedSrv = await tryListen(candidatePort);
        boundPort = candidatePort;
        break;
      } catch (err) {
        if (err && err.code === 'EADDRINUSE') {
          continue;
        }
        lastError = err ? err.message : 'Не удалось запустить TG-прокси';
        throw err;
      }
    }
    if (!startedSrv) {
      const err = new Error('Все порты для Telegram-прокси заняты.');
      lastError = err.message;
      throw err;
    }

    server = startedSrv;
    server.on('error', (err) => {
      lastError = err ? err.message : 'Ошибка TG-прокси';
    });
    running = true;
    startedAt = Date.now();
    return getStatus();
  }

  async function stop() {
    if (!server && !running) return getStatus();
    running = false;
    for (const sock of openSockets) {
      try {
        sock.destroy();
      } catch {
        // ignore
      }
    }
    openSockets.clear();
    if (server) {
      const srv = server;
      server = null;
      await new Promise((resolve) => {
        try {
          srv.close(() => resolve());
        } catch {
          resolve();
        }
      });
    }
    startedAt = null;
    return getStatus();
  }

  return {
    start,
    stop,
    getStatus,
  };
}

module.exports = {
  PROTO_TAG_ABRIDGED,
  PROTO_TAG_INTERMEDIATE,
  PROTO_TAG_SECURE,
  DC_GATEWAYS,
  parseSecretBuffer,
  parseClientHandshake,
  generateRelayInit,
  splitMtprotoMessages,
  encodeWsFrame,
  probeTelegramWs,
  createTgWsProxy,
};
