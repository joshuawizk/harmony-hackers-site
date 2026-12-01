import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";
import { hasSupabaseConfig, supabaseAnonKey, supabaseUrl } from "./supabase-config.js";

const supabase = hasSupabaseConfig() ? createClient(supabaseUrl, supabaseAnonKey) : null;
const state = { tracks: [], playlists: [], queue: [], index: -1, shuffle: false, repeat: false };

const audio = document.querySelector("#audio-player");
const player = document.querySelector("#music-player");
const playButton = document.querySelector("#play-button");
const progressBar = document.querySelector("#progress-bar");
const volumeControl = document.querySelector("#volume-control");
const searchInput = document.querySelector("#music-search");
const genreFilter = document.querySelector("#genre-filter");

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function cardMarkup(track, index, compact = false) {
  const cover = track.artwork_url
    ? `<img src="${escapeHTML(track.artwork_url)}" alt="Cover artwork for ${escapeHTML(track.title)}" loading="lazy">`
    : '<span class="music-artwork-mark" aria-hidden="true">HH</span>';
  const release = track.release_date
    ? new Date(`${track.release_date}T00:00:00`).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" })
    : "Recently added";
  const duration = Number.isFinite(Number(track.duration_seconds)) && Number(track.duration_seconds) > 0
    ? formatTime(Number(track.duration_seconds))
    : "Stream";

  return `<article class="${compact ? "music-mini-card" : "music-song-card"}">
    <button class="music-artwork-button" type="button" data-track-index="${index}" ${track.audio_url ? "" : 'disabled'}>
      ${cover}<span class="music-card-play" aria-hidden="true">▶</span>
    </button>
    <div class="music-song-info">
      <h3>${escapeHTML(track.title)}</h3>
      <p>${escapeHTML(track.artist)}</p>
      <small>${escapeHTML(release)} · ${duration}</small>
    </div>
  </article>`;
}

function setSectionMarkup(id, tracks, emptyMessage, compact = false) {
  const element = document.querySelector(`#${id}`);
  if (!element) return;
  element.innerHTML = tracks.length
    ? tracks.map((track) => cardMarkup(track, state.tracks.indexOf(track), compact)).join("")
    : `<p class="music-hub-empty">${escapeHTML(emptyMessage)}</p>`;
}

function applyFilters() {
  const search = searchInput.value.trim().toLowerCase();
  const genre = genreFilter.value;
  const filtered = state.tracks.filter((track) => {
    const matchesSearch = !search
      || track.title?.toLowerCase().includes(search)
      || track.artist?.toLowerCase().includes(search);
    const matchesGenre = !genre || track.genre === genre;
    return matchesSearch && matchesGenre;
  });
  setSectionMarkup("all-music", filtered, "No songs match these filters.");
}

async function recordStream(track) {
  if (!supabase) return;
  await supabase.rpc("record_music_stream", { track_id: track.id }).catch((error) => {
    console.error("Unable to record a stream.", error);
  });
}

async function signedAssetUrl(path) {
  const { data, error } = await supabase.storage.from("music-assets").createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

async function playTrack(index) {
  const track = state.tracks[index];
  if (!track?.audio_url) return;
  state.index = index;
  if (state.queue.length === 0) state.queue = state.tracks.filter((item) => item.audio_url);
  player.hidden = false;
  document.querySelector("#player-title").textContent = track.title;
  document.querySelector("#player-artist").textContent = track.artist;
  const cover = document.querySelector("#player-cover");
  if (track.artwork_url) {
    cover.style.backgroundImage = `url("${track.artwork_url.replace(/"/g, "%22")}")`;
    cover.textContent = "";
  } else {
    cover.style.backgroundImage = "";
    cover.textContent = "HH";
  }
  audio.src = track.audio_url;
  try {
    await audio.play();
    await recordStream(track);
  } catch (error) {
    console.error("Unable to start playback.", error);
  }
}

function moveTrack(offset) {
  if (state.tracks.length === 0) return;
  if (state.shuffle) {
    const candidates = state.tracks.map((_, index) => index).filter((index) => index !== state.index && state.tracks[index].audio_url);
    if (candidates.length) playTrack(candidates[Math.floor(Math.random() * candidates.length)]);
    return;
  }
  const playable = state.tracks.map((_, index) => index).filter((index) => state.tracks[index].audio_url);
  if (!playable.length) return;
  const position = playable.indexOf(state.index);
  const nextPosition = position < 0 ? 0 : (position + offset + playable.length) % playable.length;
  playTrack(playable[nextPosition]);
}

function bindPlayerEvents() {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-track-index]");
    if (button) playTrack(Number(button.dataset.trackIndex));
  });
  playButton.addEventListener("click", () => {
    if (!audio.src) return;
    if (audio.paused) audio.play().catch((error) => console.error("Unable to resume playback.", error));
    else audio.pause();
  });
  document.querySelector("#previous-button").addEventListener("click", () => moveTrack(-1));
  document.querySelector("#next-button").addEventListener("click", () => moveTrack(1));
  document.querySelector("#shuffle-button").addEventListener("click", (event) => {
    state.shuffle = !state.shuffle;
    event.currentTarget.classList.toggle("active", state.shuffle);
  });
  document.querySelector("#repeat-button").addEventListener("click", (event) => {
    state.repeat = !state.repeat;
    event.currentTarget.classList.toggle("active", state.repeat);
  });
  progressBar.addEventListener("input", () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = (Number(progressBar.value) / 100) * audio.duration;
  });
  volumeControl.addEventListener("input", () => { audio.volume = Number(volumeControl.value); });
  audio.volume = Number(volumeControl.value);
  audio.addEventListener("play", () => { playButton.textContent = "PAUSE"; });
  audio.addEventListener("pause", () => { playButton.textContent = "PLAY"; });
  audio.addEventListener("timeupdate", () => {
    progressBar.value = audio.duration ? String((audio.currentTime / audio.duration) * 100) : "0";
    document.querySelector("#current-time").textContent = formatTime(audio.currentTime);
  });
  audio.addEventListener("loadedmetadata", () => {
    document.querySelector("#duration-time").textContent = formatTime(audio.duration);
  });
  audio.addEventListener("ended", () => {
    if (state.repeat) {
      audio.currentTime = 0;
      audio.play().catch((error) => console.error("Unable to repeat playback.", error));
    } else {
      moveTrack(1);
    }
  });
  searchInput.addEventListener("input", applyFilters);
  genreFilter.addEventListener("change", applyFilters);
}

