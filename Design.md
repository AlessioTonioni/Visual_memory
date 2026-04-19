# Visual Memory App — Design Doc

> Status: draft v0.1 — open questions marked with ⚠️

## Concept

A personal, self-hosted webapp that lets you build a visual catalogue of real-world objects and retrieve items from it by pointing your phone camera. Each item can carry lightweight annotations (notes, counters, date reminders). Think of it as sticky notes for the physical world, indexed by sight.

---

## Goals & Non-Goals

**Goals**
- Single user, self-hosted on Raspberry Pi
- Mobile-first browser UI (no native app)
- Visual search: snap a photo → find relevant catalogue entries
- Lightweight: SQLite + filesystem, no heavy infra
- Handful of items (10s–low 100s), not millions

**Non-Goals**
- Multi-user / auth (⚠️ open: LAN-only vs. external access?)
- Real-time sync or offline-first PWA
- Heavy ML infra (no local models, use Gemini API)
- Complex relational data

---

## Core Data Model

```
Group
  id, name, parent_group_id (nullable → supports arbitrary depth hierarchy)

Item
  id, title, image_path, caption (auto-generated), created_at, group_id
  embedding_visual   (stored as binary blob / numpy array)
  embedding_caption  (stored as binary blob / numpy array)

Widget  (one-to-many with Item)
  id, item_id, type (enum: NOTE | COUNTER | DATE_REMINDER), payload (JSON)
```

Each item can have **multiple widgets** of any type, in any combination.

Widget payloads:
- `NOTE`: `{ "text": "..." }`
- `COUNTER`: `{ "label": "...", "value": 42 }`
- `DATE_REMINDER`: `{ "label": "Last watered", "date": "2026-04-10" }`
- `LOCATION`: `{ "label": "Last seen", "lat": 41.9028, "lng": 12.4964, "captured_at": "2026-04-15T10:30:00" }` — coordinates captured via browser Geolocation API when the widget is updated; displayed as a static map tile with a link to open in the device's Maps app. Note: Geolocation API requires HTTPS on non-localhost origins — works automatically via Tailscale's cert on remote access, may need a workaround on plain LAN HTTP.

---

## Hierarchy

Groups form an arbitrary-depth tree, modelled after a filesystem. Items live in exactly one group (or root). Search scope is always a subtree — selecting root means "search everything", selecting any other group means "search this group and all its descendants recursively."

```
/ (root)  ← search here = search all
├── Home
│   ├── Kitchen
│   │   └── Appliances
│   └── Garden
└── Work
```

Scoped search example: searching under `Home/Garden` will match items in `Garden` but not `Kitchen`.

---

## Retrieval

**Embedding model**

Use a single Gemini multimodal embedding model (e.g. `gemini-embedding-exp-03-07` or equivalent) for both images and captions — they share the same embedding space. This enables cross-modal retrieval as a bonus: a text query could match a visual entry and vice versa. Worth experimenting with once the basic flow works.

**Captioning prompt bias**

When generating captions, instruct the model to focus on the most prominent object in the scene. If no clear subject stands out, fall back to describing the overall scene. This keeps embeddings semantically tight around the thing you care about, not the background.

> Prompt template: *"Describe the most prominent object in this image in one or two sentences. If there is no clear subject, describe the overall scene briefly."*

**Image storage**

On ingest, images are resized server-side to a max dimension of **1024px** (longest edge, aspect ratio preserved) and saved as JPEG at ~85% quality. Original full-res file is discarded. This keeps storage and Gemini API payload sizes reasonable while retaining enough detail for embedding quality.

**Indexing (when adding an item)**
1. User uploads/snaps a photo
2. Backend resizes image to max 1024px, saves to `/data/images/`
3. Backend sends image to Gemini Vision → generate a short caption (subject-biased, see above)
4. Backend sends image AND caption to the multimodal embedding model → two embeddings, same embedding space
5. Both embeddings stored in SQLite as BLOBs (numpy serialised)

**Search (at query time)**

A single search entry point accepts any combination of image and/or text. Both live on the same screen — the user can snap a photo, type a string, or do both at once.

The backend handles all three input combinations:

| Input | Signals used | Score formula |
|---|---|---|
| Image only | visual embedding + auto-caption embedding | `α·vis_sim + (1-α)·cap_sim` |
| Text only | text embedding | `text_sim` |
| Image + text | all three | `α·vis_sim + β·cap_sim + γ·text_sim` (α+β+γ=1, e.g. 0.5/0.2/0.3) |

Since image and text embeddings share the same multimodal embedding space, these signals are directly comparable. Auto-caption is generated from the query image (same subject-biased prompt as indexing). User text is embedded independently and scored against stored caption embeddings.

