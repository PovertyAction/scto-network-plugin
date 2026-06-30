---
name: scto-field-plugin
description: Use this skill when building or modifying SurveyCTO field plug-ins in this project. Covers the full plug-in API (fieldProperties, setAnswer, setMetaData, getPluginParameter, launchIntent), Mustache template tags, CSS classes, plug-in-metadata() form expressions, build/validate workflow, and common patterns.
---

# SurveyCTO Field Plug-in Skill

## Plug-in structure

A field plug-in is a `.fieldplugin.zip` containing exactly four required files at the root (no subdirectories):

| File | Purpose |
| --- | --- |
| `manifest.json` | Metadata: name, author, version, supportedFieldTypes |
| `template.html` | Mustache template rendered before `script.js` loads |
| `style.css` | Styles; loaded after any `externalCss` files |
| `script.js` | Logic; loaded after any `externalJs` files |

## manifest.json

```json
{
  "name": "My Plug-in",
  "author": "IPA",
  "version": "1.0.0",
  "supportedFieldTypes": ["text"],
  "hideDefaultRequiredMessage": false,
  "hideDefaultConstraintMessage": false
}
```

- `supportedFieldTypes` — only `"text"`, `"integer"`, `"decimal"`, `"select_one"`, `"select_multiple"` are valid.
- `externalCss` / `externalJs` — optional arrays; avoid for offline safety.
- Bump `version` on every upload — devices cache plug-in assets aggressively.

## template.html — Mustache tags

| Tag | Description |
| --- | --- |
| `{{{LABEL}}}` | Field label — **always triple-brace** (may contain HTML) |
| `{{{HINT}}}` | Field hint — **always triple-brace** |
| `{{CURRENT_ANSWER}}` | Current saved value |
| `{{READONLY}}` | Boolean — true if read-only |
| `{{^READONLY}}…{{/READONLY}}` | Render only when NOT read-only |
| `{{#READONLY}}…{{/READONLY}}` | Render only when read-only |
| `{{FIELDTYPE}}` | e.g. `text`, `integer` |
| `{{APPEARANCE}}` | Contents of the appearance column |
| `{{PLUGINDIR}}` | Path to the plug-in's zip root (for embedded assets) |

For select fields, loop over choices:
```html
{{#CHOICES}}<div>{{CHOICE_LABEL}} — {{CHOICE_VALUE}}</div>{{/CHOICES}}
```

## CSS classes (added to `<html>`)

| Class | When present |
| --- | --- |
| `android-collect` | Running in SurveyCTO Collect on Android |
| `web-collect` | Running in WebCollect (browser) |
| `ios-collect` | Running in iOS Collect |
| `is-read-only` | Field is read-only |
| `language-<name>` | Currently selected language (spaces → hyphens) |

SurveyCTO utility classes for font sizing (use on text elements):
- `default-question-text-size`
- `default-hint-text-size`
- `default-answer-text-size`

## JavaScript API — fieldProperties object

Access in JS as `fieldProperties.KEY` or in HTML as `{{KEY}}`.

| Property | Type | Notes |
| --- | --- | --- |
| `FIELDTYPE` | string | `text`, `integer`, `decimal`, `select_one`, `select_multiple` |
| `LABEL` | string | Current language label |
| `HINT` | string | Current language hint |
| `CURRENT_ANSWER` | string | Saved answer; empty string if none |
| `READONLY` | boolean | Read-only state |
| `METADATA` | string | Saved metadata (see setMetaData below) |
| `PARAMETERS` | array | `[{key, value}, …]` — use `getPluginParameter()` instead |
| `APPEARANCE` | string | Full appearance column value |
| `LANGUAGE` | string | Currently selected language |
| `CHOICES` | array | Select fields only: `[{CHOICE_VALUE, CHOICE_LABEL, CHOICE_SELECTED, CHOICE_INDEX, CHOICE_IMAGE}]` |

## Provided JS functions (host → plug-in)

### `setAnswer(value)` — **required**
Persists the field value. Call whenever the answer should be saved. The last value set persists across navigation, save/resume, and language changes.

```js
setAnswer(JSON.stringify({ speed_mbps: '12.5', ping_ms: 45 }));
```

### `setMetaData(string)`
Stores a string as field metadata — separate from the answer. Accessible to other form fields via `plug-in-metadata(fieldname)`. Metadata persists like the answer (navigation, save/resume).

```js
setMetaData(JSON.stringify({ ping_ms: 45, type: '4G' }));
```

### `getMetaData()`
Returns the current metadata string for this field.

### `getPluginParameter(key)`
Returns the value of a parameter passed in the `appearance` column.

```js
// appearance: custom-my-plugin(timeout_ms='10000')
var timeout = parseInt(getPluginParameter('timeout_ms') || '15000', 10);
```

Parameter values are evaluated by the form before the plug-in loads — `${field}` references and expressions work in parameter values.

### `goToNextField([skipValidation])`
Navigates forward. Pass `true` to skip validation.

### `goToPreviousField([skipValidation])`
Navigates back. Pass `false` to validate before going back.

### `launchIntent(intentName, params, callback)` — Android only
Launches an Android intent.

```js
launchIntent('android.intent.action.MAIN',
  { 'package': 'com.example.app' },
  function(error, result) { /* handle */ });
```

### `showSoftKeyboard()` — Android only

## Called JS functions (plug-in → host)

Implement these in `script.js` so the form can call them.

### `clearAnswer()` — **required**
Called when the enumerator clears the field. Reset all UI state.

```js
function clearAnswer() {
  document.getElementById('my-input').value = '';
  setMetaData('');
}
```

### `setFocus()` — recommended
Called to focus the field. Focus the primary interactive element.

### `handleRequiredMessage(message)`
Called when a required field is skipped. Show `message` to the user.

### `handleConstraintMessage(message)`
Called when a constraint fails. Show `message` to the user.

## plug-in-metadata() in form expressions

Once `setMetaData(jsonString)` is called in the plug-in, other `calculate` fields can read it:

```
plug-in-metadata(cell_data_raw)
```

Extract individual values with `regex()`:
```
if(string-length(plug-in-metadata(cell_data_raw))>2,
   regex(plug-in-metadata(cell_data_raw), '"ping_ms":"([^"]+)"'),
   '')
```

**Best practice**: store metadata as a flat JSON object with all string values so all keys use the same extraction pattern.

## Platform detection

Always branch on CSS class, never on user-agent:

```js
var isAndroid = document.documentElement.classList.contains('android-collect');
```

## Build and validate

```powershell
just build-plugin     # validate source → build zip → validate zip
```

Or manually:
```bash
node test/validate.mjs source/
node test/validate.mjs network-cell-info.fieldplugin.zip
```

Validator checks: 4 required files present, manifest keys, `clearAnswer` defined, `setAnswer` called, required DOM IDs, no external URLs in CSS.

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
})();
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
var controller = new AbortController();
var timer = setTimeout(function() { controller.abort(); }, timeoutMs);
fetch(url, { signal: controller.signal, cache: 'no-store' })
  .then(function(res) { clearTimeout(timer); /* … */ })
  .catch(function(err) {
    clearTimeout(timer);
    var isTimeout = err.name === 'AbortError';
  });
```
