import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";
import { facebookMessengerUrl, hasSupabaseConfig, supabaseAnonKey, supabaseUrl } from "./supabase-config.js";

const status = document.querySelector("#admin-status");
const loginPanel = document.querySelector("#login-panel");
const workspace = document.querySelector("#admin-workspace");
const logoutButton = document.querySelector("#logout-button");
const loginForm = document.querySelector("#login-form");
const recoveryPanel = document.querySelector("#password-reset-panel");
const recoveryForm = document.querySelector("#password-reset-form");
const forgotPasswordButton = document.querySelector("#forgot-password-button");
const musicForm = document.querySelector("#music-form");
const eventForm = document.querySelector("#event-form");
const state = { supabase: null, music: [], events: [], messages: [], contactChannel: null };
const contactInbox = document.querySelector("#contact-inbox-list");
const contactInboxStatus = document.querySelector("#contact-inbox-status");
const contactStatusFilter = document.querySelector("#contact-status-filter");
const messengerSetupNote = document.querySelector("#messenger-setup-note");
let messengerPageUrl = "";
let isPasswordRecovery = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery"
  || new URLSearchParams(window.location.search).get("type") === "recovery";

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function setContactInboxStatus(message, isError = false) {
  contactInboxStatus.textContent = message;
  contactInboxStatus.classList.toggle("error", isError);
}

function validateMessengerPageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && ["m.me", "facebook.com", "www.facebook.com"].includes(url.hostname)
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function escapeAdminText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function showLogin() {
  loginPanel.hidden = false;
  recoveryPanel.hidden = true;
  workspace.hidden = true;
  logoutButton.hidden = true;
}

function showPasswordReset() {
  loginPanel.hidden = true;
  recoveryPanel.hidden = false;
  workspace.hidden = true;
  logoutButton.hidden = true;
}

function showWorkspace() {
  loginPanel.hidden = true;
  recoveryPanel.hidden = true;
  workspace.hidden = false;
  logoutButton.hidden = false;
}

function isWebUrl(value, optional = false) {
  if (optional && value === "") return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function validateUrls(form, names) {
  for (const name of names) {
    const field = form.elements.namedItem(name);
    const value = field.value.trim();
    field.setCustomValidity(isWebUrl(value, !field.required) ? "" : "Enter an http or https URL.");
  }
  return form.reportValidity();
}

function readForm(form, names) {
  const values = Object.fromEntries(names.map((name) => [
    name,
    form.elements.namedItem(name)?.type === "checkbox"
      ? form.elements.namedItem(name).checked
      : String(new FormData(form).get(name) || "").trim()
  ]));
  for (const name of ["audio_url", "artwork_url", "image_url", "audio_path", "artwork_path", "image_path"]) {
    if (name in values && values[name] === "") values[name] = null;
  }
  if ("event_date" in values && values.event_date === "") values.event_date = null;
  if ("release_date" in values && values.release_date === "") values.release_date = null;
  if ("duration_seconds" in values) {
    values.duration_seconds = values.duration_seconds === "" ? null : Number(values.duration_seconds);
  }
  for (const name of ["album_name", "genre", "description", "lyrics"]) {
    if (name in values && values[name] === "") values[name] = null;
  }
  return values;
}

const assetTypes = {
  audio_file: {
    folder: "audio",
    column: "audio_path",
    urlColumn: "audio_url",
    mimeTypes: new Set(["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/x-wav", "audio/aac", "audio/flac"])
  },
  artwork_file: {
    folder: "artwork",
    column: "artwork_path",
    urlColumn: "artwork_url",
    mimeTypes: new Set(["image/jpeg", "image/png", "image/webp"])
  },
  image_file: {
    folder: "events",
    column: "image_path",
    urlColumn: "image_url",
    mimeTypes: new Set(["image/jpeg", "image/png", "image/webp"])
  }
};

async function uploadSelectedAssets(form, values, inputNames) {
  const uploadedPaths = [];
  const files = [];
  for (const inputName of inputNames) {
    const input = form.elements.namedItem(inputName);
    const file = input.files[0];
    const rule = assetTypes[inputName];
    if (!file) {
      if (values[rule.urlColumn]) values[rule.column] = null;
      continue;
    }
    if (!rule.mimeTypes.has(file.type)) {
      setStatus(`Choose a supported file type for ${inputName.replace("_", " ")}.`, true);
      return { ok: false, uploadedPaths };
    }
    if (file.size > 50 * 1024 * 1024) {
      setStatus("Each uploaded file must be 50 MB or smaller.", true);
      return { ok: false, uploadedPaths };
    }
    files.push({ inputName, file, rule });
  }

  for (const { file, rule } of files) {
    const extension = file.name.split(".").pop().toLowerCase();
    const path = `${rule.folder}/${window.crypto.randomUUID()}.${extension}`;
    try {
      const { error } = await state.supabase.storage.from("music-assets").upload(path, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false
      });
      if (error) throw error;
      uploadedPaths.push(path);
      values[rule.column] = path;
      values[rule.urlColumn] = null;
    } catch (error) {
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await state.supabase.storage.from("music-assets").remove(uploadedPaths);
        if (cleanupError) console.error("Unable to clean up files after a failed upload.", cleanupError);
      }
      return { ok: false, uploadedPaths: [], error };
    }
  }
  return { ok: true, uploadedPaths };
}

