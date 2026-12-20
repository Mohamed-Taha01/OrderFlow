# HTTP API: Week 12

Changed and new routes. Errors use the one error shape (`{ code, message, fields? }`). Every admin
route runs `ActiveMemberGuard` (a disabled member gets `403 member_disabled`) and takes the store
from the session only. Research references: R3, R4, R7.

## `SettingsAdminController`: `/api/admin/settings` (changed)

The whole controller requires `settings.manage`; anyone else gets `403 permission_denied` and one
`permission_denials` row.

### `GET /` (changed: identity and read-only facts added)

```json
{
  "name": "Nour Shoes",
  "logoUrl": "https://…/stores/…/logo/…webp",
  "primaryColor": "#0f766e",
  "defaultLanguage": "ar",
  "description": "أحذية مصنوعة في مصر",
  "contactPhone": "+201012345678",
  "contactEmail": "hello@nour.example",
  "contactAddress": "Nasr City, Cairo",
  "slug": "nour",
  "storeCode": "NOUR",
  "currency": "EGP",
  "timezone": "Africa/Cairo",
  "shippingFee": "60.00",
  "lowStockThreshold": 3,
  "requireDifferentReviewer": false
}
```

Unset optional fields are `null`.

### `PATCH /` (changed: identity fields accepted)

Body: any non-empty subset of `name`, `primaryColor`, `defaultLanguage`, `description`,
`contactPhone`, `contactEmail`, `contactAddress`, `shippingFee`, `lowStockThreshold`,
`requireDifferentReviewer`. Answers 200 with the whole view above.

```json
{ "name": "Nour Shoes", "contactPhone": "01012345678", "description": "" }
```

`contactPhone` is stored as `+201012345678`; an empty `description`, `contactEmail`, or
`contactAddress` clears it (`null`); `primaryColor: null` clears the color.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_input` | week-11 fields as before; `fields.name` `required` / `store_name_too_long`; `fields.primaryColor` `color_invalid`; `fields.defaultLanguage` `invalid`; `fields.description` `description_too_long`; `fields.contactPhone` `invalid_phone` (the shared phone rule) / `required` (null or empty); `fields.contactEmail` `email_invalid`; `fields.contactAddress` `address_too_long`; `fields._` `no_change` |
| 403 | `permission_denied` | no `settings.manage` |
| 403 | `member_disabled` | disabled member |

Unknown keys (`slug`, `storeCode`, `currency`, `timezone`, `storeId`, `logoUrl`) are stripped,
never applied.

### `PUT /logo` (new)

`multipart/form-data`, one field `file`: JPEG, PNG, or WebP, at most 5 MB. Replaces the logo.
Answers 200 `{ "logoUrl": "https://…" }`.

| Status | Code | When |
|---|---|---|
| 400 | `validation_failed` | no file (`fields.file` `required`) |
| 413 | `image_too_large` | over 5 MB |
| 415 | `image_type_invalid` | another type |
| 403 | `permission_denied` / `member_disabled` | as above; no file is kept |

### `DELETE /logo` (new)

Removes the logo. Answers 204, also when there was none.

## `StoresPublicController`: `GET /api/public/stores/:slug` (changed)

`PublicStore` gains four fields; unset ones are `null`.

```json
{
  "name": "Nour Shoes",
  "slug": "nour",
  "logoUrl": null,
  "primaryColor": "#0f766e",
  "defaultLanguage": "ar",
  "description": "أحذية مصنوعة في مصر",
  "contactPhone": "+201012345678",
  "contactEmail": null,
  "contactAddress": null
}
```

No id, store code, fee, threshold, or setting is exposed. Unknown, malformed, or disabled slug:
404 `store_not_found` as before.

## Unchanged routes

Every other route is unchanged. This week adds tests over all of them (route inventory,
cross-store cases, disabled-member sweep); a defect those tests find is fixed and recorded in
`tasks.md`.
