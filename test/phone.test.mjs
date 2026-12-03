import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
const { PhoneReceiver, parseVts, parseIfm, wrapDeg } = createRequire(import.meta.url)('../src/main/phone.js');

test('wrapDeg', () => {
  assert.equal(wrapDeg(350), -10);
  assert.equal(wrapDeg(10), 10);
  assert.equal(wrapDeg(-190), 170);
});

test('parse VTS frame', () => {
  const f = parseVts(JSON.stringify({ FaceFound: true, Rotation: { x: 355, y: 12, z: 0 }, BlendShapes: [{ k: 'EyeBlinkLeft', v: 0.7 }, { k: 'JawOpen', v: 0.2 }] }));
  assert.equal(f.face, true);
  assert.deepEqual(f.rot, { x: -5, y: 12, z: 0 });
  assert.equal(f.bs.eyeBlinkLeft, 0.7);
  assert.equal(f.bs.jawOpen, 0.2);
});

test('parse iFacialMocap frame', () => {
  const f = parseIfm('mouthSmile_R-35|eyeBlink_L-100|jawOpen-12|=head#-3.5,10.25,2,0.1,0.2,0.3|rightEye#1,2,3|leftEye#1,2,3|');
  assert.equal(f.bs.mouthSmileRight, 0.35);
  assert.equal(f.bs.eyeBlinkLeft, 1);
  assert.equal(f.bs.jawOpen, 0.12);
  assert.deepEqual(f.rot, { x: -3.5, y: 10.25, z: 2 });
});

test('VTS protocol end-to-end over UDP (fake phone)', async () => {
  // 偽スマホ: 21412 でリクエストを待ち、指定ポートへ送り返す
  const fake = dgram.createSocket('udp4');
  let request = null;
  await new Promise((r) => fake.bind(21412, '127.0.0.1', r));
  fake.on('message', (msg, rinfo) => {
    request = JSON.parse(msg.toString());
    const frame = JSON.stringify({ FaceFound: true, Rotation: { x: 1, y: 2, z: 3 }, BlendShapes: [{ k: 'MouthSmileLeft', v: 0.5 }] });
    for (const port of request.ports) fake.send(frame, port, rinfo.address);
  });
  const frames = [];
  const rx = new PhoneReceiver((f) => frames.push(f), () => {});
  rx.start({ protocol: 'vts', ip: '127.0.0.1', localPort: 21499 });
  await new Promise((r) => setTimeout(r, 400));
  rx.stop();
  fake.close();
  assert.equal(request.messageType, 'iOSTrackingDataRequest');
  assert.deepEqual(request.ports, [21499]);
  assert.ok(frames.length >= 1);
  assert.equal(frames[0].bs.mouthSmileLeft, 0.5);
});

test('missing IP is reported', () => {
  const rx = new PhoneReceiver(() => {}, () => {});
  rx.start({ protocol: 'vts', ip: '' });
  assert.match(rx.status().error, /IP/);
  rx.stop();
});

test('no packets: diagnostics counters', async () => {
  const { PhoneReceiver: R } = createRequire(import.meta.url)('../src/main/phone.js');
  const rx = new R(() => {}, () => {});
  rx.start({ protocol: 'vts', ip: '127.0.0.1', localPort: 21498 });
  await new Promise((r) => setTimeout(r, 300));
  const st = rx.status();
  rx.stop();
  assert.ok(st.requests >= 1);
  assert.equal(st.packets, 0);
  assert.equal(st.receiving, false);
});

test('invalid IP is reported', () => {
  const { PhoneReceiver: R } = createRequire(import.meta.url)('../src/main/phone.js');
  const rx = new R(() => {}, () => {});
  rx.start({ protocol: 'vts', ip: '192.168.0154' });
  assert.match(rx.status().error, /形式/);
  assert.equal(rx.running, false);
  rx.stop();
});
