import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";
import { hasSupabaseConfig, supabaseAnonKey, supabaseUrl } from "./supabase-config.js";

const supabase = hasSupabaseConfig() ? createClient(supabaseUrl, supabaseAnonKey) : null;
const state = {
  tracks: [],
  playlists: [],
  featuredPlaylistTrackIds: new Set(),
  activePlaylistTrackIds: null,
  activePlaylistName: "",
  queue: [],
  index: -1,
  shuffle: false,
  repeat: false
};

const audio = document.querySelector("#audio-player");
const player = document.querySelector("#music-player");
const playButton = document.querySelector("#play-button");
const progressBar = document.querySelector("#progress-bar");
const volumeControl = document.querySelector("#volume-control");
const searchInput = document.querySelector("#music-search");
const genreFilter = document.querySelector("#genre-filter");
const artistFilter = document.querySelector("#artist-filter");
const availabilityFilter = document.querySelector("#availability-filter");
const sortFilter = document.querySelector("#sort-filter");
const filterForm = document.querySelector("#music-filters");
const genreCategories = document.querySelector("#genre-categories");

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

function releaseLabel(track) {
  if (!track.release_date) return "Recently added";
  return new Date(`${track.release_date}T00:00:00`).toLocaleDateString("en", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function cardMarkup(track, index) {
  const cover = track.artwork_url
    ? `<img src="${escapeHTML(track.artwork_url)}" alt="Cover artwork for ${escapeHTML(track.title)}" loading="lazy">`
    : '<span class="music-artwork-mark" aria-hidden="true">HH</span>';
  const duration = Number.isFinite(Number(track.duration_seconds)) && Number(track.duration_seconds) > 0
    ? formatTime(Number(track.duration_seconds))
    : "Stream";

  return `<article class="music-song-card">
    <button class="music-artwork-button" type="button" data-track-index="${index}" aria-label="Play ${escapeHTML(track.title)} by ${escapeHTML(track.artist)}" ${track.audio_url ? "" : "disabled"}>
      ${cover}<span class="music-card-play" aria-hidden="true">▶</span>
    </button>
    <div class="music-song-info">
      <div class="music-track-title-row"><h3>${escapeHTML(track.title)}</h3><span>${escapeHTML(track.genre || "Music")}</span></div>
      <p>${escapeHTML(track.artist)}</p>
      <div class="music-track-details"><small>${escapeHTML(releaseLabel(track))} · ${duration}</small><a href="${escapeHTML(track.listen_url)}" target="_blank" rel="noopener noreferrer">LISTEN ↗</a></div>
    </div>
  </article>`;
}

function renderGenres() {
  const groups = new Map();
  state.tracks.forEach((track) => {
    const genre = track.genre?.trim() || "Uncategorized";
    if (!groups.has(genre)) groups.set(genre, []);
    groups.get(genre).push(track);
  });

  if (groups.size === 0) {
    genreCategories.innerHTML = '<p class="music-hub-empty">Genres will appear when music is published.</p>';
    return;
  }

  genreCategories.innerHTML = [...groups.entries()].map(([genre, tracks], index) => {
    const artwork = tracks.find((track) => track.artwork_url)?.artwork_url;
    const cover = artwork
      ? `<img src="${escapeHTML(artwork)}" alt="" loading="lazy">`
      : "";
    return `<button class="music-genre-card" type="button" data-genre="${escapeHTML(genre)}">
      ${cover}<span class="music-genre-index">${String(index + 1).padStart(2, "0")}</span>
      <span class="music-genre-name">${escapeHTML(genre)}</span>
      <span class="music-genre-count">${tracks.length} ${tracks.length === 1 ? "TRACK" : "TRACKS"}</span>
      <span class="music-genre-wave" aria-hidden="true"></span><span class="music-genre-arrow" aria-hidden="true">▶</span>
    </button>`;
  }).join("");
}

function addFilterOptions(select, values, placeholder) {
  select.replaceChildren(new Option(placeholder, ""));
  values.forEach((value) => select.add(new Option(value, value)));
}

function renderFilterOptions() {
  const genres = [...new Set(state.tracks.map((track) => track.genre?.trim() || "Uncategorized"))]
    .sort((a, b) => a.localeCompare(b));
  const artists = [...new Set(state.tracks.map((track) => track.artist?.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  addFilterOptions(genreFilter, genres, "All genres");
  addFilterOptions(artistFilter, artists, "All artists");
}

function applyFilters() {
  const search = searchInput.value.trim().toLowerCase();
  const selectedGenre = genreFilter.value;
  const selectedArtist = artistFilter.value;
  const availability = availabilityFilter.value;
  const filtered = state.tracks.filter((track) => {
    const matchesSearch = !search
      || track.title?.toLowerCase().includes(search)
      || track.artist?.toLowerCase().includes(search)
      || track.genre?.toLowerCase().includes(search);
    const matchesGenre = !selectedGenre || (track.genre?.trim() || "Uncategorized") === selectedGenre;
    const matchesArtist = !selectedArtist || track.artist === selectedArtist;
    const matchesAvailability = !availability
      || (availability === "direct" ? Boolean(track.audio_url) : !track.audio_url);
    const matchesPlaylist = !state.activePlaylistTrackIds
      || state.activePlaylistTrackIds.has(track.id);
    return matchesSearch && matchesGenre && matchesArtist && matchesAvailability && matchesPlaylist;
  });

  if (sortFilter.value === "popular") {
    filtered.sort((a, b) => Number(b.stream_count || 0) - Number(a.stream_count || 0));
  } else if (sortFilter.value === "title") {
    filtered.sort((a, b) => a.title.localeCompare(b.title));
  }

  const resultTitle = document.querySelector("#music-results-title");
  if (state.activePlaylistTrackIds) resultTitle.textContent = state.activePlaylistName;
  else if (selectedGenre) resultTitle.textContent = selectedGenre.toUpperCase();
  else resultTitle.textContent = "ALL TRACKS";

  document.querySelector("#music-results-count").textContent =
    `${filtered.length} ${filtered.length === 1 ? "TRACK" : "TRACKS"}`;
  document.querySelector("#all-music").innerHTML = filtered.length
    ? filtered.map((track) => cardMarkup(track, state.tracks.indexOf(track))).join("")
    : state.tracks.length === 0
      ? '<p class="music-hub-empty">No tracks have been published yet.</p>'
      : '<p class="music-hub-empty">No tracks match these filters.</p>';

  genreCategories.querySelectorAll("button[data-genre]").forEach((button) => {
    button.classList.toggle("active", button.dataset.genre === selectedGenre && !state.activePlaylistTrackIds);
  });
}

function renderRecentTracks() {
  const recentTracks = document.querySelector("#recent-tracks");
  const tracks = state.tracks.slice(0, 5);
  recentTracks.innerHTML = tracks.length
    ? tracks.map((track) => {
        const index = state.tracks.indexOf(track);
        const duration = Number(track.duration_seconds) > 0 ? formatTime(Number(track.duration_seconds)) : "—:—";
        return `<article class="music-recent-track">
          <button type="button" class="music-recent-play" data-track-index="${index}" aria-label="Play ${escapeHTML(track.title)}" ${track.audio_url ? "" : "disabled"}>▶</button>
          <div><strong>${escapeHTML(track.title)}</strong><small>${escapeHTML(track.genre || "Music")} · ${escapeHTML(track.artist)}</small></div>
          <span>${duration}</span>
        </article>`;
      }).join("")
    : '<p class="music-side-empty">New music will appear here.</p>';
}

function renderFeaturedPlaylist() {
  const element = document.querySelector("#featured-playlist");
  const playlist = state.playlists[0];
  if (!playlist) {
    element.innerHTML = '<p class="music-side-empty">Featured playlists will appear here.</p>';
    return;
  }

  const playlistTracks = state.tracks.filter((track) => state.featuredPlaylistTrackIds.has(track.id));
  const artwork = playlistTracks.find((track) => track.artwork_url)?.artwork_url;
  const cover = artwork
    ? `<img src="${escapeHTML(artwork)}" alt="" loading="lazy">`
    : '<span>HH</span>';
  const description = playlist.description || "A Harmony Hackers selection";
  element.innerHTML = `<div class="music-featured-playlist">
    <div class="music-featured-playlist-art">${cover}<i aria-hidden="true">✦</i></div>
    <div class="music-featured-playlist-copy"><h3>${escapeHTML(playlist.name)}</h3>
      <p>${escapeHTML(description)}</p>
      <small>${playlistTracks.length} ${playlistTracks.length === 1 ? "TRACK" : "TRACKS"}</small>
    </div>
    <button class="music-featured-playlist-button" type="button" data-playlist-filter ${playlistTracks.length ? "" : "disabled"}>BROWSE PLAYLIST <span>↗</span></button>
  </div>`;
}

function updateCatalogCount() {
  const genres = new Set(state.tracks.map((track) => track.genre?.trim() || "Uncategorized"));
  document.querySelector("#music-library-count").textContent =
    `${state.tracks.length} ${state.tracks.length === 1 ? "TRACK" : "TRACKS"} · ${genres.size} ${genres.size === 1 ? "GENRE" : "GENRES"}`;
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

function clearFilters() {
  filterForm.reset();
  searchInput.value = "";
  state.activePlaylistTrackIds = null;
  state.activePlaylistName = "";
  applyFilters();
}

function bindPlayerEvents() {
  document.addEventListener("click", (event) => {
    const trackButton = event.target.closest("[data-track-index]");
    if (trackButton && !trackButton.disabled) {
      playTrack(Number(trackButton.dataset.trackIndex));
      return;
    }

    const genreButton = event.target.closest("button[data-genre]");
    if (genreButton) {
      state.activePlaylistTrackIds = null;
      state.activePlaylistName = "";
      artistFilter.value = "";
      availabilityFilter.value = "";
      genreFilter.value = genreButton.dataset.genre;
      applyFilters();
      document.querySelector("#all-tracks").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    if (event.target.closest("[data-playlist-filter]")) {
      const playlist = state.playlists[0];
      if (!playlist || state.featuredPlaylistTrackIds.size === 0) return;
      state.activePlaylistTrackIds = state.featuredPlaylistTrackIds;
      state.activePlaylistName = playlist.name;
      genreFilter.value = "";
      artistFilter.value = "";
      availabilityFilter.value = "";
      searchInput.value = "";
      sortFilter.value = "recent";
      applyFilters();
      document.querySelector("#all-tracks").scrollIntoView({ behavior: "smooth", block: "start" });
    }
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
  filterForm.addEventListener("submit", (event) => {
    event.preventDefault();
    state.activePlaylistTrackIds = null;
    state.activePlaylistName = "";
    applyFilters();
  });
  document.querySelector("#clear-filters").addEventListener("click", clearFilters);
}

async function loadContent() {
  if (!supabase) {
    document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty">Music setup is not complete. Configure Supabase to publish tracks.</p>';
    document.querySelector("#genre-categories").innerHTML = '<p class="music-hub-empty">The catalog is not available yet.</p>';
    return;
  }

  const [musicResult, playlistResult, playlistTracksResult] = await Promise.all([
    supabase.from("music_tracks").select("*").eq("is_published", true).order("created_at", { ascending: false }),
    supabase.from("playlists").select("*").eq("is_featured", true).order("created_at", { ascending: false }),
    supabase.from("playlist_tracks").select("playlist_id,track_id,position").order("position", { ascending: true })
  ]);

  if (musicResult.error) {
    console.error("Unable to load the music catalog.", musicResult.error);
    document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty" role="alert">Music could not be loaded right now. Please try again later.</p>';
    document.querySelector("#genre-categories").innerHTML = '<p class="music-hub-empty" role="alert">Genres could not be loaded.</p>';
    document.querySelector("#music-library-count").textContent = "CATALOG UNAVAILABLE";
    return;
  }

  state.tracks = await Promise.all((musicResult.data || []).map(async (track) => ({
    ...track,
    audio_url: track.audio_path ? await signedAssetUrl(track.audio_path) : track.audio_url,
    artwork_url: track.artwork_path ? await signedAssetUrl(track.artwork_path) : track.artwork_url
  })));
  state.queue = state.tracks.filter((track) => track.audio_url);
  renderFilterOptions();
  renderGenres();
  renderRecentTracks();
  updateCatalogCount();

  if (playlistResult.error) {
    console.error("Unable to load featured playlists.", playlistResult.error);
    document.querySelector("#featured-playlist").innerHTML = '<p class="music-side-empty">Featured playlists could not be loaded.</p>';
  } else {
    state.playlists = playlistResult.data || [];
    if (playlistTracksResult.error) {
      console.error("Unable to load playlist tracks.", playlistTracksResult.error);
      document.querySelector("#featured-playlist").innerHTML =
        '<p class="music-side-empty" role="alert">Playlist tracks could not be loaded right now.</p>';
    } else {
      state.featuredPlaylistTrackIds = new Set(
        playlistTracksResult.data
          .filter((row) => row.playlist_id === state.playlists[0]?.id)
          .map((row) => row.track_id)
      );
    }
    if (!playlistTracksResult.error) renderFeaturedPlaylist();
  }

  applyFilters();
}

bindPlayerEvents();
loadContent().catch((error) => {
  console.error("Unable to connect to the Harmony Hackers music catalog.", error);
  document.querySelector("#all-music").innerHTML = '<p class="music-hub-empty" role="alert">Music could not be loaded right now. Please try again later.</p>';
  document.querySelector("#genre-categories").innerHTML = '<p class="music-hub-empty" role="alert">The catalog could not be loaded right now.</p>';
});
