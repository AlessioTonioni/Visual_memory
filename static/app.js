import {
  createApp,
  ref,
  reactive,
  computed,
  onMounted,
  onBeforeUnmount,
  watch,
  nextTick,
  defineComponent,
  h,
} from "https://unpkg.com/vue@3.4.38/dist/vue.esm-browser.prod.js";

/* =========================================================
 *  API client
 * ========================================================= */
const api = {
  async json(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`${res.status}: ${t}`);
    }
    if (res.status === 204) return null;
    return res.json();
  },
  groups:  ()            => api.json("GET",    "/api/groups"),
  createGroup: (body)    => api.json("POST",   "/api/groups", body),
  patchGroup:  (id, b)   => api.json("PATCH",  `/api/groups/${id}`, b),
  deleteGroup: (id)      => api.json("DELETE", `/api/groups/${id}`),

  items: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api.json("GET", `/api/items${q ? "?" + q : ""}`);
  },
  item:        (id)       => api.json("GET",    `/api/items/${id}`),
  patchItem:   (id, b)    => api.json("PATCH",  `/api/items/${id}`, b),
  deleteItem:  (id)       => api.json("DELETE", `/api/items/${id}`),
  deleteAllItems: ()      => api.json("DELETE", "/api/items"),

  async createItem({ title, group_id, image, widgets }) {
    const fd = new FormData();
    fd.append("title", title);
    if (group_id) fd.append("group_id", group_id);
    if (widgets) fd.append("widgets", JSON.stringify(widgets));
    fd.append("image", image);
    const res = await fetch("/api/items", { method: "POST", body: fd });
    if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
    return res.json();
  },

  createWidget: (itemId, b) => api.json("POST",   `/api/items/${itemId}/widgets`, b),
  patchWidget:  (id, b)     => api.json("PATCH",  `/api/widgets/${id}`, b),
  deleteWidget: (id)        => api.json("DELETE", `/api/widgets/${id}`),

  search: (b) => api.json("POST", "/api/search", b),
};

/* =========================================================
 *  Shared store
 * ========================================================= */
const store = reactive({
  groups: [],
  groupsFlat: [],
  loading: false,

  async refreshGroups() {
    const tree = await api.groups();
    this.groups = tree;
    const flat = [];
    const walk = (nodes, depth, path) => {
      for (const n of nodes) {
        const p = [...path, n.name];
        flat.push({ id: n.id, name: n.name, depth, path: p.join(" / "), parent_id: n.parent_id });
        if (n.children && n.children.length) walk(n.children, depth + 1, p);
      }
    };
    walk(tree, 0, []);
    this.groupsFlat = flat;
  },
});

function groupPath(groupId) {
  if (!groupId) return null;
  return store.groupsFlat.find(g => g.id === groupId)?.path || null;
}

/* =========================================================
 *  Hash router
 * ========================================================= */
const route = reactive({ name: "catalogue", params: {} });

function parseHash() {
  const h = (window.location.hash || "#/").slice(1);
  const parts = h.split("/").filter(Boolean);
  if (parts.length === 0) return { name: "catalogue", params: {} };
  if (parts[0] === "item")   return { name: "item",     params: { id: Number(parts[1]) } };
  if (parts[0] === "add")    return { name: "add",      params: { group_id: parts[1] ? Number(parts[1]) : null } };
  if (parts[0] === "search") return { name: "search",   params: {} };
  if (parts[0] === "check")  return { name: "check",    params: { group_id: parts[1] ? Number(parts[1]) : null } };
  if (parts[0] === "groups") return { name: "groups",   params: {} };
  if (parts[0] === "g")      return { name: "catalogue", params: { group_id: Number(parts[1]) } };
  return { name: "catalogue", params: {} };
}

function syncRoute() {
  const r = parseHash();
  route.name = r.name;
  route.params = r.params;
}

function navigate(hash) {
  window.location.hash = hash;
}

/* =========================================================
 *  Flip digit component
 *  Each cell holds one character. On value change, the old
 *  char flips out and the new char flips in.
 * ========================================================= */
const FlipCell = defineComponent({
  props: { value: { type: String, required: true } },
  setup(props) {
    const current = ref(props.value);
    const previous = ref(null);
    const animating = ref(false);

    watch(() => props.value, (n, o) => {
      if (n === o) return;
      previous.value = o;
      animating.value = true;
      setTimeout(() => {
        current.value = n;
        previous.value = null;
        animating.value = false;
      }, 400);
    });

    return { current, previous, animating };
  },
  template: `
    <span class="flip-cell" :class="{ 'flip-cell--sep': value === '/' || value === ':' || value === '-' }">
      <template v-if="value === '/' || value === ':' || value === '-'">{{ value }}</template>
      <template v-else>
        <span v-if="animating" class="flip-cell__char flip-cell__char--old">{{ previous }}</span>
        <span v-if="animating" class="flip-cell__char flip-cell__char--new">{{ value }}</span>
        <span v-if="!animating" class="flip-cell__char">{{ current }}</span>
      </template>
    </span>
  `,
});

