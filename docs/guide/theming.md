# Theming

The module's components are built from Nuxt UI components and use only Nuxt UI's semantic classes (`text-muted`, `bg-muted`, `border-default`, the seven `color` names). Everything below works from your app — nothing in the module has to change.

## Colours

`app/app.config.ts` decides which palette stands behind each semantic colour. The module's buttons, badges, alerts and charts follow:

```ts
export default defineAppConfig({
  ui: {
    colors: { primary: 'emerald', neutral: 'zinc' },
  },
})
```

Only the seven semantic names render (`primary`, `secondary`, `success`, `info`, `warning`, `error`, `neutral`). A colour of your own is a scale of CSS variables (`--color-lake-50` … `--color-lake-950`) in a stylesheet, then named here — see [Building an admin app](/guide/admin-app#giving-it-your-own-look). No UnoCSS or Tailwind config is needed.

## Design tokens

The components read Nuxt UI's CSS variables, so redefining them in a stylesheet (registered under `css` in `nuxt.config.ts`) restyles them. Define them per theme when light and dark should differ:

```css
:root, .light {
  --ui-radius: 0.375rem;
  --ui-primary: var(--ui-color-primary-600);
  --ui-bg: var(--ui-color-neutral-50);
}
.dark {
  --ui-primary: var(--ui-color-primary-400);
  --ui-bg: var(--ui-color-neutral-950);
}
```

| Token | Used for |
|---|---|
| `--ui-text-muted`, `--ui-text-dimmed` | secondary text, hints, form labels |
| `--ui-bg`, `--ui-bg-muted`, `--ui-bg-elevated` | page, raw JSON views, cards and dialogs |
| `--ui-border` | table and card borders |
| `--ui-radius` | corners of every control |
| `--ui-chart-1` … `--ui-chart-6` | chart series (`1` is the primary colour) |

Dark mode is Nuxt UI's: the components have no colours of their own, so they switch with the `.dark` class.

## Nuxt UI component config

`ui.<component>` in `app.config.ts` restyles Nuxt UI's components everywhere — the module's included:

```ts
export default defineAppConfig({
  ui: {
    table: { slots: { th: 'px-3 py-1.5 text-sm', td: 'px-3 py-2 text-sm' } },
    card: { slots: { root: 'rounded-md shadow-none' } },
  },
})
```

This is app-wide. `ui.button.defaultVariants` also changes every button of your own pages, and it does not reach a button the module gives an explicit `size`, `color` or `variant`.

## Forms

The module's dialogs are FormKit forms. It ships small default styles for FormKit's label, help text, validation message and form spacing, built on the tokens above. They load before your stylesheets, so any rule of yours wins:

```css
.formkit-label { font-weight: 600; color: var(--ui-text); }
```

`nuxtUiMongocamp: { formkitStyles: false }` drops them entirely. A `formkit.config.ts` of your own replaces the module's FormKit config — see [Forms work without setup](/guide/getting-started#forms-work-without-setup).

## Layout

- No component brings outer padding; the page decides the spacing.
- `hideHeading`, `hideRefresh` and the `toolbar` slot let a page with its own header take over the title and buttons — see [Page headers and toolbars](/guide/admin-app).
- A `class` passed to a component lands on its root element:

```vue
<MongocampUsers class="max-w-5xl mx-auto" />
```

## Avoid

`font-variant-numeric: tabular-nums` on whole tables: some typefaces then widen the punctuation next to figures and pull apart e-mail addresses and dates. The module already sets tabular figures on the numbers themselves.