function resetForm(form, defaultButtonText) {
  form.reset();
  delete form.dataset.editId;
  form.querySelector('button[type="submit"]').innerHTML = `${defaultButtonText} <span>↗</span>`;
  form.querySelector(".admin-cancel").hidden = true;
}

function startEditing(form, item, names, buttonText) {
  form.dataset.editId = item.id;
  names.forEach((name) => {
    const field = form.elements.namedItem(name);
    if (!field) return;
    if (field.type === "checkbox") field.checked = item[name] === true;
    else field.value = item[name] || "";
  });
  form.querySelector('button[type="submit"]').textContent = `SAVE ${buttonText}`;
  form.querySelector(".admin-cancel").hidden = false;
  form.elements.namedItem(names[0]).focus();
}

function createItem(title, detail, id, type) {
  const row = document.createElement("div");
  row.className = "admin-item";
  const text = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = title;
  const subtitle = document.createElement("small");
  subtitle.textContent = detail;
  text.append(name, subtitle);

  const actions = document.createElement("div");
  actions.className = "admin-item-actions";
  for (const action of ["edit", "delete"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = action;
    button.dataset.id = id;
    button.dataset.type = type;
    button.textContent = action.toUpperCase();
    actions.append(button);
  }
  row.append(text, actions);
  return row;
}

function renderLists() {
  const musicList = document.querySelector("#admin-music-list");
  const eventList = document.querySelector("#admin-event-list");
  const searchInput = document.querySelector("#admin-music-search");
  const search = searchInput?.value.trim().toLowerCase() || "";
  const filteredMusic = state.music.filter((track) =>
    !search
      || track.title?.toLowerCase().includes(search)
      || track.artist?.toLowerCase().includes(search)
  );
  musicList.replaceChildren(...filteredMusic.map((track) => createItem(
    track.title,
    `${track.artist}${track.is_featured ? " · Featured" : ""}${track.is_published ? "" : " · Unpublished"} · ${Number(track.stream_count || 0)} streams`,
    track.id,
    "music"
  )));
  eventList.replaceChildren(...state.events.map((event) => createItem(
    event.title, `${event.event_date || "Date by arrangement"} · ${event.location}`, event.id, "events"
  )));
  const artistNames = new Set(state.music.map((track) => track.artist?.trim()).filter(Boolean));
  const totalStreams = state.music.reduce((sum, track) => sum + Number(track.stream_count || 0), 0);
  const popular = [...state.music].sort((a, b) => Number(b.stream_count || 0) - Number(a.stream_count || 0))[0];
  const analytics = document.querySelector("#music-analytics");
  analytics.innerHTML = `
    <article><strong>${state.music.length}</strong><span>Total songs</span></article>
    <article><strong>${artistNames.size}</strong><span>Total artists</span></article>
    <article><strong>${totalStreams}</strong><span>Total streams</span></article>
    <article><strong>${popular ? escapeAdminText(popular.title) : "—"}</strong><span>Most played</span></article>
  `;
}

function createContactMessageCard(message) {
  const card = document.createElement("article");
  card.className = "admin-message";

  const heading = document.createElement("div");
  heading.className = "admin-message-heading";
  const sender = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = message.name;
  const email = document.createElement("a");
  email.href = `mailto:${message.email}`;
  email.textContent = message.email;
  sender.append(name, email);

  const metadata = document.createElement("div");
  metadata.className = "admin-message-meta";
  const statusBadge = document.createElement("span");
  statusBadge.className = `admin-message-badge status-${message.status}`;
  statusBadge.textContent = message.status;
  const received = document.createElement("time");
  received.dateTime = message.created_at;
  const receivedDate = new Date(message.created_at);
  received.textContent = Number.isNaN(receivedDate.getTime())
    ? message.created_at
    : receivedDate.toLocaleString();
  metadata.append(statusBadge, received);
  heading.append(sender, metadata);

  const body = document.createElement("p");
  body.className = "admin-message-body";
  body.textContent = message.message;

  const actions = document.createElement("div");
  actions.className = "admin-message-actions";
  const emailReply = document.createElement("a");
  emailReply.className = "admin-inbox-button";
  const emailParams = new URLSearchParams({
    subject: "Re: Harmony Hackers enquiry",
    body: `Hi ${message.name},\n\nThank you for reaching out to Harmony Hackers.\n\n\n\n---\nYour message:\n${message.message}`
  });
  emailReply.href = `mailto:${message.email}?${emailParams.toString()}`;
  emailReply.textContent = "REPLY BY EMAIL";
  actions.append(emailReply);

  if (messengerPageUrl) {
    const messengerReply = document.createElement("a");
    messengerReply.className = "admin-inbox-button";
    messengerReply.href = messengerPageUrl;
    messengerReply.target = "_blank";
    messengerReply.rel = "noopener noreferrer";
    messengerReply.textContent = "OPEN MESSENGER";
    actions.append(messengerReply);
  }

  const statusLabel = document.createElement("label");
  statusLabel.className = "admin-message-status";
  statusLabel.append(document.createTextNode("STATUS"));
  const statusSelect = document.createElement("select");
  statusSelect.dataset.messageStatus = message.id;
  for (const value of ["new", "read", "replied", "closed"]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value[0].toUpperCase() + value.slice(1);
    option.selected = message.status === value;
    statusSelect.append(option);
  }
  statusLabel.append(statusSelect);
  actions.append(statusLabel);

  const deleteButton = document.createElement("button");
  deleteButton.className = "admin-inbox-button admin-inbox-delete";
  deleteButton.type = "button";
  deleteButton.dataset.deleteMessage = message.id;
  deleteButton.textContent = "DELETE";
  actions.append(deleteButton);

  card.append(heading, body, actions);
  return card;
}

function renderContactMessages() {
  contactInbox.replaceChildren(...state.messages.map(createContactMessageCard));
  if (state.messages.length === 0) {
    const empty = document.createElement("p");
    empty.className = "admin-inbox-empty";
    empty.textContent = "No messages match this filter.";
    contactInbox.append(empty);
  }
}

async function loadContactMessages() {
  setContactInboxStatus("Loading contact messages…");
  let request = state.supabase
    .from("contact_messages")
    .select("id,name,email,message,status,created_at,replied_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (contactStatusFilter.value !== "all") request = request.eq("status", contactStatusFilter.value);

  const { data, error } = await request;
  if (error) {
    console.error("Unable to load contact messages.", error);
    const missingTable = error.code === "42P01" || error.code === "PGRST205";
    setContactInboxStatus(
      missingTable
        ? "The contact inbox is not set up yet. Run the latest supabase-schema.sql in your Supabase SQL Editor."
        : `Could not load contact messages: ${error.message}`,
      true
    );
    return false;
  }
  state.messages = data;
  renderContactMessages();
  setContactInboxStatus(`${data.length} message${data.length === 1 ? "" : "s"} loaded.`);
  return true;
}

function startContactRealtime() {
  if (state.contactChannel) return;
  state.contactChannel = state.supabase
    .channel("admin-contact-inbox")
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "contact_messages"
    }, () => {
      loadContactMessages().then((loaded) => {
        if (loaded) setContactInboxStatus("New message received. Inbox is up to date.");
      }).catch((error) => {
        console.error("Unable to refresh the inbox after a new message.", error);
        setContactInboxStatus("A new message arrived, but the inbox could not refresh. Use Refresh.", true);
      });
    })
    .subscribe((channelStatus) => {
      if (channelStatus === "CHANNEL_ERROR" || channelStatus === "TIMED_OUT") {
        setContactInboxStatus("Live updates are unavailable. Use Refresh to check for new messages.", true);
      }
    });
}

