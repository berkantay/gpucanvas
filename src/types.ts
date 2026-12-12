import type { Camera } from './core/camera';
import type { Point, Rect } from './core/rect';
import type { Effect } from './features/effects';

export type GpuCanvasMode = 'gpu' | 'dom';

export interface GpuCanvasOptions {
  /**
   * `auto` uses the GPU path when WebGPU and HTML-in-Canvas are available, otherwise DOM. `gpu`
   * never falls back: `createGpuCanvas` rejects when either is missing.
   */
  mode?: 'auto' | GpuCanvasMode;
  /** Canvas background, any CSS color. */
  background?: string;
  /** Outline of selected elements, any CSS color. Default `#4f8cff`. */
  selectionColor?: string;
  /** Outline of the hovered element, any CSS color. Default: the selection color. */
  hoverColor?: string;
  camera?: Camera;
  /** Side of each atlas layer in texels. Default 4096, capped by the device. */
  atlasSize?: number;
  /** Atlas layers; each 4096 layer costs 64 MB of GPU memory. One holds thumbnails. Default 5. */
  atlasLayers?: number;
  /** Most snapshot pixels rasterized per frame; the rest wait for later frames. Default 24M. */
  rasterPixelBudget?: number;
  /** Most raster calls per frame; one call covers a whole page or one node. Default 12. */
  maxRastersPerFrame?: number;
  /** Main-thread milliseconds a frame may spend issuing rasters. Default 6. */
  rasterTimeBudgetMs?: number;
  /** Side of a page, the unit nodes are batched into for rasterizing, in CSS pixels. Default 2048. */
  pageSize?: number;
  onCameraChange?: (camera: Camera) => void;
  /**
   * Draws `snapshot` on the DOM backend, which cannot draw a node itself: return the node's
   * pixels at `scale` texels per CSS pixel, with straight alpha. Any DOM-to-image library fits.
   * The GPU backend never calls it.
   */
  snapshotFallback?: (node: HTMLElement, options: { scale: number }) => Promise<ImageData>;
}

export interface GpuCanvasStats {
  mode: GpuCanvasMode;
  nodes: number;
  visible: number;
  /** Visible nodes still waiting for a snapshot at the current zoom. */
  pending: number;
  /** Nodes that got fresh pixels in the last frame. */
  rasterizedLastFrame: number;
  /** Raster calls in the last frame (gpu only). */
  rasterCallsLastFrame?: number;
  /** Main-thread milliseconds the last frame spent issuing rasters. */
  rasterMs: number;
  /** Pages nodes are batched into, and how many are drawable right now (gpu only). */
  pages?: number;
  drawablePages?: number;
  atlasLayersUsed: number;
  /** Main-thread milliseconds the last composite took. */
  frameMs: number;
  /** Frames composited since creation (gpu only). An idle canvas draws none. */
  frames?: number;
  /** Times a visible node that had pixels showed a placeholder instead: visible flicker. */
  lostPixels?: number;
  /** Times a sharp zoomed-in node fell back to its blurrier whole snapshot. */
  lostDetail?: number;
  /** Share of the thumbnail layer in use, 0 to 1 (gpu only). */
  thumbnailFill?: number;
  /** Visible nodes showing only their thumbnail while a sharper snapshot is drawn (gpu only). */
  onThumbnail?: number;
  /** Visible nodes the last frame planned to rasterize: missing, dirty, blurry, oversampled. */
  needs?: number[];
}

export interface GpuCanvas {
  readonly mode: GpuCanvasMode;
  /** The element that receives camera input; the host's only child. */
  readonly surface: HTMLElement;
  /** The selection outline color from the options, so editors and marks around it can match. */
  readonly selectionColor: string;
  /** Places `element` on the canvas at `rect` (world units). The element keeps its own DOM and events. */
  addNode(element: HTMLElement, rect: Rect): void;
  updateNode(element: HTMLElement, rect: Rect): void;
  removeNode(element: HTMLElement): void;
  /** Where `element` sits on the canvas, in world units, or null when it is not a node. */
  getNodeRect(element: HTMLElement): Rect | null;
  /** Every node, in the order they were added: later ones draw on top. */
  getNodes(): HTMLElement[];
  /**
   * Nodes that overlap `rect` (world units), such as the ones under a selection box, in the order
   * they were added: later ones draw on top.
   */
  getNodesIn(rect: Rect): HTMLElement[];
  /** The node that holds `element`: the element itself when it is a node, or null. */
  getNodeOf(element: Element): HTMLElement | null;
  /** Where any element on the canvas sits, a node or anything inside one, in world units. */
  getElementRect(element: Element): Rect | null;
  /** The deepest element under the world point `point`, in the topmost node there. */
  getElementAt(point: Point): Element | null;
  /**
   * Outlines these elements as selected, replacing the previous selection. They can be nodes or
   * anything inside them, and the outlines follow their layout. Pass `[]` to clear.
   */
  setSelection(elements: Iterable<Element>): void;
  /** Outlines one element more lightly, such as the one under the pointer. Pass null to clear. */
  setHover(element: Element | null): void;
  /**
   * Draws a node through a shader effect, such as \`ripple\` or one from \`defineEffect\`, with up to
   * four parameters (the effect's defaults otherwise). Pass null to remove it. The DOM backend
   * shows effects that have a CSS look as a \`filter\` and ignores the rest.
   */
  setEffect(node: HTMLElement, effect: Effect | null, params?: ArrayLike<number>): void;
  getCamera(): Camera;
  setCamera(camera: Camera): void;
  /**
   * Calls `listener` on every camera change, from input or `setCamera`, such as to move a popup
   * that lives outside the canvas. Returns a function that stops it.
   */
  addCameraListener(listener: (camera: Camera) => void): () => void;
  /** A point in surface pixels as world units, under the current camera. */
  screenToWorld(point: Point): Point;
  /** A world point as surface pixels, under the current camera. */
  worldToScreen(point: Point): Point;
  /**
   * Redraws every node. Call it after a change the nodes' own DOM does not show, such as a theme
   * class on `<html>` or a web font finishing loading.
   */
  invalidate(): void;
  /**
   * The node's pixels as it looks now, drawn fresh at `scale` texels per CSS pixel (default the
   * device pixel ratio), with straight alpha. The DOM backend draws it with
   * `options.snapshotFallback`, and rejects without one.
   */
  snapshot(node: HTMLElement, options?: { scale?: number }): Promise<ImageData>;
  /** Changes the canvas background, any CSS color. */
  setBackground(color: string): void;
  /** Fits all nodes in view. */
  fit(padding?: number): void;
  getStats(): GpuCanvasStats;
  destroy(): void;
}

export const DEFAULT_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };
export const DEFAULT_SELECTION_COLOR = '#4f8cff';
/**
 * How what is drawn above the nodes stacks on the surface. Equal values stack in the order they
 * were added.
 */
export const SURFACE_Z = { marks: '1', marquee: '1', overlay: '2' } as const;
/** Width of the selection outline, in CSS pixels at any zoom. */
export const SELECTION_WIDTH = 2;
/** Width of the hover outline, in CSS pixels at any zoom. */
export const HOVER_WIDTH = 1;
