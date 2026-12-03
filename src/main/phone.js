'use strict';
// スマホのフェイストラッキングを UDP で受信する
//  - 'vts': VTube Studio (iPhone/Android) アプリ、MeowFace (Android) の形式
//  - 'ifm': iFacialMocap (iPhone) の形式
const dgram = require('node:dgram');
const os = require('node:os');

/** PC の IPv4 アドレス一覧（スマホと同じネットワークか確認する用） */
function localIPv4() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`${a.address}/${a.netmask} (${name})`);
  }
  return out;
}

/** a と b が同じサブネットか */
function sameSubnet(ip, addrWithMask) {
  const m = addrWithMask.match(/^([\d.]+)\/([\d.]+)/);
  if (!m) return false;
  const n = (x) => x.split('.').reduce((v, o) => (v << 8) + Number(o), 0) >>> 0;
  try { return ((n(ip) & n(m[2])) >>> 0) === ((n(m[1]) & n(m[2])) >>> 0); } catch { return false; }
}

const IFM_MAGIC = 'iFacialMocap_sahuasouryya9218sauhuiayeta91555dy3719';
const IFM_PORT = 49983;
const VTS_PHONE_PORT = 21412;

/** "EyeBlinkLeft" → "eyeBlinkLeft" */
function lowerFirst(s) { return s ? s[0].toLowerCase() + s.slice(1) : s; }

/** iFacialMocap の "eyeBlink_L" → "eyeBlinkLeft" */
function ifmName(s) { return s.replace(/_L$/, 'Left').replace(/_R$/, 'Right'); }

/** 角度を -180..180 に */
function wrapDeg(d) {
  let v = Number(d) || 0;
  v = ((v + 180) % 360 + 360) % 360 - 180;
  return v;
}

/**
 * VTS 形式の JSON → フレーム
 * {"FaceFound":true,"Rotation":{"x":..,"y":..,"z":..},"BlendShapes":[{"k":"EyeBlinkLeft","v":0.1},...]}
 */
function parseVts(text) {
  const j = JSON.parse(text);
  const bs = {};
  for (const b of j.BlendShapes || []) if (b && b.k) bs[lowerFirst(b.k)] = Number(b.v) || 0;
  const r = j.Rotation || {};
  return { face: j.FaceFound !== false, rot: { x: wrapDeg(r.x), y: wrapDeg(r.y), z: wrapDeg(r.z) }, bs };
}

/**
 * iFacialMocap 形式
 * "mouthSmile_R-0|eyeLookOut_L-0|...|=head#rx,ry,rz,tx,ty,tz|rightEye#..|leftEye#..|"
 * blendshape は 0..100、head は度
 */
function parseIfm(text) {
  const bs = {};
  let rot = { x: 0, y: 0, z: 0 };
  const [shapes, rest = ''] = text.split('=');
  for (const part of shapes.split('|')) {
    const i = part.lastIndexOf('-');
    if (i <= 0) continue;
    const v = Number(part.slice(i + 1));
    if (Number.isFinite(v)) bs[ifmName(part.slice(0, i))] = v / 100;
  }
  for (const part of rest.split('|')) {
    const [name, vals] = part.split('#');
    if (name === 'head' && vals) {
      const n = vals.split(',').map(Number);
      rot = { x: wrapDeg(n[0]), y: wrapDeg(n[1]), z: wrapDeg(n[2]) };
    }
  }
  return { face: Object.keys(bs).length > 0, rot, bs };
}

class PhoneReceiver {
  /**
   * @param {(frame) => void} onFrame
   * @param {(...a) => void} log
   */
  constructor(onFrame, log) {
    this.onFrame = onFrame;
    this.log = log;
    this.sock = null;
    this.timer = null;
    this.cfg = null;
    this.error = null;
    this.frames = 0;
    this.fps = 0;
    this.lastFrameAt = 0;
    this.lastFrom = null;
    this._fpsTimer = null;
    this.requests = 0;       // 送った要求の数
    this.packets = 0;        // 届いたパケットの総数（壊れたものも含む）
    this.badPackets = 0;
    this.startedAt = 0;
    this._hinted = false;
  }