const FlipRow = defineComponent({
  name: "FlipRow",
  components: { FlipCell },
  props: { text: { type: String, required: true } },
  template: `
    <span class="flip-row">
      <FlipCell v-for="(c, i) in text.split('')" :key="i" :value="c" />
    </span>
  `,
});

/* =========================================================
 *  Widget components
 * ========================================================= */

const NoteWidget = defineComponent({
  props: { widget: Object },
  emits: ["delete", "update"],
  setup(props, { emit }) {
    const editing = ref(false);
    const draft = ref(props.widget.payload.text || "");
    const save = async () => {
      await api.patchWidget(props.widget.id, { payload: { ...props.widget.payload, text: draft.value } });
      editing.value = false;
      emit("update");
    };
    return { editing, draft, save };
  },
  template: `
    <div class="widget widget--note">
      <div class="widget__header">
        <span class="widget__label">Note</span>
        <span class="widget__type">NOTE</span>
      </div>
      <div v-if="!editing" class="widget__body" @click="editing = true">
        {{ widget.payload.text || 'tap to add text…' }}
      </div>
      <textarea v-else v-model="draft" class="textarea" rows="3"></textarea>
      <div class="widget__actions">
        <button v-if="editing" class="btn btn--primary" @click="save">Save</button>
        <button class="widget__delete" @click="$emit('delete')">Delete</button>
      </div>
    </div>
  `,
});

const CounterWidget = defineComponent({
  components: { FlipRow },
  props: { widget: Object },
  emits: ["delete", "update"],
  setup(props, { emit }) {
    const value = ref(Number(props.widget.payload.value || 0));
    const label = computed(() => props.widget.payload.label || "Counter");
    const padded = computed(() => String(Math.abs(value.value)).padStart(3, "0"));

    const change = async (delta) => {
      value.value += delta;
      await api.patchWidget(props.widget.id, {
        payload: { ...props.widget.payload, value: value.value },
      });
      emit("update");
    };

    return { value, label, padded, change };
  },
  template: `
    <div class="widget widget--counter">
      <div class="widget__header">
        <span class="widget__label">{{ label }}</span>
        <span class="widget__type">COUNTER</span>
      </div>
      <div class="widget__body">
        <FlipRow :text="padded" />
      </div>
      <div class="widget__actions">
        <button class="widget__btn" @click="change(-1)">−</button>
        <button class="widget__btn" @click="change(1)">+</button>
        <button class="widget__delete" @click="$emit('delete')">Delete</button>
      </div>
    </div>
  `,
});

const DateReminderWidget = defineComponent({
  components: { FlipRow },
  props: { widget: Object },
  emits: ["delete", "update"],
  setup(props, { emit }) {
    const today = new Date().toISOString().slice(0, 10);
    const label = computed(() => props.widget.payload.label || "Last done");
    const date = ref(props.widget.payload.date || today);
    const editing = ref(false);
    const draftDate = ref(date.value);
    const draftLabel = ref(label.value);

    const formatted = computed(() => {
      if (!date.value) return "--/--/----";
      const [y, m, d] = date.value.split("-");
      return `${d}/${m}/${y}`;
    });

    const daysAgo = computed(() => {
      if (!date.value) return "";
      const d = new Date(date.value);
      const now = new Date();
      const diff = Math.floor((now - d) / (1000 * 60 * 60 * 24));
      if (diff === 0) return "TODAY";
      if (diff < 0)   return `IN ${Math.abs(diff)}D`;
      return `${diff}D AGO`;
    });

    const markNow = async () => {
      date.value = new Date().toISOString().slice(0, 10);
      await api.patchWidget(props.widget.id, {
        payload: { ...props.widget.payload, date: date.value },
      });
      emit("update");
    };

    const save = async () => {
      date.value = draftDate.value;
      await api.patchWidget(props.widget.id, {
        payload: { ...props.widget.payload, label: draftLabel.value, date: draftDate.value },
      });
      editing.value = false;
      emit("update");
    };

    return { label, date, editing, draftDate, draftLabel, formatted, daysAgo, markNow, save };
  },
  template: `
    <div class="widget widget--date">
      <div class="widget__header">
        <span class="widget__label">{{ label }}</span>
        <span class="widget__type">DATE · {{ daysAgo }}</span>
      </div>
      <div v-if="!editing" class="widget__body">
        <FlipRow :text="formatted" />
      </div>
      <div v-else class="stack">
        <input v-model="draftLabel" class="input" placeholder="Label" />
        <input v-model="draftDate" type="date" class="input" />
      </div>
      <div class="widget__actions">
        <button v-if="!editing" class="btn btn--panel" @click="markNow">Mark now</button>
        <button v-if="!editing" class="btn btn--ghost" @click="editing = true">Edit</button>
        <button v-if="editing"  class="btn btn--primary" @click="save">Save</button>
        <button class="widget__delete" @click="$emit('delete')">Delete</button>
      </div>
    </div>
  `,
});

