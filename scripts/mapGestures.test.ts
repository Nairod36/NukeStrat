import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindMapGestures } from '../src/ui/mapGestures';

function setup() {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const hud = new EventTarget() as HTMLElement;
  const zooms: number[][] = [];
  const pans: number[][] = [];
  let navigations = 0;
  const dispose = bindMapGestures(canvas, hud, {
    zoomAt: (...args) => zooms.push(args),
    pan: (...args) => pans.push(args),
  }, () => navigations++);
  const send = (target: EventTarget, type: string, fields: object) => {
    const e = Object.assign(new Event(type, { cancelable: true }), fields);
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const gesture = (type: string, scale: number) => send(canvas, type, { clientX: 120, clientY: 80, scale });
  const touch = (type: string, ...xs: number[]) =>
    send(canvas, type, { targetTouches: xs.map((clientX) => ({ clientX, clientY: 60 })) });
  const finger = (type: string, x: number, y: number) =>
    send(canvas, type, { targetTouches: [{ clientX: x, clientY: y }] });
  return { hud, zooms, pans, send, gesture, touch, finger, dispose, navigations: () => navigations };
}

test('un appui légèrement décalé reste un clic, un glissement suit le doigt sans clic final', () => {
  const { finger, touch, pans, zooms, navigations } = setup();
  finger('touchstart', 30, 30);
  assert.equal(finger('touchmove', 33, 34), false);
  assert.equal(touch('touchend'), false);
  assert.equal(navigations(), 0);
  finger('touchstart', 10, 60);
  finger('touchmove', 13, 56);
  assert.ok(finger('touchmove', 16, 52));
  assert.ok(finger('touchmove', 15, 54));
  assert.ok(touch('touchend'));
  assert.deepEqual(pans, [[6, -8], [-1, 2]]);
  assert.deepEqual(zooms, []);
  assert.equal(navigations(), 1);
  touch('touchstart', 70);
  assert.equal(touch('touchend'), false);
});

test('un pincement suspend le déplacement, puis le doigt restant reprend sans saut', () => {
  const { touch, pans, zooms, navigations } = setup();
  touch('touchstart', 20);
  touch('touchmove', 40);
  touch('touchstart', 40, 100);
  touch('touchmove', 20, 140);
  touch('touchend', 140);
  touch('touchmove', 147);
  assert.ok(touch('touchend'));
  assert.deepEqual(pans, [[20, 0], [7, 0]]);
  assert.deepEqual(zooms, [[80, 60, 2]]);
  assert.equal(navigations(), 1);
});

test('un geste annulé, une commande et une carte démontée ne déplacent plus la caméra', () => {
  const { hud, send, touch, dispose, pans } = setup();
  touch('touchstart', 5);
  touch('touchmove', 15);
  touch('touchcancel');
  touch('touchmove', 70);
  touch('touchstart', 90);
  assert.equal(touch('touchend'), false);
  for (const type of ['touchstart', 'touchmove', 'touchend']) {
    assert.equal(send(hud, type, { targetTouches: [{ clientX: 120, clientY: 90 }] }), false);
  }
  dispose();
  touch('touchstart', 10);
  touch('touchmove', 100);
  assert.deepEqual(pans, [[10, 0]]);
});

test('pavé tactile Safari : variation relative à chaque étape et remise à zéro entre deux gestes', () => {
  const { gesture, zooms } = setup();
  assert.ok(gesture('gesturestart', 1));
  assert.ok(gesture('gesturechange', 1.25));
  gesture('gesturechange', NaN);
  gesture('gesturechange', 1.5);
  assert.ok(gesture('gestureend', 1.5));
  gesture('gesturestart', 1);
  gesture('gesturechange', 0.8);
  assert.deepEqual(zooms, [[120, 80, 1.25], [120, 80, 1.2], [120, 80, 0.8]]);
});

test('écran tactile : conserver le tap, zoomer une seule fois autour du milieu des deux doigts', () => {
  const { touch, gesture, zooms } = setup();
  assert.equal(touch('touchstart', 10), false);
  assert.ok(touch('touchstart', 10, 90));
  gesture('gesturestart', 1);
  gesture('gesturechange', 2);
  touch('touchmove', 10, 170);
  touch('touchcancel');
  touch('touchstart', 10, 50);
  touch('touchmove', 20, 40);
  touch('touchend', 40);
  touch('touchmove', 60);
  assert.deepEqual(zooms, [[90, 60, 2], [30, 60, 0.5]]);
});

test('commandes : bloquer le pincement, laisser défiler et libérer les écouteurs en quittant', () => {
  const { send, hud, gesture, zooms, dispose } = setup();
  assert.equal(send(hud, 'wheel', { ctrlKey: false }), false);
  assert.ok(send(hud, 'wheel', { ctrlKey: true }));
  assert.ok(send(hud, 'gesturestart', { scale: 1 }));
  assert.ok(send(hud, 'gesturechange', { scale: 2 }));
  dispose();
  assert.equal(send(hud, 'wheel', { ctrlKey: true }), false);
  assert.equal(gesture('gesturestart', 1), false);
  gesture('gesturechange', 2);
  assert.deepEqual(zooms, []);
});
