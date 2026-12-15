const STORAGE_KEYS = {
  theories: "conspiracidia-theories",
  profile: "conspiracidia-profile"
};

const categoryData = [
  { name: "All theories", icon: "✳" },
  { name: "Games", icon: "🎮" },
  { name: "Aliens", icon: "👽" },
  { name: "History", icon: "🏛️" },
  { name: "Science", icon: "🔬" },
  { name: "Movies & Series", icon: "🎬" },
  { name: "Unsolved Mysteries", icon: "🕵️" },
  { name: "World Events", icon: "🌍" },
  { name: "Community Theories", icon: "📢" }
];

const day = 24 * 60 * 60 * 1000;
const starterTheories = [
  {
    id: "fortnite-time-loop",
    title: "Fortnite’s island is caught in a time loop",
    category: "Games",
    author: "MysteryHunter",
    createdAt: new Date(Date.now() - day * 2).toISOString(),
    views: 3421,
    likes: 812,
    liked: false,
    trending: true,
    description: "What if every new season isn’t a new beginning, but another cycle? The island keeps rebuilding itself, familiar landmarks return in changed forms, and the Zero Point seems to remember every version. Maybe the loop is the story.",
    sources: [],
    tags: ["fortnite", "time loop", "games"]
  },
  {
    id: "numbers-stations",
    title: "The numbers stations that still whisper",
    category: "Unsolved Mysteries",
    author: "SignalSeeker",
    createdAt: new Date(Date.now() - day * 4).toISOString(),
    views: 2186,
    likes: 496,
    liked: false,
    trending: true,
    description: "For decades, shortwave listeners have reported broadcasts of repeating numbers and strange tones. Many have likely been coded transmissions, but the unanswered question is how many are still active—and who is listening on the other end?",
    sources: [
      "https://www.numbers-stations.com/",
      "https://www.smithsonianmag.com/history/what-are-numbers-stations-180962429/"
    ],
    tags: ["radio", "codes", "mystery"]
  },
  {
    id: "library-of-alexandria",
    title: "Did the Library of Alexandria live on in secret?",
    category: "History",
    author: "ArchiveFox",
    createdAt: new Date(Date.now() - day * 7).toISOString(),
    views: 1640,
    likes: 374,
    liked: false,
    trending: false,
    description: "The famous library was lost over centuries, not in one single fire. Some stories imagine its scrolls scattered into private collections across the Mediterranean. The evidence is thin, but tracing how knowledge moved between ancient cities is a mystery all its own.",
    sources: [
      "https://www.britannica.com/topic/Library-of-Alexandria",
      "https://www.worldhistory.org/Library_of_Alexandria/"
    ],
    tags: ["ancient history", "lost knowledge"]
  },
  {
    id: "moon-movie-set",
    title: "A film set hidden in a very familiar galaxy",
    category: "Movies & Series",
    author: "FrameByFrame",
    createdAt: new Date(Date.now() - day * 11).toISOString(),
    views: 1287,
    likes: 291,
    liked: false,
    trending: false,
    description: "A playful look at how movie myths grow: unusual lighting, curious shadows, and behind-the-scenes details can make a convincing story. Let’s compare the popular claims with what cameras and film crews can actually do.",
    sources: [],
    tags: ["film", "pop culture", "moon"]
  }
];

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    setStatus("Your browser couldn’t save this change. Check available local storage.");
  }
}

let theories = readStorage(STORAGE_KEYS.theories, null);
if (!Array.isArray(theories)) {
  theories = starterTheories;
  writeStorage(STORAGE_KEYS.theories, theories);
}
let profile = readStorage(STORAGE_KEYS.profile, null);
if (!profile || typeof profile.name !== "string") profile = null;
let selectedCategory = "All theories";
let openTheoryId = null;
let pendingPublish = false;

const categoryList = document.querySelector("#categoryList");
const theoryGrid = document.querySelector("#theoryGrid");
const emptyState = document.querySelector("#emptyState");
const searchInput = document.querySelector("#searchInput");
const sortSelect = document.querySelector("#sortSelect");
const theoryDialog = document.querySelector("#theoryDialog");
const publishDialog = document.querySelector("#publishDialog");
const profileDialog = document.querySelector("#profileDialog");
const statusMessage = document.createElement("p");
statusMessage.className = "sr-only";
statusMessage.setAttribute("role", "status");
statusMessage.setAttribute("aria-live", "polite");
document.body.append(statusMessage);

function setStatus(message) {
  statusMessage.textContent = message;
}

