Farmgate Marketplace

Quick start

1. Install dependencies

```bash
npm install
```

2. Initialize the SQLite database (creates sample data)

```bash
npm run init-db
```

3. Start the server

```bash
npm start
```

4. Open http://localhost:3000 in your browser.


Authentication & uploads

- Register and login endpoints are available: `POST /api/auth/register` and `POST /api/auth/login`.
- Both accept JSON `{ "email","password", ... }`. Login returns a JWT. Set `JWT_SECRET` to a secure value in production.
- Upload endpoint: `POST /api/vendors/:id/upload` expects `multipart/form-data` with field `image` and `Authorization: Bearer <token>` header. Uploaded files are stored in `public/uploads` and the vendor's `image` column is updated.

Backfill geocoding

- A helper script `geocode-missing.js` will geocode vendors missing coordinates. Run:

```bash
node geocode-missing.js
```

Migration

- If you already have existing vendors, run the migration to add `password_hash` and `image` columns:

```bash
node migrate-add-columns.js
```

Geocoding

- The server uses OpenStreetMap Nominatim to geocode free-text addresses when latitude/longitude are not provided.
- To be a good citizen, set an identifying contact email in the environment when running the server:

```bash
export GEOCODER_EMAIL="you@example.com"
```

On Windows PowerShell:

```powershell
$env:GEOCODER_EMAIL = "you@example.com"
```

- For production or heavy use, replace Nominatim with a paid geocoding provider and follow their usage policy.
