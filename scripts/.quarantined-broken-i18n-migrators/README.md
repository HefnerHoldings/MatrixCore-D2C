# Quarantined: Broken i18n migration scripts

These scripts were used in Task #1732 ("Reduce hardcoded Norwegian text in
admin components to zero") to auto-migrate hardcoded Norwegian strings
to `t("ns:key")` calls. They were regex-based and damaged source code at
the character level, producing things like:

- `"text-stone-700t(\"trackingTab:...\")"` (insertion in the middle of a
  className string)
- `() =>{"void onSave(...)} className=...">Lagre"}` (insertion in the
  middle of an arrow function / JSX expression)
- `data-testid={ t("namespace:btnAvbryt", { i: i })}` (a stable
  test-id was wrapped in a translation call)

The 27 affected files were restored from the commit before Task #1732 in
Task #1749, but these migration scripts must NOT be run again.

If a future task wants to automate i18n migration, write a new tool that
operates on the AST (TypeScript compiler API or jscodeshift) and only
replaces whole JSX text nodes / whole string-attribute values. Do not
use regex on raw source.
