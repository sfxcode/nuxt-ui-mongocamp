import { h } from 'vue'

// The row-actions column of the module's tables: an sr-only header (the column has no visible title, but an empty
// <th> is read as nothing) and, with `actionsColumn`, pinned to the right edge so the actions stay reachable on a narrow
// screen where the table scrolls sideways. `MongocampCollectionData` pins by its own `stickyActions` prop and takes only the header.
export const STICKY_ACTIONS = 'sticky right-0 z-10 bg-default'

export function actionsHeader(label: string) {
  return () => h('span', { class: 'sr-only' }, label)
}

export function actionsColumn(label: string) {
  return {
    id: 'actions' as const,
    header: actionsHeader(label),
    meta: { class: { th: STICKY_ACTIONS, td: STICKY_ACTIONS } },
  }
}
