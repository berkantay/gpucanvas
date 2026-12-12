import './dom';
import { expect, test } from 'bun:test';
import { createGpuCanvas } from '../src/index';

test("mode 'gpu' rejects where the browser has no HTML-in-Canvas, and leaves the host clean", async () => {
  const host = document.createElement('div');
  await expect(createGpuCanvas(host, { mode: 'gpu' })).rejects.toThrow('HTML-in-Canvas');
  expect(host.childElementCount).toBe(0);
});
