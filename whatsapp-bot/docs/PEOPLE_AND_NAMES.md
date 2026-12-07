# People, names and nicknames

The code contains **no** family names. The bot learns who is who from your data. This page shows where each kind of name lives, and how to add or remove someone.

## Where names come from

| Place | Used for | Notes |
|---|---|---|
| `WHITELIST_PHONES` (Script Property) | **Who may talk to the bot at all** | Digits only, comma separated. This is the security list. |
| `family_members` sheet (Name, Phone, Aliases) | Reminder recipients ("Remind Kabir ..."), name recognition in messages, who gets alerts | Only rows with a name **and** a valid phone count. |
| `ALIASES` sheet, rows of type `PERSON` | Extra spellings: Word = what people type, Meaning = the canonical name | Replaces the older `VAULT_ALIASES` sheet; both work. |
| `PERSON_NAMES` (Script Property, optional) | Extra first names to recognise, comma separated | Handy for a person who has records in the vault but no phone, e.g. `Grandma,Uncle Raj` |
| `PASSWORD_VAULT` sheet, **Person** column | Whose record it is | Use the same canonical name everywhere, or `Family` for shared items. |
| `OWNER_NAME` (Script Property) | Name shown in the dead-man message ("Information left by ...") | Falls back to `DEADMAN_OWNER_NAME`, then to "the account owner". |

A person is recognised in a message when their name or any alias appears as a whole word, for example "Asha HDFC account number". The word "family" always means the shared `Family` person. Name lists are cached for about 10 seconds, so edits apply almost at once.

## Adding a person

1. Add their phone to `WHITELIST_PHONES` (digits with country code).
2. Add a row to `family_members`: Name, Phone, Aliases (comma separated nicknames and spelling variants).
3. Use the same name in the **Person** column of their `PASSWORD_VAULT` rows.
4. If they should receive the dead-man alert, add the phone to `DEADMAN_RECIPIENTS` (otherwise it defaults to `WHITELIST_PHONES` minus the owner).
5. If they should receive the weekly Money Review, add the phone to `MONEY_REVIEW_RECIPIENTS`.

## Removing a person

1. Remove their phone from `WHITELIST_PHONES`. This takes effect on the next message; an already open PIN session lasts at most two minutes.
2. Delete their row in `family_members`.
3. Remove their phone from `DEADMAN_RECIPIENTS` and `MONEY_REVIEW_RECIPIENTS` if listed.
4. Decide what happens to their records: change the **Person** column to `Family`, or delete their `PASSWORD_VAULT` rows (and their Drive files).
5. Delete or reassign their `reminders_ai` rows (column Who).
6. Remove their name rows from `ALIASES` and from `PERSON_NAMES` if present.
7. If you suspect the PIN was shared, set a new one (`SETUP_PIN_ONCE` + `setupHashFinancialPin`).

## Nicknames and spelling variants

Put variants in the **Aliases** column of `family_members` (comma separated), or add `ALIASES` rows of type `PERSON`. For example, Name `Meera` with aliases `meena, meeru` lets "meeru gmail password" find Meera's records. Names should be letters, spaces, dots, apostrophes or hyphens.

## Using the bot for a different family

Nothing in the code needs editing. Use a new copy of the sheet, a new Script Property set, your own WhatsApp number and templates, and fill `family_members`.
