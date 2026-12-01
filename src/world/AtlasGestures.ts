type Point = [number, number];

interface AtlasGestures {
  isRotated: () => boolean;
  transform: (from: Point, to: Point, zoom: number) => void;
  hover: (point: Point | null) => void;
  tap: (point: Point) => void;
}

const TAP_SLOP = 6;

/** Translates viewport events into normalized coordinates on the logical map. */
export function bindAtlasGestures(canvas: HTMLCanvasElement, gestures: AtlasGestures): () => void {
  const pointers = new Map<number, Point>();
  let tapOrigin: Point | null = null;
  let moved = false;

  function getPoint(event: MouseEvent): Point {
    const rect = canvas.getBoundingClientRect();
    return gestures.isRotated()
      ? [(event.clientY - rect.top) / rect.height, (rect.right - event.clientX) / rect.width]
      : [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
  }

  function distance(a: Point, b: Point): number {
    return Math.hypot((b[0] - a[0]) * canvas.clientWidth, (b[1] - a[1]) * canvas.clientHeight);
  }

  function midpoint(a: Point, b: Point): Point {
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }

  function reset(): void {
    tapOrigin = null;
    moved = false;
    canvas.classList.remove('is-panning');
  }

  function finishPointer(event: PointerEvent, allowTap: boolean): void {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    const point = allowTap ? getPoint(event) : null;
    const tapped = point && tapOrigin && !moved && distance(tapOrigin, point) < TAP_SLOP;
    reset();
    if (tapped) gestures.tap(point);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = getPoint(event);
    if (!pointers.size) {
      tapOrigin = point;
      gestures.hover(null);
    }
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size > 1) {
      moved = true;
      canvas.classList.add('is-panning');
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    const point = getPoint(event);
    const last = pointers.get(event.pointerId);
    if (!last) {
      if (!pointers.size && event.pointerType !== 'touch') gestures.hover(point);
      return;
    }
    const [a, b] = pointers.values();
    pointers.set(event.pointerId, point);
    if (b) {
      const [nextA, nextB] = pointers.values();
      const zoom = distance(nextA, nextB) / Math.max(1, distance(a, b));
      gestures.transform(midpoint(a, b), midpoint(nextA, nextB), zoom);
    } else if (moved) {
      gestures.transform(last, point, 1);
    } else if (tapOrigin && distance(tapOrigin, point) >= TAP_SLOP) {
      moved = true;
      canvas.classList.add('is-panning');
      gestures.transform(tapOrigin, point, 1);
    }
  });

  canvas.addEventListener('pointerup', (event) => finishPointer(event, true));
  canvas.addEventListener('pointercancel', (event) => finishPointer(event, false));
  canvas.addEventListener('lostpointercapture', (event) => finishPointer(event, false));
  canvas.addEventListener('pointerleave', () => gestures.hover(null));
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const point = getPoint(event);
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    gestures.transform(point, point, Math.exp(-0.0025 * event.deltaY * unit));
    gestures.hover(point);
  }, { passive: false });

  return () => {
    const pointerIds = [...pointers.keys()];
    pointers.clear();
    reset();
    for (const id of pointerIds) {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
  };
}
