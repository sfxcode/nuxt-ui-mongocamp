import type { AlertProps, BadgeProps, ButtonProps } from '@nuxt/ui'

/**
 * The module's own look, set by an app in `app.config.ts` (key `ui` under `nuxtUiMongocamp`) and read through
 * `useMongocampUi()`. Roles, not components: one entry styles every button/alert/badge of that kind in
 * every Mongocamp component. Colours that carry a meaning (`error`, `warning`, `success`, `info` on a
 * delete button, an error alert, a status badge) are not themeable — only the variant and size around them.
 */

export type ControlSize = NonNullable<ButtonProps['size']>

export interface ButtonStyle {
  color?: ButtonProps['color']
  variant?: ButtonProps['variant']
  size?: ButtonProps['size']
}

export interface MongocampUiTheme {
  /** Inputs, selects and field groups inside the components' toolbars and editors. */
  controlSize: ControlSize
  /** Reload and other buttons in a component's own toolbar. */
  toolbarButton: ButtonStyle
  /** Small icon buttons: table row actions (a delete keeps its `error` colour) and toolbar icons. */
  iconButton: ButtonStyle
  /** The sortable column headers of tables. */
  sortHeader: ButtonStyle
  /** Cancel, close and back in dialog footers. */
  dialogCancel: ButtonStyle
  /** The confirming button of an irreversible action (delete, regenerate). */
  dangerAction: ButtonStyle
  /** Secondary actions beside content: copy, download, stop. */
  secondaryAction: ButtonStyle
  /** Small buttons inside dense editors (document tree, aggregation stages, chips). */
  compactButton: ButtonStyle
  /** Every alert; its colour stays the one that fits the message. */
  alert: { variant?: AlertProps['variant'] }
  /** A button inside an alert (retry, log in again); its colour follows the alert. */
  alertAction: { variant?: ButtonProps['variant'], size?: ButtonProps['size'] }
  /** Every badge; its colour stays the one that fits the value. */
  badge: { variant?: BadgeProps['variant'] }
  /** Widths of dialogs and drawers (`content` classes) and the footer layout. */
  modal: { md: string, lg: string, xl: string, footer: string }
  /** Space between the sections of a page-sized component (`MongocampDashboard`'s cards, slot and links). */
  layout: { sectionGap: string }
}

export type MongocampUiThemeInput = {
  [K in keyof MongocampUiTheme]?: MongocampUiTheme[K] extends string ? MongocampUiTheme[K] : Partial<MongocampUiTheme[K]>
}

/** Today's look. Changing a value here changes every consumer app that has not set it. */
export const DEFAULT_UI: MongocampUiTheme = {
  controlSize: 'sm',
  toolbarButton: { color: 'neutral', variant: 'ghost' },
  iconButton: { color: 'neutral', variant: 'ghost', size: 'sm' },
  sortHeader: { color: 'neutral', variant: 'ghost' },
  dialogCancel: { color: 'neutral', variant: 'ghost' },
  dangerAction: { color: 'error' },
  secondaryAction: { color: 'neutral', variant: 'subtle' },
  compactButton: { color: 'neutral', variant: 'ghost', size: 'xs' },
  alert: { variant: 'subtle' },
  alertAction: { variant: 'subtle' },
  badge: { variant: 'subtle' },
  modal: { md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl', footer: 'justify-end' },
  layout: { sectionGap: 'gap-8' },
}

/**
 * The CSS classes the theme roles hold (the dialog widths and footer, the layout gap). UnoCSS scans `.vue` files and `app.config.ts`, never
 * this file, so the module puts the defaults on its safelist — without that, `sm:max-w-xl` was never generated and every
 * drawer covered the whole window.
 */
export function uiClassNames(theme: MongocampUiTheme): string[] {
  return [...new Set([...Object.values(theme.modal), ...Object.values(theme.layout)].flatMap(value => value.split(/\s+/)).filter(Boolean))]
}

/** Values of `data-mongocamp-part`. Public API: a stylesheet can target them. */
export const MONGOCAMP_PARTS = ['heading', 'toolbar', 'table', 'row-actions', 'empty', 'error'] as const
export type MongocampPart = typeof MONGOCAMP_PARTS[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Merges an app's (partial, unchecked) theme over the defaults. Unknown keys are ignored, a value that is
 * not a non-empty string falls back to the default, a role's field the default leaves open (`size` of
 * `toolbarButton`) can be set. Always returns fresh objects.
 */
export function resolveUi(input: unknown): MongocampUiTheme {
  const source = isRecord(input) ? input : {}
  const result: Record<string, unknown> = {}
  for (const [key, fallback] of Object.entries(DEFAULT_UI) as [keyof MongocampUiTheme, unknown][]) {
    const given = source[key]
    if (typeof fallback === 'string') {
      result[key] = isText(given) ? given.trim() : fallback
      continue
    }
    const base = fallback as Record<string, string | undefined>
    const fields = key === 'modal' || key === 'layout' ? Object.keys(base) : roleFields(key)
    const merged: Record<string, string> = {}
    for (const field of fields) {
      const value = isRecord(given) ? given[field] : undefined
      if (isText(value)) merged[field] = value.trim()
      else if (base[field] !== undefined) merged[field] = base[field]
    }
    result[key] = merged
  }
  return result as unknown as MongocampUiTheme
}

function roleFields(key: keyof MongocampUiTheme): string[] {
  if (key === 'alert' || key === 'badge') return ['variant']
  if (key === 'alertAction') return ['variant', 'size']
  return ['color', 'variant', 'size']
}
