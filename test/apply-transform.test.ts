import './dom';
import { afterEach, expect, test } from 'bun:test';
import { applyTransform, createGpuCanvas, type GpuCanvas, type TransformEvent } from '../src/index';
import type { Rect } from '../src/core/rect';

let canvas: GpuCanvas | null = null;
afterEach(() => {
  canvas?.destroy();
  canvas = null;
});

/** jsdom has no layout: give an element a box, in client pixels. */
const box = (element: Element, rect: Rect) => {
  element.getBoundingClientRect = () =>
    ({
      ...rect,
      left: rect.x,
      top: rect.y,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
    }) as DOMRect;
};

async function setup() {
  const host = document.createElement('div');
  document.body.append(host);
  canvas = await createGpuCanvas(host, { mode: 'dom' });
  const node = document.createElement('div');
  const child = document.createElement('div');
  node.append(child);
  canvas.addNode(node, { x: 100, y: 100, width: 400, height: 300 });
  box(node, { x: 0, y: 0, width: 400, height: 300 });
  box(child, { x: 10, y: 20, width: 50, height: 40 });
  Object.assign(child.style, { width: '50px', height: '40px' });
  return { canvas, node, child };
}

const event = (
  phase: TransformEvent['phase'],
  kind: TransformEvent['kind'],
  layers: Element[][],
  from: Rect[],
  to: Rect[],
): TransformEvent => ({ phase, kind, layers, from, to });

test('a node goes where the editor says', async () => {
  const { canvas, node } = await setup();
  const from = { x: 100, y: 100, width: 400, height: 300 };
  const to = { x: 150, y: 80, width: 400, height: 300 };
  applyTransform(canvas, event('start', 'move', [[node]], [from], [from]));
  applyTransform(canvas, event('move', 'move', [[node]], [from], [to]));
  expect(canvas.getNodeRect(node)).toEqual(to);
  applyTransform(canvas, event('cancel', 'move', [[node]], [from], [from]));
  expect(canvas.getNodeRect(node)).toEqual(from);
});

test('an element inside a node moves by translate, on top of its own', async () => {
  const { canvas, child } = await setup();
  child.style.translate = '5px 6px';
  const from = { x: 110, y: 120, width: 50, height: 40 };
  applyTransform(canvas, event('start', 'move', [[child]], [from], [from]));
  applyTransform(canvas, event('move', 'move', [[child]], [from], [{ ...from, x: 130, y: 110 }]));
  expect(child.style.translate).toBe('25px -4px');
  expect(child.style.width).toBe('50px');
  applyTransform(canvas, event('end', 'move', [[child]], [from], [{ ...from, x: 130, y: 110 }]));
  expect(child.style.translate).toBe('25px -4px');
});

test('a resize sets the size, and a cancel puts the inline styles back', async () => {
  const { canvas, child } = await setup();
  const from = { x: 110, y: 120, width: 50, height: 40 };
  const to = { x: 100, y: 120, width: 60, height: 80 };
  applyTransform(canvas, event('start', 'resize', [[child]], [from], [from]));
  applyTransform(canvas, event('move', 'resize', [[child]], [from], [to]));
  // `0px` as the second value is left out when written back, as in Chrome.
  expect(child.style.translate).toBe('-10px');
  expect(child.style.width).toBe('60px');
  expect(child.style.height).toBe('80px');
  applyTransform(canvas, event('cancel', 'resize', [[child]], [from], [from]));
  expect(child.style.translate).toBe('');
  expect(child.style.width).toBe('50px');
  expect(child.style.height).toBe('40px');
});

test('a translate in other units is kept and added to', async () => {
  const { canvas, child } = await setup();
  child.style.translate = '10% 20%';
  const from = { x: 110, y: 120, width: 50, height: 40 };
  applyTransform(canvas, event('start', 'move', [[child]], [from], [from]));
  applyTransform(canvas, event('move', 'move', [[child]], [from], [{ ...from, x: 113 }]));
  expect(child.style.translate).toBe('calc(10% + 3px) 20%');
});

test('a resize dragged back to the start size leaves the size as it was', async () => {
  const { canvas, child } = await setup();
  const from = { x: 110, y: 120, width: 50, height: 40 };
  applyTransform(canvas, event('start', 'resize', [[child]], [from], [from]));
  applyTransform(canvas, event('move', 'resize', [[child]], [from], [{ ...from, width: 90 }]));
  applyTransform(canvas, event('move', 'resize', [[child]], [from], [from]));
  expect(child.style.width).toBe('50px');
});

test('elements of one layer keep their places as it moves and stretches', async () => {
  const { canvas, node, child } = await setup();
  const other = document.createElement('div');
  node.append(other);
  box(other, { x: 60, y: 20, width: 50, height: 40 });
  Object.assign(other.style, { width: '50px', height: '40px' });
  const from = { x: 110, y: 120, width: 100, height: 40 };
  const to = { x: 110, y: 120, width: 200, height: 40 };
  applyTransform(canvas, event('start', 'resize', [[child, other]], [from], [from]));
  applyTransform(canvas, event('move', 'resize', [[child, other]], [from], [to]));
  expect(child.style.width).toBe('100px');
  expect(other.style.translate).toBe('50px');
  expect(other.style.width).toBe('100px');
});

test('a resize along one axis leaves the other size as it was', async () => {
  const { canvas, child } = await setup();
  child.style.height = '';
  const from = { x: 110, y: 120, width: 50, height: 40 };
  applyTransform(canvas, event('start', 'resize', [[child]], [from], [from]));
  applyTransform(canvas, event('move', 'resize', [[child]], [from], [{ ...from, width: 80 }]));
  expect(child.style.width).toBe('80px');
  expect(child.style.height).toBe('');
});
