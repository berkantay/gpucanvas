import './dom';
import { afterEach, expect, spyOn, test } from 'bun:test';
import { createGpuCanvas, type GpuCanvas } from '../src/index';

let canvas: GpuCanvas | null = null;
afterEach(() => {
  canvas?.destroy();
  canvas = null;
});

async function setup() {
  const host = document.createElement('div');
  document.body.append(host);
  canvas = await createGpuCanvas(host, { mode: 'dom' });
  return canvas;
}

test('addNode warns once when a node contains an iframe', async () => {
  const canvas = await setup();
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const node = document.createElement('div');
    node.append(document.createElement('iframe'));
    canvas.addNode(node, { x: 0, y: 0, width: 100, height: 100 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('<iframe>')).length).toBe(1);

    // Re-adding the same element stays silent.
    canvas.addNode(node, { x: 0, y: 0, width: 100, height: 100 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('<iframe>')).length).toBe(1);
  } finally {
    warn.mockRestore();
  }
});

test('addNode stays silent without an iframe', async () => {
  const canvas = await setup();
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const node = document.createElement('div');
    node.append(document.createElement('div'));
    canvas.addNode(node, { x: 0, y: 0, width: 100, height: 100 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('<iframe>')).length).toBe(0);
  } finally {
    warn.mockRestore();
  }
});
