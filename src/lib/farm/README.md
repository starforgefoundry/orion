# OrionFarm in Orion

This file is for the author of the pages. All types are in [`print-farm.dto.ts`](../remotes/dtos/print-farm.dto.ts). The enums and `filamentCents` are in [`print-farm.ts`](../utils/print-farm.ts).

Rules for all functions:

- All functions are for staff only. The server gets the staff member from the session.
- Amounts are cents. Weights are milligrams. Dates are luxon `DateTime` objects.
- A command that the server refuses throws an error with a status and a text for the user:
  - `404`: the item does not exist any more.
  - `409`: the state changed, for example "This plate already started". Load the list again.
  - `503`: the farm is offline.
- `null` means "no value". No field is `undefined`.
- Live data has no push. Call `getFarm().refresh()` and `getPlateQueue().refresh()` each 3 s while the page is visible.
- A command waits for the printer, 15 s at most. Keep its button off until the reply arrives.

## Farm: `farm.remote.ts`

| Function                     | Input                                                                 | Output           |
| ---------------------------- | --------------------------------------------------------------------- | ---------------- |
| `getFarm` query              | —                                                                     | `FarmView`       |
| `sendPrinterCommand`         | `{ printerId, type: 'pause' \| 'resume' \| 'refresh', printId? }`     | `CommandResult`  |
| `stopPrint`                  | `{ printerId, printId }`                                              | `CommandResult`  |
| `sendErrorAction`            | `{ printerId, errorId, action, printId? }`                            | `CommandResult`  |
| `clearBed`, `cancelClearBed` | `{ printerId, rev }`                                                  | `CommandResult`  |
| `answerPrinterCheck`         | `{ printerId, check, answer, use?: { filamentIndex, milligrams }[] }` | `CommandResult`  |
| `setMaintenance`             | `{ printerId, on, note? }`                                            | —                |
| `setAutomaticStarts`         | `boolean`                                                             | —                |
| `assignSlot`                 | `{ printerId, slot, materialId }`                                     | —                |
| `createCameraTicket`         | `printerId`                                                           | `CameraTicket`   |
| `getFailedResults` query     | —                                                                     | `FailedResult[]` |
| `applyResultAgain`           | `outboxId`                                                            | —                |

- `FarmView.enabled = false`: the farm is off, and the Bambuddy flow of today applies. Do not show the farm pages.
- `FarmView.online = false`: show "farm offline". `printers` is empty then.
- `PrinterView.status` is the status word of 4.1. The server calculates it.
- `pause` and `resume` need `printId` = `PrinterView.print.id`.
- `rev` is `PrinterView.bed.rev`. An old number gives `409`.
- `checks[].answers` has the answers that are possible now. Show the other answers as off.
- `checks[].use` has the printed grams for `print_unknown`. Send `use` only for lines that staff changed.
- `errors[].actions`: send `id` as `action`. With no action, show the code, the text and "Stop".
- `stopPrint` is for a print with `print.job = null`, and for a print whose `print.job.status` is `canceled`. For each other plate, use `stopJob`.
- `CommandResult.result`: `acknowledged`, `failed` (with `detail`), or `expired` (the printer did not reply).
- A camera ticket is valid for 60 s. Ask for a new one each time that the camera opens. `mjpeg` is for an `<img>`, and `ws` is for MSE on a WebSocket.

## Plates: `print-queue.remote.ts`

| Function                                                       | Input                                                     | Output                                                                        |
| -------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `getPlateQueue` query                                          | —                                                         | `PlateQueue` = `{ active, queued, held }`, each `FarmJobView[]`               |
| `getPrintHistory` query                                        | `{ before?: DateTime, printerId? }`                       | `PrintHistory` = `{ rows, hasMore }`                                          |
| `getRequestPlates` query                                       | `requestId`                                               | `PrintRequestPlates`                                                          |
| `getRequestPlateSummaries` query                               | `requestId[]`                                             | `Record<requestId, RequestPlateSummary>`. A request with no plates is absent. |
| `moveJob`                                                      | `{ jobId, afterJobId: string \| null }`                   | —                                                                             |
| `setJobTarget`                                                 | `{ jobId, printerId: string \| null }`                    | —                                                                             |
| `holdJob`, `releaseJob`, `cancelJob`, `retryJob`, `reprintJob` | `jobId`                                                   | —                                                                             |
| `cancelPlate`                                                  | `plateId`                                                 | —                                                                             |
| `stopJob`                                                      | `{ jobId, choice: 'again' \| 'hold' \| 'cancel' }`        | `CommandResult`                                                               |
| `markJobFailed`                                                | `jobId`                                                   | `CommandResult` for a print that runs, or `null`                              |
| `chooseAfterStop`                                              | `{ jobId, choice }`                                       | —                                                                             |
| `correctJobGrams`                                              | `{ jobId, use: { filamentIndex, milligrams }[], reason }` | —                                                                             |
| `setPrintGrams`                                                | `{ printId, materialId, milligrams }`                     | —                                                                             |
| `adjustMaterial`                                               | `{ materialId, milligrams, reason }`                      | —                                                                             |

