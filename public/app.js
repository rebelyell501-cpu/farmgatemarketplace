let map, markersLayer;
let featuredFarmsLayer;
let allListings = [];
let currentPage = 1;
const pageSize = 6;

const featuredFarmPins = [
  { name: 'Sample Brockville Riverbend Farm', lat: 44.6501, lng: -75.7020, note: 'Mixed vegetables, eggs, and honey' },
  { name: 'Sample Elizabethtown Market Garden', lat: 44.6060, lng: -75.6040, note: 'Seasonal produce and herbs' },
  { name: 'Sample Lyn Valley Farm', lat: 44.6162, lng: -75.8210, note: 'Fresh produce and preserves' },
  { name: 'Sample North Augusta Family Farm', lat: 44.7007, lng: -75.6478, note: 'Farm stand and local pickup' }
];

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function summarizeProducts(products) {
  if (!Array.isArray(products) || !products.length) {
    return { names: 'No products listed', categories: '' };
  }
  const names = [...new Set(products.map(p => (p.name || '').trim()).filter(Boolean))];
  const categories = [...new Set(products.map(p => (p.category || '').trim()).filter(Boolean))];
  return {
    names: names.length ? names.join(', ') : 'No products listed',
    categories: categories.join(', ')
  };
}

function initMap() {
  if (map) return;
  map = L.map('map').setView([44.5895, -75.6843], 10);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
  featuredFarmsLayer = L.layerGroup().addTo(map);
  renderFeaturedFarmPins();
}

function renderFeaturedFarmPins() {
  if (!featuredFarmsLayer) return;
  featuredFarmsLayer.clearLayers();
  for (const farm of featuredFarmPins) {
    const pin = L.circleMarker([farm.lat, farm.lng], {
      radius: 7,
      color: '#1f4f16',
      weight: 2,
      fillColor: '#7dbf4d',
      fillOpacity: 0.9
    }).bindPopup(`<strong>${escapeHtml(farm.name)}</strong><br>${escapeHtml(farm.note)}<br><em>Featured farm pin</em>`);
    pin.addTo(featuredFarmsLayer);
  }
}

function renderList(data) {
  const list = document.getElementById('list');
  list.innerHTML = '';
  if (!data.length) {
    list.innerHTML = '<p>No listings found.</p>';
    markersLayer.clearLayers();
    document.getElementById('status').innerText = '0 results';
    document.getElementById('pager').innerHTML = '';
    return;
  }
  const start = (currentPage - 1) * pageSize;
  const pageItems = data.slice(start, start + pageSize);
  const totalPages = Math.ceil(data.length / pageSize);

  markersLayer.clearLayers();
  const bounds = [];
  for (const v of pageItems) {
    const productSummary = summarizeProducts(v.products);
    const div = document.createElement('div');
    div.className = 'card listing-card';
    div.innerHTML = `
      <div class="listing-title"><h2>${escapeHtml(v.name)}</h2><span class="listing-type">${escapeHtml(v.type || 'vendor')}</span></div>
      ${v.image ? `<div><img class="listing-image" src="${escapeHtml(v.image)}" alt="${escapeHtml(v.name)}"/></div>` : ''}
      <div class="listing-meta">${escapeHtml(v.description || '')}</div>
      <div class="listing-meta"><strong>Address:</strong> ${escapeHtml(v.address || 'N/A')}</div>
      <div class="listing-products"><strong>Products:</strong> ${escapeHtml(productSummary.names)}</div>
      ${productSummary.categories ? `<div class="listing-meta"><strong>Categories:</strong> ${escapeHtml(productSummary.categories)}</div>` : ''}
      ${v.distance ? `<div class="listing-meta">Distance: ${v.distance.toFixed(1)} km</div>` : ''}
    `;
    list.appendChild(div);

    if (v.lat && v.lng) {
      const m = L.marker([v.lat, v.lng]).bindPopup(`<strong>${v.name}</strong><br>${v.address || ''}`);
      m.addTo(markersLayer);
      bounds.push([v.lat, v.lng]);
    }
  }
  if (bounds.length) {
    map.fitBounds(bounds, { maxZoom: 14 });
  }
  document.getElementById('status').innerText = `${data.length} result${data.length === 1 ? '' : 's'} · page ${currentPage} of ${totalPages}`;
  renderPager(totalPages);
}

function renderPager(totalPages) {
  const pager = document.getElementById('pager');
  pager.innerHTML = '';
  if (totalPages <= 1) return;
  const prev = document.createElement('button');
  prev.textContent = 'Previous';
  prev.disabled = currentPage === 1;
  prev.addEventListener('click', () => { currentPage--; renderList(allListings); });
  pager.appendChild(prev);

  const pageLabel = document.createElement('span');
  pageLabel.textContent = `Page ${currentPage} of ${totalPages}`;
  pager.appendChild(pageLabel);

  const next = document.createElement('button');
  next.textContent = 'Next';
  next.disabled = currentPage === totalPages;
  next.addEventListener('click', () => { currentPage++; renderList(allListings); });
  pager.appendChild(next);
}

function showError(message) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = 'error';
}

function clearError() {
  const status = document.getElementById('status');
  status.textContent = '';
  status.className = '';
}

async function loadCategories() {
  const categoryEl = document.getElementById('category');
  if (!categoryEl) return;
  const selected = categoryEl.value;
  try {
    const res = await fetch('/api/categories');
    const data = await res.json();
    if (!res.ok || !Array.isArray(data)) return;
    categoryEl.innerHTML = '<option value="">All categories</option>';
    for (const c of data) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      categoryEl.appendChild(opt);
    }
    if (selected && data.includes(selected)) {
      categoryEl.value = selected;
    }
  } catch (e) {
    console.error(e);
  }
}

async function loadWithDistance() {
  const q = document.getElementById('search').value.trim();
  const type = document.getElementById('type').value;
  const category = document.getElementById('category').value;

  const apiParams = new URLSearchParams();
  if (q) apiParams.set('q', q);
  if (type) apiParams.set('type', type);
  if (category) apiParams.set('category', category);
  const res = await fetch('/api/listings?' + apiParams.toString());
  const data = await res.json();
  if (!res.ok) { showError(data.error || 'Search failed'); return; }
  clearError();
  allListings = data;
  currentPage = 1;
  renderList(allListings);
}

document.getElementById('go').addEventListener('click', loadWithDistance);

['search'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadWithDistance();
    }
  });
});

document.getElementById('clear').addEventListener('click', () => {
  document.getElementById('search').value = '';
  document.getElementById('type').value = '';
  document.getElementById('category').value = '';
  loadWithDistance().catch(err => { console.error(err); showError('Search error'); });
});

document.getElementById('browseFarms').addEventListener('click', () => {
  window.location.href = 'browse-farms.html';
});

// load initial
try {
  loadCategories().catch(() => {});
  loadWithDistance().catch(() => {});
} catch(e) { console.error(e); }

