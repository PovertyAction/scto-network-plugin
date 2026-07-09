---
name: scto-field-plugin
description: Use this skill when building or modifying SurveyCTO field plug-ins in this project. Covers the full plug-in API (fieldProperties, setAnswer, setMetaData, getPluginParameter, launchIntent), Mustache template tags, CSS classes, plug-in-metadata() form expressions, build/validate workflow, packaging rules, testing workflow, and common pitfalls. Sourced from the official surveycto/surveycto-agent-skill repo (v1.0.0-beta.7).
---

# SurveyCTO Field Plug-in Reference

Field plug-ins are HTML/CSS/JS bundles that **take over the rendering of a single form field** in SurveyCTO Collect (Android), SurveyCTO Collect for iOS, and web forms. A plug-in renders inside a WebView/iframe and communicates with the form host through a JavaScript bridge.

Authoritative upstream sources:
- [Developer docs home](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/developer-docs-home.md)
- [Plug-in definition](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/plug-in-definition.md)
- [API reference](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/api-reference.md)

## Supported field types

Plug-ins only work on: `text`, `integer`, `decimal`, `select_one`, `select_multiple`.

They **cannot** be attached to `date`, `time`, `geopoint`, `image`, `audio`, `video`, `calculate`, `note`, `begin group`, `begin repeat`, or any other type.

## Anatomy and packaging

### Required files (case-sensitive, all at zip root — no subdirectories)

| File | Purpose |
| --- | --- |
| `manifest.json` | Metadata and capabilities |
| `template.html` | Mustache-templated HTML rendered into the field |
| `style.css` | Stylesheet (loaded after any `externalCss`) |
| `script.js` | Plug-in logic (loaded after any `externalJs`) |

### Packaging rules

- Final artifact: `<filenamestem>.fieldplugin.zip`. The `<filenamestem>` is what form designers reference as `custom-<filenamestem>` in `appearance`. It is **independent of `manifest.name`**.
- **Subdirectories inside the zip are flattened on upload.** Keep every file at root; avoid duplicate basenames.
- **Zip filename rules**: only letters, numbers, `.`, `-`, `_`; must start with a letter; ≤ 100 characters total.
- **Always bump `manifest.version` on every re-upload.** Devices cache plug-in assets aggressively.

### Loading order at runtime

1. Files listed in `externalCss`, in order
2. `style.css`
3. Rendered `template.html`
4. Files listed in `externalJs`, in order
5. `script.js`

## `manifest.json`

```json
{
  "name": "My Plug-in",
  "author": "Innovations for Poverty Action",
  "version": "1.0.0",
  "supportedFieldTypes": ["text"],
  "externalCss": [],
  "externalJs": [],
  "hideDefaultRequiredMessage": false,
  "hideDefaultConstraintMessage": false
}
```

| Key | Required | Notes |
| --- | --- | --- |
| `name` | yes | Human-readable display name. Does **not** drive `custom-<name>` — that comes from the zip filename stem. |
| `author` | yes | Author name or organization. |
| `version` | yes | Semver string. Bump on every re-upload. |
| `supportedFieldTypes` | yes | Non-empty subset of `text`, `integer`, `decimal`, `select_one`, `select_multiple`. |
| `externalCss` / `externalJs` | no | Bundled asset filenames, loaded before the core files. Avoid for offline safety. |
| `hideDefaultRequiredMessage` | no | If `true`, suppress host required-field UI; handle it yourself via `handleRequiredMessage`. |
| `hideDefaultConstraintMessage` | no | Same for constraint errors and `handleConstraintMessage`. |

## `template.html` — Mustache tags

**Always use triple-brace tags for `LABEL` and `HINT`** — they may contain HTML from the form designer.

| Tag | Description |
| --- | --- |
| `{{{LABEL}}}` | Field label — **always triple-brace** |
| `{{{HINT}}}` | Field hint — **always triple-brace** |
| `{{CURRENT_ANSWER}}` | Current saved value |
| `{{READONLY}}` | Boolean — true if read-only |
| `{{^READONLY}}…{{/READONLY}}` | Render only when NOT read-only |
| `{{#READONLY}}…{{/READONLY}}` | Render only when read-only |
| `{{FIELDTYPE}}` | e.g. `text`, `integer` |
| `{{APPEARANCE}}` | Full appearance column value |
| `{{PLUGINDIR}}` | Runtime path to the unpacked zip root — use for bundled assets |

