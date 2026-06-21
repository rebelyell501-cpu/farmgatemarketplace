const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const fs = require('fs');
// fetch: prefer global fetch (Node 18+), otherwise try node-fetch if available
let safeFetch = global.fetch;
try {
  if (!safeFetch) safeFetch = require('node-fetch');
} catch (e) {}

function sanitizeString(value, maxLength = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function sanitizeEmail(value) {
  const email = sanitizeString(value, 254);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function sanitizeNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function sanitizeType(value) {
  const type = sanitizeString(value, 20).toLowerCase();
  return ['farm', 'farmgate', 'market'].includes(type) ? type : 'farm';
}

function sanitizeUsername(value) {
  const username = sanitizeString(value, 40).toLowerCase();
  return username.replace(/[^a-z0-9._-]/g, '');
}

function sanitizeProducts(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map(p => {
      if (typeof p === 'string') {
        return {
          name: sanitizeString(p, 120),
          category: '',
          price: 0,
          description: ''
        };
      }
      return {
        name: sanitizeString(p && p.name, 120),
        category: sanitizeString(p && p.category, 80),
        price: sanitizeNumber(p && p.price) || 0,
        description: sanitizeString(p && p.description, 500)
      };
    })
    .filter(p => p.name);
}

function tokenizeSearch(value) {
  return sanitizeString(value || '', 200)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function distanceBetween(lat1, lng1, lat2, lng2) {
  const toRad = x => x * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat/2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng/2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function geocodeAddress(address) {
  if (!address) return null;
  const fetchFn = safeFetch || global.fetch;
  if (!fetchFn) return null;
  const email = process.env.GEOCODER_EMAIL || process.env.GEOCODER_USER || 'no-reply@example.com';
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(address);
  try {
    const res = await fetchFn(url, { headers: { 'User-Agent': `farm-directory/0.1 (${email})`, Accept: 'application/json' } });
    const json = await res.json();
    if (Array.isArray(json) && json.length) {
      const first = json[0];
      return { lat: Number(first.lat), lng: Number(first.lon) };
    }
  } catch (err) {
    console.warn('Geocode error', err && err.message);
  }
  return null;
}

async function ensureVendorColumns() {
  if (db.dialect === 'postgres') return;
  const cols = await db.all('PRAGMA table_info(vendors)');
  const names = new Set(cols.map(c => c.name));
  if (!names.has('password_hash')) {
    await db.run('ALTER TABLE vendors ADD COLUMN password_hash TEXT');
  }
  if (!names.has('image')) {
    await db.run('ALTER TABLE vendors ADD COLUMN image TEXT');
  }
  if (!names.has('username')) {
    await db.run('ALTER TABLE vendors ADD COLUMN username TEXT');
  }
}

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// Ensure uploads dir exists
const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    cb(null, `vendor-${req.params.id || 'anon'}-${Date.now()}${ext}`);
  }
});
const upload = multer({ storage });

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

function authenticateToken(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth) return res.status(401).json({ error: 'missing token' });
  const parts = auth.split(' ');
  if (parts.length !== 2) return res.status(401).json({ error: 'malformed token' });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (e) {
    res.status(401).json({ error: 'invalid token' });
  }
}