function stopContactRealtime() {
  if (!state.contactChannel) return;
  const channel = state.contactChannel;
  state.contactChannel = null;
  state.supabase.removeChannel(channel).then((result) => {
    if (result !== "ok") console.error("Unable to remove the contact inbox realtime channel.", result);
  }).catch((error) => {
    console.error("Unable to remove the contact inbox realtime channel.", error);
  });
}

async function updateContactMessageStatus(id, nextStatus) {
  const { error } = await state.supabase
    .from("contact_messages")
    .update({
      status: nextStatus,
      replied_at: nextStatus === "replied" ? new Date().toISOString() : null
    })
    .eq("id", id);
  if (error) {
    console.error("Unable to update contact message status.", error);
    setContactInboxStatus(`Could not update message: ${error.message}`, true);
    return;
  }
  await loadContactMessages();
}

async function handleContactInboxAction(event) {
  const statusSelect = event.target.closest("select[data-message-status]");
  if (statusSelect) {
    await updateContactMessageStatus(statusSelect.dataset.messageStatus, statusSelect.value);
    return;
  }
  const deleteButton = event.target.closest("button[data-delete-message]");
  if (!deleteButton) return;
  const id = deleteButton.dataset.deleteMessage;
  if (!window.confirm("Delete this contact message? This cannot be undone.")) return;
  const { error } = await state.supabase.from("contact_messages").delete().eq("id", id);
  if (error) {
    console.error("Unable to delete contact message.", error);
    setContactInboxStatus(`Could not delete message: ${error.message}`, true);
    return;
  }
  await loadContactMessages();
}