`{{PLUGINDIR}}` works as a plain search-and-replace in all three core files:

```html
<img src="{{PLUGINDIR}}/icon.png" alt="">
```
```css
.bg { background-image: url("{{PLUGINDIR}}/bg.png"); }
```
```js
img.src = "{{PLUGINDIR}}/icon.png";
```

For `select_one` / `select_multiple`, loop over choices:

```html
{{#CHOICES}}
  <div data-value="{{CHOICE_VALUE}}">
    {{{CHOICE_LABEL}}}
  </div>
{{/CHOICES}}
```

## CSS classes (added to `<html>` by the host)

| Class | When present |
| --- | --- |
| `android-collect` | Running in SurveyCTO Collect on Android |
| `ios-collect` | Running in SurveyCTO Collect for iOS |
| `web-collect` | Running in a SurveyCTO web form |
| `is-read-only` | Field is read-only (mirrors `fieldProperties.READONLY`) |
| `language-<name>` | Active language — lowercased, spaces/special chars → hyphens; single-language forms get `language-default` |

Always branch on these classes, **never on user-agent**.

Utility font-size classes (use to honor the user's font-size settings):

| Class | Apply to |
| --- | --- |
| `default-question-text-size` | Element rendering `LABEL` |
| `default-answer-text-size` | Element(s) rendering or capturing the answer |
| `default-hint-text-size` | Element rendering `HINT` |

## `fieldProperties` object

Available as Mustache tags in `template.html` and as `fieldProperties.KEY` in `script.js`.

### All field types

| Property | Description |
| --- | --- |
| `FIELDTYPE` | `text`, `integer`, `decimal`, `select_one`, or `select_multiple` |
| `LANGUAGE` | Active form language code |
| `LABEL` | Field label, possibly containing HTML — use triple braces |
| `HINT` | Field hint, possibly containing HTML — use triple braces |
| `APPEARANCE` | Full `appearance` column value including `custom-<name>(params)` |
| `CONSTRAINTMESSAGE` | The form's constraint-violation message for this field |
| `REQUIREDMESSAGE` | The form's required-field message |
| `QUESTION_PLACEHOLDER_LABEL` | Placeholder text when the field has no label |
| `READONLY` | `true` if the field is read-only |
| `MEDIAIMAGE` | Path to the field's `media::image` attachment, if any |
| `MEDIAAUDIO` | Path to the field's `media::audio` attachment, if any |
| `MEDIAVIDEO` | Path to the field's `media::video` attachment, if any |
| `METADATA` | Plug-in metadata previously persisted via `setMetaData` (string, may be empty) |
| `PARAMETERS` | Array of `{ key, value }` pairs — **use `getPluginParameter(key)` instead** |
| `PRECONFIGURED_INTENT` | `true` when the field uses the `ex:` appearance prefix for an external app (Android only; always `false` on web and iOS) |
| `CURRENT_ANSWER` | The current saved answer. For `select_multiple`, a space-separated list of selected values. |

### `select_one` / `select_multiple` — `CHOICES` array

| Choice property | Description |
| --- | --- |
| `CHOICE_VALUE` | The choice's stored value |
| `CHOICE_INDEX` | 0-based position in the (filtered) list |
| `CHOICE_LABEL` | The choice's label, possibly containing HTML — use triple braces |
| `CHOICE_SELECTED` | `true` if currently selected |
| `CHOICE_IMAGE` | Path to the choice's `image` attachment, if any |

## Provided JS functions (host → plug-in)

### Answer

| Function | Notes |
| --- | --- |
| `setAnswer(value)` | Persists the field answer. Call on every user change. Value type must match field type — see [Answer formats](#answer-formats). |

### Metadata

| Function | Notes |
| --- | --- |
| `setMetaData(string)` | Persists a plug-in-level metadata string with the form data. Survives save/resume/crash. |
| `getMetaData()` | Returns the most recently saved metadata string for this field. |

**Security note**: metadata is encrypted only when both the form and the field are encrypted. It is **not** encrypted when the field is publishable, and it is visible in the raw submitted XML. Do not put secrets or PII you wouldn't put in a response field into metadata.

### Parameters

| Function | Notes |
| --- | --- |
| `getPluginParameter(key)` | Returns the resolved value of a parameter from `custom-<name>(key=value, …)`. Prefer over `fieldProperties.PARAMETERS[i]` — the array is order-sensitive. |

### Navigation

| Function | Notes |
| --- | --- |
| `goToNextField([skipValidation])` | Advance. Default `skipValidation` is **`false`** — validates before advancing. |
| `goToPreviousField([skipValidation])` | Go back. Default `skipValidation` is **`true`** — always allows going back. |

### Soft keyboard (Android only)

| Function | Notes |
| --- | --- |
| `showSoftKeyboard()` | Shows the on-screen keyboard. No-op on iOS and web. |

### Intents (Android only)

| Function | Notes |
| --- | --- |
| `launchPreconfiguredIntent(callback(error, result))` | Launch the external app configured via the `ex:` appearance prefix (when `PRECONFIGURED_INTENT` is `true`). |
| `launchIntent(intentName, params, callback(error, result))` | Launch an arbitrary Android intent. `params.uri_data` maps to intent `data`; all other keys become intent extras. |

In all callbacks exactly one of `error` and `result` is populated. These functions do not exist on iOS or web — branch on `android-collect` and degrade gracefully.

### Phone calls (Android only)

| Function | Notes |
| --- | --- |
| `makePhoneCall(phoneNumber, phoneNumberLabel?, hidePhoneNumber?, callback)` | Place a call. Set `hidePhoneNumber=1` to keep the number out of Collect's UI. |
| `getPhoneCallStatus(callback(error, result))` | `result` is `-1` when no active call; otherwise Android `Call.getState()` integer. |

## Called JS functions (plug-in → host)

Define these as globals in `script.js`.

### Required

| Function | When called |
| --- | --- |
| `clearAnswer()` | Host wants the plug-in to reset UI and clear any internal answer. **Must always be defined.** |

### Optional

| Function | When called |
| --- | --- |
| `setFocus()` | Host wants the plug-in to take input focus |
| `handleRequiredMessage(message)` | Required-field error — implement when `hideDefaultRequiredMessage: true` in manifest |
| `handleConstraintMessage(message)` | Constraint error — implement when `hideDefaultConstraintMessage: true` in manifest |

**Note:** `setAnswer` is NOT defined by the plug-in — it is provided by the host. The host does not call into the plug-in to "set" an answer; instead it injects the saved value into `fieldProperties.CURRENT_ANSWER` on every render, which `script.js` reads to restore UI state on load.

## Answer formats

| Field type | Value passed to `setAnswer()` |
| --- | --- |
| `text` | String |
| `integer` | Integer or numeric string |
| `decimal` | Number or numeric string |
| `select_one` | A single choice `value` |
| `select_multiple` | **Space-separated** list of choice values — e.g. `"red green"`. Never comma-separated. |

## Parameters from the form

```text
custom-myplugin(timeout_ms='15000', speed_test='true', target=${other_field})
```

- Values are evaluated by the form before the plug-in loads — `${field}` references and full SurveyCTO expressions work.
- Read with `getPluginParameter('timeout_ms')` — never via `fieldProperties.PARAMETERS` index.
- All values arrive as strings; parse/validate in `script.js`.

## `plug-in-metadata()` in form expressions

After `setMetaData(jsonString)` is called, other `calculate` fields can read it:

```text
plug-in-metadata(cell_data_raw)
```

Extract individual values with `regex()`:

```text
if(string-length(plug-in-metadata(cell_data_raw))>2,
   regex(plug-in-metadata(cell_data_raw), '"ping_ms":"([^"]+)"'),
   '')
```

**Best practice**: store metadata as a flat JSON object with all string values so every key uses the same extraction pattern.

## Build and validate (this project)

```powershell
just build-plugin     # validate source → build zip → validate zip
```

Or manually:

```bash
node test/validate.mjs source/
node test/validate.mjs network-cell-info.fieldplugin.zip
```

The validator checks: 4 required files present, manifest keys, `clearAnswer` defined, `setAnswer` referenced, required DOM IDs (`btn-capture`, `status-msg`, `results-card`), no external URLs in CSS.

When bumping the version, update **both** `source/manifest.json` and the `PLUGIN_VERSION` constant at the top of `source/script.js`.

## Testing workflow

### 1. Local preview harness

Open `test/preview.html` in a browser (serve from project root, e.g. `npx serve .` then navigate to `/test/preview.html`). It:

- Renders the four source files against editable fixtures
- Stubs the host JS bridge (`setAnswer`, `setMetaData`, `getMetaData`, `launchIntent`, `getPluginParameter`, `fieldProperties`)
- Lets you toggle `web-collect` / `android-collect` document classes
- Shows the saved answer and metadata in real time

Re-render after every code change.

### 2. SurveyCTO field plug-in console (required before deploy)

In the SurveyCTO form designer:

1. Click **Test** (top-right toggle) to enter test view.
2. Navigate to the field using the plug-in — a console icon appears on the left edge; click it.
3. The console shows plug-in details, live parameter/metadata values, and editable HTML/CSS/JS boxes with a *Reload* button.

Console edits are session-scoped and **not** saved to the zip — copy fixes back to source files and re-upload with a bumped version.

### 3. Real devices (required)

Before deploying widely, test on:
- SurveyCTO Collect on a representative Android device
- SurveyCTO Collect for iOS
- At least one desktop browser for web forms

## Common patterns

### Read-only guard (CSS)

```css
.is-read-only #btn-capture { display: none; }
```

### Resume state on load

```js
(function restoreOnLoad() {
  var saved = (typeof fieldProperties !== 'undefined') ? fieldProperties.CURRENT_ANSWER : '';
  if (saved && saved.length > 2) {
    try { populateUI(JSON.parse(saved)); } catch (e) {}
  }
}());
```

### Safe parameter read

```js
function param(key, fallback) {
  try {
    var v = (typeof getPluginParameter === 'function') ? getPluginParameter(key) : null;
    return (v != null && v !== '') ? v : fallback;
  } catch (e) { return fallback; }
}
```

### AbortController timeout pattern

```js
var ctrl  = new AbortController();
var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
fetch(url, { signal: ctrl.signal, cache: 'no-store' })
  .then(function (r) { clearTimeout(timer); /* … */ })
  .catch(function (err) {
    clearTimeout(timer);
    var timedOut = err.name === 'AbortError';
  });
```

### Platform detection

```js
var isAndroid = document.documentElement.classList.contains('android-collect');
var isIOS     = document.documentElement.classList.contains('ios-collect');
```

## Common pitfalls

| Pitfall | Symptom | Fix |
| --- | --- | --- |
| Files in subdirectories of the zip | Files 404 at runtime | Flatten — every file at zip root, no duplicate basenames |
| Double-brace `{{LABEL}}`/`{{HINT}}` | Label HTML renders as escaped text | Use triple braces: `{{{LABEL}}}`, `{{{HINT}}}` |
| `setAnswer` for `select_multiple` with comma-separated value | Only first choice selected, or none | Use **space**-separated: `setAnswer('red green')` |
| Reading parameters via `fieldProperties.PARAMETERS[i]` | Breaks when designer reorders parameters | Use `getPluginParameter('key')` |
| `custom-<name>` token based on `manifest.name` | Field renders with default UI despite zip attached | Token must match the **zip filename stem**, not `manifest.name` |
| Re-uploading without bumping `manifest.version` | Devices serve old cached build | Bump version on every re-upload |
| Forgetting to define `clearAnswer()` | Host can't reset field | Always define `clearAnswer()` as a global |
| Not reading `CURRENT_ANSWER` on load | Field blank after save/resume | Restore UI from `fieldProperties.CURRENT_ANSWER` in an IIFE on load |
| Calling Android intent/phone APIs without platform guard | Works in Collect, crashes on web/iOS | Branch on `android-collect` class; degrade gracefully |
| `goToNextField()` without considering validation | User skips required validation | Default is `false` (validates); pass `true` explicitly when you intend to skip |
| Secrets/API keys in plug-in code | Secrets ship to every device | Route through a backend or accept as a parameter scoped per server |
| Metadata holding PII when field is publishable | PII visible in raw submitted XML | Metadata is not encrypted for publishable fields — treat like response data |

## Quick-reference links

- [Developer docs home](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/developer-docs-home.md)
- [Plug-in definition](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/plug-in-definition.md)
- [API reference](https://github.com/surveycto/field-plug-in-resources/blob/master/docs/api-reference.md)
- [Using field plug-ins (product docs)](https://docs.surveycto.com/02-designing-forms/03-advanced-topics/06.using-field-plug-ins.html)
- [Testing field plug-ins (product docs)](https://docs.surveycto.com/02-designing-forms/03-advanced-topics/07.testing-field-plug-ins.html)
- [Field plug-in catalog](https://support.surveycto.com/hc/en-us/articles/360045235134-Field-plug-in-catalog)
- [SurveyCTO Agent Skill repo](https://github.com/surveycto/surveycto-agent-skill) (skill version: 1.0.0-beta.7)
