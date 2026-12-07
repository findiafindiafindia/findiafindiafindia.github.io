# WhatsApp message templates

WhatsApp only lets a business start a conversation with an **approved template**. Replies to a message you sent in the last 24 hours are free text and need no template. Every feature below that is not a reply needs a template; **without its property the feature stays silently off**.

Create each template in Meta Business > WhatsApp Manager > Message templates (category *Utility*, language English unless you set the `_LANGUAGE` property). Put the approved template **name** into the property. Placeholders are `{{1}}`, `{{2}}` ... and the counts below must match exactly.

| Property | Variables | Used for | Suggested body |
|---|---|---|---|
| `WHATSAPP_TEMPLATE_SECURITY_ALERT` | 3: what / detail / time | Owner alerts: unlisted number opened a session, failures, locks | `Alert: {{1}}. {{2}}. Time: {{3}}.` |
| `WHATSAPP_TEMPLATE_RENEWAL_REMINDER` | 3: what renews / date / when | Renewal reminders | `Reminder: {{1}} renews on {{2}} ({{3}}). Reply done once it is renewed.` |
| `WHATSAPP_TEMPLATE_REMINDER` | 2: what / when | Reminders you set by message | `Reminder: {{1}} ({{2}}). Reply done when finished.` |
| `WHATSAPP_TEMPLATE_WEEKLY_REVIEW` | 1 | Weekly Money Review notice | `Your weekly money review is ready: {{1}}. Reply MONEY REVIEW to see it.` |
| `WHATSAPP_TEMPLATE_COMBINED_BRIEFING` | 14 | Daily expense summary + retirement outlook | See below |
| `WHATSAPP_TEMPLATE_DEADMAN_RELEASE` | 0 | Dead-man alert to family | `As requested by <owner name>, details are with me. Reply to this bot to receive them.` (use your own wording, no variables) |
| `WHATSAPP_TEMPLATE_DEADMAN_CANCEL` | 0, optional | Tells family the alert was cancelled | `The earlier alert was cancelled. No action is needed.` |

## The 14 variables of the daily briefing

Meta does not allow a placeholder to be reused, which is why the monthly average appears twice.

| # | Content |
|---|---|
| 1 | Report date (data is through yesterday) |
| 2 | Current month period |
| 3 | This month so far, recurring spend |
| 4 | Latest 12-month period |
| 5 | Latest monthly average (recurring) |
| 6 | Previous 12-month period |
| 7 | Previous monthly average (recurring) |
| 8 | Growth %, signed, with a red/green marker or n/a |
| 9 | Growth per month, signed, or n/a |
| 10 | Education spend, year to date |
| 11 | Vacation spend, year to date |
| 12 | Latest monthly average again (used in the retirement sentence) |
| 13 | Age the retirement fund (equity + debt) lasts to (keycap emoji) |
| 14 | Age debt funds alone last to (keycap emoji) |

Write the body in your own words around these 14 placeholders. Example skeleton:

```
Daily summary for {{1}}.
This month ({{2}}): {{3}} recurring so far.
Last 12 months ({{4}}): {{5}} a month. Previous 12 months ({{6}}): {{7}} a month.
Change: {{8}} ({{9}} a month).
Education this year: {{10}}. Vacation this year: {{11}}.
At {{12}} a month, your fund lasts to age {{13}}; debt funds alone to age {{14}}.
```

Variables 13 and 14 come from `LED_STATUS!B40` and `B41` in your tracker, so the tracker must fill those cells (see [MF_TRACKER.md](MF_TRACKER.md)).

## Tips

- Template text must not start or end with a variable, and must have text between variables; Meta rejects it otherwise.
- Keep names exactly as approved (they are case-sensitive).
- During testing, set `WHATSAPP_DEBUG_TO_SHEET=1`: every outbound message is written to the sheet `whatsapp_logs` instead of being sent.