Weights are tunable constants — can be adjusted based on empirical quality.

At this scale (< 200 items) a brute-force numpy dot product is instant — no vector DB needed.

---

## Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| Backend | Python + FastAPI | Lightweight, async, Raspberry Pi friendly |
| Frontend | Vue 3 (CDN ESM, no build step) + custom CSS | Mobile-first, zero build toolchain |
| Storage | SQLite (stdlib `sqlite3`, no ORM) | Single file, no server, perfect for Pi |
| Images | Local filesystem (`/data/images/`) — resized on ingest | Simple, no object store; full-res originals discarded |
| Embeddings | Stored as numpy blobs in SQLite | Trivial at this scale |
| AI — captioning | `gemini-3.1-flash-lite-preview` | Multimodal understanding, subject-biased caption generation |
| AI — embedding | `gemini-embedding-2-preview` | Shared image+text embedding space, `RETRIEVAL_DOCUMENT` at index time, `RETRIEVAL_QUERY` at search time |

---

## API Surface (sketch)

```
# Groups
GET    /api/groups                  → tree structure
POST   /api/groups                  → create group
DELETE /api/groups/{id}             → delete (items move to parent or root)

# Items
GET    /api/items?group_id=&q=      → list (optional filter by group)
POST   /api/items                   → create (multipart: image + metadata)
GET    /api/items/{id}
PATCH  /api/items/{id}
DELETE /api/items/{id}

# Search
POST   /api/search                  → body: { image: base64, scope_group_id?: id }
                                    → returns ranked list of items

# Widgets
POST   /api/items/{id}/widgets      → add widget
PATCH  /api/widgets/{id}            → update (e.g. increment counter, update date)
DELETE /api/widgets/{id}
```

---

## Design Language

The UI should feel like a physical instrument from a parallel timeline where the 1970s kept refining instead of going digital. References: Olivetti Divisumma 18 (Bellini, 1973), Solari Cifra 3, Teenage Engineering OP-1 and Pocket Operators. The common thread is **mechanical precision married to tactile warmth** — things look like they have weight, have been manufactured, could be touched. Charismatic, not bland. Nostalgic but not kitsch.

**Palette**

A warm, papery off-white base with dark panel inserts — not a generic dark mode, not a generic light mode. The background feels like aged technical paper or instrument housing plastic. Widgets and display elements are darker inset panels, as if recessed into the body of a machine.

- Base: warm off-white `#f5f0e8` (aged paper, instrument housing)
- Panel / widget background: near-black `#1a1814` (recessed display panel)
- Panel text: warm off-white `#f0ede6`
- Accent: Olivetti orange-red `#e8461a` — used for active states, interactive highlights, the one color that pops. Used sparingly and with intent, never decoratively.
- Secondary accent: muted olive/khaki `#8a8464` for secondary labels, grid lines, inactive states
- No gradients. Hard edges. Flat fields.

**Typography**

Two voices, used consistently:

- **Interface labels, titles, navigation**: `Space Grotesk` — geometric, slightly quirky, has personality without being novelty. All-caps with tracked spacing for section headers and widget labels (`letter-spacing: 0.1em`).
- **All displayed data — numbers, dates, coordinates, counters**: `Space Mono` — monospaced, each character occupying the same width so digits don't jump when values change. Numbers should look like they belong on a measurement instrument.

The mix of these two — proportional for language, monospaced for data — is what gives the Teenage Engineering products their distinctive "functional beauty" feel.

**Widgets as physical objects**

Widgets are the most characterful part of the UI. Each one should look like a miniature instrument panel, not a form field or a card component.

- **Counter**: each digit is an independent flip panel (dark background, cream digits). Incrementing triggers a mechanical flip animation per digit, exactly like an odometer or mechanical scoreboard. The `+` and `−` controls are chunky, physical-feeling tap targets — raised, not ghost buttons.
- **Date / DATE_REMINDER**: split-flap display, Solari Cifra 3 style. Day, month, year rendered as separate character panels. On update, panels flip sequentially left to right with a slight stagger. The flip sound is optional (system sound) but the visual must carry it alone.
- **Note**: looks like a paper label inserted into a slot — off-white field with a visible left border in the accent color, `Space Mono` text, slightly yellowed background to suggest a physical label.
- **Location**: rendered as a minimal coordinate readout (`LAT 41.9028 / LNG 12.4964`) in `Space Mono` on a dark panel, with a small crosshair icon. Tapping opens `https://maps.google.com/?q={lat},{lng}` — retains the instrument aesthetic while giving full Maps functionality on tap.