const LocationWidget = defineComponent({
  props: { widget: Object },
  emits: ["delete", "update"],
  setup(props, { emit }) {
    const lat = computed(() => props.widget.payload.lat);
    const lng = computed(() => props.widget.payload.lng);
    const capturedAt = computed(() => props.widget.payload.captured_at);
    const label = computed(() => props.widget.payload.label || "Last seen");
    const busy = ref(false);
    const error = ref("");

    const fmt = (n) => (n == null ? "—" : Number(n).toFixed(5));

    const mapsUrl = computed(() =>
      lat.value != null && lng.value != null
        ? `https://maps.google.com/?q=${lat.value},${lng.value}`
        : null
    );

    const capture = async () => {
      error.value = "";
      if (!navigator.geolocation) {
        error.value = "GEOLOCATION UNSUPPORTED";
        return;
      }
      busy.value = true;
      try {
        const pos = await new Promise((res, rej) =>
          navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 15000 })
        );
        await api.patchWidget(props.widget.id, {
          payload: {
            ...props.widget.payload,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            captured_at: new Date().toISOString(),
          },
        });
        emit("update");
      } catch (e) {
        error.value = e.message ? e.message.toUpperCase() : "CAPTURE FAILED";
      } finally {
        busy.value = false;
      }
    };

    return { lat, lng, capturedAt, label, busy, error, mapsUrl, fmt, capture };
  },
  template: `
    <div class="widget widget--location">
      <div class="widget__header">
        <span class="widget__label">{{ label }}</span>
        <span class="widget__type">LOCATION</span>
      </div>
      <div class="widget__body">
        <a v-if="mapsUrl" :href="mapsUrl" target="_blank" class="widget__coords">
          <span class="widget__coord-line"><span class="widget__coord-label">LAT</span>{{ fmt(lat) }}</span>
          <span class="widget__coord-line"><span class="widget__coord-label">LNG</span>{{ fmt(lng) }}</span>
        </a>
        <div v-else class="widget__coords label--panel">NO FIX</div>
        <div class="widget__crosshair"></div>
      </div>
      <div v-if="error" class="label--panel" style="color: var(--accent)">{{ error }}</div>
      <div class="widget__actions">
        <button class="btn btn--panel" :disabled="busy" @click="capture">
          {{ busy ? 'Locking…' : 'Capture here' }}
        </button>
        <button class="widget__delete" @click="$emit('delete')">Delete</button>
      </div>
    </div>
  `,
});

const WidgetHost = defineComponent({
  components: { NoteWidget, CounterWidget, DateReminderWidget, LocationWidget },
  props: { widget: Object },
  emits: ["delete", "update"],
  setup(props, { emit }) {
    const editingTitle = ref(false);
    const draftTitle = ref(props.widget.payload.title || "");

    const saveTitle = async () => {
      await api.patchWidget(props.widget.id, {
        payload: { ...props.widget.payload, title: draftTitle.value },
      });
      editingTitle.value = false;
      emit("update");
    };

    const startEditTitle = () => {
      draftTitle.value = props.widget.payload.title || "";
      editingTitle.value = true;
    };

    const onTitleKeydown = (e) => {
      if (e.key === "Enter") saveTitle();
      if (e.key === "Escape") editingTitle.value = false;
    };

    return { editingTitle, draftTitle, saveTitle, startEditTitle, onTitleKeydown };
  },
  template: `
    <div class="widget-host">
      <div class="widget__title-row">
        <span v-if="!editingTitle"
              class="widget__title"
              :class="{ 'widget__title--empty': !widget.payload.title }"
              @click="startEditTitle">
          {{ widget.payload.title || 'Add title…' }}
        </span>
        <input v-else
               v-model="draftTitle"
               class="widget__title-input"
               placeholder="Widget title…"
               @blur="saveTitle"
               @keydown="onTitleKeydown"
               v-focus />
      </div>
      <NoteWidget         v-if="widget.type === 'NOTE'"               :widget="widget" @delete="$emit('delete')" @update="$emit('update')" />
      <CounterWidget      v-else-if="widget.type === 'COUNTER'"       :widget="widget" @delete="$emit('delete')" @update="$emit('update')" />
      <DateReminderWidget v-else-if="widget.type === 'DATE_REMINDER'" :widget="widget" @delete="$emit('delete')" @update="$emit('update')" />
      <LocationWidget     v-else-if="widget.type === 'LOCATION'"      :widget="widget" @delete="$emit('delete')" @update="$emit('update')" />
    </div>
  `,
});

/* =========================================================
 *  Group tree (sidebar)
 * ========================================================= */
