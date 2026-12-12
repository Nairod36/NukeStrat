import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindMapPinch } from '../src/ui/mapPinch';

function setup() {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const hud = new EventTarget() as HTMLElement;
  const zooms: number[][] = [];
  const dispose = bindMapPinch(canvas, hud, { zoomAt: (...args) => zooms.push(args) });
  const send = (target: EventTarget, type: string, fields: object) => {
    const e = Object.assign(new Event(type, { cancelable: true }), fields);
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const gesture = (type: string, scale: number) => send(canvas, type, { clientX: 120, clientY: 80, scale });
  const touch = (type: string, ...xs: number[]) =>
    send(canvas, type, { targetTouches: xs.map((clientX) => ({ clientX, clientY: 60 })) });
  return { hud, zooms, send, gesture, touch, dispose };
}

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