- One `FarmJobView` is one copy of one plate, thus one row in the queue. `plateId` is equal for all copies.
- `FarmJobView.actions` has the actions that the job permits now. Show only these.
- The plate commands refresh `getPlateQueue`. Refresh `getFarm`, `getRequestPlates` or `getPrintHistory` in the page, if it shows them.
- `moveJob` puts the job after `afterJobId`. `null` puts it at the front. A held job in the queue can also be `afterJobId`.
- `active` also has the plates that failed or stopped and wait for a choice (`actions` has `choose`).
- History pages: send the `endedDate` of the last row as `before`.
- A history row is `{ kind: 'job', job }` or `{ kind: 'print', print }`. The second is a print from the printer screen. An empty `print.used` means that staff did not type the grams.
- `reprint` is absent from `actions` when `fileDeleted` is `true`. Show the text "File deleted".

### Project files

`PrintRequestPlates.projectFiles` is `ProjectFileView[]`, the newest first:

| Field             | Meaning                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `id`              |                                                                                                  |
| `printerModel`    | `P1S` or `H2S`. The versions count for each model.                                               |
| `name`, `version` |                                                                                                  |
| `uploadedBy`      | `StaffMember`, or `null` for a file that no staff member uploaded                                |
| `uploadedDate`    |                                                                                                  |
| `url`             | A signed path that works with no sign-in for 11 hours or more. `null` after the file is deleted. |

Make `url` absolute for OrcaSlicer, as `request-detail.svelte.ts` does:

```ts
const href = new URL(file.url, window.location.origin).href;
const slicerUrl = `orcaslicer://open?file=${encodeURIComponent(href)}`;
```

The first file of each `printerModel` is the newest version. The download has the name `<name> v<version>.3mf`.

## Price: `print-payment.remote.ts`

| Function            | Input                  | Output |
| ------------------- | ---------------------- | ------ |
| `sendPrintBill`     | `requestId`            | —      |
| `setAdditionalFee`  | `{ requestId, cents }` | —      |
| `setHoldForPayment` | `{ requestId, on }`    | —      |

- For a request with plates, staff cannot type a price. `PrintRequestPlates.bill` has the calculated price. `null` means that the request has no plates: the form of today applies.
- `sendPrintBill` makes the quote or the bill of the plates and sends the email. With a bill, it sends the email again.
- `billSent = false`: no quote or bill exists, and the customer sees no price.
- After a send, a change of the plates, the fee or the payer calculates the price again with the present settings, and increases `quoteVersion`. No email goes out.
- A change of a setting, a membership or a name does not change a sent quote.
- With no plate left, the bill is $0 and `paid`. The next plate gives it a price again.
- `feeEditable = false` after a payment.
- `filamentCost` is for staff only. Never send it to a customer page.
- `updatePrintRequestStatus` refuses `done` with `409` while a plate is not done. Ask the staff member, then send `confirmUnfinished: true`.

## Materials and prices: `print-products.remote.ts`

| Function                    | Input                                                                    | Output          |
| --------------------------- | ------------------------------------------------------------------------ | --------------- |
| `getFilamentProducts` query | —                                                                        | `ProductView[]` |
| `createFilamentProduct`     | `{ vendor, materialType, baseType, saleCentsPerKg, purchaseCentsPerKg }` | —               |
| `archiveFilamentProduct`    | `{ productId, archived }`                                                | —               |
| `setFilamentPrice`          | `{ productId, kind: 'sale' \| 'purchase', centsPerKg }`                  | —               |

- A material has `productId`. All colors of a product have the same prices.
- `baseType` is the filament type of the slicer, for example `PLA`.
- With the farm on, `createPrintMaterial` and `updatePrintMaterial` need `filament.colorHex` (`#RRGGBB`), and `getFilamentCatalog` gives the products of Orion.