const GroupTree = defineComponent({
  name: "GroupTree",
  props: {
    nodes: Array,
    activeId: { type: [Number, null], default: null },
    root: { type: Boolean, default: false },
  },
  emits: ["select"],
  template: `
    <div class="group-tree">
      <div v-if="root"
        class="group-tree__node"
        :class="{ 'group-tree__node--active': activeId === null }"
        @click="$emit('select', null)"
      >
        <span class="group-tree__toggle">/</span>
        <span>All items</span>
      </div>
      <template v-for="node in nodes" :key="node.id">
        <div
          class="group-tree__node"
          :class="{ 'group-tree__node--active': activeId === node.id }"
          @click="$emit('select', node.id)"
        >
          <span class="group-tree__toggle">{{ node.children && node.children.length ? '+' : '·' }}</span>
          <span>{{ node.name }}</span>
        </div>
        <div class="group-tree__children" v-if="node.children && node.children.length">
          <GroupTree :nodes="node.children" :activeId="activeId" @select="(id) => $emit('select', id)" />
        </div>
      </template>
    </div>
  `,
});

/* =========================================================
 *  Screens
 * ========================================================= */

function findGroupNode(id, nodes) {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children?.length) {
      const found = findGroupNode(id, n.children);
      if (found) return found;
    }
  }
  return null;
}

function subtreeIds(node) {
  const ids = new Set();
  (function walk(n) { ids.add(n.id); n.children?.forEach(walk); })(node);
  return ids;
}

function tileSizeClass(tile) {
  // stable pseudo-random from id — same tile always gets same size
  const seed = (tile.kind === 'group' ? tile.id : tile.id + 9973) * 2654435761;
  const h = Math.abs(seed ^ (seed >>> 16)) % 20;
  if (h < 7)  return 'tile--wide';  // 35%
  if (h < 12) return 'tile--tall';  // 25%
  return '';                         // 40% square
}

const TileCard = defineComponent({
  props: { tile: Object },
  setup(props) {
    const activeIdx = ref(0);
    let timer = null;

    onMounted(() => {
      if (props.tile.thumbnails.length > 1) {
        // stagger start so tiles don't all flip at the same time
        const stagger = (props.tile.id * 1237) % 10000;
        setTimeout(() => {
          activeIdx.value = (activeIdx.value + 1) % props.tile.thumbnails.length;
          timer = setInterval(() => {
            activeIdx.value = (activeIdx.value + 1) % props.tile.thumbnails.length;
          }, 10000);
        }, stagger);
      }
    });

    onBeforeUnmount(() => { if (timer) clearInterval(timer); });

    return { activeIdx };
  },
  template: `
    <a class="tile" :class="[tile.sizeClass, { 'tile--item': tile.kind === 'item' }]" :href="tile.href">
      <img v-for="(thumb, i) in tile.thumbnails" :key="i"
           class="tile__bg" :class="{ 'tile__bg--active': i === activeIdx }"
           :src="'/images/' + thumb" />
      <div class="tile__overlay"></div>
      <div class="tile__name">{{ tile.name }}</div>
      <span v-if="tile.kind === 'group'" class="tile__count" :class="{ 'tile__count--zero': tile.count === 0 }">{{ tile.count }}</span>
    </a>
  `,
});

