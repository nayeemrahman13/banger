# Platform capabilities

Checked December 23, 2026 against the products named by Nayeem: Meta's Muse and https://grokbot.com. Do not substitute similarly named products.

| Capability | Muse | Grok Bot |
| --- | --- | --- |
| Spotify playlist writes | Yes, through Muse's Spotify connector. Spotify says Muse can search, build and name playlists, save songs, and add newly found tracks. | Not first-party in Grok's connector list. Use only an existing Spotify plugin, MCP server, or managed connector already available to the Bot. |
| Custom reusable skills | Meta documents skills as built-in capabilities developed by Meta. Treat this package as a playbook/workflow to remember, not a formally installed custom Muse skill. | Yes. Grok Bot documents private reusable skills shared across a person's Bots. |
| Screenshot/image input | Yes; Nayeem already used this flow, and Muse supports file/image-based tasks. | Yes; Grok Bot supports pasted and attached images, including share-sheet input on mobile. |
| Apple Messages access | Yes on macOS, only when the person explicitly enables the Messages connector plus required macOS permissions such as Full Disk Access. | No first-party Apple Messages connector is documented. Third-party local iMessage bridges exist but are high-trust and are not the default. |
| Recurring or event-driven work | Yes, recurring scheduled tasks. No generic public incoming-webhook trigger was found in Meta's documentation. | Yes, scheduled routines and webhook-triggered routines. A webhook accepts POST plus an Authorization bearer key; `200` means accepted, not finished. |
| Historical Messages backfill | Do not promise silent backfill. Any import of old messages must be explicit and user-approved. | Same. |

## Sources

- Spotify newsroom on Muse's Spotify connector: <https://newsroom.spotify.com/2026-09-23/spotify-meta-muse-agent/>
- Meta, How Muse works with Connectors: <https://www.meta.com/help/superintelligence/1687253048996149/>
- Meta, How Muse works with skills: <https://www.meta.com/help/superintelligence/2797651547267109/>
- Meta, How Muse works with your Mac: <https://www.meta.com/help/superintelligence/1126304576638594/>
- Meta, reminders and scheduled tasks: <https://www.meta.com/help/superintelligence/1484325780075655/>
- Grok connectors: <https://grok.com/product/grok/connectors>
- Grok Bot skills and routines: <https://docs.grok.com/grok-bot/skills-routines-and-automations>
- Grok Bot routine triggers and webhooks: <https://docs.grok.com/grok-bot/routine-triggers>
- Grok Bot files and image input: <https://docs.grok.com/grok-bot/files-and-results>

## Product boundary

The skill intentionally avoids Banger's Cloudflare Worker and Spotify OAuth client. That is what avoids the Banger app's Development Mode user cap. The tradeoff is that capture depends on what the person's assistant can legitimately access: manual shares, Muse's opt-in Mac Messages access, or a user-created iOS automation that posts to a Grok webhook.