**Layout & Grid**

- Underlying layout is grid-based and tight — content aligns to a clear visual rhythm. The grid is occasionally *visible*: faint dotted or hairline rules on section separators, like graph paper or the printed grid on an instrument face.
- Catalogue grid: **sharp-cornered** image cards, no border radius anywhere in the app. Radius is a softening affordance — this app does not soften. Images sit flush.
- Tap targets are large and confident. Buttons have visible mass — a solid fill or a strong border, not a ghost outline.
- Widget stack on item detail: widgets are inset dark panels stacked vertically, each with a hairline top border. The stack looks like a rack of instrument modules.

**Motion**

- Mechanical flip for Counter and Date widgets: desirable but not required. If implemented, each digit flips independently on a dark panel — this is the detail that elevates the UI from stylish to memorable. If skipped, fall back to a clean instant swap with no transition rather than a generic fade (an abrupt change on a display panel reads as mechanical, a fade reads as a website).
- Everything else: 150ms fade or translate. No bounce, no spring physics, no easing that calls attention to itself.
- Transitions serve state change, not delight.

**Photography**

- Images are always the hero. On the catalogue grid they are full-bleed within their card — no padding, no frame, no decoration.
- On item detail the image fills the top edge-to-edge, portrait or landscape. The dark widget panels below it create a natural contrast.
- No filters, vignettes, or overlays on images.

**The one rule**: every element should look like it was *designed*, not *defaulted*. Blank states, loading states, empty groups — all should carry the same visual language, not fall back to generic grey placeholders.

---

## UI Screens (mobile-first)

1. **Home / Catalogue**: browseable grid of items, group sidebar/drawer
2. **Item detail**: image, title, all widgets, edit button
3. **Add item**: camera capture or gallery pick, title, group selector, initial widgets
4. **Search — recall mode**: primary action is snap/upload a photo; optional text refinement field expands below → ranked results with similarity badges → tap to open item detail
5. **Search — duplicate check mode**: same snap-first layout, scoped to a selected group → simplified result: "Found / Not found" + top matches shown for confirmation
6. **Group manager**: create / rename / nest groups

> Both search modes hit the same `/api/search` endpoint. The difference is purely UI: mode 4 is general-purpose retrieval across any scope; mode 5 is scoped to a specific group and presents a binary "have it / don't have it" framing. A toggle or two distinct entry points on the home screen can switch between them.

---

## Open Questions

| # | Question | Default assumption |
|---|---|---|
| 1 | Camera: direct capture vs. gallery pick? | File input with `capture="camera"` on mobile (opens camera directly, falls back to gallery) |
| 2 | Reminders: push notifications vs. in-app badge? | ~~In-app badge only~~ **Confirmed: in-app only, no push notifications** |
| 3 | Auth: LAN-only or external? | **Confirmed: LAN-only, no auth. Tailscale for remote access — no nginx/HTTPS needed** |
| 4 | Offline: degrade gracefully? | **Confirmed: always-online, no offline handling needed** |
| 5 | Widget extensibility: hard-coded types or pluggable? | Hard-coded enum to start, JSON payload allows future expansion |
| 6 | Hierarchy depth: 2 levels or arbitrary? | **Confirmed: arbitrary depth, filesystem metaphor. Search scopes to a subtree (all descendants). Root = search everything.** |

---

## Deployment (Raspberry Pi 2)

The Pi 2 has a quad-core ARM Cortex-A7 and 1GB RAM — capable but not generous. Design constraints that follow from this:
- **Single uvicorn worker**, no multiprocessing
- **numpy cosine similarity** is fine at this scale (< 200 items, embeddings are small float arrays)
- **Image resizing** done with Pillow, not a heavy CV library
- **No Docker** — run directly with uvicorn, managed by a systemd service
- **No background task queue** — Gemini API calls (caption + embed) happen synchronously on item upload; the UI shows a loading state. At this scale upload is infrequent enough that this is fine.

```
/opt/visual-memory/
  app/          ← FastAPI code
  static/       ← Vue frontend (served by FastAPI's StaticFiles)
  data/
    images/     ← resized uploaded photos
    db.sqlite   ← database

# Run
uvicorn app.main:app --host 0.0.0.0 --port 8080 --workers 1

# Managed by systemd
```

Environment variable: `GEMINI_API_KEY`

---

## What We're Deliberately Skipping (for now)

- Duplicate detection
- Batch import
- Export / backup UI (though SQLite + images folder is trivially backupable)
- Multi-device sync
- Image compression pipeline (Pi can handle it at this scale)