## Budgets: `print-budget.remote.ts`

| Function                | Input                                               | Output                                    |
| ----------------------- | --------------------------------------------------- | ----------------------------------------- |
| `getPrintBudgets` query | —                                                   | `BudgetView[]`, one for each staff member |
| `setPrintBudgetLimit`   | `{ staffEmail, limitCents: number \| null, note? }` | —                                         |
| `resetPrintBudget`      | `{ staffEmail, note? }`                             | —                                         |

- `limitCents = null`: no limit. `remainderCents` is `null` then.
- `prints[].failedBy` is the person who marked the print failed. The space pays for it.

## Settings: `farm-settings.remote.ts`

| Function                                   | Input                                     | Output            |
| ------------------------------------------ | ----------------------------------------- | ----------------- |
| `getFarmSettings` query, `setFarmSettings` | `{ enabled }`                             | `{ enabled }`, —  |
| `getPrintProfiles` query                   | —                                         | `ProfileView[]`   |
| `getFarmButtons` query                     | —                                         | `FarmButton[]`    |
| `addFarmButton`                            | —                                         | `FarmButtonToken` |
| `renewFarmButtonToken`                     | `buttonId`                                | `FarmButtonToken` |
| `bindFarmButton`                           | `{ buttonId, printerId: string \| null }` | —                 |
| `removeFarmButton`, `identifyFarmButton`   | `buttonId`                                | —                 |
| `getPluginTokens` query                    | —                                         | `PluginToken[]`   |
| `revokePluginToken`                        | `tokenId`                                 | —                 |
| `findDeviceSignIn`                         | `{ code }`                                | `DeviceRequest`   |
| `answerDeviceSignIn`                       | `{ code, approve }`                       | —                 |

- A button token is shown one time. Orion does not store it.
- The page `/staff/device` is necessary: the plugin opens it. The staff member types the code there. Show the device name of `findDeviceSignIn`, then "Approve" and "Deny". Do not take the code from the URL.
- Five wrong codes give `429` for 10 minutes.
- The plugin opens `/staff/print_requests/queue` after a send.

## Development

```sh
pnpm db:migrate && pnpm db:seed && pnpm dev
```

- The seed makes invented requests, plates, prices, budgets and profiles. On a local database it also makes the schema `farm` from `contracts/`, with the job rows.
- A local OrionFarm can use the same database. The role `orionfarm` owns the tables of the schema `farm`, and OrionFarm accepts them at its first start.
- Stop OrionFarm during each seed, because the seed erases `farm.job` and `farm.outbox`. At its next start, it sets the automatic starts off and asks for each bed. Clear the beds and set the automatic starts on, on the farm page.
- For an exact match in a test, set `filament_settings_id` of a sliced file to `_local/orionfarm/<name>` with the same color:

| Name for `p1s-1`         | Name for `h2s-1`         | Color     | Slot |
| ------------------------ | ------------------------ | --------- | ---- |
| `Generic PLA Red P1S`    | `Generic PLA Red H2S`    | `#FF0000` | 0    |
| `Generic PLA Blue P1S`   | `Generic PLA Blue H2S`   | `#0000FF` | 1    |
| `Generic PLA Black P1S`  | `Generic PLA Black H2S`  | `#000000` | 2    |
| `Generic PETG White P1S` | `Generic PETG White H2S` | `#FFFFFF` | 3    |

- The seed does not write the slots, because OrionFarm owns them. Assign them on the farm page, with the slots of the table.
- The seeded requests have names that start with "Farm - ". The printers of the seeded prints are `p1s-1` and `h2s-1`.
- `FARM_URL` and `FARM_TOKEN` select the OrionFarm server. With no `FARM_URL`, the pages show "farm offline", and the queue works.
- `pnpm farm:generate` makes the types in `src/lib/server/farm/` from `contracts/`.
