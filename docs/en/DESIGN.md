# Design principle — visual first, text second

Fastighetssystem is designed for human intuition, not for explaining
everything in text.

- **Show rather than explain.** Intuitive symbols and icons over text
  buttons; established symbols, used consistently.
- **Color, form, motion, sound and vibration** for function and
  feedback — status is seen (green/amber/red + icon), not only read.
- **Content at the center.** Avoid unnecessary headings, instructions
  and repetition. Show information when needed, hide it otherwise
  (most important first, more on demand, ? help when wanted).
- **Universal visual language** regardless of mother tongue: the same
  icon means the same in Swedish and English.
- **Accessibility always:** screen-reader support (`aria-label`),
  discreet help text (hover/tooltip), respect for
  `prefers-reduced-motion`.
- **Text only when it adds** understanding, precision or safety
  (e.g. safety rules, costs, dates).

Before adding text, ask: Can a symbol say it? Can motion show it? Can
feedback make it understood? Must it be visible all the time? Can
something be removed without hurting understanding?