const CatalogueScreen = defineComponent({
  components: { GroupTree, TileCard },
  setup() {
    const items = ref([]);
    const loading = ref(false);
    const drawerOpen = ref(false);
    const activeGroupId = computed(() => route.params.group_id ?? null);

    const directChildren = computed(() => {
      if (activeGroupId.value === null) return store.groups;
      const node = findGroupNode(activeGroupId.value, store.groups);
      return node?.children ?? [];
    });

    const breadcrumb = computed(() => {
      const crumbs = [];
      if (activeGroupId.value === null) return crumbs;
      let g = store.groupsFlat.find(x => x.id === activeGroupId.value);
      while (g) {
        crumbs.unshift({ id: g.id, name: g.name });
        g = store.groupsFlat.find(x => x.id === g.parent_id);
      }
      return crumbs;
    });

    const tileData = computed(() => {
      const tiles = [];
      for (const g of directChildren.value) {
        const node = findGroupNode(g.id, store.groups);
        const ids = node ? subtreeIds(node) : new Set([g.id]);
        const gItems = items.value.filter(i => ids.has(i.group_id));
        tiles.push({ kind: 'group', id: g.id, href: '#/g/' + g.id, name: g.name, count: gItems.length,
          thumbnails: gItems.slice(0, 5).map(i => i.image_path),
          sizeClass: tileSizeClass({ kind: 'group', id: g.id }) });
      }
      for (const item of items.value.filter(i => i.group_id === activeGroupId.value)) {
        tiles.push({ kind: 'item', id: item.id, href: '#/item/' + item.id, name: item.title,
          thumbnails: item.image_path ? [item.image_path] : [],
          sizeClass: tileSizeClass({ kind: 'item', id: item.id }) });
      }
      return tiles;
    });

    async function load() {
      loading.value = true;
      try {
        const params = activeGroupId.value ? { group_id: activeGroupId.value, scope: "subtree" } : {};
        items.value = await api.items(params);
      } finally {
        loading.value = false;
      }
    }

    function selectGroup(id) {
      drawerOpen.value = false;
      if (id == null) navigate("#/");
      else navigate(`#/g/${id}`);
    }

    async function eraseAll() {
      if (!confirm("Delete ALL items? This cannot be undone.")) return;
      await api.deleteAllItems();
      drawerOpen.value = false;
      await load();
    }

    onMounted(load);
    watch(() => route.params.group_id, load);

    return { items, loading, drawerOpen, activeGroupId, directChildren, breadcrumb, tileData, selectGroup, eraseAll, store };
  },
  template: `
    <div>
      <div class="row row--between" style="margin-bottom: var(--s-4)">
        <div class="tile-breadcrumb">
          <a class="tile-breadcrumb__seg" href="#/">All</a>
          <template v-for="seg in breadcrumb" :key="seg.id">
            <span class="tile-breadcrumb__sep">›</span>
            <a class="tile-breadcrumb__seg tile-breadcrumb__seg--active" :href="'#/g/' + seg.id">{{ seg.name }}</a>
          </template>
        </div>
        <button class="icon-btn" @click="drawerOpen = true">☰</button>
      </div>

      <div v-if="loading" class="empty"><span class="spinner"></span> loading</div>

      <template v-else-if="tileData.length > 0">
        <div class="tile-grid">
          <TileCard v-for="td in tileData" :key="td.kind + td.id" :tile="td" />
        </div>
      </template>

      <template v-else>
        <div class="empty">
          <div class="empty__mark">∅</div>
          <div>No items yet in this scope.</div>
          <div style="margin-top: var(--s-4)">
            <a href="#/add" class="btn btn--primary btn--chunky">Add first item</a>
          </div>
        </div>
      </template>

      <div v-if="drawerOpen" class="sheet-overlay" @click.self="drawerOpen = false">
        <div class="sheet">
          <div class="sheet__title">Browse by group</div>
          <GroupTree :nodes="store.groups" :activeId="activeGroupId" :root="true" @select="selectGroup" />
          <div class="sheet__actions">
            <a href="#/groups" class="btn btn--ghost" @click="drawerOpen = false">Manage groups</a>
            <button class="btn btn--ghost" @click="drawerOpen = false">Close</button>
          </div>
          <div style="margin-top: var(--s-4); border-top: 1px solid var(--rule); padding-top: var(--s-4)">
            <button class="btn btn--block btn--danger" @click="eraseAll">Erase all items</button>
          </div>
        </div>
      </div>
    </div>
  `,
});

