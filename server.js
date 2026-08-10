require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { admin, db } = require('./firebaseConfig');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ===================== MIDDLEWARE =====================

/** Verify Firebase ID Token from client */
const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : null;
  
  if (!token) return res.status(401).json({ error: 'Geen token verskaf nie.' });
  
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.user = decoded;
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    req.userData = userDoc.exists ? userDoc.data() : null;
    if (!req.userData) return res.status(403).json({ error: 'Gebruiker nie in databasis nie.' });
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(401).json({ error: 'Ongeldige token.' });
  }
};

/** Restrict to Admin role */
const requireAdmin = (req, res, next) => {
  if (!req.userData || req.userData.role !== 'admin') {
    return res.status(403).json({ error: 'Slegs Admin toegang.' });
  }
  next();
};

// ===================== AUTH / USERS =====================

/** Create a new judge or admin (Admin only) */
app.post('/api/users', authenticate, requireAdmin, async (req, res) => {
  const { name, password, role } = req.body;
  if (!name || !password || !role) {
    return res.status(400).json({ error: 'Naam, wagwoord en rol is verpligtend.' });
  }
  
  // Synthetic email from name (Firebase Auth requires email format)
  const email = `${name.toLowerCase().trim().replace(/\s+/g, '.')}@astra.local`;
  
  try {
    const userRecord = await admin.auth().createUser({
      email,
      password,
      displayName: name
    });
    
    await db.collection('users').doc(userRecord.uid).set({
      name,
      email,
      role,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    
    res.json({ success: true, uid: userRecord.uid, name, role });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/** Get all users (Admin only) */
app.get('/api/users', authenticate, requireAdmin, async (req, res) => {
  const snap = await db.collection('users').orderBy('name').get();
  const users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  res.json(users);
});

/** Delete a user (Admin only) */
app.delete('/api/users/:uid', authenticate, requireAdmin, async (req, res) => {
  try {
    await admin.auth().deleteUser(req.params.uid);
    await db.collection('users').doc(req.params.uid).delete();
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/** Get current authenticated user data */
app.get('/api/me', authenticate, async (req, res) => {
  res.json(req.userData);
});

// ===================== SONGS =====================

/** Get songs, optionally filtered by division */
app.get('/api/songs', authenticate, async (req, res) => {
  const { division } = req.query;
  let query = db.collection('songs').orderBy('createdAt', 'desc');
  if (division) query = query.where('division', '==', division);
  const snap = await query.get();
  const songs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  res.json(songs);
});

/** Add a new song (Admin only) */
app.post('/api/songs', authenticate, requireAdmin, async (req, res) => {
  const { title, artist, division, youtubeUrl, sunoUrl, facebookUrl } = req.body;
  if (!title || !artist || !division) {
    return res.status(400).json({ error: 'Titel, kunstenaar en afdeling is verpligtend.' });
  }
  
  const doc = await db.collection('songs').add({
    title, artist, division,
    youtubeUrl: youtubeUrl || '',
    sunoUrl: sunoUrl || '',
    facebookUrl: facebookUrl || '',
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });
  
  res.json({ success: true, id: doc.id });
});

/** Delete a song and its scores (Admin only) */
app.delete('/api/songs/:id', authenticate, requireAdmin, async (req, res) => {
  const batch = db.batch();
  
  // Delete associated scores first
  const scoresSnap = await db.collection('scores').where('songId', '==', req.params.id).get();
  scoresSnap.docs.forEach(doc => batch.delete(doc.ref));
  
  batch.delete(db.collection('songs').doc(req.params.id));
  await batch.commit();
  
  res.json({ success: true });
});

// ===================== SCORES =====================

/** Get scores. Judges only see their own. Admins see all. */
app.get('/api/scores', authenticate, async (req, res) => {
  const { songId } = req.query;
  let query = db.collection('scores');
  
  if (req.userData.role !== 'admin') {
    query = query.where('judgeId', '==', req.user.uid);
  }
  if (songId) {
    query = query.where('songId', '==', songId);
  }
  
  const snap = await query.get();
  const scores = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  res.json(scores);
});

/** Submit or update a score */
app.post('/api/scores', authenticate, async (req, res) => {
  const { songId, criteria1, criteria2, criteria3, criteria4 } = req.body;
  
  // Validation
  const scores = [criteria1, criteria2, criteria3, criteria4];
  if (scores.some(s => typeof s !== 'number' || s < 0 || s > 10)) {
    return res.status(400).json({ error: 'Alle kriteria moet tussen 0 en 10 wees.' });
  }
  
  const total = criteria1 + criteria2 + criteria3 + criteria4;
  const percentage = parseFloat(((total / 40) * 100).toFixed(2));
  
  // Check for existing score by this judge for this song
  const existingSnap = await db.collection('scores')
    .where('songId', '==', songId)
    .where('judgeId', '==', req.user.uid)
    .limit(1)
    .get();
  
  const data = {
    songId,
    judgeId: req.user.uid,
    judgeName: req.userData.name,
    criteria1, criteria2, criteria3, criteria4,
    total,
    percentage,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };
  
  if (existingSnap.empty) {
    data.createdAt = admin.firestore.FieldValue.serverTimestamp();
    const doc = await db.collection('scores').add(data);
    res.json({ success: true, id: doc.id, ...data });
  } else {
    await existingSnap.docs[0].ref.update(data);
    res.json({ success: true, id: existingSnap.docs[0].id, ...data });
  }
});

// ===================== LEADERBOARD (ADMIN) =====================

/** Get ranked leaderboard for a division */
app.get('/api/leaderboard', authenticate, requireAdmin, async (req, res) => {
  const { division } = req.query;
  if (!division) return res.status(400).json({ error: 'Afdeling is verpligtend.' });
  
  const songsSnap = await db.collection('songs').where('division', '==', division).get();
  
  const results = [];
  for (const doc of songsSnap.docs) {
    const song = { id: doc.id, ...doc.data(), scores: [], avgPercentage: 0, judgeCount: 0 };
    
    const scoresSnap = await db.collection('scores').where('songId', '==', doc.id).get();
    scoresSnap.docs.forEach(sDoc => song.scores.push(sDoc.data()));
    
    if (song.scores.length > 0) {
      song.avgPercentage = song.scores.reduce((sum, s) => sum + s.percentage, 0) / song.scores.length;
      song.avgPercentage = Math.round(song.avgPercentage * 100) / 100;
      song.judgeCount = song.scores.length;
    }
    
    results.push(song);
  }
  
  // Rank from highest to lowest average
  results.sort((a, b) => b.avgPercentage - a.avgPercentage);
  res.json(results);
});

// ===================== EXPORT (ADMIN) =====================

/** Get full score breakdown for Excel export */
app.get('/api/export', authenticate, requireAdmin, async (req, res) => {
  const [scoresSnap, songsSnap, usersSnap] = await Promise.all([
    db.collection('scores').orderBy('createdAt', 'desc').get(),
    db.collection('songs').get(),
    db.collection('users').get()
  ]);
  
  const songsMap = {};
  songsSnap.docs.forEach(d => songsMap[d.id] = d.data());
  const usersMap = {};
  usersSnap.docs.forEach(d => usersMap[d.id] = d.data());
  
  const rows = scoresSnap.docs.map(d => {
    const s = d.data();
    const song = songsMap[s.songId] || {};
    return {
      Song: song.title || 'Onbekend',
      Artist: song.artist || 'Onbekend',
      Division: song.division === 'top20' ? 'Week se Top 20' : 'Uitdagings',
      Judge: s.judgeName || 'Onbekend',
      'Lirieke & Konsep': s.criteria1,
      'Melodie & Composition': s.criteria2,
      'AI Produksie & Vokaal': s.criteria3,
      'Algehele Indruk': s.criteria4,
      'Total (40)': s.total,
      'Percentage': s.percentage,
      Date: s.createdAt ? s.createdAt.toDate().toLocaleString('af-ZA') : ''
    };
  });
  
  res.json(rows);
});

// ===================== RESET (ADMIN) =====================

/** Clear all scores AND songs with password confirmation */
app.post('/api/clear-scores', authenticate, requireAdmin, async (req, res) => {
  const { confirmPassword } = req.body;
  if (confirmPassword !== process.env.ADMIN_RESET_PASSWORD) {
    return res.status(403).json({ error: 'Verkeerde wagwoord. Data is nie uitgewis nie.' });
  }
  
  const batch = db.batch();
  
  // Delete all scores
  const scoresSnap = await db.collection('scores').get();
  scoresSnap.docs.forEach(doc => batch.delete(doc.ref));
  
  // Delete all songs
  const songsSnap = await db.collection('songs').get();
  songsSnap.docs.forEach(doc => batch.delete(doc.ref));
  
  await batch.commit();
  
  res.json({ 
    success: true, 
    scoresDeleted: scoresSnap.size,
    songsDeleted: songsSnap.size
  });
});
// ===================== START =====================

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🎵 Astra Musica server luister op poort ${PORT}`);
});