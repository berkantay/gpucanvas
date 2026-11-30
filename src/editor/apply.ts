import { mapRect, type Rect } from '../core/rect';
import type { GpuCanvas } from '../types';
import type { TransformEvent } from './editor';

/**
 * Follows a gesture through its events. For every element of the moving layers, `begin` records
 * what it needs as the gesture starts (null skips the element), and `each` gets that record and
 * where the element should be now. Each caller keeps its own `starts`.
 */
export function followTransform<T extends { rect: Rect }>(
  starts: WeakMap<Element, T>,
  event: TransformEvent,
  begin: (element: Element) => T | null,
  each: (start: T, next: Rect) => void,
): void {
  event.layers.forEach((layer, i) => {
    for (const element of layer) {
      // A caller that only forwards later phases still starts from where the element is.
      let start = starts.get(element);
      if (event.phase === 'start' || !start) {
        const begun = begin(element);
        if (!begun) continue;
        starts.set(element, (start = begun));
      }
      each(start, mapRect(start.rect, event.from[i], event.to[i]));
      if (event.phase === 'end' || event.phase === 'cancel') starts.delete(element);
    }
  });
}

/** Something a gesture moves, as it was when the gesture began. */
interface Start {
  rect: Rect;
  apply(next: Rect): void;
  restore(): void;
}

const starts = new WeakMap<Element, Start>();

/** Each component of a `translate` value, keeping `calc(...)` whole. */
const splitTranslate = (value: string) =>
  value === 'none' ? [] : (value.match(/[^\s(]+(\([^)]*\))?/g) ?? []);

const offset = (base = '0px', delta: number) => {
  if (delta === 0) return base;
  if (/^-?[\d.]+(e-?\d+)?px$/.test(base)) return `${parseFloat(base) + delta}px`;
  return `calc(${base} + ${delta}px)`;
};

function startOf(canvas: GpuCanvas, element: HTMLElement): Start | null {
  const rect = canvas.getElementRect(element);
  if (!rect) return null;
  if (canvas.getNodeOf(element) === element) {
    return {
      rect,
      apply: (next) => canvas.updateNode(element, next),
      restore: () => canvas.updateNode(element, rect),
    };
  }
  // Inside a node, one world unit is one CSS pixel: backends size nodes by their rect.
  const style = getComputedStyle(element);
  const [x, y, ...z] = splitTranslate(style.translate);
  const width = parseFloat(style.width);
  const height = parseFloat(style.height);
  const inline = {
    translate: element.style.translate,
    width: element.style.width,
    height: element.style.height,
  };
  return {
    rect,
    apply(next) {
      const translate = [offset(x, next.x - rect.x), offset(y, next.y - rect.y), ...z];
      element.style.translate = translate.join(' ');
      element.style.width =
        next.width !== rect.width ? `${width + next.width - rect.width}px` : inline.width;
      element.style.height =
        next.height !== rect.height ? `${height + next.height - rect.height}px` : inline.height;
    },
    restore: () => Object.assign(element.style, inline),
  };
}

/**
 * Makes a move or resize from the editor real. Pass it as `onTransform`, or call it from yours.
 * Nodes go through `updateNode`. Elements inside nodes get a CSS `translate`, and on resize a
 * `width` and `height`, on top of what they had, so the layout around them stays as it was; a
 * cancel puts their inline styles back. Inline elements, which ignore `translate` and sizes,
 * do not move, and flex or grid rules can override a size.
 *
 * In React, a `<CanvasNode>` is placed by its props: keep a move with its `onRectChange`.
 */
export function applyTransform(canvas: GpuCanvas, event: TransformEvent): void {
  followTransform(
    starts,
    event,
    (element) => (element instanceof HTMLElement ? startOf(canvas, element) : null),
    (start, next) => (event.phase === 'cancel' ? start.restore() : start.apply(next)),
  );
}