const ItemScreen = defineComponent({
  components: { WidgetHost },
  setup() {
    const item = ref(null);
    const loading = ref(true);
    const addingWidget = ref(false);
    const editingItem = ref(false);
    const draftTitle = ref("");
    const draftGroupId = ref("");
    const saving = ref(false);
    const id = computed(() => route.params.id);
    const breadcrumb = computed(() => item.value?.group_id ? groupPath(item.value.group_id) : "");

    async function load() {
      loading.value = true;
      try {
        item.value = await api.item(id.value);
      } finally {
        loading.value = false;
      }
    }

    function openEdit() {
      draftTitle.value = item.value.title;
      draftGroupId.value = item.value.group_id ?? "";
      editingItem.value = true;
    }

    async function saveEdit() {
      saving.value = true;
      try {
        await api.patchItem(id.value, {
          title: draftTitle.value.trim(),
          group_id: draftGroupId.value === "" ? null : Number(draftGroupId.value),
        });
        editingItem.value = false;
        await load();
        await store.refreshGroups();
      } finally {
        saving.value = false;
      }
    }

    async function removeWidget(w) {
      await api.deleteWidget(w.id);
      await load();
    }

    async function addWidget(type) {
      const defaults = {
        NOTE:          { title: "", text: "" },
        COUNTER:       { title: "", label: "Counter", value: 0 },
        DATE_REMINDER: { title: "", label: "Last done", date: new Date().toISOString().slice(0, 10) },
        LOCATION:      { title: "", label: "Last seen" },
      };
      await api.createWidget(id.value, { type, payload: defaults[type] });
      addingWidget.value = false;
      await load();
    }

    async function deleteItem() {
      if (!confirm("Delete this item?")) return;
      await api.deleteItem(id.value);
      navigate("#/");
    }

    onMounted(load);
    watch(id, load);

    return { item, loading, id, addingWidget, editingItem, draftTitle, draftGroupId, saving,
             breadcrumb, load, openEdit, saveEdit, removeWidget, addWidget, deleteItem, store };
  },
  template: `
    <div v-if="loading" class="empty"><span class="spinner"></span> loading</div>
    <div v-else-if="!item" class="empty">Not found</div>
    <div v-else>
      <img class="item-hero" :src="'/images/' + item.image_path" :alt="item.title" />
      <div class="item-head">
        <div class="item-head__breadcrumb" v-if="breadcrumb">{{ breadcrumb }}</div>
        <div class="item-head__title-row">
          <div class="item-head__title">{{ item.title }}</div>
          <button class="btn btn--ghost btn--sm" @click="openEdit">Edit</button>
        </div>
        <div class="item-head__caption" v-if="item.caption">{{ item.caption }}</div>
      </div>

      <div class="widget-stack">
        <WidgetHost
          v-for="w in item.widgets"
          :key="w.id"
          :widget="w"
          @delete="removeWidget(w)"
          @update="load"
        />
      </div>

      <div style="margin-top: var(--s-5)" class="stack">
        <button class="btn btn--block btn--panel" @click="addingWidget = true">+ Add widget</button>
        <button class="btn btn--block btn--ghost" @click="deleteItem">Delete item</button>
      </div>

      <div v-if="addingWidget" class="sheet-overlay" @click.self="addingWidget = false">
        <div class="sheet">
          <div class="sheet__title">New widget</div>
          <div class="stack">
            <button class="btn btn--block btn--panel" @click="addWidget('NOTE')">Note</button>
            <button class="btn btn--block btn--panel" @click="addWidget('COUNTER')">Counter</button>
            <button class="btn btn--block btn--panel" @click="addWidget('DATE_REMINDER')">Date reminder</button>
            <button class="btn btn--block btn--panel" @click="addWidget('LOCATION')">Location</button>
          </div>
          <div class="sheet__actions">
            <button class="btn btn--ghost" @click="addingWidget = false">Cancel</button>
          </div>
        </div>
      </div>

      <div v-if="editingItem" class="sheet-overlay" @click.self="editingItem = false">
        <div class="sheet">
          <div class="sheet__title">Edit item</div>
          <div class="stack">
            <div class="field">
              <label>Title</label>
              <input v-model="draftTitle" class="input" placeholder="Item title" v-focus />
            </div>
            <div class="field">
              <label>Group</label>
              <select v-model="draftGroupId" class="select">
                <option value="">— Root (no group) —</option>
                <option v-for="g in store.groupsFlat" :key="g.id" :value="g.id">{{ g.path }}</option>
              </select>
            </div>
          </div>
          <div class="sheet__actions">
            <button class="btn btn--primary" :disabled="saving || !draftTitle.trim()" @click="saveEdit">
              {{ saving ? 'Saving…' : 'Save' }}
            </button>
            <button class="btn btn--ghost" @click="editingItem = false">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  `,
});

const AddScreen = defineComponent({
  setup() {
    const title = ref("");
    const groupId = ref(route.params.group_id || "");
    const file = ref(null);
    const preview = ref(null);
    const busy = ref(false);
    const error = ref("");

    function pickFile(e) {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      file.value = f;
      const reader = new FileReader();
      reader.onload = () => { preview.value = reader.result; };
      reader.readAsDataURL(f);
    }

    async function submit() {
      if (!file.value || !title.value.trim()) {
        error.value = "Title and image are required.";
        return;
      }
      busy.value = true;
      error.value = "";
      try {
        const item = await api.createItem({
          title: title.value.trim(),
          group_id: groupId.value || null,
          image: file.value,
        });
        navigate(`#/item/${item.id}`);
      } catch (e) {
        error.value = e.message;
      } finally {
        busy.value = false;
      }
    }

    return { title, groupId, file, preview, busy, error, pickFile, submit, store };
  },
  template: `
    <div>
      <h1 style="margin-bottom: var(--s-5)">New entry</h1>

      <div class="field">
        <label>Photo</label>
        <div class="search-preview">
          <img v-if="preview" :src="preview" />
          <span v-else>tap below to capture</span>
          <div class="search-preview__grid"></div>
        </div>
        <div class="row" style="margin-top: var(--s-3); gap: var(--s-2)">
          <label class="btn btn--panel btn--block" style="text-align:center">
            Open camera
            <input type="file" accept="image/*" capture="environment" @change="pickFile" hidden />
          </label>
          <label class="btn btn--ghost btn--block" style="text-align:center">
            Gallery
            <input type="file" accept="image/*" @change="pickFile" hidden />
          </label>
        </div>
      </div>

      <div class="field">
        <label>Title</label>
        <input v-model="title" class="input" placeholder="e.g. Garden rose bush" />
      </div>

      <div class="field">
        <label>Group (optional)</label>
        <select v-model="groupId" class="select">
          <option value="">— Root (no group) —</option>
          <option v-for="g in store.groupsFlat" :key="g.id" :value="g.id">{{ g.path }}</option>
        </select>
      </div>

      <div v-if="error" class="label" style="color: var(--accent); margin-bottom: var(--s-3)">{{ error }}</div>

      <button class="btn btn--primary btn--block btn--chunky" :disabled="busy" @click="submit">
        {{ busy ? 'Indexing…' : 'Save & index' }}
      </button>

      <div v-if="busy" class="empty"><span class="spinner"></span> captioning and embedding via Gemini</div>
    </div>
  `,
});