async function loadLists() {
  const [musicResult, eventResult] = await Promise.all([
    state.supabase.from("music_tracks").select("*").order("created_at", { ascending: false }),
    state.supabase.from("events").select("*").order("created_at", { ascending: false })
  ]);
  if (musicResult.error || eventResult.error) {
    const error = musicResult.error || eventResult.error;
    console.error("Unable to load admin content.", error);
    setStatus(`Could not load content: ${error.message}`, true);
    return false;
  }
  state.music = musicResult.data;
  state.events = eventResult.data;
  const genreOptions = document.querySelector("#genre-options");
  const genres = [...new Set(state.music.map((track) => track.genre).filter(Boolean))].sort();
  genreOptions.innerHTML = genres.map((genre) => `<option value="${escapeAdminText(genre)}"></option>`).join("");
  renderLists();
  return true;
}

async function authorizeSession(session) {
  if (!session) {
    showLogin();
    return;
  }
  setStatus("Checking admin access…");
  const { data, error } = await state.supabase.rpc("is_site_admin");
  if (error) {
    console.error("Unable to verify admin access.", error);
    await state.supabase.auth.signOut();
    showLogin();
    setStatus(`Could not verify admin access: ${error.message}`, true);
    return;
  }
  if (data !== true) {
    await state.supabase.auth.signOut();
    showLogin();
    setStatus("This account is not authorized to manage site content.", true);
    return;
  }
  showWorkspace();
  const [contentLoaded, inboxLoaded] = await Promise.all([loadLists(), loadContactMessages()]);
  if (contentLoaded) setStatus("You are signed in. Changes publish to the public site.");
  if (inboxLoaded) startContactRealtime();
}