app.get('/api/listings', async (req, res) => {
  try {
    const q = sanitizeString(req.query.q || '').toLowerCase();
    const searchTerms = tokenizeSearch(req.query.q || '');
    const typeFilter = sanitizeString(req.query.type || '').toLowerCase();
    const categoryFilter = sanitizeString(req.query.category || '').toLowerCase();
    const radius = sanitizeNumber(req.query.radius);
    const lat = sanitizeNumber(req.query.lat);
    const lng = sanitizeNumber(req.query.lng);

    const vendors = await db.all('SELECT * FROM vendors ORDER BY created_at DESC');
    for (let v of vendors) {
      const products = await db.all('SELECT * FROM products WHERE vendor_id = ?', [v.id]);
      v.products = products;
    }

    // In-memory filtering for simplicity and safety with sqlite
    const filtered = vendors.filter(v => {
      if (typeFilter && (v.type || '').toLowerCase() !== typeFilter) return false;
      if (q && searchTerms.length) {
        const hay = (`${v.name} ${v.description} ${v.address}`).toLowerCase();
        const prodHay = v.products
          .map(p => `${(p.name || '').toLowerCase()} ${(p.category || '').toLowerCase()} ${(p.description || '').toLowerCase()}`)
          .join(' ');
        const combinedHay = `${hay} ${prodHay}`;
        const allTermsMatch = searchTerms.every(term => combinedHay.includes(term));
        if (!allTermsMatch) return false;
      }
      if (categoryFilter) {
        const hasCat = v.products.some(p => (p.category || '').toLowerCase() === categoryFilter);
        if (!hasCat) return false;
      }
      if (lat !== null && lng !== null) {
        if (!v.lat || !v.lng) return false;
        const d = distanceBetween(lat, lng, v.lat, v.lng);
        v.distance = d;
        if (radius !== null && d > radius) return false;
      }
      return true;
    });

    if (lat !== null && lng !== null) {
      filtered.sort((a,b) => (a.distance || 0) - (b.distance || 0));
    }

    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/listings/:id', async (req, res) => {
  try {
    const v = await db.get('SELECT * FROM vendors WHERE id = ?', [req.params.id]);
    if (!v) return res.status(404).json({ error: 'Not found' });
    v.products = await db.all('SELECT * FROM products WHERE vendor_id = ?', [v.id]);
    res.json(v);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/categories', async (req, res) => {
  try {
    const rows = await db.all("SELECT DISTINCT trim(category) AS category FROM products WHERE category IS NOT NULL AND trim(category) <> '' ORDER BY category ASC");
    res.json(rows.map(r => r.category));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/signup', async (req, res) => {
  try {
    const { name, username, password, type, description, address, lat, lng, phone, email, products } = req.body;
    const cleanName = sanitizeString(name, 120);
    const cleanUsername = sanitizeUsername(username);
    if (!cleanUsername || cleanUsername.length < 3) return res.status(400).json({ error: 'username must be at least 3 characters (letters, numbers, . _ -)' });
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'password must be at least 6 characters' });
    const cleanType = sanitizeType(type);
    const cleanDescription = sanitizeString(description, 1000);
    const cleanAddress = sanitizeString(address, 240);
    const cleanPhone = sanitizeString(phone, 40);
    const cleanEmail = sanitizeEmail(email);
    const cleanProducts = sanitizeProducts(products);

    const existingUsername = await db.get('SELECT id FROM vendors WHERE lower(username) = lower(?)', [cleanUsername]);
    if (existingUsername) return res.status(400).json({ error: 'username already registered' });
    if (cleanEmail) {
      const existingEmail = await db.get('SELECT id FROM vendors WHERE lower(email) = lower(?)', [cleanEmail]);
      if (existingEmail) return res.status(400).json({ error: 'email already registered' });
    }
    const hash = await bcrypt.hash(String(password), 10);

    let finalLat = sanitizeNumber(lat);
    let finalLng = sanitizeNumber(lng);
    if ((finalLat === null || finalLng === null) && cleanAddress) {
      const g = await geocodeAddress(cleanAddress);
      if (g) {
        finalLat = g.lat;
        finalLng = g.lng;
      }
    }
    const created = Date.now();
    const result = await db.run(
      'INSERT INTO vendors (name,username,type,description,address,lat,lng,phone,email,created_at,password_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [cleanName, cleanUsername, cleanType, cleanDescription, cleanAddress, finalLat, finalLng, cleanPhone, cleanEmail, created, hash]
    );
    const vendorId = result.lastID;
    if (cleanProducts.length) {
      for (const p of cleanProducts) {
        await db.run('INSERT INTO products (vendor_id,name,category,price,description) VALUES (?,?,?,?,?)',
          [vendorId, p.name, p.category, p.price, p.description]
        );
      }
    }
    const token = jwt.sign({ id: vendorId }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ ok: true, id: vendorId, token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Register as vendor (creates vendor with password and returns token)
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, username, email, password, type, description, address } = req.body;
    const cleanUsername = sanitizeUsername(username);
    if (!cleanUsername || cleanUsername.length < 3) return res.status(400).json({ error: 'username required (min 3 chars)' });
    const cleanEmail = sanitizeEmail(email);
    if (!cleanEmail || !password) return res.status(400).json({ error: 'email and password required' });
    const existingUsername = await db.get('SELECT id FROM vendors WHERE lower(username) = lower(?)', [cleanUsername]);
    if (existingUsername) return res.status(400).json({ error: 'username already registered' });
    const existing = await db.get('SELECT * FROM vendors WHERE email = ?', [cleanEmail]);
    if (existing) return res.status(400).json({ error: 'email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const result = await db.run('INSERT INTO vendors (name,username,type,description,address,lat,lng,phone,email,created_at,password_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [sanitizeString(name, 120), cleanUsername, sanitizeType(type), sanitizeString(description, 1000), sanitizeString(address, 240), null, null, '', cleanEmail, Date.now(), hash]
    );
    const id = result.lastID;
    const token = jwt.sign({ id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ ok: true, id, token });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, email, username, password } = req.body;
    const cleanIdentifier = sanitizeString(identifier || email || username, 120).toLowerCase();
    if (!cleanIdentifier || !password) return res.status(400).json({ error: 'username/email and password required' });
    const user = await db.get('SELECT * FROM vendors WHERE lower(email) = ? OR lower(username) = ?', [cleanIdentifier, cleanIdentifier]);
    if (!user || !user.password_hash) return res.status(400).json({ error: 'invalid credentials' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(400).json({ error: 'invalid credentials' });
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ ok: true, id: user.id, token });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Return current authenticated vendor
app.get('/api/me', authenticateToken, async (req, res) => {
  try {
    const id = req.user.id;
    const v = await db.get('SELECT id,name,type,description,address,lat,lng,phone,email,image FROM vendors WHERE id = ?', [id]);
    if (!v) return res.status(404).json({ error: 'not found' });
    v.products = await db.all('SELECT * FROM products WHERE vendor_id = ?', [v.id]);
    res.json(v);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Update profile for authenticated vendor
app.put('/api/me', authenticateToken, async (req, res) => {
  try {
    const id = req.user.id;
    const { name, type, description, address, phone, email } = req.body;
    const cleanName = sanitizeString(name, 120);
    const cleanType = sanitizeType(type);
    const cleanDescription = sanitizeString(description, 1000);
    const cleanAddress = sanitizeString(address, 240);
    const cleanPhone = sanitizeString(phone, 40);
    const cleanEmail = sanitizeEmail(email);
    let lat = null, lng = null;
    if (cleanAddress) {
      const g = await geocodeAddress(cleanAddress);
      if (g) {
        lat = g.lat; lng = g.lng;
      }
    }
    await db.run(
      'UPDATE vendors SET name = ?, type = ?, description = ?, address = ?, lat = coalesce(?, lat), lng = coalesce(?, lng), phone = ?, email = ? WHERE id = ?',
      [cleanName, cleanType, cleanDescription, cleanAddress, lat, lng, cleanPhone, cleanEmail, id]
    );
    const v = await db.get('SELECT id,name,type,description,address,lat,lng,phone,email,image FROM vendors WHERE id = ?', [id]);
    v.products = await db.all('SELECT * FROM products WHERE vendor_id = ?', [id]);
    res.json(v);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Product CRUD for vendor (authenticated)
app.post('/api/vendors/:id/products', authenticateToken, async (req, res) => {
  try {
    const vendorId = Number(req.params.id);
    if (req.user.id !== vendorId) return res.status(403).json({ error: 'forbidden' });
    const { name, category, price, description } = req.body;
    const cleanName = sanitizeString(name, 120);
    if (!cleanName) return res.status(400).json({ error: 'name required' });
    const r = await db.run('INSERT INTO products (vendor_id,name,category,price,description) VALUES (?,?,?,?,?)', [vendorId, cleanName, sanitizeString(category, 80), sanitizeNumber(price) || 0, sanitizeString(description, 500)]);
    const p = await db.get('SELECT * FROM products WHERE id = ?', [r.lastID]);
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/vendors/:id/products/:pid', authenticateToken, async (req, res) => {
  try {
    const vendorId = Number(req.params.id);
    const pid = Number(req.params.pid);
    if (req.user.id !== vendorId) return res.status(403).json({ error: 'forbidden' });
    const { name, category, price, description } = req.body;
    await db.run('UPDATE products SET name = ?, category = ?, price = ?, description = ? WHERE id = ? AND vendor_id = ?', [sanitizeString(name, 120), sanitizeString(category, 80), sanitizeNumber(price) || 0, sanitizeString(description, 500), pid, vendorId]);
    const p = await db.get('SELECT * FROM products WHERE id = ?', [pid]);
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/vendors/:id/products/:pid', authenticateToken, async (req, res) => {
  try {
    const vendorId = Number(req.params.id);
    const pid = Number(req.params.pid);
    if (req.user.id !== vendorId) return res.status(403).json({ error: 'forbidden' });
    await db.run('DELETE FROM products WHERE id = ? AND vendor_id = ?', [pid, vendorId]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Upload an image for vendor (authenticated)
app.post('/api/vendors/:id/upload', authenticateToken, upload.single('image'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (req.user.id !== id) return res.status(403).json({ error: 'forbidden' });
    if (!req.file) return res.status(400).json({ error: 'no file' });
    const rel = `/uploads/${req.file.filename}`;
    await db.run('UPDATE vendors SET image = ? WHERE id = ?', [rel, id]);
    res.json({ ok: true, url: rel });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Simple geocode endpoint for client-side use (rate limit responsibly)
app.get('/api/geocode', async (req, res) => {
  const address = req.query.address;
  if (!address) return res.status(400).json({ error: 'address required' });
  try {
    const g = await geocodeAddress(address);
    if (!g) return res.status(404).json({ error: 'not found' });
    res.json(g);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin authentication - hardcoded credentials (change in production)
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = '2310';

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    const token = jwt.sign({ admin: true }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ ok: true, token });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

// Admin authentication middleware
function authenticateAdmin(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth) return res.status(401).json({ error: 'missing token' });
  const parts = auth.split(' ');
  if (parts.length !== 2) return res.status(401).json({ error: 'malformed token' });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (!payload.admin) return res.status(403).json({ error: 'not admin' });
    req.admin = payload;
    next();
  } catch (e) {
    res.status(401).json({ error: 'invalid token' });
  }
}

// Get all farms
app.get('/api/admin/farms', authenticateAdmin, async (req, res) => {
  try {
    const farms = await db.all(`
      SELECT v.*, GROUP_CONCAT(p.name || '||' || p.category) as products_str
      FROM vendors v
      LEFT JOIN products p ON v.id = p.vendor_id
      GROUP BY v.id
      ORDER BY v.created_at DESC
    `);
    
    const farmsWithProducts = farms.map(f => ({
      ...f,
      products: f.products_str
        ? f.products_str.split(',').map(p => {
            const [name, category] = p.split('||');
            return { name, category };
          })
        : []
    }));
    delete farmsWithProducts.products_str;
    
    res.json({ farms: farmsWithProducts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update vendor profile (admin)
app.put('/api/admin/vendors/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { name, type, description, address, phone, email, password, products } = req.body;
    
    const cleanName = sanitizeString(name, 120);
    const cleanType = sanitizeType(type);
    const cleanDescription = sanitizeString(description, 1000);
    const cleanAddress = sanitizeString(address, 240);
    const cleanPhone = sanitizeString(phone, 40);
    const cleanEmail = sanitizeEmail(email);
    
    let lat = null, lng = null;
    if (cleanAddress) {
      const g = await geocodeAddress(cleanAddress);
      if (g) {
        lat = g.lat; lng = g.lng;
      }
    }
    
    // Update basic fields
    let query = 'UPDATE vendors SET name = ?, type = ?, description = ?, address = ?, lat = coalesce(?, lat), lng = coalesce(?, lng), phone = ?, email = ?';
    let params = [cleanName, cleanType, cleanDescription, cleanAddress, lat, lng, cleanPhone, cleanEmail];
    
    // Update password if provided
    if (password && String(password).length >= 6) {
      const hash = await bcrypt.hash(String(password), 10);
      query += ', password_hash = ?';
      params.push(hash);
    }
    
    query += ' WHERE id = ?';
    params.push(id);
    
    await db.run(query, params);
    
    // Handle products if provided
    if (Array.isArray(products)) {
      // Delete existing products
      await db.run('DELETE FROM products WHERE vendor_id = ?', [id]);
      
      // Add new products
      for (const p of products) {
        const cleanPName = sanitizeString(p.name, 120);
        const cleanCategory = sanitizeString(p.category, 50);
        const cleanPrice = sanitizeNumber(p.price) || 0;
        const cleanPDesc = sanitizeString(p.description, 500);
        
        if (cleanPName) {
          await db.run(
            'INSERT INTO products (vendor_id, name, category, price, description) VALUES (?, ?, ?, ?, ?)',
            [id, cleanPName, cleanCategory, cleanPrice, cleanPDesc]
          );
        }
      }
    }
    
    const v = await db.get('SELECT id,name,type,description,address,lat,lng,phone,email,image FROM vendors WHERE id = ?', [id]);
    v.products = await db.all('SELECT * FROM products WHERE vendor_id = ?', [id]);
    res.json(v);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete farm
app.delete('/api/admin/farms/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await db.run('DELETE FROM products WHERE vendor_id = ?', [id]);
    await db.run('DELETE FROM vendors WHERE id = ?', [id]);
    res.json({ ok: true, message: 'Farm deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all users
app.get('/api/admin/users', authenticateAdmin, async (req, res) => {
  try {
    const users = await db.all(`
      SELECT id, name, username, email, type, created_at
      FROM vendors
      ORDER BY created_at DESC
    `);
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete user
app.delete('/api/admin/users/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await db.run('DELETE FROM products WHERE vendor_id = ?', [id]);
    await db.run('DELETE FROM vendors WHERE id = ?', [id]);
    res.json({ ok: true, message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get statistics
app.get('/api/admin/stats', authenticateAdmin, async (req, res) => {
  try {
    const totalFarmsRow = await db.get('SELECT COUNT(*) as count FROM vendors');
    const totalUsersRow = await db.get('SELECT COUNT(*) as count FROM vendors');
    const totalProductsRow = await db.get('SELECT COUNT(*) as count FROM products');
    const totalFarms = totalFarmsRow.count;
    const totalUsers = totalUsersRow.count;
    const totalProducts = totalProductsRow.count;
    res.json({ totalFarms, totalUsers, totalProducts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reset database
app.post('/api/admin/reset-db', authenticateAdmin, async (req, res) => {
  try {
    await db.run('DELETE FROM products');
    await db.run('DELETE FROM vendors');
    res.json({ ok: true, message: 'Database reset' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3005;
ensureVendorColumns()
  .then(() => {
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('Schema check failed:', err.message);
    process.exit(1);
  });
