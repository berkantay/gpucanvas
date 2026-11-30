import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  bindEditor,
  createGpuCanvas,
  type Editor,
  type EditorOptions,
  type EditorPick,
  type Effect,
  type GpuCanvas as GpuCanvasInstance,
  type GpuCanvasOptions,
  type Layer,
  type Rect,
  type TransformEvent,
} from './index';
import { defaultLabel } from './editor/editor';
import { followTransform } from './editor/apply';

const CanvasContext = createContext<GpuCanvasInstance | null>(null);

type RectChange = (rect: Rect, phase: TransformEvent['phase']) => void;
/** Each `<CanvasNode>`'s `onRectChange`, by its node, for `useEditor` to call. */
const rectChanges = new WeakMap<Element, RectChange>();

export interface GpuCanvasProps extends GpuCanvasOptions {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  onReady?: (canvas: GpuCanvasInstance) => void;
}

/** An infinite canvas. Children are `<CanvasNode>`s; they mount once the canvas is ready. */
export function GpuCanvas({ children, className, style, onReady, ...options }: GpuCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState<GpuCanvasInstance | null>(null);
  const latest = useRef({ options, onReady });
  latest.current = { options, onReady };

  useEffect(() => {
    let disposed = false;
    let created: GpuCanvasInstance | null = null;
    createGpuCanvas(hostRef.current!, {
      ...latest.current.options,
      // The callback from the latest render, not the first.
      onCameraChange: (camera) => latest.current.options.onCameraChange?.(camera),
    }).then(
      (instance) => {
        if (disposed) return instance.destroy();
        created = instance;
        setCanvas(instance);
        latest.current.onReady?.(instance);
      },
      (error) => console.error('gpucanvas: the canvas failed to start', error),
    );
    return () => {
      disposed = true;
      created?.destroy();
      setCanvas(null);
    };
    // The mode and GPU resources are fixed for the canvas's lifetime; remount to change them.
  }, []);

  // The canvas starts with the first background; later changes to the prop are applied.
  const { background } = options;
  const shownBackground = useRef(background);
  useEffect(() => {
    if (!canvas || background === undefined || background === shownBackground.current) return;
    shownBackground.current = background;
    canvas.setBackground(background);
  }, [canvas, background]);

  return (
    <div ref={hostRef} className={className} style={{ position: 'relative', ...style }}>
      <CanvasContext.Provider value={canvas}>{canvas && children}</CanvasContext.Provider>
    </div>
  );
}

export interface CanvasNodeProps {
  x: number;
  y: number;
  width: number;
  height: number;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** A shader the node is drawn through, such as `effects.glow`. */
  effect?: Effect | null;
  /** Up to four parameters for `effect`; its defaults otherwise. */
  effectParams?: readonly number[];
  /**
   * Called through every move and resize `useEditor` makes to this node, with where it should be
   * now (on `cancel`, where it started). The node is placed by its props, so store `rect` in
   * your state to keep it there. Needs `useEditor`'s `onTransform`, like the handles do.
   */
  onRectChange?: RectChange;
}

/** A live DOM node placed on the canvas in world units. Events, focus and state work as usual. */
export function CanvasNode({
  x,
  y,
  width,
  height,
  children,
  className,
  style,
  effect = null,
  effectParams,
  onRectChange,
}: CanvasNodeProps) {
  const canvas = useContext(CanvasContext);
  if (!canvas) throw new Error('<CanvasNode> must be inside <GpuCanvas>');
  const [element] = useState(() => document.createElement('div'));

  useLayoutEffect(() => {
    canvas.addNode(element, { x, y, width, height });
    return () => canvas.removeNode(element);
    // Position changes go through updateNode below without remounting.
  }, [canvas, element]);

  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (mounted.current) canvas.updateNode(element, { x, y, width, height });
    mounted.current = true;
  }, [canvas, element, x, y, width, height]);

  useLayoutEffect(() => {
    element.className = className ?? '';
  }, [element, className]);

  useLayoutEffect(() => {
    if (!onRectChange) return;
    rectChanges.set(element, onRectChange);
    return () => void rectChanges.delete(element);
  }, [element, onRectChange]);

  const paramsKey = effectParams?.join(',');
  useLayoutEffect(() => {
    canvas.setEffect(element, effect, effectParams);
    // The parameters' values, not the array's identity, decide a redraw.
  }, [canvas, element, effect, paramsKey]);

  return createPortal(
    <div style={{ width: '100%', height: '100%', ...style }}>{children}</div>,
    element,
  );
}

export const useGpuCanvas = () => useContext(CanvasContext);