async function loadContent() {
  if (!supabase) {
    document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty">Music setup is not complete. Configure Supabase to publish tracks.</p>';
    return;
  }
  const [musicResult, playlistResult, artistResult] = await Promise.all([
    supabase.from("music_tracks").select("*").eq("is_published", true).order("created_at", { ascending: false }),
    supabase.from("playlists").select("*").eq("is_featured", true).order("created_at", { ascending: false }),
    supabase.from("artists").select("*").order("name", { ascending: true })
  ]);

  if (musicResult.error) {
    console.error("Unable to load the music hub.", musicResult.error);
    document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty" role="alert">Music could not be loaded right now. Please try again later.</p>';
    return;
  }
  state.tracks = await Promise.all((musicResult.data || []).map(async (track) => ({
    ...track,
    audio_url: track.audio_path ? await signedAssetUrl(track.audio_path) : track.audio_url,
    artwork_url: track.artwork_path ? await signedAssetUrl(track.artwork_path) : track.artwork_url
  })));
  state.queue = state.tracks.filter((track) => track.audio_url);

  const genres = [...new Set(state.tracks.map((track) => track.genre).filter(Boolean))].sort();
  genreFilter.insertAdjacentHTML("beforeend", genres.map((genre) => `<option value="${escapeHTML(genre)}">${escapeHTML(genre)}</option>`).join(""));

  const featured = state.tracks.filter((track) => track.is_featured);
  const popular = [...state.tracks].sort((a, b) => Number(b.stream_count || 0) - Number(a.stream_count || 0));
  setSectionMarkup("featured-music", featured.length ? featured : state.tracks.slice(0, 4), "No featured releases yet.");
  setSectionMarkup("latest-music", state.tracks.slice(0, 8), "New music is on the way.");
  setSectionMarkup("popular-music", popular.slice(0, 8), "Popular songs will appear here.");
  setSectionMarkup("all-music", state.tracks, "No published songs yet.");

  const artists = new Map();
  state.tracks.forEach((track) => {
    const artist = track.artist?.trim();
    if (artist) artists.set(artist, (artists.get(artist) || 0) + 1);
  });
  const artistElement = document.querySelector("#artist-music");
  const artistRows = artistResult.error ? [] : (artistResult.data || []);
  const names = artists.size ? [...artists.keys()] : artistRows.map((artist) => artist.name);
  artistElement.innerHTML = names.length
    ? names.map((name) => {
        const count = artists.get(name) || 0;
        const row = artistRows.find((artist) => artist.name === name);
        const art = row?.artwork_url
          ? `<img src="${escapeHTML(row.artwork_url)}" alt="${escapeHTML(name)}">`
          : `<span>${escapeHTML(name.slice(0, 1).toUpperCase())}</span>`;
        return `<article class="music-artist-card">${art}<div><h3>${escapeHTML(name)}</h3><p>${count} ${count === 1 ? "release" : "releases"}</p></div></article>`;
      }).join("")
    : '<p class="music-hub-empty">Artist collections will appear here.</p>';

  const playlistElement = document.querySelector("#featured-playlists");
  const playlists = playlistResult.error ? [] : (playlistResult.data || []);
  playlistElement.innerHTML = playlists.length
    ? playlists.map((playlist) => `<article class="music-playlist-card"><div class="music-playlist-art">HH</div><h3>${escapeHTML(playlist.name)}</h3><p>${escapeHTML(playlist.description || "Harmony Hackers selection")}</p></article>`).join("")
    : '<p class="music-hub-empty">Featured playlists will appear here.</p>';
}

bindPlayerEvents();
loadContent().catch((error) => {
  console.error("Unable to connect to the Harmony Hackers music service.", error);
  document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty" role="alert">Music could not be loaded right now. Please try again later.</p>';
});
