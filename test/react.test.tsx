import './dom';
import { expect, mock, test } from 'bun:test';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { GpuCanvas as GpuCanvasInstance, GpuCanvasOptions } from '../src/index';
import { CanvasNode, GpuCanvas, useEditor, type CanvasNodeProps } from '../src/react';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('<GpuCanvas> passes snapshotFallback through', async () => {
  const image = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData;
  const fallback = mock<NonNullable<GpuCanvasOptions['snapshotFallback']>>(async () => image);
  let canvas: GpuCanvasInstance | null = null;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <GpuCanvas mode="dom" snapshotFallback={fallback} onReady={(ready) => (canvas = ready)}>
        <CanvasNode x={0} y={0} width={200} height={100} className="card" />
      </GpuCanvas>,
    );
  });
  const node = host.querySelector<HTMLElement>('.card')!;
  expect(await canvas!.snapshot(node, { scale: 3 })).toBe(image);
  expect(fallback).toHaveBeenCalledWith(node, { scale: 3 });
  await act(async () => root.unmount());
});

type EditorApi = ReturnType<typeof useEditor>;

function Editor({ onReady }: { onReady?: (editor: EditorApi) => void }) {
  const editor = useEditor({ trigger: 'click', onTransform: () => {} });
  onReady?.(editor);
  return null;
}

/** Two nodes side by side, an editor, and a drag that starts 50 units into the first. */
async function setupDrag() {
  const changes = {
    a: mock<NonNullable<CanvasNodeProps['onRectChange']>>(() => {}),
    b: mock<NonNullable<CanvasNodeProps['onRectChange']>>(() => {}),
  };
  let canvas: GpuCanvasInstance | null = null;
  let editor: EditorApi | null = null;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <GpuCanvas mode="dom" onReady={(ready) => (canvas = ready)}>
        <CanvasNode x={0} y={0} width={200} height={100} className="a" onRectChange={changes.a} />
        <CanvasNode x={300} y={0} width={200} height={100} className="b" onRectChange={changes.b} />
        <Editor onReady={(ready) => (editor = ready)} />
      </GpuCanvas>,
    );
  });
  const { surface } = canvas!;
  // jsdom has no pointer capture.
  surface.setPointerCapture = () => {};
  const at = canvas!.worldToScreen({ x: 50, y: 50 });
  const pointer = (type: string, dx = 0, dy = 0) =>
    surface.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, clientX: at.x + dx, clientY: at.y + dy }),
    );
  const drag = (dx: number, dy: number) =>
    act(async () => {
      pointer('pointerdown');
      pointer('pointermove', dx, dy);
      pointer('pointerup', dx, dy);
    });
  const node = (name: string) => host.querySelector<HTMLElement>(`.${name}`)!;
  return {
    canvas: canvas!,
    editor: editor!,
    changes,
    drag,
    node,
    unmount: () => act(async () => root.unmount()),
  };
}

test('<CanvasNode onRectChange> hears where useEditor moves it', async () => {
  const { canvas, changes, drag, unmount } = await setupDrag();
  await drag(30, 20);
  const zoom = canvas.getCamera().zoom;
  const moved = { x: 30 / zoom, y: 20 / zoom, width: 200, height: 100 };
  expect(changes.a).toHaveBeenCalledWith(moved, 'move');
  expect(changes.a).toHaveBeenLastCalledWith(moved, 'end');
  expect(changes.b).not.toHaveBeenCalled();
  await unmount();
});

test('nodes that share a layer each hear their own rect', async () => {
  const { canvas, editor, changes, drag, node, unmount } = await setupDrag();
  await act(async () => editor.set([[node('a'), node('b')]]));
  await drag(30, 20);
  const zoom = canvas.getCamera().zoom;
  const dx = 30 / zoom;
  const dy = 20 / zoom;
  expect(changes.a).toHaveBeenLastCalledWith({ x: dx, y: dy, width: 200, height: 100 }, 'end');
  expect(changes.b).toHaveBeenLastCalledWith(
    { x: 300 + dx, y: dy, width: 200, height: 100 },
    'end',
  );
  await unmount();
});