/**
 * The editor (`bindEditor`) on the canvas around it, with its selection as React state. Use it
 * inside `<GpuCanvas>`; `onChange` lifts the selection out.
 */
export function useEditor(options: EditorOptions = {}) {
  const canvas = useGpuCanvas();
  const [selected, setSelected] = useState<Layer[]>([]);
  const editor = useRef<Editor | null>(null);
  const latest = useRef(options);
  latest.current = options;
  // Functions are read when they are called, so a new one each render does not rebind.
  const pick = typeof options.pick === 'function' ? 'function' : (options.pick ?? 'node');
  const transforms = !!options.onTransform;
  const { trigger, hover, marquee, labels, snap, color } = options;

  useEffect(() => {
    if (!canvas) return;
    const nodeStarts = new WeakMap<Element, { rect: Rect; change: RectChange }>();
    const bound = bindEditor(canvas, {
      pick:
        pick === 'function'
          ? (element, at) => (latest.current.pick as PickFunction)(element, at)
          : pick,
      trigger,
      hover,
      marquee,
      labels,
      snap,
      color,
      label: (layer) => (latest.current.label ?? defaultLabel(canvas))(layer),
      onChange(next) {
        setSelected(next);
        latest.current.onChange?.(next);
      },
      onTransform: transforms
        ? (event) => {
            followTransform(
              nodeStarts,
              event,
              (element) => {
                const change = rectChanges.get(element);
                const rect = canvas.getNodeRect(element as HTMLElement);
                return change && rect ? { rect, change } : null;
              },
              (start, next) => start.change(next, event.phase),
            );
            latest.current.onTransform?.(event);
          }
        : undefined,
    });
    editor.current = bound;
    return () => {
      bound.destroy();
      editor.current = null;
      setSelected([]);
    };
  }, [canvas, pick, trigger, hover, marquee, labels, snap, color, transforms]);

  return {
    selected,
    set: (layers: Iterable<Element | Element[]>) => editor.current?.set(layers),
    clear: () => editor.current?.clear(),
  };
}

type PickFunction = Extract<EditorPick, (...args: never[]) => unknown>;

export interface ComponentInfo {
  /** The component's display name. Production builds usually minify it. */
  name: string;
  /** The DOM elements it renders at its top level: one, or several for a fragment. */
  elements: Element[];
}

interface Fiber {
  tag: number;
  type: unknown;
  stateNode: unknown;
  return: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
}

// React's fiber tags for components: function, class, forwardRef, memo.
const COMPONENT_TAGS = new Set([0, 1, 11, 15]);
const PORTAL_TAG = 4;

const fiberOf = (element: Element): Fiber | null => {
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
  return key ? (element as unknown as Record<string, Fiber>)[key] : null;
};

const nameOf = (type: unknown): string => {
  const t = type as {
    displayName?: string;
    name?: string;
    render?: { displayName?: string; name?: string };
  };
  return t.displayName || t.name || t.render?.displayName || t.render?.name || 'Anonymous';
};

const topElements = (fiber: Fiber, out: Element[] = []) => {
  for (let child = fiber.child; child; child = child.sibling) {
    if (child.stateNode instanceof Element) out.push(child.stateNode);
    else if (child.tag !== PORTAL_TAG) topElements(child, out);
  }
  return out;
};

/**
 * The React components that rendered `element`, nearest first, up to the portal into its node
 * (`<CanvasNode>` renders one). It reads React's internal fibers, as click-to-component tools do,
 * so it can break with a React release.
 */
export function componentsOf(element: Element): ComponentInfo[] {
  const found: ComponentInfo[] = [];
  for (let fiber = fiberOf(element); fiber; fiber = fiber.return) {
    // Node content reaches its node through a portal; above it is the app around the canvas.
    if (fiber.tag === PORTAL_TAG) break;
    if (!COMPONENT_TAGS.has(fiber.tag)) continue;
    const elements = topElements(fiber);
    if (elements.length) found.push({ name: nameOf(fiber.type), elements });
  }
  return found;
}

/** The nearest React component that rendered `element`, or null. */
export const componentOf = (element: Element): ComponentInfo | null =>
  componentsOf(element)[0] ?? null;

/**
 * A pick for `bindEditor` and `useEditor` that selects React components: a click lands on the
 * outermost component in the node, and each double-click goes one component deeper.
 */
export const pickComponents = (element: Element): Element[][] =>
  componentsOf(element)
    .reverse()
    .map((component) => component.elements);

/** A label for components: the name of the outermost component a layer is the top of. */
export const labelComponent = (layer: Layer): string | null =>
  componentsOf(layer[0])
    .filter((component) => component.elements[0] === layer[0])
    .at(-1)?.name ?? null;
