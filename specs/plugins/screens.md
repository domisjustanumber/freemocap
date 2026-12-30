# Screens

A plugin describes a screen, and FreeMoCap draws it. A plugin ships no page of its own.

## A screen

`screen.ask` has a `schema`: a flat [JSON Schema](https://json-schema.org/) with `type: object`, `properties`, and optionally
`required`, `title` and `description`. The author normally writes a Pydantic class, and the helper makes the schema.
The title of a screen is the name of the class in words: `ChooseModel` gives "Choose model". The docstring is the text below the title.

| Kind | Python type | In the schema |
|---|---|---|
| folder | `DirectoryPath` | `type: string`, `format: directory-path` |
| file | `FilePath` | `type: string`, `format: file-path` |
| hidden | `SecretStr` | `type: string`, `format: password` |
| pick | `Literal`, `Enum`, or `host.choose` | `enum`, or `oneOf` with a `const` and a `title` for each option |
| tick | `bool` | `type: boolean` |
| whole number | `int` | `type: integer`, with limits |
| number | `float` | `type: number`, with limits |
| text | `str` | `type: string` |
| names | `list[str]` | `type: array` with `items: {type: string}` |

Each field can have a `title`, a `description` and a `default`; a hidden field has no `default`. The limits are `minimum`, `maximum`,
`exclusiveMinimum`, `exclusiveMaximum` and `multipleOf`. A text can have `minLength`, `maxLength` and `pattern`. A list of names can have
`minItems` and `maxItems`. FreeMoCap refuses a screen with another kind or another keyword.

A tree, such as an account with projects with models, is two or three screens in a row.

## The answers

FreeMoCap checks the answers against the schema, except `pattern`. It shows the screen again until they fit, so the plugin gets only answers that fit.

The plugin can still refuse an answer, for example a folder with no project in it. It then sends `screen.ask` again, with the
`values` to show and the `errors`: a sentence for each field name. The helper does this when a Pydantic validator raises.

**Hidden fields.** FreeMoCap sends the answer to the plugin, and never stores, shows or logs it. `values` must not have it.

## Screens and the long work

FreeMoCap shows a launch as a job, with the last `screen.progress` and a cancel button. The user can close the window and go on
working. A screen that comes then waits, and the job shows "needs your answer". So ask everything first, and then do the long work.
