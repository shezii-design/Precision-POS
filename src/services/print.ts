/**
 * Prints a specific DOM element cleanly without printing the underlying SPA layout
 * or triggering 20+ blank pages from fixed/overflow-hidden modal wrappers.
 */
export function printDomElement(element: HTMLElement | null, documentTitle?: string): void {
  if (!element || typeof document === 'undefined' || typeof window === 'undefined') {
    window.print();
    return;
  }

  const existingRoot = document.getElementById('app-print-root');
  if (existingRoot && existingRoot.parentNode) {
    existingRoot.parentNode.removeChild(existingRoot);
  }

  const clone = element.cloneNode(true) as HTMLElement;

  // Strip UI controls and non-printable helper banners inside the printable region
  clone.querySelectorAll('.print\\:hidden, .no-print').forEach(el => el.remove());

  // Strip contentEditable attributes/carets from print output
  clone.querySelectorAll('[contenteditable]').forEach(el => {
    el.removeAttribute('contenteditable');
  });

  // Sync live form control values into the cloned nodes
  const srcInputs = element.querySelectorAll('input, textarea, select');
  const dstInputs = clone.querySelectorAll('input, textarea, select');
  srcInputs.forEach((src, idx) => {
    const dst = dstInputs[idx];
    if (!dst) return;
    if (src instanceof HTMLInputElement && dst instanceof HTMLInputElement) {
      dst.value = src.value;
      if (src.checked) dst.setAttribute('checked', 'checked');
      else dst.removeAttribute('checked');
    } else if (src instanceof HTMLTextAreaElement && dst instanceof HTMLTextAreaElement) {
      dst.textContent = src.value;
    } else if (src instanceof HTMLSelectElement && dst instanceof HTMLSelectElement) {
      dst.value = src.value;
    }
  });

  // Ensure the cloned container lays out naturally across A4 pages without clipping
  clone.style.position = 'static';
  clone.style.maxHeight = 'none';
  clone.style.height = 'auto';
  clone.style.overflow = 'visible';
  clone.style.flex = 'none';
  clone.style.width = '100%';
  clone.style.maxWidth = '100%';
  clone.style.margin = '0';
  clone.style.padding = '0';
  clone.style.boxShadow = 'none';
  clone.style.background = '#ffffff';

  clone
    .querySelectorAll<HTMLElement>('.overflow-hidden, .overflow-x-auto, .overflow-y-auto, [class*="max-h-"]')
    .forEach(el => {
      el.style.overflow = 'visible';
      el.style.maxHeight = 'none';
    });

  const printRoot = document.createElement('div');
  printRoot.id = 'app-print-root';
  printRoot.appendChild(clone);
  document.body.appendChild(printRoot);

  const prevTitle = document.title;
  if (documentTitle) {
    document.title = documentTitle;
  }

  document.documentElement.classList.add('is-printing-document');

  let cleaned = false;
  const mediaQuery = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.documentElement.classList.remove('is-printing-document');
    if (documentTitle) {
      document.title = prevTitle;
    }
    if (printRoot.parentNode) {
      printRoot.parentNode.removeChild(printRoot);
    }
    window.removeEventListener('afterprint', cleanup);
    if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
      mediaQuery.removeEventListener('change', handleMediaChange);
    }
  };

  const handleMediaChange = (e: MediaQueryListEvent) => {
    if (!e.matches) {
      cleanup();
    }
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handleMediaChange);
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window.print();
    });
  });
}
