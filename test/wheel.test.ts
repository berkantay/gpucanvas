import './dom';
import { afterEach, expect, test } from 'bun:test';
import { createGpuCanvas, type GpuCanvas } from '../src/index';

let canvas: GpuCanvas | null = null;
afterEach(() => {
  canvas?.destroy();
  canvas = null;
});

/** A node holding a 400 px tall box with 1000 px of content. jsdom has no layout: sizes are set. */
async function setup(style: Partial<CSSStyleDeclaration> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  canvas = await createGpuCanvas(host, { mode: 'dom' });
  const node = document.createElement('div');
  const box = document.createElement('div');
  const text = document.createElement('p');
  Object.assign(box.style, { overflow: 'auto', ...style });
  for (const [key, value] of Object.entries({
    clientWidth: 400,
    scrollWidth: 400,
    clientHeight: 400,
    scrollHeight: 1000,
  })) {
    Object.defineProperty(box, key, { value });
  }
  box.append(text);
  node.append(box);
  canvas.addNode(node, { x: 0, y: 0, width: 400, height: 400 });

  /** Wheels over `target` at `at` ms. Returns whether the browser may scroll content with it. */
  const wheel = (init: WheelEventInit, at: number, target: Element = text) => {
    const event = new window.WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    });
    Object.defineProperty(event, 'timeStamp', { value: at });
    target.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  return { canvas, box, node, wheel };
}

test('the wheel scrolls an element that has room, and leaves the camera alone', async () => {
  const { canvas, wheel } = await setup();
  expect(wheel({ deltaY: 50 }, 1000)).toBe(true);
  expect(canvas.getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
});

test('the wheel pans at the end of the element, and scrolls it back the other way', async () => {
  const { canvas, box, wheel } = await setup();
  box.scrollTop = 600;
  expect(wheel({ deltaY: 50 }, 1000)).toBe(false);
  expect(canvas.getCamera().y).toBe(50);
  expect(wheel({ deltaY: -50 }, 2000)).toBe(true);
  expect(canvas.getCamera().y).toBe(50);
});

test('the wheel pans over content that is clipped, not scrollable', async () => {
  const { canvas, wheel } = await setup({ overflow: 'hidden' });
  expect(wheel({ deltaY: 50 }, 1000)).toBe(false);
  expect(canvas.getCamera().y).toBe(50);
});

test('a mostly sideways wheel pans over an element that only scrolls vertically', async () => {
  const { canvas, wheel } = await setup();
  expect(wheel({ deltaX: 50, deltaY: 3 }, 1000)).toBe(false);
  expect(canvas.getCamera()).toEqual({ x: 50, y: 3, zoom: 1 });
});

test('a reversed column starts at its end and scrolls up', async () => {
  const { wheel } = await setup({ display: 'flex', flexDirection: 'column-reverse' });
  expect(wheel({ deltaY: -50 }, 1000)).toBe(true);
  expect(wheel({ deltaY: 50 }, 2000)).toBe(false);
});

test('a pan under way keeps the wheel until it pauses', async () => {
  const { canvas, wheel } = await setup();
  wheel({ deltaY: 50 }, 1000, canvas.surface);
  expect(wheel({ deltaY: 50 }, 1050)).toBe(false);
  expect(canvas.getCamera().y).toBe(100);
  expect(wheel({ deltaY: 50 }, 1500)).toBe(true);
  expect(canvas.getCamera().y).toBe(100);
});

test('ctrl + wheel zooms over a scrollable element', async () => {
  const { canvas, wheel } = await setup();
  expect(wheel({ deltaY: -50, ctrlKey: true }, 1000)).toBe(false);
  expect(canvas.getCamera().zoom).toBeGreaterThan(1);
});

test('a gesture the browser is already scrolling with does not pan', async () => {
  const { canvas, box, wheel } = await setup();
  box.scrollTop = 600;
  wheel({ deltaY: 50, cancelable: false }, 1000);
  expect(canvas.getCamera().y).toBe(0);
});
