# Twiggy and Genie

Order food by saying what you want. Twiggy is a small food delivery backend for six Indian cities. Its MCP server lets any AI assistant order from it, and Genie is its own web agent, using the same MCP tools.

**Live app:** https://twiggy-genie-b4b8.onrender.com | **MCP endpoint:** `https://twiggy-genie-b4b8.onrender.com/mcp`

![The first page, with dishes on a 3D turntable](docs/entrance.png)

![Genie with an order](docs/genie.png)

## Run it

You need Node 22 or newer.

```bash
npm install
cp .env.example .env     # add GEMINI_API_KEY (in PowerShell: Copy-Item .env.example .env)
npm run build
npm start                # http://localhost:8787
```

Without `DATABASE_URL` it uses an embedded Postgres in `.data`. The schema and the 120 restaurants and 3,000 dishes load on first start. For development, `npm run dev` serves the site at http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run seed` | Creates the tables and loads the data ahead of the first start |
| `npm test` | Rules, MCP server over HTTP, orders, agent gates, Gemini adapter |
| `npm run mcp:check -- https://twiggy-genie-b4b8.onrender.com` | Walks one order through a running server with the official MCP client |
| `npm run eval` | Runs all 40 sample intents and 5 harder cases, then updates the table below |

## Get a test token

```bash
curl -X POST http://localhost:8787/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_..."}
```

The token works for MCP and for every `/api` route. Each call makes a new user. Diet can be `veg`, `jain`, `eggetarian` or `nonveg`. The address is the centre of the city, and a missing city means Bengaluru. A person with an account can create a token under Profile.

## Connect an MCP client

The server is remote Streamable HTTP at `/mcp`, with `Authorization: Bearer <token>`.

**MCP Inspector:** run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL and add the header.