const SearchScreen = defineComponent({
  setup() {
    const mode = computed(() => (route.name === "check" ? "check" : "recall"));
    const scopeGroupId = ref(route.params.group_id ?? null);
    const imageData = ref(null);
    const file = ref(null);
    const text = ref("");
    const showText = ref(false);
    const results = ref([]);
    const busy = ref(false);
    const error = ref("");
    const searched = ref(false);

    const scopeLabel = computed(() => {
      if (!scopeGroupId.value) return "All items";
      return store.groupsFlat.find(g => g.id === scopeGroupId.value)?.path || "";
    });

    function pickFile(e) {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      file.value = f;
      const reader = new FileReader();
      reader.onload = () => { imageData.value = reader.result; };
      reader.readAsDataURL(f);
    }

    async function run() {
      if (!imageData.value && !text.value.trim()) {
        error.value = "Provide an image, some text, or both.";
        return;
      }
      busy.value = true;
      error.value = "";
      searched.value = false;
      try {
        const res = await api.search({
          image: imageData.value || null,
          text: text.value.trim() || null,
          scope_group_id: scopeGroupId.value || null,
          top_k: 10,
        });
        results.value = res;
        searched.value = true;
      } catch (e) {
        error.value = e.message;
      } finally {
        busy.value = false;
      }
    }

    const threshold = 0.55;
    const bestScore = computed(() => (results.value[0]?.score ?? 0));
    const found = computed(() => bestScore.value >= threshold);

    return {
      mode, scopeGroupId, imageData, text, showText, results, busy, error, searched,
      scopeLabel, pickFile, run, bestScore, found, threshold, store,
    };
  },
  template: `
    <div>
      <h1 style="margin-bottom: var(--s-2)">
        {{ mode === 'check' ? 'Do I have this?' : 'Search' }}
      </h1>
      <div class="label" style="margin-bottom: var(--s-5)">
        {{ mode === 'check' ? 'Scoped duplicate check' : 'Snap or type — or both' }}
      </div>

      <div class="search-hero">
        <div class="search-preview">
          <img v-if="imageData" :src="imageData" />
          <span v-else>no image</span>
          <div class="search-preview__grid"></div>
        </div>

        <div class="row" style="gap: var(--s-2)">
          <label class="btn btn--panel btn--block" style="text-align:center">
            Snap
            <input type="file" accept="image/*" capture="environment" @change="pickFile" hidden />
          </label>
          <label class="btn btn--ghost btn--block" style="text-align:center">
            Upload
            <input type="file" accept="image/*" @change="pickFile" hidden />
          </label>
        </div>

        <div>
          <button v-if="!showText" class="btn btn--ghost btn--block" @click="showText = true">+ refine with text</button>
          <div v-else class="search-refine">
            <input v-model="text" class="input" placeholder="e.g. old italian coin" />
          </div>
        </div>

        <div class="search-scope">
          <span>Scope</span>
          <select v-model="scopeGroupId" class="select" style="width: 60%">
            <option :value="null">All items</option>
            <option v-for="g in store.groupsFlat" :key="g.id" :value="g.id">{{ g.path }}</option>
          </select>
        </div>

        <button class="btn btn--primary btn--block btn--chunky" :disabled="busy" @click="run">
          {{ busy ? 'Searching…' : 'Search' }}
        </button>
      </div>

      <div v-if="error" class="label" style="color: var(--accent); margin-top: var(--s-4)">{{ error }}</div>

      <div v-if="busy" class="empty"><span class="spinner"></span> embedding query</div>

      <div v-if="!busy && searched && mode === 'check'" class="found-banner" :class="{ 'found-banner--miss': !found }" style="margin-top: var(--s-5)">
        <span class="label label--panel">Result</span>
        <span class="found-banner__status">{{ found ? 'FOUND' : 'NOT FOUND' }}</span>
      </div>

      <div v-if="!busy && results.length > 0" style="margin-top: var(--s-5)">
        <h3 style="margin-bottom: var(--s-3)">Top matches</h3>
        <div class="catalogue">
          <a v-for="item in results" :key="item.id" class="card" :href="'#/item/' + item.id">
            <img class="card__img" :src="'/images/' + item.image_path" :alt="item.title" />
            <div class="card__meta">
              <div class="card__title">{{ item.title }}</div>
              <div class="card__score mono">{{ (item.score * 100).toFixed(1) }}%</div>
            </div>
          </a>
        </div>
      </div>

      <div v-if="!busy && searched && results.length === 0" class="empty" style="margin-top: var(--s-5)">
        <div class="empty__mark">∅</div>
        <div>Nothing in this scope.</div>
      </div>
    </div>
  `,
});

