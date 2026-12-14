# MechJourney — My B.Tech Mechanical Engineering Journey

**Created By:** Subham Ghosh  
**Course:** B.Tech Mechanical Engineering  
**Duration:** 4 Years (8 Semesters)

MechJourney is a complete, responsive academic platform built with **HTML5, CSS3, and Vanilla JavaScript** on the frontend, backed by a zero-dependency compiled **.NET Framework 4.8 HTTP server**, persistent JSON relational store, PDF file storage, separated student & admin authentication, and admin visitor analytics.

---

## Quick Start (Windows)

1. Double-click **`start.bat`** (or run from PowerShell):
   ```powershell
   .\bin\MechJourneyServer.exe 8080
   ```
2. Open your browser to **`http://localhost:8080/`**.
   - **Mobile Access (Same Wi-Fi):** When the server starts, it prints your local Wi-Fi URL (e.g. `http://192.168.x.x:8080/`) in the console and in the **Admin Dashboard**. Open that URL on your mobile phone connected to the same Wi-Fi (allow Windows Defender Firewall if prompted).
3. If you modify any `.cs` files in `server/`, rebuild with:
   ```powershell
   powershell -ExecutionPolicy Bypass -File build.ps1
   ```

---

## Cloud Deployment (24×7 Live from GitHub — Free on Render.com)

> **Why not GitHub Pages?** GitHub Pages only hosts static HTML/CSS/JS files and cannot run backend login, database, file uploads, or chat servers. Use **Render.com** (or Railway / Fly.io) connected to your GitHub repo instead.

1. Push this project folder to your GitHub repository (`git add . && git commit -m "Add cloud Node.js server" && git push`).
2. Go to **[render.com](https://render.com)** → Sign in with **GitHub** → Click **New + → Web Service** (or **Blueprint** to auto-read `render.yaml`).
3. Select your repository and verify:
   - **Runtime:** `Node`
   - **Build Command:** *(leave empty)*
   - **Start Command:** `node server.js`
4. Click **Deploy Web Service** — your full-stack website (including Admin, Student Login, PDFs, 1-to-1 Chat, Voice Notes, WebRTC Calls, Communities, and Analytics) will be live at `https://<your-app>.onrender.com`!

---

## Single Administrator Access

Only **one** administrator account exists (Subham Ghosh), separated from regular student accounts:

- **Admin Login URL:** `http://localhost:8080/#/admin-login`
- **Username:** `admin` (or email `subhamghosh8260@gmail.com`)
- **Initial Password:** `Subham@123` *(or set `MECHJOURNEY_ADMIN_PASSWORD` environment variable before first launch)*

> **Security Tip:** Sign in to the Admin Dashboard, open the **Admin Security** tab, and change the administrator password right away.

---

## Implemented Features

- **Homepage & 8-Semester Structure**: Displays MechJourney branding, Subham Ghosh's B.Tech Mechanical Engineering intro, live Bento summary cards, and all 8 semesters (Semester 1–8) ready to manage without unnecessary dummy academic materials.
- **Subject-Wise 6 Sections**:
  1. Mid-Semester Question Papers (PDF upload, preview & download)
  2. End-Semester Question Papers (PDF upload, preview & download)
  3. Lab Records (PDF upload, preview & download)
  4. Class Notes (PDF upload, preview & download)
  5. YouTube Study Materials (embedded video player & external link)
  6. Projects (PDF upload, preview & download)
- **Separated User & Admin Authentication**:
  - Students register/sign in at `#/login` (`mj_user_session` HttpOnly HMAC-signed cookie) to view/download PDFs and watch videos.
  - Admin signs in at `#/admin-login` (`mj_admin_session` HttpOnly HMAC-signed cookie) with full CRUD over semesters, subjects, PDFs, YouTube links, and analytics.
  - Passwords are salted and hashed with **PBKDF2-HMAC-SHA256** (100,000 iterations).
- **Admin Visitor Analytics (`#/admin`)**:
  - Total website visitors (unique visitor cookie tracking)
  - Total visits
  - Total registered users
  - Currently logged-in users
  - Semester-wise page views chart & breakdown table
  - Subject-wise page views chart & ranking
- **1-to-1 Private Student ↔ Admin Chat**: Logged-in students have an individual private chat thread with Subham (`#/chat`), and Admin manages all private student conversations from **Admin Dashboard → Student Chats**.
- **Dynamic Semester Controls**: Admin can set any semester (`Completed`, `Current`, `Upcoming`) in the Admin Dashboard, dynamically updating the homepage hero and progress indicator.
- **Responsive Design**: Desktop top navigation bar + mobile bottom navigation bar (`< 768px`), global instant search (`#/search`), PDF preview modal, and YouTube modal player.