  get running() { return !!this.sock; }

  start(cfg) {
    this.stop();
    this.error = null;
    if (!cfg.ip) { this.error = 'スマホの IP アドレスが未設定です'; return; }
    if (!require('node:net').isIPv4(String(cfg.ip).trim())) { this.error = `IP アドレスの形式が正しくありません: ${cfg.ip}`; return; }
    cfg = { ...cfg, ip: String(cfg.ip).trim() };
    this.cfg = cfg;
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const port = cfg.protocol === 'ifm' ? IFM_PORT : (Number(cfg.localPort) || 21413);
    sock.on('error', (e) => {
      this.error = `UDP ${port}: ${e.message}`;
      this.log('phone socket error', this.error);
      this.stop(true);
    });
    sock.on('message', (msg, rinfo) => {
      this.packets++;
      if (this.packets === 1) this.log('phone first packet', { from: `${rinfo.address}:${rinfo.port}`, bytes: msg.length, head: msg.toString('utf8', 0, 160) });
      let f;
      try {
        f = cfg.protocol === 'ifm' ? parseIfm(msg.toString('utf8')) : parseVts(msg.toString('utf8'));
      } catch (e) {
        this.badPackets++;
        if (this.badPackets === 1) this.log('phone packet parse failed', String(e));
        return; // 壊れたパケットは無視
      }
      this.frames++;
      this.lastFrameAt = Date.now();
      this.lastFrom = rinfo.address;
      this.onFrame(f);
    });
    sock.bind(port, () => {
      this.log('phone receiver listening', { protocol: cfg.protocol, port, phone: cfg.ip });
      this._request();
      // VTS 形式は定期的にリクエストし直さないと送信が止まる
      this.timer = setInterval(() => this._request(), cfg.protocol === 'ifm' ? 3000 : 1000);
    });
    this.sock = sock;
    this.startedAt = Date.now();
    this.requests = this.packets = this.badPackets = 0;
    this._hinted = false;
    this._fpsTimer = setInterval(() => {
      this.fps = this.frames;
      this.frames = 0;
      if (!this._hinted && this.packets === 0 && Date.now() - this.startedAt > 8000) {
        this._hinted = true;
        this.log('phone: no packets after 8s', { requests: this.requests, phone: cfg.ip, localPort: port,
          hint: 'VTS アプリの 3rd Party PC Clients / 同じ LAN か / ファイアウォール(electron.exe) を確認' });
      }
    }, 1000);
  }

  _request() {
    if (!this.sock || !this.cfg) return;
    const { ip, protocol, localPort } = this.cfg;
    try {
      const done = (err) => {
        if (err) { this.error = `要求の送信に失敗: ${err.message}`; this.log('phone send failed', err.message); }
        else this.requests++;
      };
      if (protocol === 'ifm') {
        this.sock.send(Buffer.from(IFM_MAGIC), IFM_PORT, ip, done);
      } else {
        const req = JSON.stringify({ messageType: 'iOSTrackingDataRequest', time: 5.0, sentBy: 'Kaguya', ports: [Number(localPort) || 21413] });
        this.sock.send(Buffer.from(req), VTS_PHONE_PORT, ip, done);
      }
    } catch (e) {
      this.error = 'send: ' + e.message;
    }
  }

  stop(keepError = false) {
    clearInterval(this.timer);
    clearInterval(this._fpsTimer);
    this.timer = this._fpsTimer = null;
    if (this.sock) { try { this.sock.close(); } catch { /* ignore */ } }
    this.sock = null;
    this.fps = 0;
    if (!keepError) this.error = null;
  }

  status() {
    return {
      running: this.running,
      fps: this.fps,
      receiving: Date.now() - this.lastFrameAt < 1500,
      from: this.lastFrom,
      error: this.error,
      requests: this.requests,
      packets: this.packets,
      badPackets: this.badPackets,
      localAddrs: localIPv4(),
      sameLan: this.cfg?.ip ? localIPv4().some((a) => sameSubnet(this.cfg.ip, a)) : null,
    };
  }
}

module.exports = { PhoneReceiver, parseVts, parseIfm, wrapDeg, sameSubnet, localIPv4 };