const GroupManageTree = defineComponent({
  name: "GroupManageTree",
  props: { nodes: Array },
  emits: ["remove"],
  template: `
    <div>
      <template v-for="node in nodes" :key="node.id">
        <div class="group-tree__node" style="justify-content: space-between; padding-right: var(--s-3)">
          <div style="display:flex; align-items:center; gap: var(--s-2)">
            <span class="group-tree__toggle">{{ node.children && node.children.length ? '+' : '·' }}</span>
            <span style="font-size:13px">{{ node.name }}</span>
          </div>
          <button class="btn btn--ghost" style="padding: 2px 10px; font-size:11px" @click="$emit('remove', node.id)">Delete</button>
        </div>
        <div class="group-tree__children" v-if="node.children && node.children.length">
          <GroupManageTree :nodes="node.children" @remove="(id) => $emit('remove', id)" />
        </div>
      </template>
    </div>
  `,
});

const GroupsScreen = defineComponent({
  components: { GroupTree, GroupManageTree },
  setup() {
    const newName = ref("");
    const parentId = ref("");
    const busy = ref(false);
    const error = ref("");

    async function create() {
      if (!newName.value.trim()) return;
      busy.value = true;
      error.value = "";
      try {
        await api.createGroup({ name: newName.value.trim(), parent_id: parentId.value || null });
        newName.value = "";
        parentId.value = "";
        await store.refreshGroups();
      } catch (e) {
        error.value = e.message;
      } finally {
        busy.value = false;
      }
    }

    async function remove(id) {
      if (!confirm("Delete this group? Items inside will move to root.")) return;
      await api.deleteGroup(id);
      await store.refreshGroups();
    }

    return { newName, parentId, busy, error, create, remove, store };
  },
  template: `
    <div>
      <h1 style="margin-bottom: var(--s-5)">Groups</h1>

      <div class="stack" style="margin-bottom: var(--s-6)">
        <div class="field">
          <label>Name</label>
          <input v-model="newName" class="input" placeholder="New group name" />
        </div>
        <div class="field">
          <label>Parent (optional)</label>
          <select v-model="parentId" class="select">
            <option value="">— Root —</option>
            <option v-for="g in store.groupsFlat" :key="g.id" :value="g.id">{{ g.path }}</option>
          </select>
        </div>
        <button class="btn btn--primary btn--block" :disabled="busy" @click="create">Create group</button>
        <div v-if="error" class="label" style="color: var(--accent)">{{ error }}</div>
      </div>

      <h3 style="margin-bottom: var(--s-3)">Existing groups</h3>
      <div v-if="store.groups.length === 0" class="empty">No groups yet.</div>
      <div v-else class="group-tree" style="border: 1px solid var(--rule)">
        <GroupManageTree :nodes="store.groups" @remove="remove" />
      </div>
    </div>
  `,
});

/* =========================================================
 *  Root App
 * ========================================================= */
const App = defineComponent({
  components: { CatalogueScreen, ItemScreen, AddScreen, SearchScreen, GroupsScreen },
  setup() {
    onMounted(async () => {
      syncRoute();
      window.addEventListener("hashchange", syncRoute);
      await store.refreshGroups();
    });
    onBeforeUnmount(() => window.removeEventListener("hashchange", syncRoute));

    const screen = computed(() => {
      switch (route.name) {
        case "item":      return "ItemScreen";
        case "add":       return "AddScreen";
        case "search":    return "SearchScreen";
        case "check":     return "SearchScreen";
        case "groups":    return "GroupsScreen";
        default:          return "CatalogueScreen";
      }
    });

    const activeTab = computed(() => {
      if (route.name === "add") return "add";
      if (route.name === "search" || route.name === "check") return "search";
      if (route.name === "groups") return "groups";
      return "catalogue";
    });

    return { screen, route, activeTab, store };
  },
  template: `
    <div class="app-shell">
      <header class="topbar">
        <div class="topbar__brand">Visual Memory</div>
        <div class="topbar__actions">
          <a class="icon-btn" href="#/search" title="Search">⌕</a>
          <a class="icon-btn" href="#/add" title="Add">+</a>
        </div>
      </header>

      <main class="content">
        <component :is="screen" :key="route.name + JSON.stringify(route.params)"></component>
      </main>

      <nav class="bottom-nav">
        <a class="bottom-nav__item" :class="{ 'bottom-nav__item--active': activeTab === 'catalogue' }" href="#/">Catalogue</a>
        <a class="bottom-nav__item" :class="{ 'bottom-nav__item--active': activeTab === 'search' }"    href="#/search">Search</a>
        <a class="bottom-nav__item" :class="{ 'bottom-nav__item--active': activeTab === 'add' }"       href="#/add">New</a>
        <a class="bottom-nav__item" :class="{ 'bottom-nav__item--active': activeTab === 'groups' }"    href="#/groups">Groups</a>
      </nav>
    </div>
  `,
});

const vueApp = createApp(App);
vueApp.directive("focus", { mounted: (el) => el.focus() });
vueApp.mount("#app");