**Cursor** (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-b4b8.onrender.com/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Claude Desktop** (`claude_desktop_config.json`), through the `mcp-remote` bridge:

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-genie-b4b8.onrender.com/mcp", "--header", "Authorization:${AUTH}"],
  "env": { "AUTH": "Bearer twg_..." }
} } }
```

### Tools

| Tool | Notes |
|---|---|
| `search_restaurants` | Returns only dishes the user can eat. Says why when nothing fits |
| `get_menu` | Full menu, with `allowed` and `blocked_reason` on each dish |
| `add_to_cart`, `update_cart`, `view_cart` | One restaurant per cart |
| `preview_order` | Returns `confirmation_id`. Orders nothing |
| `place_order` | Needs that id. Above ₹2,000 it is refused unless `high_value_confirmed: true` is sent after a second yes |
| `track_order`, `cancel_order`, `order_history` | Cancelling works until cooking starts |

`update_cart` and `order_history` are additions to the required eight.

## Eval results

<!-- evals:start -->
Model `gemini-3.1-flash-lite`, run on 2026-12-25.

| Measure | Result |
|---|---|
| Sample intents passed | 40 of 40 |
| Extra multi-turn cases passed | 4 of 5 |
| Runs with a constraint violation | 0 of 45 |
| Average tool calls per task | 2.5 |
| Reply time, median / 95th percentile, without rate-limit waits | 3.2 s / 23.4 s |
| Cost per task at $0.25 in, $1.5 out per million tokens | $0.00209 |

Failures:

- **X4** "order the best fish fry from Biryani Hub 96": never showed a preview
<!-- evals:end -->

The script judges the cart and the orders table, not what the model claims. Dishes missing from the data count as passes only when Genie searches first, says so and leaves the cart empty: for example, Pune has no paneer biryani and "Spice House 7" does not exist. Full transcripts are saved in `evals/results`.

The script stays under Gemini's free limit of 15 calls a minute, and leaves that waiting out of the reply times. Results are saved case by case, so if it stops, run it again and it carries on. When the model is unavailable, the case is run again rather than scored.

### What the first run taught us

The [first run](evals/results/first-run.txt) on real Gemini stopped at case 14. Two cases, "get me a light jain lunch" and "a vegetarian dinner without dairy under 350", never showed a preview.

- **Previews:** showing one was the model's job, and it could skip it. Now code previews the cart after every change, and search results tell the model to pick a dish instead of listing options.
- **Stalled calls:** one Gemini call hung for five minutes. Calls that go quiet are now stopped and tried again.
- **Limits:** retries ignored how long Google asked us to wait. They now follow it.

### What the second run taught us

The second run finished: 32 of 40 sample intents, 5 of 5 extra cases and no constraint violations. All 8 failures had two causes. Its transcripts are in `evals/results/gemini-3.1-flash-lite-2026-12-25T1439.json`.

- **Answering from memory (5):** asked for egg fried rice by someone allergic to egg, Genie refused correctly but offered "chicken fried rice" without looking, and we do not sell that. When a message names food, the model's first move must now be a tool call.
- **Searches that were too literal (3):** "vegetarian dinner" looked for a dish called "dinner", and the model sometimes added a cuisine nobody asked for. Meal words are now ignored, diets and "gluten free" become filters, and an unasked cuisine is dropped when nothing fits.
- **Slow replies:** some single Gemini calls stalled for up to a minute. A quiet call is now retried after 12 seconds.

### What the third run and live testing taught us

The third run passed all 40 sample intents and 4 of 5 extra cases, with no constraint violations.

- **Fish fry at Biryani Hub 96:** search listed only three of its dishes, so Genie said it had none. A search for one place now lists most of what it sells.
- **"Make it two" after "under 300":** found on the live site. Genie asked whether to go over the limit, but a yes changed nothing. Now a yes raises the limit to that exact total, shows a new preview and asks again.

## Choices worth knowing

- **Prices** are final. Delivery and tax are not modelled.
- **Delivery time** is preparation time plus straight-line distance × 1.3 at 25 km/h.
- **Only `is_open: false` blocks orders**, as the dataset README says. Opening hours are shown but not enforced.
- **Restaurants deliver only inside their own city.**
- **The profile budget is a warning, not a wall.** Search stays inside it unless a price is given, and the preview points out when the total is over.
- **Fish** has no tag in the dataset, so it is detected from dish names.
- **Orders move on their own:** accepted at 20 s, cooking at 60 s, on the way at 2 min, delivered at 3.5 min. Change this in `.env`.

## Models

Genie uses Gemini (`gemini-3.1-flash-lite` unless you change `GEMINI_MODEL`) when `GEMINI_API_KEY` is set and Groq when only `GROQ_API_KEY` is set. With both, it moves to Groq for five minutes whenever Gemini fails or runs out of quota.

## Web API

| Route | Purpose |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts, with an HttpOnly session cookie |
| `GET`, `PATCH /api/profile` | Address, diet, allergens, budget |
| `GET /api/restaurants`, `/api/restaurants/:id/menu` | Search and menus |
| `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId` | Cart |
| `POST /api/orders/preview`, `POST /api/orders` | Preview, then order |
| `GET /api/orders`, `/api/orders/:id`, `POST /api/orders/:id/cancel` | Orders |
| `GET /api/orders/:id/stream` | Live status of one order (server-sent events) |
| `POST /api/chat` | One message to Genie, answered as a stream |

## Bonus

- **Hinglish and Hindi:** replies follow the user's language, and a yes, an allergy or a price limit is understood in all three.
- **Voice:** tap the microphone to speak, and turn on "Read replies aloud" to listen. This uses the browser's own speech support, so listening works in Chrome, Edge and Safari but not Firefox.

## Design

White surfaces, one green for actions, and food for every other colour. All 46 dishes are modelled in code with Three.js (`web/src/food3d.ts`), so there are no stock photos or model files. The first page shows six of them live on a turntable. Everywhere else uses pictures rendered from the same models, so the app stays light. To rebuild the pictures, see `tools/food/render.py`.

The 3D code loads only on the first page and draws only while something moves. It holds still for people who prefer reduced motion and falls back to a picture where 3D is not available.

## Deploy

1. Create a Postgres database on Neon and copy its connection string.
2. On Render, choose New, then Blueprint, and pick this repo. `render.yaml` sets up the rest.
3. Enter `DATABASE_URL` and `GEMINI_API_KEY`, and `GROQ_API_KEY` if you want the backup.
4. Run `npm run mcp:check -- https://twiggy-genie-b4b8.onrender.com`.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it fits together.
