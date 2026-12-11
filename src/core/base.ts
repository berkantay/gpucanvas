import { fitCamera, screenToWorld, viewOf, worldToScreen, type Camera } from './camera';
import { elementInNode, nodeOfElement } from './elements';
import { bindCameraInput, markSurface } from './input';
import { bindTabOrder } from './tab-order';
import { containsPoint, intersects, unionOf, type Point, type Rect } from './rect';
import {
  DEFAULT_CAMERA,
  DEFAULT_SELECTION_COLOR,
  type GpuCanvas,
  type GpuCanvasOptions,
} from '../types';

export interface BaseNode {
  element: HTMLElement;
  rect: Rect;
}

/** Styles every node gets: containment keeps one node's changes from relaying out the others. */
const styleNode = (element: HTMLElement) =>
  Object.assign(element.style, { boxSizing: 'border-box', contain: 'strict', overflow: 'hidden' });

const warnedOfLiveDocuments = new WeakSet<HTMLElement>();

/**
 * A subtree with an `<iframe>` hosts a live document: one that keeps painting on its own. In GPU
 * mode its page re-rasterizes on every frame the document paints, and can starve the shared
 * raster budget (`drawElementImageToTexture` allows 250-550 calls per second across all pages),
 * stalling the whole canvas. The DOM backend is unaffected. Such nodes are better placed outside
 * the canvas, in a DOM layer that follows the camera.
 */
const warnOnLiveDocument = (element: HTMLElement) => {
  if (warnedOfLiveDocuments.has(element)) return;
  warnedOfLiveDocuments.add(element);
  if (element.querySelector('iframe')) {
    console.warn(
      'gpucanvas: this node contains an <iframe> (a live document). In GPU mode the iframe keeps the node re-rasterizing and can starve the raster budget for the whole canvas; consider rendering such nodes outside the canvas, in a DOM layer that follows the camera.',
    );
  }
};

/** How a backend shows a node: called once the base has checked the element. */
export interface NodeHooks<N extends BaseNode> {
  /** Shows a new node; `element` already has the node styles. */
  add(element: HTMLElement, rect: Rect): N;
  /** Moves or resizes a node; `node.rect` still holds its old rect. */
  update(node: N, rect: Rect): void;
  /** Stops showing a node, before the base forgets it and removes its element. */
  remove(node: N): void;
  /** Makes a node's contents focusable, for Tab. The GPU backend shows its parked page. */
  show?(node: N): void;
}

/**
 * What both backends share: the surface in `host`, the nodes and where they sit, and the camera
 * with its input. `onCamera` runs on every camera change, before `options.onCameraChange`.
 * Adding, updating and removing nodes goes through the base, which keeps the node map and calls
 * the backend's `hooks`.
 */
export function createBase<N extends BaseNode>(
  host: HTMLElement,
  options: GpuCanvasOptions,
  onCamera: (camera: Camera) => void,
  hooks: NodeHooks<N>,
) {
  const surface = document.createElement('div');
  markSurface(surface);
  Object.assign(surface.style, {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    touchAction: 'none',
  });
  host.append(surface);

  const nodes = new Map<HTMLElement, N>();
  let camera = options.camera ?? DEFAULT_CAMERA;
  const cameraListeners = new Set<(camera: Camera) => void>();
  const setCamera = (next: Camera) => {
    camera = next;
    onCamera(camera);
    options.onCameraChange?.(camera);
    for (const listener of cameraListeners) listener(camera);
  };
  const unbindInput = bindCameraInput(surface, () => camera, setCamera);
  const unbindTab = bindTabOrder({
    surface,
    nodes,
    nodeOf: (element) => {
      const key = nodeOfElement(nodes, element);
      return key && nodes.get(key)!;
    },
    camera: () => camera,
    setCamera,
    show: hooks.show,
  });

  /** The topmost node at a world point: the last one added draws on top. */
  const nodeAt = (point: Point): N | null => {
    let top: N | null = null;
    for (const node of nodes.values()) if (containsPoint(node.rect, point)) top = node;
    return top;
  };

  const api = {
    surface,
    selectionColor: options.selectionColor ?? DEFAULT_SELECTION_COLOR,
    addNode(element, rect) {
      if (nodes.has(element)) return api.updateNode(element, rect);
      styleNode(element);
      warnOnLiveDocument(element);
      nodes.set(element, hooks.add(element, rect));
    },
    updateNode(element, rect) {
      const node = nodes.get(element);
      if (node) hooks.update(node, rect);
    },
    removeNode(element) {
      const node = nodes.get(element);
      if (!node) return;
      hooks.remove(node);
      nodes.delete(element);
      element.remove();
    },
    getNodeRect: (element) => {
      const node = nodes.get(element);
      return node ? { ...node.rect } : null;
    },
    getNodes: () => [...nodes.keys()],
    getNodesIn(rect) {
      const hits: HTMLElement[] = [];
      for (const node of nodes.values()) if (intersects(node.rect, rect)) hits.push(node.element);
      return hits;
    },
    getNodeOf: (element) => nodeOfElement(nodes, element),
    getElementAt(point) {
      const top = nodeAt(point);
      return top ? elementInNode(top.element, top.rect, point) : null;
    },
    getCamera: () => camera,
    setCamera,
    addCameraListener(listener) {
      cameraListeners.add(listener);
      return () => void cameraListeners.delete(listener);
    },
    screenToWorld: (point) => screenToWorld(camera, point),
    worldToScreen: (point) => worldToScreen(camera, point),
    fit(padding) {
      const bounds = unionOf([...nodes.values()].map((node) => node.rect));
      if (bounds) setCamera(fitCamera(bounds, surface.clientWidth, surface.clientHeight, padding));
    },
  } satisfies Partial<GpuCanvas>;

  return {
    surface,
    nodes,
    camera: () => camera,
    view: () => viewOf(api),
    nodeAt,
    api,
    destroy() {
      unbindInput();
      unbindTab();
      cameraListeners.clear();
      surface.remove();
    },
  };
}
