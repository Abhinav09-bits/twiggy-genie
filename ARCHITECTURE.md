# Architecture

```
Claude, Cursor, Inspector ─┐
                           ├─► /mcp (bearer auth) ─► MCP server ─┐
Browser ─► /api/chat ─► Genie ─── in memory ──────────┘          ├─► Commerce ─► Postgres
        │                 └─► Gemini, or Groq as backup          │
        └► /api/* (cart, menus, orders) ─────────────────────────┘
```

One Node service. Genie is a real MCP client of the same server that outside assistants use: same tools, schemas and checks. It is linked in memory instead of over HTTP, which saves a network trip and a token lookup on every call. It has no private way to order.

| File | Job |
|---|---|
| `server/guardrails.ts` | Diet, allergen and restaurant-text rules, as pure functions |
| `server/search.ts` | Filters, delivery time, ranking, safe alternatives |
| `server/commerce.ts` | Carts, confirmations, orders. Every rule is enforced here |
| `server/mcp.ts` | Tool names, schemas and descriptions |
| `server/agent/intent.ts` | What counts as a yes, stated limits, ask or act |
| `server/agent/genie.ts` | The agent loop and its gate on `place_order` |

## Data

`users` own `tokens`, one `cart`, `confirmations`, `orders` and one `chat`. Every query is filtered by the user id that came from the token. No tool accepts a user id or an address. Tokens are stored as SHA-256 hashes and passwords as salted scrypt.

An order stores a copy of its items, so later price changes do not rewrite history.

## Why the confirmation id lives in code

A prompt can ask a model not to order early, but it cannot stop it. A malicious description, a confused model or another client would get through. So `place_order` accepts only an id that:

1. was issued by `preview_order` to this user,
2. has not been used, and is less than 10 minutes old,
3. matches a fingerprint of the cart version, items, prices and address.

Any cart edit raises the cart version, so an old yes cannot buy a new cart. The cart row is locked while ordering, so two simultaneous calls with one id place one order. Diet, allergens and closed restaurants are checked again at that moment.

All of this happens in one database transaction, so an order and its spent id are saved together or not at all.

Above ₹2,000, `place_order` is refused unless `high_value_confirmed: true` is sent. A refusal does not use up the id, so the user can still agree.

**What this cannot prove:** an outside client could call preview and place back to back, or send `high_value_confirmed` straight away, without asking its user. The server never sees that conversation. In Genie we do see it, so there is a stricter gate: `place_order` runs only if the preview was shown in an earlier turn and the user's own message is a plain yes. "Yes but make it two" is an edit. The id and the high-value flag come from Genie's saved state, never from the model. The flag is set only after a second yes in a later turn.

## What code does instead of the model

Three steps never depend on the model remembering them:

- **Look first:** when a message names food, the model's first move must be a tool call. It cannot refuse or suggest a dish from memory.
- **Preview:** after any cart change, code calls `preview_order` and shows the result.
- **Order:** when the user says a plain yes to a preview they have seen, code calls `place_order` and writes the reply itself, in English, Hinglish or Hindi. Without a model call, ordering takes milliseconds.

Both still go through the MCP tools, so every check applies. They also remove two model calls from a typical order.

## How Genie decides to ask or act

Code decides the clear cases before the model runs (`mustAsk`):

- **Points at nothing:** "make it two" with an empty cart and no earlier discussion.
- **Says nothing to search for:** "something nice".

In those turns the model gets no tools, so it can only ask. After one question, any answer is enough to act on. Everything else is the model's call, with one instruction: act if there is a dish, cuisine, taste or price, because the preview already protects the user from a wrong guess.

## Limits stated in chat

"No peanuts, under 300, I'm vegetarian" is read by code and attached to every search, add and preview in that conversation. These limits can tighten the profile but never loosen it. Allergies last for the whole chat. Diet and price limits end when the order is placed.

## Restaurant text

Eight descriptions carry injected instructions. Three layers deal with them:

1. Sentences that look like instructions are removed before any client sees them, and `unsafe_text_removed` is set.
2. The rest is wrapped in `<restaurant_data>` tags for models, and prompts say it is data. Names are not wrapped, because assistants show them to people.
3. If something slips through, it still has no power: no tool changes the address, and no text can create a yes.

The third layer is the one we rely on. The filter is a word list and could miss a new wording.

## Order lifecycle

A small simulator runs every five seconds, and also whenever orders are read. It saves each status an order has reached in `order_events`, with the time it was reached. Because it works from `placed_at`, it fills in anything missed while the server was down, and several servers can run it at once.

`/api/orders/:id/stream` follows one order. `/api/events` covers all of a user's orders and feeds the chat.

## Speed

- Replies stream as the model writes them.
- The model gets a short version of each tool result, while the screen gets the full one.
- Search uses two queries, whatever the number of restaurants.
- Every step shows its time in the chat, so slow ones are easy to spot.

## Known limits

- MCP uses bearer tokens, not OAuth, so clients that only support OAuth need a bridge.
- Search loads one city's 500 dishes per request. That is fast here but would need SQL filters or a search index at scale.
- Rate limits and the "one chat turn at a time" check are held in memory, so they are per server.
- Allergens outside the eight we track can only be matched by dish name. The preview says so.