function escapeText(value) {
  return String(value ?? "");
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function safeWebUrl(value, image = false) {
  try {
    const url = new URL(value);
    if (image && url.protocol !== "https:") return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function displayDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function formatCount(count) {
  return new Intl.NumberFormat(undefined, { notation: count >= 1000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(count);
}

function categoryCount(name) {
  if (name === "All theories") return theories.length;
  if (name === "Community Theories") return theories.filter((theory) => theory.isCommunity).length;
  return theories.filter((theory) => theory.category === name).length;
}

function renderCategories() {
  categoryList.replaceChildren();
  for (const category of categoryData) {
    const button = makeElement("button", `category-button${selectedCategory === category.name ? " active" : ""}`);
    button.type = "button";
    button.setAttribute("aria-pressed", String(selectedCategory === category.name));
    button.dataset.category = category.name;
    button.append(makeElement("span", "category-icon", category.icon));
    button.append(makeElement("span", "", category.name));
    button.append(makeElement("span", "category-count", String(categoryCount(category.name)).padStart(2, "0")));
    categoryList.append(button);
  }
}

function searchableText(theory) {
  return [theory.title, theory.category, theory.author, theory.description, ...(theory.tags || [])].join(" ").toLowerCase();
}

function getVisibleTheories() {
  const query = searchInput.value.trim().toLowerCase();
  let visible = theories.filter((theory) => {
    const categoryMatches = selectedCategory === "All theories"
      || (selectedCategory === "Community Theories" ? theory.isCommunity : theory.category === selectedCategory);
    return categoryMatches && (!query || searchableText(theory).includes(query));
  });
  if (sortSelect.value === "newest") {
    visible = visible.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } else if (sortSelect.value === "liked") {
    visible = visible.sort((a, b) => b.likes - a.likes);
  } else {
    visible = visible.sort((a, b) => Number(b.trending) - Number(a.trending) || b.likes - a.likes);
  }
  return visible;
}

function makeTheoryCard(theory) {
  const card = makeElement("article", "theory-card");
  card.dataset.theoryId = theory.id;
  const openButton = makeElement("button", "card-open");
  openButton.type = "button";
  openButton.dataset.openId = theory.id;
  openButton.setAttribute("aria-label", `Read theory: ${escapeText(theory.title)}`);

  const top = makeElement("div", "card-topline");
  top.append(makeElement("span", "category-pill", theory.category));
  if (theory.trending) {
    const trending = makeElement("span", "trending-pill");
    trending.append(makeElement("span", "", "↗"), document.createTextNode("TRENDING"));
    top.append(trending);
  }
  openButton.append(top);
  openButton.append(makeElement("h3", "", theory.title));
  const excerpt = makeElement("p", "card-excerpt", theory.description);
  openButton.append(excerpt);

  if (theory.tags?.length) {
    const tags = makeElement("div", "card-tags");
    theory.tags.slice(0, 3).forEach((tag) => tags.append(makeElement("span", "tag", `#${tag}`)));
    openButton.append(tags);
  }
  card.append(openButton);

  const bottom = makeElement("div", "card-bottom");
  const author = makeElement("div", "author-line");
  const initials = escapeText(theory.author).trim().slice(0, 1).toUpperCase() || "?";
  author.append(makeElement("span", "author-avatar", initials));
  author.append(makeElement("span", "", ""));
  author.lastChild.append(makeElement("strong", "", theory.author), document.createTextNode(` · ${displayDate(theory.createdAt)}`));
  bottom.append(author);

  const metrics = makeElement("div", "card-metrics");
  metrics.append(makeElement("span", "", `◉ ${formatCount(theory.views)}`));
  const likeButton = makeElement("button", `metric-like${theory.liked ? " liked" : ""}`);
  likeButton.type = "button";
  likeButton.dataset.likeId = theory.id;
  likeButton.setAttribute("aria-label", `${theory.liked ? "Unlike" : "Like"} ${theory.title}`);
  likeButton.setAttribute("aria-pressed", String(Boolean(theory.liked)));
  likeButton.append(makeElement("span", "", theory.liked ? "♥" : "♡"), document.createTextNode(` ${formatCount(theory.likes)}`));
  metrics.append(likeButton);
  bottom.append(metrics);
  card.append(bottom);
  return card;
}

function renderTheories() {
  const visible = getVisibleTheories();
  theoryGrid.replaceChildren(...visible.map(makeTheoryCard));
  emptyState.hidden = visible.length > 0;
  document.querySelector("#theoryCount").textContent = String(theories.length).padStart(2, "0");
  const subtitle = document.querySelector("#feedSubtitle");
  subtitle.textContent = searchInput.value.trim()
    ? `${visible.length} ${visible.length === 1 ? "result" : "results"} for “${searchInput.value.trim()}”`
    : selectedCategory === "All theories"
      ? "Big questions, curious minds, and theories worth a closer look."
      : `${visible.length} ${visible.length === 1 ? "theory" : "theories"} filed under ${selectedCategory}.`;
  document.querySelector("#feedTitle").firstChild.textContent = `${selectedCategory === "All theories" ? "Fresh from the rabbit hole" : selectedCategory} `;
  const activeFilters = document.querySelector("#activeFilters");
  activeFilters.textContent = searchInput.value.trim() ? `SEARCHING: ${searchInput.value.trim()}` : "";
  renderCategories();
}

function saveTheories() {
  writeStorage(STORAGE_KEYS.theories, theories);
  renderTheories();
}

function addSafeImage(container, value, className) {
  const url = safeWebUrl(value, true);
  if (!url) return;
  const image = document.createElement("img");
  image.className = className;
  image.src = url;
  image.alt = "Theory illustration";
  image.referrerPolicy = "no-referrer";
  image.addEventListener("error", () => image.remove(), { once: true });
  container.append(image);
}

function openTheory(theory) {
  openTheoryId = theory.id;
  theory.views = (Number(theory.views) || 0) + 1;
  saveTheories();

  renderTheoryDetail(theory);
  theoryDialog.showModal();
}

function renderTheoryDetail(theory) {
  const detail = document.querySelector("#theoryDetail");
  detail.replaceChildren();
  const kicker = makeElement("div", "detail-kicker");
  kicker.append(makeElement("span", "category-pill", theory.category));
  if (theory.trending) kicker.append(makeElement("span", "trending-pill", "↗ TRENDING"));
  detail.append(kicker);
  detail.append(makeElement("h2", "detail-title", theory.title));
  const meta = makeElement("div", "detail-meta");
  meta.append(makeElement("strong", "", theory.author), document.createTextNode(` · ${displayDate(theory.createdAt)} · ◉ ${formatCount(theory.views)} views`));
  detail.append(meta);
  addSafeImage(detail, theory.image, "detail-image");
  detail.append(makeElement("div", "detail-description", theory.description));

  if (theory.tags?.length) {
    const tags = makeElement("div", "detail-tags");
    theory.tags.forEach((tag) => tags.append(makeElement("span", "tag", `#${tag}`)));
    detail.append(tags);
  }

  const validSources = (theory.sources || []).map((source) => ({ source, url: safeWebUrl(source) })).filter(({ url }) => url);
  if (validSources.length) {
    const sources = makeElement("section", "detail-sources");
    sources.append(makeElement("h3", "", "Sources & evidence"));
    const list = document.createElement("ul");
    validSources.forEach(({ source, url }) => {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = source;
      const item = document.createElement("li");
      item.append(link);
      list.append(item);
    });
    sources.append(list);
    detail.append(sources);
  }

  const actions = makeElement("div", "detail-actions");
  const likeButton = makeElement("button", `button ${theory.liked ? "button-dark" : "button-accent"}`);
  likeButton.type = "button";
  likeButton.dataset.detailLikeId = theory.id;
  likeButton.textContent = `${theory.liked ? "♥ Liked" : "♡ Like this theory"} · ${formatCount(theory.likes)}`;
  actions.append(likeButton, makeElement("span", "", `◉ ${formatCount(theory.views)} views`));
  detail.append(actions);
}

function openPublish() {
  if (!profile) {
    pendingPublish = true;
    openProfile();
    return;
  }
  publishDialog.showModal();
  publishDialog.querySelector('[name="title"]').focus();
}

function openProfile() {
  const nameInput = profileDialog.querySelector('[name="displayName"]');
  nameInput.value = profile?.name || "";
  document.querySelector("#profileTitle").textContent = profile ? "Your profile" : "Create your profile";
  document.querySelector("#signOutButton").hidden = !profile;
  profileDialog.showModal();
  nameInput.focus();
}

function toggleLike(id) {
  const theory = theories.find((item) => item.id === id);
  if (!theory) return;
  theory.liked = !theory.liked;
  theory.likes = Math.max(0, (Number(theory.likes) || 0) + (theory.liked ? 1 : -1));
  saveTheories();
  if (openTheoryId === id && theoryDialog.open) {
    renderTheoryDetail(theory);
  }
  setStatus(`${theory.liked ? "Liked" : "Unliked"} ${theory.title}.`);
}

categoryList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  selectedCategory = button.dataset.category;
  renderTheories();
});

theoryGrid.addEventListener("click", (event) => {
  const likeButton = event.target.closest("[data-like-id]");
  if (likeButton) {
    event.stopPropagation();
    toggleLike(likeButton.dataset.likeId);
    return;
  }
  const openButton = event.target.closest("[data-open-id]");
  if (openButton) {
    const theory = theories.find((item) => item.id === openButton.dataset.openId);
    if (theory) openTheory(theory);
    return;
  }
  const card = event.target.closest("[data-theory-id]");
  if (card) {
    const theory = theories.find((item) => item.id === card.dataset.theoryId);
    if (theory) openTheory(theory);
  }
});

theoryGrid.addEventListener("pointermove", (event) => {
  const card = event.target.closest(".theory-card");
  if (!card) return;
  const bounds = card.getBoundingClientRect();
  card.style.setProperty("--pointer-x", `${event.clientX - bounds.left}px`);
  card.style.setProperty("--pointer-y", `${event.clientY - bounds.top}px`);
});

theoryGrid.addEventListener("pointerout", (event) => {
  const card = event.target.closest(".theory-card");
  if (card && !card.contains(event.relatedTarget)) {
    card.style.removeProperty("--pointer-x");
    card.style.removeProperty("--pointer-y");
  }
});

document.querySelector("#theoryDetail").addEventListener("click", (event) => {
  const button = event.target.closest("[data-detail-like-id]");
  if (button) toggleLike(button.dataset.detailLikeId);
});

searchInput.addEventListener("input", renderTheories);
sortSelect.addEventListener("change", renderTheories);
document.querySelectorAll("#publishButton, #heroPublishButton, #sidebarPublishButton, #emptyPublishButton").forEach((button) => {
  button.addEventListener("click", openPublish);
});
document.querySelector("#profileButton").addEventListener("click", openProfile);

document.querySelector("#publishForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!profile) {
    publishDialog.close();
    openPublish();
    return;
  }
  const form = event.currentTarget;
  const formData = new FormData(form);
  const image = String(formData.get("image") || "").trim();
  if (image && !safeWebUrl(image, true)) {
    form.elements.image.setCustomValidity("Use a valid HTTPS image URL.");
    form.elements.image.reportValidity();
    form.elements.image.addEventListener("input", () => form.elements.image.setCustomValidity(""), { once: true });
    return;
  }
  const sources = String(formData.get("sources") || "").split(/\r?\n/).map((source) => source.trim()).filter((source) => safeWebUrl(source));
  const tags = String(formData.get("tags") || "").split(",").map((tag) => tag.trim().replace(/^#/, "").slice(0, 30)).filter(Boolean).slice(0, 8);
  const theory = {
    id: `community-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: String(formData.get("title")).trim(),
    category: String(formData.get("category")),
    author: profile.name,
    createdAt: new Date().toISOString(),
    views: 0,
    likes: 0,
    liked: false,
    trending: false,
    isCommunity: true,
    description: String(formData.get("description")).trim(),
    sources,
    tags,
    ...(image ? { image: safeWebUrl(image, true) } : {})
  };
  theories.unshift(theory);
  saveTheories();
  form.reset();
  publishDialog.close();
  selectedCategory = "All theories";
  searchInput.value = "";
  sortSelect.value = "newest";
  renderTheories();
  setStatus("Your theory was published.");
  openTheory(theory);
});

document.querySelector("#profileForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = String(new FormData(event.currentTarget).get("displayName") || "").trim();
  if (!name) return;
  profile = { name };
  writeStorage(STORAGE_KEYS.profile, profile);
  document.querySelector("#profileButton").textContent = name.slice(0, 1).toUpperCase();
  document.querySelector("#profileButton").setAttribute("aria-label", `Profile: ${name}`);
  profileDialog.close();
  setStatus(`Profile saved as ${name}.`);
  if (pendingPublish) {
    pendingPublish = false;
    openPublish();
  }
});

document.querySelector("#signOutButton").addEventListener("click", () => {
  profile = null;
  pendingPublish = false;
  try {
    localStorage.removeItem(STORAGE_KEYS.profile);
  } catch {
    setStatus("Your browser couldn’t update the saved profile.");
  }
  document.querySelector("#profileButton").textContent = "👤";
  document.querySelector("#profileButton").setAttribute("aria-label", "Create a profile");
  profileDialog.close();
});

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => document.querySelector(`#${button.dataset.close}`).close());
});
document.querySelectorAll("dialog.modal").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.target.matches("input, textarea, select")) {
    event.preventDefault();
    searchInput.focus();
  }
});

if (profile) {
  document.querySelector("#profileButton").textContent = profile.name.slice(0, 1).toUpperCase();
  document.querySelector("#profileButton").setAttribute("aria-label", `Profile: ${profile.name}`);
}
renderTheories();