async function saveRecord(form, table, fields, urlFields, fileFields, defaultButtonText) {
  if (!form.reportValidity() || !validateUrls(form, urlFields)) return;
  const values = readForm(form, fields);
  setStatus("Saving changes…");
  const uploads = await uploadSelectedAssets(form, values, fileFields);
  if (!uploads.ok) {
    if (uploads.error) {
      console.error(`Unable to upload assets for ${table}.`, uploads.error);
      setStatus(`Could not upload a file: ${uploads.error.message}`, true);
    }
    return;
  }
  try {
    const request = form.dataset.editId
      ? state.supabase.from(table).update(values).eq("id", form.dataset.editId)
      : state.supabase.from(table).insert(values);
    const { error } = await request;
    if (error) throw error;
  } catch (error) {
    console.error(`Unable to save ${table}.`, error);
    if (uploads.uploadedPaths.length > 0) {
      const { error: cleanupError } = await state.supabase.storage.from("music-assets").remove(uploads.uploadedPaths);
      if (cleanupError) console.error("Unable to clean up uploaded files after a failed content save.", cleanupError);
    }
    setStatus(`Could not save changes: ${error.message}`, true);
    return;
  }
  resetForm(form, defaultButtonText);
  if (await loadLists()) setStatus("Saved and published. Visitors can now see this content.");
}

async function handleListAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { type, id, action } = button.dataset;
  const collection = type === "music" ? state.music : state.events;
  const item = collection.find((entry) => entry.id === id);
  if (!item) return;

  if (action === "edit") {
    if (type === "music") {
      startEditing(musicForm, item, [
        "title", "artist", "album_name", "genre", "release_date", "duration_seconds",
        "description", "lyrics", "listen_url", "audio_url", "artwork_url",
        "audio_path", "artwork_path",
        "is_published", "is_featured"
      ], "MUSIC CHANGES");
    } else {
      startEditing(eventForm, item, ["title", "event_date", "location", "description", "image_url", "image_path"], "EVENT CHANGES");
    }
    return;
  }

  if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
  const table = type === "music" ? "music_tracks" : "events";
  const { error } = await state.supabase.from(table).delete().eq("id", id);
  if (error) {
    console.error(`Unable to delete from ${table}.`, error);
    setStatus(`Could not delete content: ${error.message}`, true);
    return;
  }
  const form = type === "music" ? musicForm : eventForm;
  if (form.dataset.editId === id) resetForm(form, `ADD ${type.toUpperCase()}`);
  if (await loadLists()) setStatus("Content deleted from the public site.");
}

