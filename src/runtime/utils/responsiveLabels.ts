import { onBeforeUnmount, onMounted, ref } from 'vue'

// Toolbar buttons are icon-only on a narrow screen and carry a visible text label from 640 px up, so a newcomer does not
// have to hover to learn what an icon does. `false` until mounted (and without `matchMedia`), so server rendering and a
// test environment without media queries keep the compact form.
export function useButtonLabels(query = '(min-width: 640px)') {
  const visible = ref(false)
  let list: MediaQueryList | undefined
  const update = (event: { matches: boolean }) => {
    visible.value = event.matches
  }
  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    list = window.matchMedia(query)
    visible.value = list.matches
    list.addEventListener?.('change', update)
  })
  onBeforeUnmount(() => list?.removeEventListener?.('change', update))
  return visible
}
