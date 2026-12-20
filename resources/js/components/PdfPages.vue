<script setup>
// Mostra un PDF pagina per pagina dentro l'app (Safari su iPhone non sa incorporarli).
// Ogni pagina viene disegnata solo quando sta per entrare nello schermo.
import { ref, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({ load: { type: Function, required: true } });
const emit = defineEmits(['error']);
const host = ref(null), pageCount = ref(0), opening = ref(true);
let loadingTask, observer, closed = false;

onMounted(async () => {
  try {
    const [pdfjs, worker, bytes] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'), props.load()]);
    if (closed) return;
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false });
    const pdf = await loadingTask.promise;
    if (closed) return;
    pageCount.value = pdf.numPages;
    const width = host.value.clientWidth, density = Math.min(window.devicePixelRatio || 1, 2);
    observer = new IntersectionObserver(entries => entries.filter(entry => entry.isIntersecting).forEach(async ({ target }) => {
      observer.unobserve(target);
      try {
        const page = await pdf.getPage(Number(target.dataset.page));
        await page.render({ canvas: target, canvasContext: target.getContext('2d'), viewport: page.getViewport({ scale: target.width / page.getViewport({ scale: 1 }).width }) }).promise;
        target.dataset.rendered = 'true';
      } catch { if (!closed) emit('error'); }
    }), { root: null, rootMargin: '600px 0px' });
    for (let number = 1; number <= pdf.numPages && !closed; number++) {
      const size = (await pdf.getPage(number)).getViewport({ scale: 1 }), canvas = document.createElement('canvas');
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(width * density * size.height / size.width);
      canvas.dataset.page = number;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Pagina ' + number + ' di ' + pdf.numPages);
      host.value.append(canvas);
      observer.observe(canvas);
    }
  } catch { if (!closed) emit('error'); }
  finally { opening.value = false; }
});
onBeforeUnmount(() => { closed = true; observer?.disconnect(); loadingTask?.destroy(); });
</script>

<template>
  <div class="pdf-pages">
    <p v-if="opening" class="muted">Apertura del PDF…</p>
    <p v-else-if="pageCount > 1" class="pdf-count">{{ pageCount }} pagine</p>
    <div ref="host" class="pdf-canvas-list"></div>
  </div>
</template>