if (!hasSupabaseConfig()) {
  showLogin();
  loginForm.querySelectorAll("input, button").forEach((field) => { field.disabled = true; });
  setStatus("Admin setup is not finished. Add the Supabase project URL and public anon key in supabase-config.js.", true);
} else {
  state.supabase = createClient(supabaseUrl, supabaseAnonKey);
  messengerPageUrl = validateMessengerPageUrl(facebookMessengerUrl);
  messengerSetupNote.hidden = Boolean(messengerPageUrl);
  contactInbox.addEventListener("change", handleContactInboxAction);
  contactInbox.addEventListener("click", handleContactInboxAction);
  contactStatusFilter.addEventListener("change", loadContactMessages);
  document.querySelector("#refresh-contact-inbox").addEventListener("click", loadContactMessages);
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!loginForm.reportValidity()) return;
    setStatus("Signing in…");
    const values = readForm(loginForm, ["email", "password"]);
    const { data, error } = await state.supabase.auth.signInWithPassword(values);
    if (error) {
      console.error("Admin sign-in failed.", error);
      setStatus(`Sign-in failed: ${error.message}`, true);
      return;
    }
    await authorizeSession(data.session);
  });

  forgotPasswordButton.addEventListener("click", async () => {
    const emailField = loginForm.elements.namedItem("email");
    if (!emailField.reportValidity()) return;
    setStatus("Sending password recovery email…");
    const redirectTo = new URL("admin.html", window.location.href).toString();
    const { error } = await state.supabase.auth.resetPasswordForEmail(emailField.value.trim(), { redirectTo });
    if (error) {
      console.error("Unable to send password recovery email.", error);
      setStatus(`Could not send recovery email: ${error.message}`, true);
      return;
    }
    setStatus("Password recovery email sent. Check your inbox and spam folder.");
  });

  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm(recoveryForm, ["password", "confirm_password"]);
    if (values.password !== values.confirm_password) {
      setStatus("The passwords do not match.", true);
      return;
    }
    setStatus("Updating your password…");
    const { error } = await state.supabase.auth.updateUser({ password: values.password });
    if (error) {
      console.error("Unable to update admin password.", error);
      setStatus(`Could not update password: ${error.message}`, true);
      return;
    }
    isPasswordRecovery = false;
    window.history.replaceState(null, "", window.location.pathname);
    const { data, error: sessionError } = await state.supabase.auth.getSession();
    if (sessionError) {
      console.error("Unable to restore the admin session after password reset.", sessionError);
      showLogin();
      setStatus(`Password updated, but sign-in could not be restored: ${sessionError.message}`, true);
      return;
    }
    await authorizeSession(data.session);
  });

  logoutButton.addEventListener("click", async () => {
    const { error } = await state.supabase.auth.signOut();
    if (error) {
      console.error("Admin sign-out failed.", error);
      setStatus(`Could not sign out: ${error.message}`, true);
      return;
    }
    showLogin();
    setStatus("You have signed out.");
  });

  state.supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      isPasswordRecovery = true;
      showPasswordReset();
      setStatus("Choose a new password for your admin account.");
      return;
    }
    if (event === "SIGNED_OUT") {
      showLogin();
      state.music = [];
      state.events = [];
      state.messages = [];
      stopContactRealtime();
      renderLists();
      renderContactMessages();
      setContactInboxStatus("");
    }
  });

  musicForm.addEventListener("input", () => {
    musicForm.querySelectorAll('input[type="url"]').forEach((field) => field.setCustomValidity(""));
  });
  eventForm.addEventListener("input", () => {
    eventForm.querySelectorAll('input[type="url"]').forEach((field) => field.setCustomValidity(""));
  });
  musicForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveRecord(musicForm, "music_tracks", [
      "title", "artist", "album_name", "genre", "release_date", "duration_seconds",
      "description", "lyrics", "listen_url", "audio_url", "artwork_url",
      "audio_path", "artwork_path",
      "is_published", "is_featured"
    ],
      ["listen_url", "audio_url", "artwork_url"], ["audio_file", "artwork_file"], "ADD MUSIC");
  });
  eventForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveRecord(eventForm, "events", ["title", "event_date", "location", "description", "image_url", "image_path"],
      ["image_url"], ["image_file"], "ADD EVENT");
  });
  musicForm.querySelector(".admin-cancel").addEventListener("click", () => resetForm(musicForm, "ADD MUSIC"));
  eventForm.querySelector(".admin-cancel").addEventListener("click", () => resetForm(eventForm, "ADD EVENT"));
  document.querySelector("#admin-music-search").addEventListener("input", renderLists);
  document.querySelector("#admin-music-list").addEventListener("click", handleListAction);
  document.querySelector("#admin-event-list").addEventListener("click", handleListAction);

  state.supabase.auth.getSession().then(({ data, error }) => {
    if (error) {
      console.error("Unable to restore admin session.", error);
      setStatus(`Could not restore admin session: ${error.message}`, true);
      return;
    }
    if (isPasswordRecovery) {
      if (!data.session) {
        showLogin();
        setStatus("This password-reset link is invalid or expired. Request a new one.", true);
        return;
      }
      showPasswordReset();
      setStatus("Choose a new password for your admin account.");
      return;
    }
    authorizeSession(data.session);
  }).catch((error) => {
    console.error("Unable to restore admin session.", error);
    setStatus("Could not restore admin session. Check your connection and reload.", true);
  });
}
