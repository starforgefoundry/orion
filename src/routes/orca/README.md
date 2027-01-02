# Pages in OrcaSlicer

The Orion plugin of OrcaSlicer opens these pages in its windows. The pages are public and have no data.

| Page            | Window                |
| --------------- | --------------------- |
| `/orca/send`    | Send of one print job |
| `/orca/account` | Sign-in and presets   |

- [`bridge.ts`](bridge.ts) has the calls and the events of the plugin. The plugin has them in `flow.py`, `send_flow.py` and `account_flow.py`.
- The page calls `/api/farm/v1` itself, with the token of `session`. Only a file from the computer goes through the plugin.

## Messages

| Direction      | Message                                                           |
| -------------- | ----------------------------------------------------------------- |
| Page to plugin | `{ id, key, call, args }`                                         |
| Reply          | `{ type: 'reply', id, result }` or `{ type: 'reply', id, error }` |
| Event          | `{ type: 'sign-in-code', … }` or `{ type: 'upload-progress', … }` |

- `error` has the form of `Error` in `contracts/plugin-api.yaml`. The plugin adds the types `unavailable`, `blocked`, `canceled` and `failed`.
- `key` is random for each window. The plugin puts it in the fragment of the address and ignores a call without it.

## Version

Staff update the plugin later than Orion, so an Orion release must operate with the installed plugins.

- Do not change or remove a call of `bridge.ts` while installed plugins use it.
- For a new call, increase the version in the plugin. Increase `BRIDGE_VERSION` only when a page cannot operate without the call. Then an older plugin shows "Update the plugin".

## Security

- Never link to a different site. OrcaSlicer gives `window.orca` to each page in the window, and the plugin sends its replies to the page that is open. Use `openBrowser`.
- `svelte.config.js` has the Content-Security-Policy.
