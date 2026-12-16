# Tutorial Website

A complete website for selling short software and AI tutorials.

**For learners:** sign in with Google, browse by category and sub-category, pay with Razorpay (UPI, cards, net banking), get lifetime access in **My Tutorials**, and watch each lesson in any language it's available in.

**For you (admin):** add courses, lessons and videos (one video per language), manage categories, languages, orders, customers and support messages, and edit every page's text. There is **one main admin**. The main admin creates other admin users and gives each one a **role** with exactly the permissions you choose.

Built with Node.js, Express and SQLite. It runs as a single program with no separate database server.

---

## 1. Run it on your computer (5 minutes)

1. Install **Node.js 20 or newer** from https://nodejs.org
2. Open a terminal in this folder and run:
   ```
   npm install
   cp .env.example .env
   ```
3. Open `.env` and set at least:
   ```
   NODE_ENV=development
   BASE_URL=http://localhost:3000
   OWNER_EMAIL=you@yourdomain.com
   OWNER_PASSWORD=a-strong-password-here
   DEV_LOGIN=1
   ALLOW_TEST_CHECKOUT=1
   ```
4. Start it: `npm start` → open http://localhost:3000
   - Admin panel: http://localhost:3000/admin (sign in with OWNER_EMAIL / OWNER_PASSWORD)
   - `DEV_LOGIN` and `ALLOW_TEST_CHECKOUT` let you test sign-in and buying without Google or Razorpay keys. They **never** work when `NODE_ENV=production`.

## 2. Google sign-in

1. Go to https://console.cloud.google.com → create a project.
2. **APIs & Services → OAuth consent screen**: choose *External*, fill in the app name, support email and your domain, then publish the app.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** → *Web application*.
   - Authorised JavaScript origin: `https://www.yourdomain.com`
   - Authorised redirect URI: `https://www.yourdomain.com/auth/google/callback`
4. Copy the Client ID and Client secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## 3. Razorpay payments

1. Sign up at https://razorpay.com and complete KYC. Razorpay reviews your website, so first fill in your business address and support email under **Admin → Settings & pages**.
2. **Account & Settings → API Keys** → generate keys → put them in `.env` as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. (Use *Test mode* keys first, then switch to *Live* keys.)
3. **Account & Settings → Webhooks → Add new webhook**
   - URL: `https://www.yourdomain.com/webhooks/razorpay`
   - Secret: any long random text → also put it in `.env` as `RAZORPAY_WEBHOOK_SECRET`
   - Events: `payment.captured`, `order.paid`, `payment.failed`

   With the webhook set up, a purchase is still recorded if a buyer closes the browser right after paying.

## 4. Put it online

The site needs a server that keeps its files between restarts, because the database and uploaded videos are stored in the `data/`, `storage/` and `public/uploads/` folders. Use any of these:

**A. VPS (recommended — e.g. Hostinger VPS, DigitalOcean, AWS Lightsail; Ubuntu)**
```bash
# on the server
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs nginx
git clone <your repo> tutorials && cd tutorials   # or upload this folder
npm install --omit=dev
cp .env.example .env && nano .env                 # fill in everything, NODE_ENV=production
sudo npm i -g pm2 && pm2 start src/server.js --name tutorials && pm2 save && pm2 startup
```
Nginx (`/etc/nginx/sites-available/tutorials`):
```
server {
  server_name yourdomain.com www.yourdomain.com;
  client_max_body_size 2100M;          # allows large video uploads
  location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host;
               proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme;
               proxy_request_buffering off; proxy_read_timeout 600s; }
}
```
Then `sudo ln -s /etc/nginx/sites-available/tutorials /etc/nginx/sites-enabled/ && sudo nginx -s reload` and add free HTTPS with `sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx`.

**B. Railway / Render:** deploy this folder as a Node app with start command `npm start`, add a **persistent volume/disk**, and set `DATA_DIR` to the volume path. Uploaded videos also need persistent storage. For video-heavy sites, host videos on Bunny Stream or Vimeo and paste the links instead (see below).

After the first start, remove `OWNER_PASSWORD` from `.env`. Locked out? Run `npm run reset-owner -- you@email.com "new password"`.

## 5. Adding tutorials

1. **Admin → Categories**: main categories (e.g. *Claude*) and their sub-categories (e.g. *Claude Code*).
2. **Admin → Courses → New course**: title, category, price, description, thumbnail. Optional translations of the title and description for each language.
3. **Lessons & videos**: add lessons, then add one video per language for each lesson:
   - **Upload a file**: stored on your server and streamed only to buyers.
   - **Paste a link**: YouTube (set to *Unlisted*), Vimeo, Bunny Stream embed, or a direct `.mp4` link. Unlisted YouTube links can still be shared by someone who has them. Bunny Stream or Vimeo with domain restriction protects paid videos better.
   - Tick **Free preview** on a lesson to let anyone watch it on the course page.
4. **Languages**: add more languages (e.g. Telugu, Kannada) or switch them off.

## 6. Admin users & roles

- Only the **main admin** sees *Admin users* and *Roles*.
- **Roles** are permission sets. Two are included: *Content Manager* (courses, categories, languages) and *Support Agent* (support tickets, customers, orders). Edit them or create your own.
- **Admin users** sign in at `/admin` with email and password. Change a person's role at any time, or untick *Can sign in* to disable them.
- Every important admin action is recorded under *Recent admin activity*.

## 7. Backups

Back up these three folders regularly: `data/` (database), `storage/videos/` (uploaded videos) and `public/uploads/` (thumbnails).
