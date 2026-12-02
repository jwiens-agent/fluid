// Test setup for Vitest + jsdom (vite.config.ts `test.setupFiles`).
// React Flow needs a ResizeObserver and DOMMatrix, which jsdom does not
// implement; T9's canvas tests rely on these mocks.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// `globals: false` means Testing Library cannot auto-register its cleanup,
// so unmount rendered trees between tests explicitly.
afterEach(() => {
  cleanup();
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver =
    ResizeObserverMock as unknown as typeof ResizeObserver;
}

if (typeof globalThis.DOMMatrixReadOnly === 'undefined') {
  class DOMMatrixReadOnlyMock {
    m22 = 1;
    constructor(transform?: string) {
      const scale = transform?.match(/scale\(([0-9.]+)\)/)?.[1];
      if (scale) {
        this.m22 = parseFloat(scale);
      }
    }
  }
  globalThis.DOMMatrixReadOnly =
    DOMMatrixReadOnlyMock as unknown as typeof DOMMatrixReadOnly;
}

// jsdom has no PointerEvent, so Testing Library falls back to a plain Event
// and drops `button`, `clientX`, `ctrlKey` and the other init fields. The
// canvas dispatcher reads them, so tests need a real MouseEvent subclass.
if (typeof globalThis.PointerEvent === 'undefined') {
  class PointerEventMock extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  globalThis.PointerEvent = PointerEventMock as unknown as typeof PointerEvent;
}
