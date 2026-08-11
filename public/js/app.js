/**
 * Astra Musica - Client Application
 * Handles Auth, Judging, Admin, Leaderboards, and Excel Export
 */

// ================= FIREBASE CLIENT CONFIG =================
const firebaseConfig = {
  apiKey: "AIzaSyDBxgGgUGT18jMvgKWZU0WsqSNmoselEHI",
  authDomain: "astra-musica-afrikaans-judging.firebaseapp.com",
  projectId: "astra-musica-afrikaans-judging",
  storageBucket: "astra-musica-afrikaans-judging.firebasestorage.app",
  messagingSenderId: "1045247532629",
  appId: "1:1045247532629:web:24cfb28e65824b5e627edc",
  measurementId: "G-1TKQQBXFVG"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();

// ================= STATE =================
let currentUser = null;
let currentToken = null;
let currentRole = null;
let songsCache = [];
let scoresCache = [];
let usersCache = [];
let currentTab = 'top20';

// ================= DOM REFERENCES =================
const views = {
  login: document.getElementById('login-view'),
  app: document.getElementById('app-view')
};
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const songsContainer = document.getElementById('songs-container');
const adminNavBtn = document.getElementById('admin-nav-btn');
const userNameEl = document.getElementById('user-name');
const userRoleEl = document.getElementById('user-role');

// ================= API HELPER =================
async function api(endpoint, options = {}) {
  const opts = {
    headers: {
      'Content-Type': 'application/json',
      ...(currentToken ? { 'Authorization': `Bearer ${currentToken}` } : {})
    },
    ...options
  };
  if (opts.body && typeof opts.body === 'object') {
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api${endpoint}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ================= AUTHENTICATION =================

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.textContent = '';
  const name = document.getElementById('login-name').value.trim();
  const password = document.getElementById('login-password').value;
  
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}@astra.local`;
  
  try {
    const cred = await auth.signInWithEmailAndPassword(email, password);
    currentToken = await cred.user.getIdToken(true);
    
    const me = await api('/me');
    currentUser = me;
    currentRole = me.role;
    
    views.login.classList.remove('active');
    views.login.style.display = 'none';
    views.app.classList.remove('hidden');
    
    userNameEl.textContent = me.name;
    userRoleEl.textContent = me.role === 'admin' ? 'Admin' : 'Beoordelaar';
    
    if (me.role === 'admin') {
      adminNavBtn.classList.remove('hidden');
      switchTab('admin');
    } else {
      adminNavBtn.classList.add('hidden');
      switchTab('top20');
    }
    
    setupTokenRefresh();
    
  } catch (err) {
    console.error(err);
    loginError.textContent = err.message.includes('wrong') 
      ? 'Verkeerde naam of wagwoord.' 
      : (err.message || 'Kon nie inteken nie.');
  }
});

function setupTokenRefresh() {
  auth.onIdTokenChanged(async (user) => {
    if (user) {
      currentToken = await user.getIdToken(true);
    }
  });
}

async function logout() {
  await auth.signOut();
  currentUser = null;
  currentToken = null;
  currentRole = null;
  location.reload();
}

// ================= TAB SWITCHING =================

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.add('hidden');
  });
  
  if (tab === 'admin') {
    document.getElementById('admin-view').classList.remove('hidden');
    document.getElementById('judge-view').classList.add('hidden');
    loadAdminData();
  } else {
    document.getElementById('judge-view').classList.remove('hidden');
    document.getElementById('admin-view').classList.add('hidden');
    loadSongsForJudge(tab);
  }
}

// ================= JUDGE: LOAD & RENDER SONGS =================

async function loadSongsForJudge(division) {
  songsContainer.innerHTML = '<div class="loading">Laai liedjies...</div>';
  try {
    const songs = await api(`/songs?division=${division}`);
    songsCache = songs;
    
    const scores = await api('/scores');
    scoresCache = scores;
    
    if (songs.length === 0) {
      songsContainer.innerHTML = '<div class="empty-state">Geen liedjies beskikbaar vir hierdie afdeling nie.</div>';
      return;
    }
    
    songsContainer.innerHTML = '';
    songs.forEach(song => {
      const card = createSongCard(song);
      songsContainer.appendChild(card);
    });
  } catch (err) {
    songsContainer.innerHTML = `<div class="error-text">Fout: ${err.message}</div>`;
  }
}

function createSongCard(song) {
  const existingScore = scoresCache.find(s => s.songId === song.id);
  const scores = existingScore 
    ? [existingScore.criteria1, existingScore.criteria2, existingScore.criteria3, existingScore.criteria4]
    : [5, 5, 5, 5];
  
  const hasScored = !!existingScore;
  const card = document.createElement('div');
  card.className = 'song-card';
  card.dataset.songId = song.id;
  
  let youtubeEmbed = '';
  if (song.youtubeUrl) {
    const videoId = extractYouTubeId(song.youtubeUrl);
    if (videoId) {
      youtubeEmbed = `<div class="video-wrap">
        <iframe src="https://www.youtube.com/embed/${videoId}" 
          frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
          allowfullscreen loading="lazy"></iframe>
      </div>`;
    }
  }
  
  const scoredBanner = hasScored ? `
    <div style="background: rgba(39,174,96,0.15); border: 1px solid #27ae60; border-radius: 8px; padding: 14px; margin: 16px 20px 0; text-align: center;">
      <div style="color: #51cf66; font-weight: 700; font-size: 1.05rem; margin-bottom: 4px;">✓ Jy het reeds hierdie liedjie beoordeel</div>
      <div style="color: #b8d4c8; font-size: 0.95rem;">Jou vorige punt: <strong style="color: #D4AF37;">${existingScore.total}/40</strong> (<strong style="color: #D4AF37;">${existingScore.percentage}%</strong>)</div>
      <div style="color: #b8d4c8; font-size: 0.85rem; margin-top: 6px;">Gebruik die +/- knoppies hieronder om jou punt te verander, en klik dan "Werk Punt By".</div>
    </div>
  ` : '';
  
  card.innerHTML = `
    <div class="song-header">
      <div class="song-title">${escapeHtml(song.title)}</div>
      <div class="song-artist">${escapeHtml(song.artist)}</div>
    </div>
    
    <div class="song-media">
      ${song.youtubeUrl ? `<a href="${song.youtubeUrl}" target="_blank" class="media-btn media-youtube">▶ YouTube</a>` : ''}
      ${song.facebookUrl ? `<a href="${song.facebookUrl}" target="_blank" class="media-btn media-facebook">f Facebook</a>` : ''}
      ${song.sunoUrl ? `<a href="${song.sunoUrl}" target="_blank" class="media-btn media-suno">🎵 Suno</a>` : ''}
    </div>
    
    ${youtubeEmbed}
    ${scoredBanner}
    
    <div class="scoring-section">
      ${createCriterionHTML(0, 'Lirieke & Konsep', scores[0])}
      ${createCriterionHTML(1, 'Melodie & Composition', scores[1])}
      ${createCriterionHTML(2, 'AI Produksie & Vokaal', scores[2])}
      ${createCriterionHTML(3, 'Algehele Indruk & Genre-Passendheid', scores[3])}
      
      <div class="percentage-bar">
        <div class="percentage-value" id="pct-${song.id}">${Math.round((scores.reduce((a,b)=>a+b,0)/40)*100)}%</div>
        <div class="percentage-label">Totale Persentasie</div>
      </div>
      
      <button class="btn btn-gold submit-btn" onclick="submitScore('${song.id}')">
        ${hasScored ? '✓ Werk My Punt By' : 'Dien Punt In'}
      </button>
      <div class="saved-badge hidden" id="saved-${song.id}">Punt gestoor!</div>
    </div>
  `;
  
  updatePercentage(song.id);
  return card;
}

function createCriterionHTML(index, label, value) {
  return `
    <div class="criterion">
      <div class="criterion-label">
        <span>${label}</span>
        <span>/ 10</span>
      </div>
      <div class="score-control">
        <button class="btn btn-minus" onclick="adjustScore(this, -1, ${index})">−</button>
        <div class="score-display" data-criterion="${index}" data-value="${value}">${value}</div>
        <button class="btn btn-plus" onclick="adjustScore(this, 1, ${index})">+</button>
      </div>
    </div>
  `;
}

function adjustScore(btn, delta, criterionIndex) {
  const card = btn.closest('.song-card');
  const display = card.querySelector(`.score-display[data-criterion="${criterionIndex}"]`);
  let val = parseInt(display.dataset.value) + delta;
  val = Math.max(0, Math.min(10, val));
  display.dataset.value = val;
  display.textContent = val;
  updatePercentage(card.dataset.songId);
  
  const savedBadge = card.querySelector('.saved-badge');
  if (savedBadge) savedBadge.classList.add('hidden');
}

function updatePercentage(songId) {
  const card = document.querySelector(`.song-card[data-song-id="${songId}"]`);
  if (!card) return;
  
  const displays = card.querySelectorAll('.score-display');
  let total = 0;
  displays.forEach(d => total += parseInt(d.dataset.value));
  const percentage = Math.round((total / 40) * 100);
  
  const pctEl = document.getElementById(`pct-${songId}`);
  if (pctEl) {
    pctEl.textContent = `${percentage}%`;
    if (percentage >= 80) pctEl.style.color = '#51cf66';
    else if (percentage >= 60) pctEl.style.color = '#D4AF37';
    else pctEl.style.color = '#ff6b6b';
  }
}

async function submitScore(songId) {
  const card = document.querySelector(`.song-card[data-song-id="${songId}"]`);
  const displays = card.querySelectorAll('.score-display');
  
  const payload = {
    songId,
    criteria1: parseInt(displays[0].dataset.value),
    criteria2: parseInt(displays[1].dataset.value),
    criteria3: parseInt(displays[2].dataset.value),
    criteria4: parseInt(displays[3].dataset.value)
  };
  
  try {
    const btn = card.querySelector('.submit-btn');
    btn.textContent = 'Stoor...';
    btn.disabled = true;
    
    await api('/scores', { method: 'POST', body: payload });
    
    btn.textContent = '✓ Werk My Punt By';
    btn.disabled = false;
    document.getElementById(`saved-${songId}`).classList.remove('hidden');
    
    scoresCache = await api('/scores');
  } catch (err) {
    alert('Fout: ' + err.message);
    const btn = card.querySelector('.submit-btn');
    btn.disabled = false;
    btn.textContent = 'Dien Punt In';
  }
}

// ================= ADMIN PANEL =================

async function loadAdminData() {
  if (currentRole !== 'admin') return;
  
  try {
    const [songs, users, scores] = await Promise.all([
      api('/songs'),
      api('/users'),
      api('/scores')
    ]);
    
    songsCache = songs;
    usersCache = users;
    scoresCache = scores;
    
    document.getElementById('stat-songs').textContent = songs.length;
    document.getElementById('stat-judges').textContent = users.filter(u => u.role === 'judge').length;
    document.getElementById('stat-scores').textContent = scores.length;
    
    renderSongsList(songs);
    renderUsersList(users);
    loadLeaderboard('top20', document.querySelector('.lb-btn'));
    
  } catch (err) {
    console.error('Admin load error:', err);
  }
}

function renderSongsList(songs) {
  const container = document.getElementById('songs-list');
  if (songs.length === 0) {
    container.innerHTML = '<div class="empty-state">Geen liedjies nie.</div>';
    return;
  }
  container.innerHTML = songs.map(s => `
    <div class="list-item">
      <div>
        <strong>${escapeHtml(s.title)}</strong> — ${escapeHtml(s.artist)}
        <span style="color:var(--gold-dark);font-size:0.8rem;margin-left:8px;">
          ${s.division === 'top20' ? 'Top 20' : 'Uitdagings'}
        </span>
      </div>
      <button onclick="deleteSong('${s.id}')">Verwyder</button>
    </div>
  `).join('');
}

function renderUsersList(users) {
  const container = document.getElementById('users-list');
  if (users.length === 0) {
    container.innerHTML = '<div class="empty-state">Geen gebruikers nie.</div>';
    return;
  }
  container.innerHTML = users.map(u => `
    <div class="list-item">
      <div>
        <strong>${escapeHtml(u.name)}</strong>
        <span style="color:var(--gold-dark);font-size:0.8rem;margin-left:8px;">
          ${u.role === 'admin' ? 'Admin' : 'Beoordelaar'}
        </span>
      </div>
      <button onclick="deleteUser('${u.id}')">Verwyder</button>
    </div>
  `).join('');
}

document.getElementById('song-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    title: document.getElementById('song-title').value.trim(),
    artist: document.getElementById('song-artist').value.trim(),
    division: document.getElementById('song-division').value,
    youtubeUrl: document.getElementById('song-youtube').value.trim(),
    sunoUrl: document.getElementById('song-suno').value.trim(),
    facebookUrl: document.getElementById('song-facebook').value.trim()
  };
  try {
    await api('/songs', { method: 'POST', body: payload });
    e.target.reset();
    loadAdminData();
  } catch (err) {
    alert('Fout: ' + err.message);
  }
});

document.getElementById('user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById('user-new-name').value.trim(),
    password: document.getElementById('user-new-password').value,
    role: document.getElementById('user-new-role').value
  };
  try {
    await api('/users', { method: 'POST', body: payload });
    e.target.reset();
    loadAdminData();
  } catch (err) {
    alert('Fout: ' + err.message);
  }
});

async function deleteSong(id) {
  if (!confirm('Is jy seker jy wil hierdie liedjie verwyder?')) return;
  try {
    await api(`/songs/${id}`, { method: 'DELETE' });
    loadAdminData();
    if (!document.getElementById('judge-view').classList.contains('hidden')) {
      loadSongsForJudge(currentTab);
    }
  } catch (err) {
    alert('Fout: ' + err.message);
  }
}

async function deleteUser(uid) {
  if (!confirm('Is jy seker jy wil hierdie gebruiker verwyder?')) return;
  try {
    await api(`/users/${uid}`, { method: 'DELETE' });
    loadAdminData();
  } catch (err) {
    alert('Fout: ' + err.message);
  }
}

// ================= LEADERBOARD =================

async function loadLeaderboard(division, btn) {
  document.querySelectorAll('.lb-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  
  const container = document.getElementById('leaderboard-table');
  container.innerHTML = '<div class="loading">Bereken ranglys...</div>';
  
  try {
    const results = await api(`/leaderboard?division=${division}`);
    
    if (results.length === 0) {
      container.innerHTML = '<div class="empty-state">Geen data vir hierdie afdeling nie.</div>';
      return;
    }
    
    let html = `
      <table class="leaderboard-table">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Liedjie</th>
            <th>Kunstenaar</th>
            <th>Beoordelaars</th>
            <th>Gemiddelde %</th>
          </tr>
        </thead>
        <tbody>
    `;
    
    results.forEach((song, idx) => {
      const rank = idx + 1;
      const rankEmoji = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;
      html += `
        <tr>
          <td class="rank-cell">${rankEmoji}</td>
          <td>${escapeHtml(song.title)}</td>
          <td>${escapeHtml(song.artist)}</td>
          <td>${song.judgeCount}</td>
          <td class="avg-score">${song.avgPercentage}%</td>
        </tr>
      `;
    });
    
    html += '</tbody></table>';
    container.innerHTML = html;
    
  } catch (err) {
    container.innerHTML = `<div class="error-text">Fout: ${err.message}</div>`;
  }
}

// ================= EXCEL EXPORT =================

async function exportToExcel() {
  try {
    const rows = await api('/export');
    
    if (rows.length === 0) {
      alert('Geen punte om af te laai nie.');
      return;
    }
    
    const songMap = {};
    rows.forEach(r => {
      const key = `${r.Song}|${r.Artist}|${r.Division}`;
      if (!songMap[key]) {
        songMap[key] = { ...r, scores: [], totalPct: 0, count: 0 };
      }
      songMap[key].scores.push(r);
      songMap[key].totalPct += r.Percentage;
      songMap[key].count += 1;
    });
    
    const leaderboard = Object.values(songMap).map(s => ({
      Rang: 0,
      Liedjie: s.Song,
      Kunstenaar: s.Artist,
      Afdeling: s.Division,
      'Beoordelaars': s.count,
      'Gemiddelde %': Math.round((s.totalPct / s.count) * 100) / 100
    })).sort((a, b) => b['Gemiddelde %'] - a['Gemiddelde %']);
    
    leaderboard.forEach((row, i) => row.Rang = i + 1);
    
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(leaderboard);
    XLSX.utils.book_append_sheet(wb, ws1, 'Ranglys');
    const ws2 = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws2, 'Volledige Ontleding');
    
    const date = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `AstraMusica_Punte_${date}.xlsx`);
    
  } catch (err) {
    alert('Kon nie af laai nie: ' + err.message);
  }
}

// ================= RESET / CLEAR DATA =================

function showResetModal() {
  document.getElementById('reset-modal').classList.remove('hidden');
  document.getElementById('reset-password').value = '';
  document.getElementById('reset-error').textContent = '';
}

function hideResetModal() {
  document.getElementById('reset-modal').classList.add('hidden');
}

async function confirmReset() {
  const password = document.getElementById('reset-password').value;
  const errorEl = document.getElementById('reset-error');
  
  if (!password) {
    errorEl.textContent = 'Tik asseblief die wagwoord.';
    return;
  }
  
  try {
    await api('/clear-scores', { 
      method: 'POST', 
      body: { confirmPassword: password } 
    });
    hideResetModal();
    alert('Alle punte is suksesvol uitgewis. Nuwe week kan begin!');
    loadAdminData();
  } catch (err) {
    errorEl.textContent = err.message;
  }
}

// ================= UTILITIES =================

function extractYouTubeId(url) {
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ================= INIT =================

auth.onAuthStateChanged(async (user) => {
  if (user) {
    try {
      currentToken = await user.getIdToken(true);
      const me = await api('/me');
      currentUser = me;
      currentRole = me.role;
      
      views.login.classList.remove('active');
      views.login.style.display = 'none';
      views.app.classList.remove('hidden');
      
      userNameEl.textContent = me.name;
      userRoleEl.textContent = me.role === 'admin' ? 'Admin' : 'Beoordelaar';
      
      if (me.role === 'admin') {
        adminNavBtn.classList.remove('hidden');
        switchTab('admin');
      } else {
        adminNavBtn.classList.add('hidden');
        switchTab('top20');
      }
      setupTokenRefresh();
    } catch (err) {
      await auth.signOut();
    }
  }
});