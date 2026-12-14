(function () {
  "use strict";

  const CATEGORIES = [
    { key: "mid_sem", label: "Mid-Semester Question Papers", short: "Mid-Sem", icon: "M" },
    { key: "end_sem", label: "End-Semester Question Papers", short: "End-Sem", icon: "E" },
    { key: "lab_record", label: "Lab Records", short: "Lab Records", icon: "L" },
    { key: "class_notes", label: "Class Notes", short: "Class Notes", icon: "N" },
    { key: "youtube", label: "YouTube Study Materials", short: "YouTube", icon: "YT" },
    { key: "project", label: "Projects", short: "Projects", icon: "P" },
  ];

  const state = {
    overview: null,
    user: null,
    admin: null,
    semesterFilter: "All",
    subjectCategoryTab: "all",
    adminTab: "analytics",
    adminSelectedChatUserId: null,
    adminSubSemFilter: "all",
    adminMatSemFilter: "all",
    adminMatCatFilter: "all",
    visitTracked: false,
    chatPollTimer: null,
  };

  function clearChatPoll() {
    if (state.chatPollTimer) {
      clearInterval(state.chatPollTimer);
      state.chatPollTimer = null;
    }
  }

  const appEl = document.getElementById("app");
  const topbarActions = document.getElementById("topbarActions");
  const navAdminLink = document.getElementById("navAdminLink");
  const navChatLink = document.getElementById("navChatLink");
  const navChatBadge = document.getElementById("navChatBadge");
  const floatingChatBtn = document.getElementById("floatingChatBtn");
  const floatingChatBadge = document.getElementById("floatingChatBadge");
  const mobileAccountLink = document.getElementById("mobileAccountLink");
  const mobileAccountLabel = document.getElementById("mobileAccountLabel");

  // Modal elements
  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalDialog = document.getElementById("modalDialog");
  const modalTitle = document.getElementById("modalTitle");
  const modalSubtitle = document.getElementById("modalSubtitle");
  const modalHeaderActions = document.getElementById("modalHeaderActions");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");

  // ==================== UTILITIES ====================
  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function toast(message, type) {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast " + (type || "success");
    el.innerHTML = `<span>${esc(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function arrowSvg() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;
  }

  function statusClass(status) {
    const s = String(status || "").toLowerCase();
    if (s === "completed") return "status-completed";
    if (s === "current") return "status-current";
    return "status-upcoming";
  }

  function getCategoryMeta(key) {
    return CATEGORIES.find((c) => c.key === key) || { key: key, label: key, short: key, icon: "?" };
  }

  // ==================== MODAL ====================
  function openModal(opts) {
    modalTitle.textContent = opts.title || "";
    modalSubtitle.textContent = opts.subtitle || "";
    modalDialog.className = "modal-dialog" + (opts.narrow ? " modal-narrow" : "");

    // Reset extra header buttons except close btn
    while (modalHeaderActions.firstChild !== modalCloseBtn) {
      modalHeaderActions.removeChild(modalHeaderActions.firstChild);
    }
    if (opts.extraActionHtml) {
      const wrap = document.createElement("div");
      wrap.innerHTML = opts.extraActionHtml;
      while (wrap.firstChild) {
        modalHeaderActions.insertBefore(wrap.firstChild, modalCloseBtn);
      }
    }

    modalBody.innerHTML = opts.bodyHtml || "";
    modalBackdrop.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    modalBackdrop.hidden = true;
    modalBody.innerHTML = "";
    document.body.style.overflow = "";
  }

  modalCloseBtn.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modalBackdrop.hidden) closeModal();
  });

  function openPdfModal(mat) {
    const previewUrl = mat.fileUrl;
    const downloadUrl = mat.fileUrl + "?download=1";
    openModal({
      title: mat.title,
      subtitle: `${mat.fileName || "Document.pdf"} • ${formatBytes(mat.fileSizeBytes)}`,
      extraActionHtml: `<a href="${esc(downloadUrl)}" class="btn btn-electric btn-sm" download>Download PDF</a>`,
      bodyHtml: `
        <iframe class="pdf-frame" src="${esc(previewUrl)}" title="${esc(mat.title)}"></iframe>
        <p style="margin:10px 0 0;font-size:0.82rem;color:var(--text-muted);">
          If your browser blocks inline PDF preview, use the <strong>Download PDF</strong> button above.
        </p>
      `,
    });
  }

  function openYoutubeModal(mat) {
    MechAPI.trackMaterialView(mat.id);
    const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(mat.youtubeVideoId)}?autoplay=1&rel=0`;
    openModal({
      title: mat.title,
      subtitle: mat.tag || "YouTube Study Material",
      extraActionHtml: `<a href="${esc(mat.youtubeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Open on YouTube</a>`,
      bodyHtml: `
        <iframe class="yt-embed-frame" src="${esc(embedUrl)}" title="${esc(mat.title)}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        ${mat.description ? `<p style="margin:14px 0 0;color:var(--text-muted);font-size:0.9rem;">${esc(mat.description)}</p>` : ""}
      `,
    });
  }

  // ==================== HEADER & NAV SYNC ====================
  async function syncSession() {
    const data = await MechAPI.overview();
    state.overview = data;
    state.user = data.auth ? data.auth.user : null;
    state.admin = data.auth ? data.auth.admin : null;
    renderTopbar();
  }

  function renderTopbar() {
    const route = parseHash().route;
    document.querySelectorAll(".nav-link, .mobile-nav-item").forEach((el) => {
      const r = el.getAttribute("data-route");
      let active = r === route;
      if (route === "semester" || route === "subject") active = r === "semesters";
      if (route === "login" || route === "admin-login") active = r === "account";
      el.classList.toggle("active", active);
    });

    if (navAdminLink) navAdminLink.hidden = !state.admin;

    const unreadStudentChats = state.user ? Number(state.user.unreadChats || 0) : 0;
    if (navChatLink) {
      navChatLink.hidden = !state.user;
      if (navChatBadge) {
        navChatBadge.hidden = unreadStudentChats === 0;
        navChatBadge.textContent = String(unreadStudentChats);
      }
    }
    if (floatingChatBtn) {
      floatingChatBtn.hidden = !state.user || route === "chat";
      if (floatingChatBadge) {
        floatingChatBadge.hidden = unreadStudentChats === 0;
        floatingChatBadge.textContent = String(unreadStudentChats);
      }
    }

    if (window.MechVoice) {
      MechVoice.syncAdminHeartbeat(Boolean(state.admin), toast);
      MechVoice.syncStudentHeartbeat(Boolean(state.user), toast);
    }

    if (state.admin) {
      mobileAccountLink.setAttribute("href", "#/admin");
      mobileAccountLabel.textContent = "Admin";
    } else if (state.user) {
      mobileAccountLink.setAttribute("href", "#/login");
      mobileAccountLabel.textContent = state.user.name.split(" ")[0];
    } else {
      mobileAccountLink.setAttribute("href", "#/login");
      mobileAccountLabel.textContent = "Login";
    }

    let html = `
      <button type="button" class="btn btn-secondary btn-sm" id="btnNotifications" title="Note Upload Notifications" aria-label="Notifications">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
      </button>
    `;
    if (state.user) {
      const initial = esc((state.user.name || "U")[0].toUpperCase());
      html += `
        <div class="user-pill" title="Logged in Student">
          <span class="user-avatar">${initial}</span>
          <span>${esc(state.user.name)}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btnUserLogout">Logout</button>
      `;
    } else if (!state.admin) {
      html += `<a href="#/login" class="btn btn-primary btn-sm">Student Login</a>`;
    }

    if (state.admin) {
      html += `
        <a href="#/admin" class="btn btn-electric btn-sm">Admin Dashboard</a>
        <button type="button" class="btn btn-secondary btn-sm" id="btnAdminLogout">Admin Out</button>
      `;
    } else {
      html += `<a href="#/admin-login" class="btn btn-secondary btn-sm">Admin</a>`;
    }

    topbarActions.innerHTML = html;

    const notifBtn = document.getElementById("btnNotifications");
    if (notifBtn) notifBtn.addEventListener("click", openNotificationsModal);

    const uOut = document.getElementById("btnUserLogout");
    if (uOut) {
      uOut.addEventListener("click", async () => {
        await MechAPI.userLogout();
        toast("Logged out successfully.");
        await syncSession();
        routeView();
      });
    }
    const aOut = document.getElementById("btnAdminLogout");
    if (aOut) {
      aOut.addEventListener("click", async () => {
        await MechAPI.adminLogout();
        toast("Admin logged out.");
        await syncSession();
        if (parseHash().route === "admin") location.hash = "#/";
        else routeView();
      });
    }
  }

  // ==================== ROUTER ====================
  function parseHash() {
    const raw = (location.hash || "#/").replace(/^#/, "");
    const parts = raw.split("/").filter(Boolean);
    if (parts.length === 0) return { route: "home" };
    if (parts[0] === "semesters") return { route: "semesters" };
    if (parts[0] === "semester" && parts[1]) return { route: "semester", id: parts[1] };
    if (parts[0] === "subject" && parts[1]) return { route: "subject", id: parts[1] };
    if (parts[0] === "search") return { route: "search" };
    if (parts[0] === "community") return { route: "community", id: parts[1] || null };
    if (parts[0] === "chat") return { route: "chat" };
    if (parts[0] === "login") return { route: "login" };
    if (parts[0] === "admin-login") return { route: "admin-login" };
    if (parts[0] === "admin") return { route: "admin" };
    return { route: "home" };
  }

  async function openNotificationsModal() {
    openModal({
      title: "Study Material Notifications",
      subtitle: "Automatic updates whenever new PDFs or YouTube study materials are uploaded.",
      narrow: true,
      bodyHtml: `<div class="empty-state" style="padding:20px;"><p>Loading notifications...</p></div>`,
    });
    try {
      const res = await MechAPI.notifications();
      const list = res.notifications || [];
      if (list.length === 0) {
        modalBody.innerHTML = `<div class="empty-state"><p>No notifications yet. When Subham uploads notes or papers, they appear here and go to registered emails.</p></div>`;
        return;
      }
      modalBody.innerHTML = list
        .map(
          (n) => `
          <div style="padding:12px 14px;border:1px solid var(--border);border-radius:14px;margin-bottom:10px;background:#fafbfd;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong style="font-size:0.9rem;">${esc(n.title)}</strong>
              <span style="font-size:0.74rem;color:var(--text-muted);">${formatDate(n.createdAt)}</span>
            </div>
            <p style="margin:5px 0 8px;font-size:0.84rem;color:var(--text-muted);">${esc(n.message)}</p>
            <a href="#/subject/${esc(n.subjectId)}" class="btn btn-secondary btn-sm" onclick="document.getElementById('modalCloseBtn').click()">Open Subject</a>
          </div>`
        )
        .join("");
    } catch (err) {
      modalBody.innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
    }
  }

  async function routeView() {
    clearChatPoll();
    if (!state.overview) {
      try {
        await syncSession();
      } catch (err) {
        appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Unable to load MechJourney</h4><p>${esc(err.message)}</p></div></div>`;
        return;
      }
    } else {
      renderTopbar();
    }

    const r = parseHash();
    window.scrollTo({ top: 0, behavior: "instant" });
    appEl.classList.remove("view-enter");
    void appEl.offsetWidth;
    appEl.classList.add("view-enter");

    if (r.route === "home") return renderHome(false);
    if (r.route === "semesters") return renderHome(true);
    if (r.route === "semester") return renderSemester(r.id);
    if (r.route === "subject") return renderSubject(r.id);
    if (r.route === "search") return renderSearch();
    if (r.route === "community") return renderCommunity(r.id);
    if (r.route === "chat") return renderUserChat();
    if (r.route === "login") return renderUserAuth();
    if (r.route === "admin-login") return renderAdminLogin();
    if (r.route === "admin") return renderAdminDashboard();
    return renderHome(false);
  }

  // ==================== HOMEPAGE & 8 SEMESTERS ====================
  async function renderHome(semestersOnly) {
    await syncSession();
    const { semesters, stats, motivationNote, site } = state.overview;
    const currentSem = (site && site.currentSemester) || 4;
    const journeyPct = site && site.journeyPercent != null ? site.journeyPercent : Math.round((currentSem / 8) * 100);
    const note = motivationNote || {
      title: "Quick Note",
      message: "Every equation solved and every lab completed brings you one step closer to becoming a great Mechanical Engineer. Keep going!",
      author: "Subham Ghosh",
    };

    const filteredSemesters = semesters.filter((s) => {
      if (state.semesterFilter === "All") return true;
      return s.status === state.semesterFilter;
    });

    const heroHtml = semestersOnly
      ? ""
      : `
      <section class="hero-grid">
        <div class="hero-card">
          <div>
            <div class="hero-top">
              <img src="/assets/logo.jpg" alt="MechJourneyGhosh Logo" class="hero-logo" />
              <div>
                <div class="hero-kicker">B.Tech Mechanical Engineering • 4 Years (8 Semesters)</div>
                <h1 class="hero-title">MechJourney</h1>
                <p class="hero-author">Created by <strong>Subham Ghosh</strong> • Currently in Semester ${currentSem}</p>
              </div>
            </div>
            <p class="hero-desc" style="margin-top:18px;">
              Welcome to my complete 4-year B.Tech Mechanical Engineering academic archive. Here I document and share
              semester-by-semester mid-sem &amp; end-sem question papers, class notes, lab records, engineering projects,
              and curated YouTube study playlists from 1st semester through 8th semester.
            </p>
          </div>
          <div class="hero-actions">
            <a href="#/semester/${currentSem}" class="btn hero-btn-light">Explore Semester ${currentSem} (Current)</a>
            <a href="#/search" class="btn hero-btn-ghost">Search Subjects &amp; PDFs</a>
            ${state.user ? `<a href="#/chat" class="btn hero-btn-ghost">Chat with Subham</a>` : ""}
            ${!state.user && !state.admin ? `<a href="#/login" class="btn hero-btn-ghost">Student Sign In / Register</a>` : ""}
          </div>
        </div>

        <div class="bento-4">
          <div class="bento-card tone-blue">
            <div class="bento-top">
              <div class="bento-num">8</div>
              <div class="bento-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 10h18"/></svg>
              </div>
            </div>
            <div>
              <div class="bento-label">Total Semesters</div>
              <div class="bento-sub">${journeyPct}% Journey Reached (Sem ${currentSem})</div>
              <div class="mini-progress"><span style="width:${journeyPct}%;"></span></div>
            </div>
          </div>

          <div class="bento-card tone-dark">
            <div class="bento-top">
              <div class="bento-num">${stats.totalSubjects}</div>
              <div class="bento-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
              </div>
            </div>
            <div>
              <div class="bento-label">Subjects Added</div>
              <div class="bento-sub">Across All 8 Semesters</div>
            </div>
          </div>

          <div class="bento-card">
            <div class="bento-top">
              <div class="bento-num">${stats.totalMaterials}</div>
              <div class="bento-icon" style="background:var(--surface-muted);" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
              </div>
            </div>
            <div>
              <div class="bento-label">Study Resources</div>
              <div class="bento-sub">PDFs, Labs, Notes &amp; Videos</div>
            </div>
          </div>

          <div class="bento-card tone-amber" style="justify-content:space-between;">
            <div class="bento-top" style="align-items:center;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="bento-label" style="font-size:0.95rem;">${esc(note.title || "Quick Note")}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${state.admin ? `<button type="button" class="btn btn-primary btn-sm" id="btnHomeEditNote" style="padding:4px 10px;font-size:0.74rem;">Edit</button>` : ""}
                <div class="bento-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l2.4 5.2L20 9.3l-4 4 1 5.7-5-2.7-5 2.7 1-5.7-4-4 5.6-2.1L12 2z"/></svg>
                </div>
              </div>
            </div>
            <div>
              <p style="margin:0;font-size:0.86rem;font-weight:600;line-height:1.45;color:var(--obsidian);">
                “${esc(note.message)}”
              </p>
              <div class="bento-sub" style="margin-top:8px;font-weight:700;opacity:0.85;">— ${esc(note.author || "Subham Ghosh")}</div>
            </div>
          </div>
        </div>
      </section>
    `;

    appEl.innerHTML = `
      <div class="container">
        ${heroHtml}

        <section>
          <div class="section-header">
            <div>
              <h2 class="section-title">All 8 Semesters — B.Tech Mechanical Journey</h2>
              <p class="section-subtitle">Click any semester card below to open its subject list and study materials.</p>
            </div>
            <div class="pill-tabs" role="tablist" aria-label="Filter semesters by status">
              ${["All", "Completed", "Current", "Upcoming"]
                .map(
                  (f) => `
                <button type="button" class="pill-tab ${state.semesterFilter === f ? "active" : ""}" data-sem-filter="${f}">
                  ${f}
                </button>`
                )
                .join("")}
            </div>
          </div>

          <div class="semesters-grid">
            ${filteredSemesters
              .map((sem, idx) => {
                const isCurrent = sem.status === "Current";
                return `
                <article class="semester-card card-interactive ${isCurrent ? "is-current" : ""}" data-open-sem="${sem.id}" tabindex="0" role="button" aria-label="Open ${esc(sem.title)}">
                  <div>
                    <div class="sem-head">
                      <span class="sem-badge sem-tone-${idx % 4}">S${sem.id}</span>
                      <span class="status-pill ${statusClass(sem.status)}">${esc(sem.status)}</span>
                    </div>
                    <h3 class="sem-title" style="margin-top:14px;">${esc(sem.title)}</h3>
                    <p class="sem-sub">${esc(sem.subtitle)}</p>
                    <p class="sem-desc">${esc(sem.description)}</p>
                  </div>
                  <div class="sem-foot">
                    <div class="sem-stats">
                      <span>${sem.subjectCount} ${sem.subjectCount === 1 ? "Subject" : "Subjects"}</span>
                      <span>•</span>
                      <span>${sem.materialCount} ${sem.materialCount === 1 ? "Resource" : "Resources"}</span>
                    </div>
                    <span class="btn-circle-arrow" aria-hidden="true">${arrowSvg()}</span>
                  </div>
                </article>`;
              })
              .join("")}
          </div>
        </section>
      </div>
    `;

    appEl.querySelectorAll("[data-sem-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.semesterFilter = btn.getAttribute("data-sem-filter");
        renderHome(semestersOnly);
      });
    });

    appEl.querySelectorAll("[data-open-sem]").forEach((card) => {
      const go = () => {
        location.hash = "#/semester/" + card.getAttribute("data-open-sem");
      };
      card.addEventListener("click", go);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });

    const editNoteBtn = document.getElementById("btnHomeEditNote");
    if (editNoteBtn) {
      editNoteBtn.addEventListener("click", () => {
        openMotivationModal(note, () => renderHome(semestersOnly));
      });
    }
  }

  function openMotivationModal(note, onSaved) {
    openModal({
      title: "Edit Homepage Quick Note",
      subtitle: "Only Admin (Subham Ghosh) can update this motivational card for students.",
      narrow: true,
      bodyHtml: `
        <form id="homeMotivationForm">
          <div class="form-group">
            <label class="form-label">Card Title</label>
            <input type="text" id="hmTitle" class="form-control" value="${esc(note.title || "Quick Note")}" maxlength="40" required />
          </div>
          <div class="form-group">
            <label class="form-label">Motivational Message (max 280 chars)</label>
            <textarea id="hmMsg" class="form-control" rows="4" maxlength="280" required>${esc(note.message || "")}</textarea>
          </div>
          <div class="form-group">
            <label class="form-label">Signed By</label>
            <input type="text" id="hmAuthor" class="form-control" value="${esc(note.author || "Subham Ghosh")}" maxlength="60" />
          </div>
          <button type="submit" class="btn btn-electric">Save Quick Note</button>
        </form>
      `,
    });

    document.getElementById("homeMotivationForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await MechAPI.adminUpdateMotivationNote({
          title: document.getElementById("hmTitle").value.trim(),
          message: document.getElementById("hmMsg").value.trim(),
          author: document.getElementById("hmAuthor").value.trim(),
        });
        closeModal();
        toast("Homepage Quick Note updated!");
        if (onSaved) onSaved();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  // ==================== SEMESTER DETAIL (SUBJECT LIST) ====================
  async function renderSemester(semId) {
    appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Loading Semester ${esc(semId)}...</h4></div></div>`;
    try {
      const data = await MechAPI.semesterDetail(semId);
      MechAPI.track("semester", { semesterId: Number(semId) });
      const sem = data.semester;
      const subjects = data.subjects || [];

      const quickSwitcher = [1, 2, 3, 4, 5, 6, 7, 8]
        .map(
          (n) => `
          <a href="#/semester/${n}" class="pill-tab ${Number(semId) === n ? "active" : ""}">Sem ${n}</a>`
        )
        .join("");

      appEl.innerHTML = `
        <div class="container">
          <div class="breadcrumb">
            <a href="#/">Home</a>
            <span>/</span>
            <span>${esc(sem.title)}</span>
          </div>

          <div style="margin-bottom:16px;overflow-x:auto;">
            <div class="pill-tabs">${quickSwitcher}</div>
          </div>

          <div class="page-banner">
            <div>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
                <span class="status-pill ${statusClass(sem.status)}">${esc(sem.status)}</span>
                <span style="font-size:0.84rem;font-weight:700;color:var(--cobalt);">${esc(sem.subtitle)}</span>
              </div>
              <h1 class="section-title" style="font-size:1.75rem;">${esc(sem.title)}</h1>
              <p class="section-subtitle">${esc(sem.description)}</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <a href="#/search" class="btn btn-secondary btn-sm">Search Materials</a>
              ${state.admin ? `<a href="#/admin" class="btn btn-electric btn-sm">Manage Subjects in Admin</a>` : ""}
            </div>
          </div>

          <div class="section-header">
            <h2 class="section-title">Subjects (${subjects.length})</h2>
          </div>

          ${
            subjects.length === 0
              ? `
            <div class="empty-state">
              <h4>No Subjects Added to ${esc(sem.title)} Yet</h4>
              <p>Subjects and academic resources for ${esc(sem.title)} can be added directly by Subham Ghosh from the Admin Dashboard.</p>
              ${state.admin ? `<div style="margin-top:14px;"><a href="#/admin" class="btn btn-primary btn-sm">Add Subject Now</a></div>` : ""}
            </div>`
              : `
            <div class="subjects-grid">
              ${subjects
                .map((sub) => {
                  const c = sub.counts || {};
                  return `
                  <article class="subject-card card-interactive" data-open-subject="${esc(sub.id)}" tabindex="0" role="button">
                    <div>
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                        <span class="subject-code">${esc(sub.code)}</span>
                        <span class="chip">${esc(sub.credits || "3")} Credits</span>
                      </div>
                      <h3 style="margin:0 0 6px;font-size:1.08rem;font-weight:800;">${esc(sub.name)}</h3>
                      <p style="margin:0;font-size:0.84rem;color:var(--text-muted);">${esc(sub.description || "Mid-sem, end-sem papers, lab records, notes, videos & projects.")}</p>
                    </div>
                    <div>
                      <div class="subject-chips" style="margin-bottom:12px;">
                        <span class="chip">Mid-Sem: ${c.mid_sem || 0}</span>
                        <span class="chip">End-Sem: ${c.end_sem || 0}</span>
                        <span class="chip">Labs: ${c.lab_record || 0}</span>
                        <span class="chip">Notes: ${c.class_notes || 0}</span>
                        <span class="chip">Videos: ${c.youtube || 0}</span>
                        <span class="chip">Projects: ${c.project || 0}</span>
                      </div>
                      <div style="display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--border);padding-top:12px;">
                        <span style="font-size:0.82rem;font-weight:700;">${sub.materialCount} Total Items</span>
                        <span class="btn-circle-arrow">${arrowSvg()}</span>
                      </div>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>`
          }
        </div>
      `;

      appEl.querySelectorAll("[data-open-subject]").forEach((card) => {
        const go = () => {
          location.hash = "#/subject/" + card.getAttribute("data-open-subject");
        };
        card.addEventListener("click", go);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            go();
          }
        });
      });
    } catch (err) {
      appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Semester Not Found</h4><p>${esc(err.message)}</p><div style="margin-top:14px;"><a href="#/" class="btn btn-primary btn-sm">Back Home</a></div></div></div>`;
    }
  }

  // ==================== SUBJECT DEDICATED PAGE (6 SECTIONS) ====================
  async function renderSubject(subjectId) {
    appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Loading Subject Materials...</h4></div></div>`;
    try {
      const data = await MechAPI.subjectDetail(subjectId);
      MechAPI.track("subject", { subjectId: subjectId });

      const sub = data.subject;
      const sem = data.semester || { id: sub.semesterId, title: "Semester " + sub.semesterId };
      const materials = data.materials || [];
      const locked = Boolean(data.requiresLogin);

      const grouped = {};
      CATEGORIES.forEach((c) => {
        grouped[c.key] = materials.filter((m) => m.category === c.key);
      });

      const visibleCategories =
        state.subjectCategoryTab === "all"
          ? CATEGORIES
          : CATEGORIES.filter((c) => c.key === state.subjectCategoryTab);

      appEl.innerHTML = `
        <div class="container">
          <div class="breadcrumb">
            <a href="#/">Home</a>
            <span>/</span>
            <a href="#/semester/${sem.id}">${esc(sem.title)}</a>
            <span>/</span>
            <span>${esc(sub.name)}</span>
          </div>

          <div class="page-banner">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
                <span class="subject-code">${esc(sub.code)}</span>
                <span class="chip">${esc(sem.title)}</span>
                <span class="chip">${esc(sub.credits || "3")} Credits</span>
              </div>
              <h1 class="section-title" style="font-size:1.7rem;">${esc(sub.name)}</h1>
              <p class="section-subtitle">${esc(sub.description || "Complete subject workspace with question papers, lab records, notes, YouTube study materials, and projects.")}</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <a href="#/semester/${sem.id}" class="btn btn-secondary btn-sm">Back to ${esc(sem.title)}</a>
              ${state.admin ? `<a href="#/admin" class="btn btn-electric btn-sm">Upload Materials</a>` : ""}
            </div>
          </div>

          ${
            locked
              ? `
            <div class="lock-banner">
              <div>
                <strong>Student Login Required to Open PDFs &amp; Videos</strong>
                <p>Create your free student account or sign in to preview, download PDFs, and watch study videos.</p>
              </div>
              <div style="display:flex;gap:8px;">
                <a href="#/login" class="btn hero-btn-light btn-sm">Sign In / Register</a>
              </div>
            </div>`
              : ""
          }

          <div style="margin-bottom:18px;overflow-x:auto;">
            <div class="pill-tabs" role="tablist">
              <button type="button" class="pill-tab ${state.subjectCategoryTab === "all" ? "active" : ""}" data-cat-tab="all">
                All Sections <span class="tab-count">${materials.length}</span>
              </button>
              ${CATEGORIES.map(
                (c) => `
                <button type="button" class="pill-tab ${state.subjectCategoryTab === c.key ? "active" : ""}" data-cat-tab="${c.key}">
                  ${esc(c.short)} <span class="tab-count">${grouped[c.key].length}</span>
                </button>`
              ).join("")}
            </div>
          </div>

          ${visibleCategories
            .map((cat) => {
              const items = grouped[cat.key];
              return `
              <section class="category-section" id="sec-${cat.key}">
                <div class="category-head">
                  <div class="category-title-wrap">
                    <span class="cat-dot cat-${cat.key}">${esc(cat.icon)}</span>
                    <div>
                      <h2 style="margin:0;font-size:1.1rem;font-weight:800;">${esc(cat.label)}</h2>
                      <span style="font-size:0.78rem;color:var(--text-muted);">${items.length} ${items.length === 1 ? "item" : "items"} available</span>
                    </div>
                  </div>
                </div>

                ${
                  items.length === 0
                    ? `<div class="empty-state" style="padding:22px 14px;">
                        <p>No ${esc(cat.label.toLowerCase())} uploaded for this subject yet.</p>
                      </div>`
                    : `<div class="materials-list">
                        ${items.map((m) => renderMaterialCard(m, locked)).join("")}
                      </div>`
                }
              </section>`;
            })
            .join("")}
        </div>
      `;

      appEl.querySelectorAll("[data-cat-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.subjectCategoryTab = btn.getAttribute("data-cat-tab");
          renderSubject(subjectId);
        });
      });

      bindMaterialActions(materials);
    } catch (err) {
      appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Subject Not Found</h4><p>${esc(err.message)}</p><div style="margin-top:14px;"><a href="#/" class="btn btn-primary btn-sm">Go Home</a></div></div></div>`;
    }
  }

  function renderMaterialCard(m, locked) {
    if (m.category === "youtube") {
      const thumb = m.youtubeVideoId
        ? `https://i.ytimg.com/vi/${encodeURIComponent(m.youtubeVideoId)}/hqdefault.jpg`
        : "";
      return `
        <div class="material-item">
          <div>
            ${
              !locked && thumb
                ? `<div class="yt-thumb-wrap" data-watch-yt="${esc(m.id)}" style="margin-bottom:10px;">
                    <img src="${esc(thumb)}" alt="${esc(m.title)}" loading="lazy" />
                    <div class="yt-play-badge"><span>▶</span></div>
                  </div>`
                : ""
            }
            <div class="material-item-head">
              <div>
                <h3 class="material-title">${esc(m.title)}</h3>
                <div class="material-meta">${m.tag ? esc(m.tag) + " • " : ""}YouTube Study Video</div>
              </div>
            </div>
            ${m.description ? `<p style="margin:8px 0 0;font-size:0.83rem;color:var(--text-muted);">${esc(m.description)}</p>` : ""}
          </div>
          <div class="material-actions">
            ${
              locked
                ? `<a href="#/login" class="btn btn-primary btn-sm">Login to Watch</a>`
                : `<button type="button" class="btn btn-primary btn-sm" data-watch-yt="${esc(m.id)}">Watch Video</button>
                   <a href="${esc(m.youtubeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">YouTube Link</a>`
            }
          </div>
        </div>`;
    }

    return `
      <div class="material-item">
        <div>
          <div class="material-item-head">
            <div>
              <h3 class="material-title">${esc(m.title)}</h3>
              <div class="material-meta">
                ${m.tag ? esc(m.tag) + " • " : ""}${esc(m.fileName || "PDF")} • ${formatBytes(m.fileSizeBytes)}
              </div>
            </div>
            <span class="chip">PDF</span>
          </div>
          ${m.description ? `<p style="margin:8px 0 0;font-size:0.83rem;color:var(--text-muted);">${esc(m.description)}</p>` : ""}
        </div>
        <div class="material-actions">
          ${
            locked
              ? `<a href="#/login" class="btn btn-primary btn-sm">Login to View / Download</a>`
              : `<button type="button" class="btn btn-primary btn-sm" data-preview-pdf="${esc(m.id)}">Preview PDF</button>
                 <a href="${esc(m.fileUrl)}?download=1" class="btn btn-secondary btn-sm" download>Download</a>`
          }
        </div>
      </div>`;
  }

  function bindMaterialActions(materials) {
    const byId = {};
    materials.forEach((m) => (byId[m.id] = m));

    appEl.querySelectorAll("[data-preview-pdf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = byId[btn.getAttribute("data-preview-pdf")];
        if (m) openPdfModal(m);
      });
    });

    appEl.querySelectorAll("[data-watch-yt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = byId[btn.getAttribute("data-watch-yt")];
        if (m) openYoutubeModal(m);
      });
    });
  }

  // ==================== SEARCH PAGE ====================
  async function renderSearch() {
    appEl.innerHTML = `
      <div class="container">
        <div class="section-header">
          <div>
            <h1 class="section-title">Search Subjects &amp; Study Materials</h1>
            <p class="section-subtitle">Find question papers, notes, lab records, YouTube links, and project PDFs across all 8 semesters.</p>
          </div>
        </div>

        <div class="search-bar-wrap">
          <div class="search-input-box">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
            <input type="search" id="searchQueryInput" class="form-control" placeholder="Search subject name, code (e.g. ME-401), notes, exam paper..." />
          </div>
          <select id="searchSemSelect" class="form-control" style="max-width:190px;">
            <option value="">All Semesters (1–8)</option>
            ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}">Semester ${n}</option>`).join("")}
          </select>
          <select id="searchCatSelect" class="form-control" style="max-width:230px;">
            <option value="">All Material Categories</option>
            ${CATEGORIES.map((c) => `<option value="${c.key}">${esc(c.label)}</option>`).join("")}
          </select>
        </div>

        <div id="searchResultsWrap"></div>
      </div>
    `;

    const qInput = document.getElementById("searchQueryInput");
    const semSel = document.getElementById("searchSemSelect");
    const catSel = document.getElementById("searchCatSelect");
    const resultsWrap = document.getElementById("searchResultsWrap");

    let timer = null;
    async function runSearch() {
      const data = await MechAPI.search(qInput.value.trim(), semSel.value, catSel.value);
      const subjects = data.subjects || [];
      const materials = data.materials || [];
      const locked = Boolean(data.requiresLogin);

      if (subjects.length === 0 && materials.length === 0) {
        resultsWrap.innerHTML = `
          <div class="empty-state">
            <h4>No Matching Subjects or Materials Found</h4>
            <p>Try another keyword or clear filters. As Subham adds subjects and PDFs from the Admin Dashboard, they appear here automatically.</p>
          </div>`;
        return;
      }

      resultsWrap.innerHTML = `
        ${
          subjects.length > 0
            ? `
          <h3 style="margin:8px 0 12px;font-size:1.08rem;">Matching Subjects (${subjects.length})</h3>
          <div class="subjects-grid" style="margin-bottom:24px;">
            ${subjects
              .map(
                (s) => `
              <article class="subject-card card-interactive" data-go-sub="${esc(s.id)}">
                <div>
                  <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                    <span class="subject-code">${esc(s.code)}</span>
                    <span class="chip">Semester ${s.semesterId}</span>
                  </div>
                  <h4 style="margin:0 0 6px;font-size:1rem;">${esc(s.name)}</h4>
                  <p style="margin:0;font-size:0.82rem;color:var(--text-muted);">${esc(s.description || "")}</p>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:10px;">
                  <span style="font-size:0.8rem;font-weight:700;">${s.materialCount} Resources</span>
                  <span class="btn-circle-arrow">${arrowSvg()}</span>
                </div>
              </article>`
              )
              .join("")}
          </div>`
            : ""
        }

        ${
          materials.length > 0
            ? `
          <h3 style="margin:8px 0 12px;font-size:1.08rem;">Matching Study Materials (${materials.length})</h3>
          <div class="materials-list">
            ${materials
              .map((m) => {
                const cat = getCategoryMeta(m.category);
                return `
                <div class="material-item">
                  <div>
                    <div class="material-item-head">
                      <div>
                        <h4 class="material-title">${esc(m.title)}</h4>
                        <div class="material-meta">Sem ${m.semesterId} • ${esc(m.subjectName)} • ${esc(cat.short)}</div>
                      </div>
                      <span class="chip">${m.category === "youtube" ? "Video" : "PDF"}</span>
                    </div>
                  </div>
                  <div class="material-actions">
                    <a href="#/subject/${esc(m.subjectId)}" class="btn btn-secondary btn-sm">Open Subject</a>
                    ${
                      locked
                        ? `<a href="#/login" class="btn btn-primary btn-sm">Login to Open</a>`
                        : m.category === "youtube"
                        ? `<button type="button" class="btn btn-primary btn-sm" data-watch-yt="${esc(m.id)}">Watch Video</button>`
                        : `<button type="button" class="btn btn-primary btn-sm" data-preview-pdf="${esc(m.id)}">Preview PDF</button>`
                    }
                  </div>
                </div>`;
              })
              .join("")}
          </div>`
            : ""
        }
      `;

      resultsWrap.querySelectorAll("[data-go-sub]").forEach((card) => {
        card.addEventListener("click", () => {
          location.hash = "#/subject/" + card.getAttribute("data-go-sub");
        });
      });
      bindMaterialActions(materials);
    }

    qInput.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(runSearch, 200);
    });
    semSel.addEventListener("change", runSearch);
    catSel.addEventListener("change", runSearch);
    runSearch();
  }

  // ==================== USER AUTH (SEPARATED FROM ADMIN) ====================
  function renderUserAuth() {
    if (state.user) {
      appEl.innerHTML = `
        <div class="container">
          <div class="auth-wrapper">
            <div class="panel-card">
              <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
                <span class="user-avatar" style="width:48px;height:48px;font-size:1.1rem;">${esc((state.user.name || "U")[0].toUpperCase())}</span>
                <div>
                  <h2 style="margin:0;font-size:1.25rem;">${esc(state.user.name)}</h2>
                  <p style="margin:2px 0 0;color:var(--text-muted);font-size:0.86rem;">${esc(state.user.email)}</p>
                </div>
              </div>
              <p style="color:var(--text-muted);font-size:0.9rem;">
                You are signed in as a registered student. You have full access to preview and download PDFs and watch YouTube study materials across all 8 semesters.
              </p>
              <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px;">
                <a href="#/" class="btn btn-primary">Browse Semesters</a>
                <a href="#/chat" class="btn btn-electric">Chat with Subham (Admin)</a>
                <button type="button" class="btn btn-danger" id="btnProfileLogout">Sign Out</button>
              </div>
            </div>
          </div>
        </div>
      `;
      document.getElementById("btnProfileLogout").addEventListener("click", async () => {
        await MechAPI.userLogout();
        toast("Signed out securely.");
        await syncSession();
        renderUserAuth();
      });
      return;
    }

    let mode = "login"; // login | register | forgot | reset
    let resetEmail = "";
    let devCodeHint = "";

    function draw() {
      const isAuthTabs = mode === "login" || mode === "register";
      appEl.innerHTML = `
        <div class="container">
          <div class="auth-wrapper">
            <div class="panel-card">
              <div style="text-align:center;margin-bottom:18px;">
                <img src="/assets/logo.jpg" alt="MechJourneyGhosh Logo" class="auth-box-logo" />
                <h1 style="margin:0;font-size:1.45rem;font-weight:800;">Student Portal</h1>
                <p style="margin:5px 0 0;font-size:0.86rem;color:var(--text-muted);">
                  ${
                    mode === "forgot"
                      ? "Enter your registered email to receive a 6-digit recovery code."
                      : mode === "reset"
                      ? "Enter the 6-digit code and choose a new password."
                      : "Sign in or register to view &amp; download MechJourney study materials."
                  }
                </p>
              </div>

              ${
                isAuthTabs
                  ? `
                <div class="pill-tabs" style="width:100%;justify-content:center;margin-bottom:18px;">
                  <button type="button" class="pill-tab ${mode === "login" ? "active" : ""}" id="tabUserLogin" style="flex:1;justify-content:center;">Sign In</button>
                  <button type="button" class="pill-tab ${mode === "register" ? "active" : ""}" id="tabUserReg" style="flex:1;justify-content:center;">Create Account</button>
                </div>`
                  : ""
              }

              <div id="userAuthErr" class="form-error" hidden></div>
              ${
                mode === "reset" && devCodeHint
                  ? `<div style="background:var(--blue-bento-soft);color:#1e3a8a;padding:10px 14px;border-radius:12px;font-size:0.83rem;font-weight:600;margin-bottom:14px;">
                      Local Mode Recovery Code: <strong>${esc(devCodeHint)}</strong>
                    </div>`
                  : ""
              }

              ${
                mode === "forgot"
                  ? `
                <form id="forgotForm">
                  <div class="form-group">
                    <label class="form-label" for="fEmail">Registered Email Address</label>
                    <input type="email" id="fEmail" class="form-control" placeholder="student@example.com" required />
                  </div>
                  <button type="submit" class="btn btn-electric" style="width:100%;">Send Recovery Code</button>
                  <button type="button" class="btn btn-secondary" id="btnBackLogin" style="width:100%;margin-top:8px;">Back to Sign In</button>
                </form>`
                  : mode === "reset"
                  ? `
                <form id="resetForm">
                  <div class="form-group">
                    <label class="form-label" for="rCode">6-Digit Recovery Code</label>
                    <input type="text" id="rCode" class="form-control" placeholder="e.g. 482910" maxlength="6" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="rNewPass">New Password (min 6 chars)</label>
                    <input type="password" id="rNewPass" class="form-control" placeholder="Create new password" minlength="6" required />
                  </div>
                  <button type="submit" class="btn btn-electric" style="width:100%;">Update Password</button>
                  <button type="button" class="btn btn-secondary" id="btnBackLogin" style="width:100%;margin-top:8px;">Back to Sign In</button>
                </form>`
                  : `
                <form id="userAuthForm">
                  ${
                    mode === "register"
                      ? `
                    <div class="form-group">
                      <label class="form-label" for="uName">Full Name</label>
                      <input type="text" id="uName" class="form-control" placeholder="e.g. Rahul Sharma" required minlength="2" />
                    </div>`
                      : ""
                  }
                  <div class="form-group">
                    <label class="form-label" for="uEmail">Email Address</label>
                    <input type="email" id="uEmail" class="form-control" placeholder="student@example.com" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="uPass">Password</label>
                    <input type="password" id="uPass" class="form-control" placeholder="${mode === "register" ? "Create a password (min 6 chars)" : "Enter your password"}" required minlength="6" />
                  </div>
                  ${
                    mode === "login"
                      ? `<div style="text-align:right;margin:-6px 0 14px;">
                          <button type="button" id="btnForgotPass" style="background:none;border:none;color:var(--cobalt);font-size:0.82rem;font-weight:700;cursor:pointer;padding:0;">Forgot Password?</button>
                        </div>`
                      : ""
                  }
                  <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">
                    ${mode === "login" ? "Sign In to MechJourney" : "Create Student Account"}
                  </button>
                </form>`
              }

              <p style="margin:18px 0 0;text-align:center;font-size:0.8rem;color:var(--text-muted);">
                Website Administrator? <a href="#/admin-login" style="color:var(--cobalt);font-weight:700;">Go to Admin Login</a>
              </p>
            </div>
          </div>
        </div>
      `;

      const tabLogin = document.getElementById("tabUserLogin");
      const tabReg = document.getElementById("tabUserReg");
      if (tabLogin) tabLogin.addEventListener("click", () => { mode = "login"; draw(); });
      if (tabReg) tabReg.addEventListener("click", () => { mode = "register"; draw(); });

      const forgotBtn = document.getElementById("btnForgotPass");
      if (forgotBtn) forgotBtn.addEventListener("click", () => { mode = "forgot"; devCodeHint = ""; draw(); });

      const backBtn = document.getElementById("btnBackLogin");
      if (backBtn) backBtn.addEventListener("click", () => { mode = "login"; devCodeHint = ""; draw(); });

      const forgotForm = document.getElementById("forgotForm");
      if (forgotForm) {
        forgotForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = document.getElementById("userAuthErr");
          errBox.hidden = true;
          try {
            resetEmail = document.getElementById("fEmail").value.trim();
            const res = await MechAPI.userForgotPassword(resetEmail);
            devCodeHint = res.devCode || "";
            toast(res.message || "Recovery code sent!");
            mode = "reset";
            draw();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.hidden = false;
          }
        });
      }

      const resetForm = document.getElementById("resetForm");
      if (resetForm) {
        resetForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = document.getElementById("userAuthErr");
          errBox.hidden = true;
          try {
            await MechAPI.userResetPassword({
              email: resetEmail,
              code: document.getElementById("rCode").value.trim(),
              newPassword: document.getElementById("rNewPass").value,
            });
            toast("Password updated! Please sign in.");
            mode = "login";
            devCodeHint = "";
            draw();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.hidden = false;
          }
        });
      }

      const authForm = document.getElementById("userAuthForm");
      if (authForm) {
        authForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = document.getElementById("userAuthErr");
          errBox.hidden = true;
          try {
            const email = document.getElementById("uEmail").value.trim();
            const password = document.getElementById("uPass").value;
            if (mode === "register") {
              const name = document.getElementById("uName").value.trim();
              await MechAPI.userRegister({ name: name, email: email, password: password });
              toast("Welcome to MechJourney, " + name + "!");
            } else {
              const res = await MechAPI.userLogin({ email: email, password: password });
              toast("Welcome back, " + res.user.name + "!");
            }
            await syncSession();
            location.hash = "#/";
          } catch (err) {
            errBox.textContent = err.message;
            errBox.hidden = false;
          }
        });
      }
    }
    draw();
  }

  // ==================== ADMIN AUTH (SEPARATED SINGLE ADMIN) ====================
  function renderAdminLogin() {
    if (state.admin) {
      location.hash = "#/admin";
      return;
    }

    appEl.innerHTML = `
      <div class="container">
        <div class="auth-wrapper">
          <div class="panel-card admin-card">
            <div style="text-align:center;margin-bottom:18px;">
              <img src="/assets/logo.jpg" alt="MechJourney Logo" style="width:62px;height:62px;border-radius:50%;margin:0 auto 10px;border:2px solid var(--electric);" />
              <span class="chip" style="background:var(--obsidian);color:#fff;margin-bottom:8px;">Single Administrator Portal</span>
              <h1 style="margin:0;font-size:1.4rem;font-weight:800;">Admin Login</h1>
              <p style="margin:5px 0 0;font-size:0.84rem;color:var(--text-muted);">
                Restricted to Subham Ghosh for managing semesters, subjects, PDFs, videos, and analytics.
              </p>
            </div>

            <div id="adminAuthErr" class="form-error" hidden></div>

            <form id="adminLoginForm">
              <div class="form-group">
                <label class="form-label" for="aIdentifier">Admin Username or Email</label>
                <input type="text" id="aIdentifier" class="form-control" placeholder="admin or subhamghosh8260@gmail.com" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="aPassword">Administrator Password</label>
                <input type="password" id="aPassword" class="form-control" placeholder="Enter admin password" required />
              </div>
              <button type="submit" class="btn btn-electric" style="width:100%;margin-top:4px;">Sign In to Admin Dashboard</button>
            </form>

            <p style="margin:18px 0 0;text-align:center;font-size:0.8rem;color:var(--text-muted);">
              Looking for student access? <a href="#/login" style="color:var(--cobalt);font-weight:700;">Student Login</a>
            </p>
          </div>
        </div>
      </div>
    `;

    document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("adminAuthErr");
      errBox.hidden = true;
      try {
        await MechAPI.adminLogin({
          identifier: document.getElementById("aIdentifier").value.trim(),
          password: document.getElementById("aPassword").value,
        });
        toast("Signed in as Administrator.");
        await syncSession();
        location.hash = "#/admin";
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });
  }

  // ==================== ADMIN DASHBOARD & ANALYTICS ====================
  async function renderAdminDashboard() {
    clearChatPoll();
    if (!state.admin) {
      location.hash = "#/admin-login";
      return;
    }

    appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Loading Admin Dashboard...</h4></div></div>`;

    try {
      const [analytics, semDetails] = await Promise.all([
        MechAPI.adminAnalytics(),
        Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => MechAPI.semesterDetail(n))),
      ]);

      const allSemesters = semDetails.map((d) => d.semester);
      const allSubjects = semDetails.flatMap((d) => d.subjects || []);

      appEl.innerHTML = `
        <div class="container">
          <div class="page-banner" style="background:var(--obsidian);color:#fff;border-color:transparent;">
            <div>
              <span class="hero-kicker" style="margin-bottom:6px;">Single Administrator Control Center</span>
              <h1 class="section-title" style="color:#fff;">Admin Dashboard — MechJourney</h1>
              <p class="section-subtitle" style="color:#cbd5e1;">
                Manage all 8 semesters, subjects, PDF uploads, YouTube resources, student chats, and visitor analytics without editing source code.
              </p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <a href="#/" class="btn hero-btn-ghost btn-sm">View Live Site</a>
              <button type="button" class="btn hero-btn-light btn-sm" id="dashAdminLogout">Logout</button>
            </div>
          </div>

          <div style="margin-bottom:20px;overflow-x:auto;">
            <div class="pill-tabs" role="tablist">
              <button type="button" class="pill-tab ${state.adminTab === "analytics" ? "active" : ""}" data-admin-tab="analytics">Analytics &amp; Visitors</button>
              <button type="button" class="pill-tab ${state.adminTab === "subjects" ? "active" : ""}" data-admin-tab="subjects">Subjects &amp; Semesters (${allSubjects.length})</button>
              <button type="button" class="pill-tab ${state.adminTab === "materials" ? "active" : ""}" data-admin-tab="materials">Upload &amp; Materials (${analytics.summary.totalMaterials})</button>
              <button type="button" class="pill-tab ${state.adminTab === "chats" ? "active" : ""}" data-admin-tab="chats">
                Student Chats ${state.admin.unreadChats ? `<span class="badge-count">${state.admin.unreadChats}</span>` : ""}
              </button>
              <button type="button" class="pill-tab ${state.adminTab === "communities" ? "active" : ""}" data-admin-tab="communities">Communities</button>
              <button type="button" class="pill-tab ${state.adminTab === "security" ? "active" : ""}" data-admin-tab="security">Security &amp; Email</button>
            </div>
          </div>

          <div id="adminTabContent"></div>
        </div>
      `;

      document.getElementById("dashAdminLogout").addEventListener("click", async () => {
        await MechAPI.adminLogout();
        toast("Admin logged out.");
        await syncSession();
        location.hash = "#/";
      });

      appEl.querySelectorAll("[data-admin-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.adminTab = btn.getAttribute("data-admin-tab");
          renderAdminDashboard();
        });
      });

      const tabMount = document.getElementById("adminTabContent");
      if (state.adminTab === "analytics") {
        renderAdminAnalyticsTab(tabMount, analytics);
      } else if (state.adminTab === "subjects") {
        renderAdminSubjectsTab(tabMount, allSemesters, allSubjects);
      } else if (state.adminTab === "materials") {
        await renderAdminMaterialsTab(tabMount, allSemesters, allSubjects);
      } else if (state.adminTab === "chats") {
        await renderAdminChatsTab(tabMount);
      } else if (state.adminTab === "communities") {
        await renderAdminCommunitiesTab(tabMount);
      } else if (state.adminTab === "security") {
        await renderAdminSecurityTab(tabMount);
      }
    } catch (err) {
      if (err.status === 401) {
        await syncSession();
        location.hash = "#/admin-login";
        return;
      }
      appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Error Loading Dashboard</h4><p>${esc(err.message)}</p></div></div>`;
    }
  }

  function renderAdminAnalyticsTab(mount, analytics) {
    const s = analytics.summary;
    const semViews = analytics.semesterViews || [];
    const subViews = analytics.subjectViews || [];
    const recentUsers = analytics.recentUsers || [];
    const note = (state.overview && state.overview.motivationNote) || {
      title: "Quick Note",
      message: "",
      author: "Subham Ghosh",
    };

    const lanUrls = (state.admin && state.admin.lanUrls) || [];
    mount.innerHTML = `
      ${
        lanUrls.length > 0
          ? `
        <div class="panel-card" style="margin-bottom:18px;border-left:5px solid var(--electric);padding:18px 22px;">
          <strong style="font-size:0.98rem;">Open on Mobile (Same Wi-Fi)</strong>
          <p style="margin:4px 0 8px;font-size:0.84rem;color:var(--text-muted);">
            Connect your phone to the same Wi-Fi network as this PC and open:
            ${lanUrls.map((u) => `<code style="background:var(--surface-muted);padding:3px 8px;border-radius:6px;font-weight:700;margin-left:4px;">${esc(u)}</code>`).join(" ")}
          </p>
        </div>`
          : ""
      }
      <div class="panel-card" style="margin-bottom:18px;border-left:5px solid var(--amber-bento);">
        <div class="section-header" style="margin-bottom:12px;">
          <div>
            <h3 style="margin:0;font-size:1.08rem;">Homepage Quick Note (Student Motivation)</h3>
            <p style="margin:2px 0 0;font-size:0.82rem;color:var(--text-muted);">
              Shown in the top-right amber card on the Homepage. Only Admin can write or update this note.
            </p>
          </div>
        </div>
        <form id="adminMotivationForm">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="amTitle">Card Title</label>
              <input type="text" id="amTitle" class="form-control" value="${esc(note.title || "Quick Note")}" maxlength="40" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="amAuthor">Signed By</label>
              <input type="text" id="amAuthor" class="form-control" value="${esc(note.author || "Subham Ghosh")}" maxlength="60" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="amMsg">Motivational Note for Students (max 280 chars)</label>
            <textarea id="amMsg" class="form-control" rows="2" maxlength="280" required>${esc(note.message || "")}</textarea>
          </div>
          <button type="submit" class="btn btn-amber btn-sm">Update Homepage Quick Note</button>
        </form>
      </div>

      <div class="bento-4 wide">
        <div class="bento-card tone-blue">
          <div class="bento-top">
            <div class="bento-num">${s.totalVisitors}</div>
            <div class="bento-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
          </div>
          <div>
            <div class="bento-label">Total Website Visitors</div>
            <div class="bento-sub">Unique browser visitors</div>
          </div>
        </div>

        <div class="bento-card tone-dark">
          <div class="bento-top">
            <div class="bento-num">${s.totalVisits}</div>
            <div class="bento-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
            </div>
          </div>
          <div>
            <div class="bento-label">Total Visits</div>
            <div class="bento-sub">All recorded site visits</div>
          </div>
        </div>

        <div class="bento-card">
          <div class="bento-top">
            <div class="bento-num">${s.totalRegisteredUsers}</div>
            <div class="bento-icon" style="background:var(--surface-muted);" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>
            </div>
          </div>
          <div>
            <div class="bento-label">Registered Users</div>
            <div class="bento-sub">Student accounts created</div>
          </div>
        </div>

        <div class="bento-card tone-amber">
          <div class="bento-top">
            <div class="bento-num">${s.currentlyLoggedInUsers}</div>
            <div class="bento-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>
            </div>
          </div>
          <div>
            <div class="bento-label">Currently Logged-In Users</div>
            <div class="bento-sub">Active in last 15 mins (${s.activeValidUserSessions} active sessions)</div>
          </div>
        </div>
      </div>

      <div class="admin-grid-2">
        <div class="chart-card">
          <div class="section-header" style="margin-bottom:10px;">
            <div>
              <h3 style="margin:0;font-size:1.05rem;">Semester-Wise Page Views</h3>
              <p style="margin:2px 0 0;font-size:0.8rem;color:var(--text-muted);">Views across Semester 1 to Semester 8</p>
            </div>
          </div>
          <div class="chart-canvas-wrap" id="semChartMount"></div>
        </div>

        <div class="chart-card">
          <div class="section-header" style="margin-bottom:10px;">
            <div>
              <h3 style="margin:0;font-size:1.05rem;">Subject-Wise Page Views</h3>
              <p style="margin:2px 0 0;font-size:0.8rem;color:var(--text-muted);">Most visited mechanical engineering subjects</p>
            </div>
          </div>
          <div id="subChartMount"></div>
        </div>
      </div>

      <div class="admin-grid-2">
        <div class="chart-card">
          <h3 style="margin:0 0 12px;font-size:1.05rem;">Semester Breakdown</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Semester</th><th>Status</th><th>Subjects</th><th>Materials</th><th>Views</th></tr>
              </thead>
              <tbody>
                ${semViews
                  .map(
                    (sv) => `
                  <tr>
                    <td><strong>${esc(sv.title)}</strong></td>
                    <td><span class="status-pill ${statusClass(sv.status)}">${esc(sv.status)}</span></td>
                    <td>${sv.subjectCount}</td>
                    <td>${sv.materialCount}</td>
                    <td><strong>${sv.views}</strong></td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="chart-card">
          <h3 style="margin:0 0 12px;font-size:1.05rem;">Recent Registered Students</h3>
          ${
            recentUsers.length === 0
              ? `<div class="empty-state" style="padding:24px 12px;"><p>No students have registered yet.</p></div>`
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>Name</th><th>Email</th><th>Joined</th><th>Last Login</th></tr>
                </thead>
                <tbody>
                  ${recentUsers
                    .map(
                      (u) => `
                    <tr>
                      <td><strong>${esc(u.name)}</strong></td>
                      <td>${esc(u.email)}</td>
                      <td>${formatDate(u.createdAt)}</td>
                      <td>${formatDate(u.lastLoginAt)}</td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
          }
        </div>
      </div>
    `;

    MechCharts.renderVerticalBarChart(
      document.getElementById("semChartMount"),
      semViews.map((sv) => ({
        label: "S" + sv.semesterId,
        value: sv.views,
        tooltip: sv.title + ": " + sv.views + " views",
      })),
      { ariaLabel: "Semester-wise page views" }
    );

    MechCharts.renderHorizontalRanking(
      document.getElementById("subChartMount"),
      subViews.map((sv) => ({
        label: `Sem ${sv.semesterId} • ${sv.code} ${sv.name}`,
        value: sv.views,
      }))
    );

    document.getElementById("adminMotivationForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await MechAPI.adminUpdateMotivationNote({
          title: document.getElementById("amTitle").value.trim(),
          message: document.getElementById("amMsg").value.trim(),
          author: document.getElementById("amAuthor").value.trim(),
        });
        toast("Motivational Quick Note updated on Homepage!");
        await syncSession();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  function renderAdminSubjectsTab(mount, allSemesters, allSubjects) {
    const filtered =
      state.adminSubSemFilter === "all"
        ? allSubjects
        : allSubjects.filter((s) => String(s.semesterId) === String(state.adminSubSemFilter));

    mount.innerHTML = `
      <div class="admin-grid-2" style="margin-top:0;">
        <div class="panel-card">
          <h3 style="margin:0 0 14px;font-size:1.1rem;">Add New Subject</h3>
          <form id="createSubjectForm">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label" for="newSubSem">Semester</label>
                <select id="newSubSem" class="form-control" required>
                  ${allSemesters.map((s) => `<option value="${s.id}" ${s.id === 4 ? "selected" : ""}>${esc(s.title)} (${esc(s.status)})</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="newSubCode">Subject Code</label>
                <input type="text" id="newSubCode" class="form-control" placeholder="e.g. ME-401" required />
              </div>
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label" for="newSubName">Subject Name</label>
                <input type="text" id="newSubName" class="form-control" placeholder="e.g. Applied Thermodynamics" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="newSubCredits">Credits</label>
                <input type="text" id="newSubCredits" class="form-control" placeholder="e.g. 4" value="4" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="newSubDesc">Description (optional)</label>
              <textarea id="newSubDesc" class="form-control" rows="2" placeholder="Syllabus overview or notes..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary">Add Subject</button>
          </form>
        </div>

        <div class="panel-card">
          <h3 style="margin:0 0 6px;font-size:1.1rem;">Manage Semesters (1–8)</h3>
          <p style="margin:0 0 12px;font-size:0.8rem;color:var(--text-muted);">
            Change any semester status directly here — Homepage updates automatically!
          </p>
          <div class="table-wrap" style="max-height:310px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>Semester</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${allSemesters
                  .map(
                    (s) => `
                  <tr>
                    <td>
                      <strong>${esc(s.title)}</strong>
                      <div style="font-size:0.76rem;color:var(--text-muted);">${esc(s.subtitle)}</div>
                    </td>
                    <td>
                      <select class="form-control" style="padding:6px 10px;font-size:0.8rem;min-width:128px;" data-quick-sem-status="${s.id}" aria-label="Status for ${esc(s.title)}">
                        ${["Completed", "Current", "Upcoming"]
                          .map((st) => `<option value="${st}" ${s.status === st ? "selected" : ""}>${st === "Current" ? "Current (Active)" : st}</option>`)
                          .join("")}
                      </select>
                    </td>
                    <td><button type="button" class="btn btn-secondary btn-sm" data-edit-sem="${s.id}">Edit</button></td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="chart-card" style="margin-top:18px;">
        <div class="section-header">
          <h3 style="margin:0;font-size:1.1rem;">All Subjects (${filtered.length})</h3>
          <select id="filterSubSem" class="form-control" style="max-width:210px;">
            <option value="all" ${state.adminSubSemFilter === "all" ? "selected" : ""}>All Semesters (1–8)</option>
            ${[1, 2, 3, 4, 5, 6, 7, 8]
              .map((n) => `<option value="${n}" ${String(state.adminSubSemFilter) === String(n) ? "selected" : ""}>Semester ${n}</option>`)
              .join("")}
          </select>
        </div>

        ${
          filtered.length === 0
            ? `<div class="empty-state"><p>No subjects in this filter yet. Use the form above to add a subject.</p></div>`
            : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Sem</th><th>Code</th><th>Subject Name</th><th>Credits</th><th>Materials</th><th>Actions</th></tr></thead>
              <tbody>
                ${filtered
                  .map(
                    (sub) => `
                  <tr>
                    <td>Sem ${sub.semesterId}</td>
                    <td><span class="subject-code">${esc(sub.code)}</span></td>
                    <td><a href="#/subject/${esc(sub.id)}" style="font-weight:700;color:var(--cobalt);">${esc(sub.name)}</a></td>
                    <td>${esc(sub.credits || "—")}</td>
                    <td>${sub.materialCount}</td>
                    <td>
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-sub="${esc(sub.id)}">Edit</button>
                        <button type="button" class="btn btn-danger btn-sm" data-del-sub="${esc(sub.id)}">Delete</button>
                      </div>
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        }
      </div>
    `;

    document.getElementById("createSubjectForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await MechAPI.adminCreateSubject({
          semesterId: Number(document.getElementById("newSubSem").value),
          code: document.getElementById("newSubCode").value.trim(),
          name: document.getElementById("newSubName").value.trim(),
          credits: document.getElementById("newSubCredits").value.trim(),
          description: document.getElementById("newSubDesc").value.trim(),
        });
        toast("Subject added successfully.");
        await syncSession();
        renderAdminDashboard();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("filterSubSem").addEventListener("change", (e) => {
      state.adminSubSemFilter = e.target.value;
      renderAdminSubjectsTab(mount, allSemesters, allSubjects);
    });

    mount.querySelectorAll("[data-quick-sem-status]").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const semId = Number(sel.getAttribute("data-quick-sem-status"));
        const newStatus = sel.value;
        try {
          await MechAPI.adminUpdateSemester(semId, { status: newStatus });
          toast(`Semester ${semId} set to ${newStatus}!`);
          await syncSession();
          renderAdminDashboard();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    mount.querySelectorAll("[data-edit-sem]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sem = allSemesters.find((s) => String(s.id) === btn.getAttribute("data-edit-sem"));
        if (!sem) return;
        openModal({
          title: "Edit " + sem.title,
          narrow: true,
          bodyHtml: `
            <form id="editSemModalForm">
              <div class="form-group">
                <label class="form-label">Title</label>
                <input type="text" id="esTitle" class="form-control" value="${esc(sem.title)}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Subtitle</label>
                <input type="text" id="esSub" class="form-control" value="${esc(sem.subtitle)}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Status</label>
                <select id="esStatus" class="form-control">
                  ${["Completed", "Current", "Upcoming"]
                    .map((st) => `<option value="${st}" ${sem.status === st ? "selected" : ""}>${st}</option>`)
                    .join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Description</label>
                <textarea id="esDesc" class="form-control" rows="3">${esc(sem.description)}</textarea>
              </div>
              <button type="submit" class="btn btn-primary">Save Semester</button>
            </form>
          `,
        });

        document.getElementById("editSemModalForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            await MechAPI.adminUpdateSemester(sem.id, {
              title: document.getElementById("esTitle").value.trim(),
              subtitle: document.getElementById("esSub").value.trim(),
              status: document.getElementById("esStatus").value,
              description: document.getElementById("esDesc").value.trim(),
            });
            closeModal();
            toast("Semester updated.");
            await syncSession();
            renderAdminDashboard();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });
    });

    mount.querySelectorAll("[data-edit-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sub = allSubjects.find((s) => s.id === btn.getAttribute("data-edit-sub"));
        if (!sub) return;
        openModal({
          title: "Edit Subject: " + sub.name,
          narrow: true,
          bodyHtml: `
            <form id="editSubModalForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">Semester</label>
                  <select id="ebSem" class="form-control">
                    ${[1, 2, 3, 4, 5, 6, 7, 8]
                      .map((n) => `<option value="${n}" ${sub.semesterId === n ? "selected" : ""}>Semester ${n}</option>`)
                      .join("")}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Subject Code</label>
                  <input type="text" id="ebCode" class="form-control" value="${esc(sub.code)}" required />
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">Subject Name</label>
                  <input type="text" id="ebName" class="form-control" value="${esc(sub.name)}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Credits</label>
                  <input type="text" id="ebCredits" class="form-control" value="${esc(sub.credits || "3")}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Description</label>
                <textarea id="ebDesc" class="form-control" rows="3">${esc(sub.description || "")}</textarea>
              </div>
              <button type="submit" class="btn btn-primary">Save Changes</button>
            </form>
          `,
        });

        document.getElementById("editSubModalForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            await MechAPI.adminUpdateSubject(sub.id, {
              semesterId: Number(document.getElementById("ebSem").value),
              code: document.getElementById("ebCode").value.trim(),
              name: document.getElementById("ebName").value.trim(),
              credits: document.getElementById("ebCredits").value.trim(),
              description: document.getElementById("ebDesc").value.trim(),
            });
            closeModal();
            toast("Subject updated.");
            await syncSession();
            renderAdminDashboard();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });
    });

    mount.querySelectorAll("[data-del-sub]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-sub");
        if (!confirm("Delete this subject and all of its uploaded PDFs/videos?")) return;
        try {
          await MechAPI.adminDeleteSubject(id);
          toast("Subject deleted.");
          await syncSession();
          renderAdminDashboard();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  async function renderAdminMaterialsTab(mount, allSemesters, allSubjects) {
    const searchRes = await MechAPI.search("", "", "");
    const allMaterials = searchRes.materials || [];

    const filteredMaterials = allMaterials.filter((m) => {
      if (state.adminMatSemFilter !== "all" && String(m.semesterId) !== String(state.adminMatSemFilter)) return false;
      if (state.adminMatCatFilter !== "all" && m.category !== state.adminMatCatFilter) return false;
      return true;
    });

    function subjectOptionsForSem(semVal) {
      const list = allSubjects.filter((s) => String(s.semesterId) === String(semVal));
      if (list.length === 0) return `<option value="">No subjects in Sem ${semVal} (Add one first)</option>`;
      return list.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join("");
    }

    const pdfCategories = CATEGORIES.filter((c) => c.key !== "youtube");

    mount.innerHTML = `
      <div class="admin-grid-2" style="margin-top:0;">
        <div class="panel-card">
          <h3 style="margin:0 0 14px;font-size:1.1rem;">Upload PDF Material</h3>
          <form id="uploadPdfForm">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Semester</label>
                <select id="pdfSemSel" class="form-control">
                  ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === 4 ? "selected" : ""}>Semester ${n}</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Subject</label>
                <select id="pdfSubSel" class="form-control" required>${subjectOptionsForSem(4)}</select>
              </div>
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Section Category</label>
                <select id="pdfCatSel" class="form-control" required>
                  ${pdfCategories.map((c) => `<option value="${c.key}">${esc(c.label)}</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Tag / Year / Unit</label>
                <input type="text" id="pdfTag" class="form-control" placeholder="e.g. 2025 Exam / Unit 2" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Material Title</label>
              <input type="text" id="pdfTitle" class="form-control" placeholder="e.g. Mid-Sem Question Paper 2025" required />
            </div>
            <div class="form-group">
              <label class="form-label">Description (optional)</label>
              <input type="text" id="pdfDesc" class="form-control" placeholder="Short note about this PDF..." />
            </div>
            <div class="form-group">
              <label class="form-label">PDF File (max 80 MB)</label>
              <div class="dropzone" id="pdfDropzone">
                <input type="file" id="pdfFileInput" accept="application/pdf,.pdf" hidden />
                <div id="pdfDropLabel" style="font-size:0.88rem;color:var(--text-muted);">
                  <strong>Click to choose a PDF</strong> or drag and drop here
                </div>
              </div>
            </div>
            <button type="submit" class="btn btn-electric" id="btnUploadPdf">Upload PDF</button>
          </form>
        </div>

        <div class="panel-card">
          <h3 style="margin:0 0 14px;font-size:1.1rem;">Add YouTube Study Material</h3>
          <form id="addYtForm">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Semester</label>
                <select id="ytSemSel" class="form-control">
                  ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === 4 ? "selected" : ""}>Semester ${n}</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Subject</label>
                <select id="ytSubSel" class="form-control" required>${subjectOptionsForSem(4)}</select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Video Title</label>
              <input type="text" id="ytTitle" class="form-control" placeholder="e.g. Rankine Cycle Complete Lecture" required />
            </div>
            <div class="form-group">
              <label class="form-label">YouTube Video URL</label>
              <input type="url" id="ytUrl" class="form-control" placeholder="https://www.youtube.com/watch?v=..." required />
            </div>
            <div class="form-group">
              <label class="form-label">Topic / Channel Tag</label>
              <input type="text" id="ytTag" class="form-control" placeholder="e.g. Gate Academy • Unit 1" />
            </div>
            <div class="form-group">
              <label class="form-label">Description (optional)</label>
              <textarea id="ytDesc" class="form-control" rows="2" placeholder="Why this video is helpful..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary">Add YouTube Video</button>
          </form>
        </div>
      </div>

      <div class="chart-card" style="margin-top:18px;">
        <div class="section-header">
          <h3 style="margin:0;font-size:1.1rem;">Manage Uploaded Materials (${filteredMaterials.length})</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="filterMatSem" class="form-control" style="max-width:175px;">
              <option value="all" ${state.adminMatSemFilter === "all" ? "selected" : ""}>All Semesters</option>
              ${[1, 2, 3, 4, 5, 6, 7, 8]
                .map((n) => `<option value="${n}" ${String(state.adminMatSemFilter) === String(n) ? "selected" : ""}>Semester ${n}</option>`)
                .join("")}
            </select>
            <select id="filterMatCat" class="form-control" style="max-width:210px;">
              <option value="all" ${state.adminMatCatFilter === "all" ? "selected" : ""}>All Categories</option>
              ${CATEGORIES.map((c) => `<option value="${c.key}" ${state.adminMatCatFilter === c.key ? "selected" : ""}>${esc(c.short)}</option>`).join("")}
            </select>
          </div>
        </div>

        ${
          filteredMaterials.length === 0
            ? `<div class="empty-state"><p>No materials uploaded for this filter yet.</p></div>`
            : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Sem</th><th>Subject</th><th>Section</th><th>Title</th><th>Actions</th></tr></thead>
              <tbody>
                ${filteredMaterials
                  .map((m) => {
                    const cat = getCategoryMeta(m.category);
                    return `
                    <tr>
                      <td>S${m.semesterId}</td>
                      <td>${esc(m.subjectCode)} • ${esc(m.subjectName)}</td>
                      <td><span class="chip">${esc(cat.short)}</span></td>
                      <td>
                        <strong>${esc(m.title)}</strong>
                        ${m.tag ? `<div style="font-size:0.75rem;color:var(--text-muted);">${esc(m.tag)}</div>` : ""}
                      </td>
                      <td>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="btn btn-secondary btn-sm" data-open-mat="${esc(m.id)}">${m.category === "youtube" ? "Watch" : "View"}</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-mat="${esc(m.id)}">Edit</button>
                          <button type="button" class="btn btn-danger btn-sm" data-del-mat="${esc(m.id)}">Delete</button>
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>`
        }
      </div>
    `;

    // Dependent semester -> subject dropdowns
    const pdfSemSel = document.getElementById("pdfSemSel");
    const pdfSubSel = document.getElementById("pdfSubSel");
    pdfSemSel.addEventListener("change", () => {
      pdfSubSel.innerHTML = subjectOptionsForSem(pdfSemSel.value);
    });

    const ytSemSel = document.getElementById("ytSemSel");
    const ytSubSel = document.getElementById("ytSubSel");
    ytSemSel.addEventListener("change", () => {
      ytSubSel.innerHTML = subjectOptionsForSem(ytSemSel.value);
    });

    // Drag & Drop PDF
    const dropzone = document.getElementById("pdfDropzone");
    const fileInput = document.getElementById("pdfFileInput");
    const dropLabel = document.getElementById("pdfDropLabel");
    const MAX_PDF_BYTES = 80 * 1024 * 1024;
    let chosenFile = null;

    function selectFile(file) {
      if (file && file.size > MAX_PDF_BYTES) {
        chosenFile = null;
        fileInput.value = "";
        dropLabel.innerHTML = `<span style="color:#dc2626;font-weight:600;">${esc(file.name)} (${formatBytes(file.size)}) exceeds the 80 MB limit.</span><br><strong>Click to choose a smaller PDF</strong>`;
        toast("PDF file exceeds maximum allowed size (80 MB).", "error");
        return;
      }
      chosenFile = file;
      dropLabel.innerHTML = file
        ? `Selected: <strong>${esc(file.name)}</strong> (${formatBytes(file.size)})`
        : `<strong>Click to choose a PDF</strong> or drag and drop here`;
    }

    dropzone.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => selectFile(fileInput.files[0] || null));
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        selectFile(e.dataTransfer.files[0]);
      }
    });

    document.getElementById("uploadPdfForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!pdfSubSel.value) return toast("Please create/select a subject first.", "error");
      if (!chosenFile) return toast("Please select a PDF file.", "error");
      if (chosenFile.size > MAX_PDF_BYTES) return toast("PDF file exceeds maximum allowed size (80 MB).", "error");

      const fd = new FormData();
      fd.append("subjectId", pdfSubSel.value);
      fd.append("category", document.getElementById("pdfCatSel").value);
      fd.append("title", document.getElementById("pdfTitle").value.trim());
      fd.append("tag", document.getElementById("pdfTag").value.trim());
      fd.append("description", document.getElementById("pdfDesc").value.trim());
      fd.append("file", chosenFile);

      const btn = document.getElementById("btnUploadPdf");
      btn.disabled = true;
      btn.textContent = "Uploading...";
      try {
        await MechAPI.adminUploadPdf(fd);
        toast("PDF uploaded successfully!");
        await syncSession();
        renderAdminDashboard();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Upload PDF";
      }
    });

    document.getElementById("addYtForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!ytSubSel.value) return toast("Please create/select a subject first.", "error");
      try {
        await MechAPI.adminCreateYoutube({
          subjectId: ytSubSel.value,
          title: document.getElementById("ytTitle").value.trim(),
          youtubeUrl: document.getElementById("ytUrl").value.trim(),
          tag: document.getElementById("ytTag").value.trim(),
          description: document.getElementById("ytDesc").value.trim(),
        });
        toast("YouTube study video added!");
        await syncSession();
        renderAdminDashboard();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("filterMatSem").addEventListener("change", (e) => {
      state.adminMatSemFilter = e.target.value;
      renderAdminMaterialsTab(mount, allSemesters, allSubjects);
    });
    document.getElementById("filterMatCat").addEventListener("change", (e) => {
      state.adminMatCatFilter = e.target.value;
      renderAdminMaterialsTab(mount, allSemesters, allSubjects);
    });

    mount.querySelectorAll("[data-open-mat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = allMaterials.find((x) => x.id === btn.getAttribute("data-open-mat"));
        if (!m) return;
        if (m.category === "youtube") openYoutubeModal(m);
        else openPdfModal(m);
      });
    });

    mount.querySelectorAll("[data-edit-mat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = allMaterials.find((x) => x.id === btn.getAttribute("data-edit-mat"));
        if (!m) return;
        openModal({
          title: "Edit Material",
          narrow: true,
          bodyHtml: `
            <form id="editMatForm">
              <div class="form-group">
                <label class="form-label">Title</label>
                <input type="text" id="emTitle" class="form-control" value="${esc(m.title)}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Tag / Year / Unit</label>
                <input type="text" id="emTag" class="form-control" value="${esc(m.tag || "")}" />
              </div>
              ${
                m.category === "youtube"
                  ? `<div class="form-group">
                      <label class="form-label">YouTube URL</label>
                      <input type="url" id="emYt" class="form-control" value="${esc(m.youtubeUrl || "")}" required />
                    </div>`
                  : ""
              }
              <div class="form-group">
                <label class="form-label">Description</label>
                <textarea id="emDesc" class="form-control" rows="3">${esc(m.description || "")}</textarea>
              </div>
              <button type="submit" class="btn btn-primary">Save Changes</button>
            </form>
          `,
        });

        document.getElementById("editMatForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          try {
            await MechAPI.adminUpdateMaterial(m.id, {
              title: document.getElementById("emTitle").value.trim(),
              tag: document.getElementById("emTag").value.trim(),
              description: document.getElementById("emDesc").value.trim(),
              youtubeUrl: document.getElementById("emYt") ? document.getElementById("emYt").value.trim() : undefined,
            });
            closeModal();
            toast("Material updated.");
            renderAdminDashboard();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });
    });

    mount.querySelectorAll("[data-del-mat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-mat");
        if (!confirm("Delete this material permanently?")) return;
        try {
          await MechAPI.adminDeleteMaterial(id);
          toast("Material deleted.");
          await syncSession();
          renderAdminDashboard();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 1-TO-1 CHAT, VOICE & CALLS (STUDENT <-> ADMIN) ====================
  function micSvg() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;
  }

  function renderChatBubble(m, viewerRole) {
    const mine = m.senderRole === viewerRole;
    const content =
      m.messageType === "voice" && m.audioUrl
        ? `<audio class="chat-audio" controls preload="auto" src="${esc(m.audioUrl)}"></audio>`
        : `<div class="chat-text">${esc(m.text)}</div>`;
    return `<div class="chat-bubble ${mine ? "mine" : "theirs"}">${content}<div class="chat-meta">${formatTime(m.createdAt)}</div></div>`;
  }

  async function renderUserChat() {
    if (!state.user) {
      appEl.innerHTML = `
        <div class="container">
          <div class="auth-wrapper">
            <div class="panel-card" style="text-align:center;">
              <h2 style="margin:0 0 8px;">Private 1-to-1 Chat with Subham Ghosh</h2>
              <p style="color:var(--text-muted);font-size:0.9rem;margin-bottom:18px;">
                Sign in with your student account to ask doubts, send voice messages, or voice call Subham when online.
              </p>
              <a href="#/login" class="btn btn-primary">Sign In / Register</a>
            </div>
          </div>
        </div>`;
      return;
    }

    appEl.innerHTML = `
      <div class="container">
        <div class="breadcrumb">
          <a href="#/">Home</a>
          <span>/</span>
          <span>Chat with Subham Ghosh</span>
        </div>

        <div class="chat-shell">
          <div class="chat-panel-head">
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="/assets/logo.jpg" alt="Subham Ghosh" style="width:40px;height:40px;border-radius:50%;border:2px solid var(--electric);" />
              <div>
                <h1 style="margin:0;font-size:1rem;font-weight:800;">Subham Ghosh (Admin)</h1>
                <p id="adminOnlineStatus" style="margin:2px 0 0;font-size:0.76rem;color:var(--text-muted);">
                  <span class="online-dot offline"></span>Checking status...
                </p>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" id="btnStudentVoiceCall" class="btn btn-electric btn-sm" disabled title="Available when Admin is online">
                Voice Call
              </button>
            </div>
          </div>

          <div class="chat-messages" id="userChatMessages">
            <div class="empty-state" style="margin:auto;"><p>Loading messages...</p></div>
          </div>

          <form class="chat-compose" id="userChatForm">
            <button type="button" class="btn-mic" id="userMicBtn" title="Record voice message">${micSvg()}</button>
            <input type="text" id="userChatInput" class="form-control" placeholder="Message..." maxlength="1000" required autocomplete="off" />
            <button type="submit" class="btn btn-electric btn-sm">Send</button>
          </form>
        </div>
      </div>
    `;

    const msgBox = document.getElementById("userChatMessages");
    const inputEl = document.getElementById("userChatInput");
    const onlineEl = document.getElementById("adminOnlineStatus");
    const callBtn = document.getElementById("btnStudentVoiceCall");
    let adminName = "Subham Ghosh";

    async function loadMessages(scrollToBottom) {
      try {
        const data = await MechAPI.chatMessages();
        adminName = data.adminName || "Subham Ghosh";
        const isOnline = Boolean(data.adminOnline);
        if (onlineEl) {
          onlineEl.innerHTML = isOnline
            ? `<span class="online-dot"></span>Online • Voice Call available`
            : `<span class="online-dot offline"></span>Offline • Leave a text or voice message`;
        }
        if (callBtn) {
          callBtn.disabled = !isOnline;
        }

        const msgs = data.messages || [];
        const sig = msgs.map((m) => m.id).join(",");
        if (msgBox.dataset.sig !== sig) {
          msgBox.dataset.sig = sig;
          if (msgs.length === 0) {
            msgBox.innerHTML = `
              <div class="empty-state" style="margin:auto;max-width:360px;background:rgba(255,255,255,0.88);">
                <h4>Start Your 1-to-1 Conversation</h4>
                <p>Send a text, tap the mic for a voice note, or start a live Voice Call when Subham is online.</p>
              </div>`;
          } else {
            const prevAtBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 60;
            msgBox.innerHTML = msgs.map((m) => renderChatBubble(m, "user")).join("");
            if (scrollToBottom || prevAtBottom) {
              msgBox.scrollTop = msgBox.scrollHeight;
            }
          }
        }
        if (state.user && state.user.unreadChats) {
          state.user.unreadChats = 0;
          renderTopbar();
        }
      } catch (err) {
        if (err.status === 401) {
          await syncSession();
          renderUserChat();
        }
      }
    }

    await loadMessages(true);
    state.chatPollTimer = setInterval(() => loadMessages(false), 4000);

    if (callBtn && window.MechVoice) {
      callBtn.addEventListener("click", () => MechVoice.startStudentCall(adminName, toast));
    }

    if (window.MechVoice) {
      MechVoice.attachRecorder(
        document.getElementById("userMicBtn"),
        inputEl,
        async (blob, duration) => {
          const fd = new FormData();
          fd.append("duration", String(duration));
          fd.append("audio", blob, "voice.webm");
          await MechAPI.chatSendVoice(fd);
          await loadMessages(true);
        },
        (errMsg) => toast(errMsg, "error")
      );
    }

    document.getElementById("userChatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = inputEl.value.trim();
      if (!text) return;
      inputEl.value = "";
      try {
        await MechAPI.chatSend(text);
        await loadMessages(true);
      } catch (err) {
        inputEl.value = text;
        toast(err.message, "error");
      }
    });
  }

  async function renderAdminChatsTab(mount) {
    const data = await MechAPI.adminChats();
    const threads = data.threads || [];

    if (threads.length === 0) {
      mount.innerHTML = `
        <div class="empty-state">
          <h4>No Registered Students Yet</h4>
          <p>When students register and log in, their individual 1-to-1 chats with you will appear here.</p>
        </div>`;
      return;
    }

    if (!state.adminSelectedChatUserId || !threads.some((t) => t.userId === state.adminSelectedChatUserId)) {
      state.adminSelectedChatUserId = threads[0].userId;
    }

    mount.innerHTML = `
      <div class="chat-inbox-grid">
        <div class="chat-threads-col">
          <div class="chat-threads-head">
            <strong style="font-size:0.95rem;">Individual Student Chats (${threads.length})</strong>
            <div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">Private 1-to-1 threads per student</div>
          </div>
          <div class="chat-threads-list" id="adminThreadsList"></div>
        </div>

        <div class="chat-panel">
          <div class="chat-panel-head" id="adminChatHead">
            <div>
              <strong id="adminChatUserName">Select a student</strong>
              <div id="adminChatUserEmail" style="font-size:0.78rem;color:var(--text-muted);"></div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" id="btnAdminVoiceCall" class="btn btn-electric btn-sm" disabled title="Available when student is online">Voice Call</button>
            </div>
          </div>

          <div class="chat-messages" id="adminChatMessages"></div>

          <form class="chat-compose" id="adminChatReplyForm">
            <button type="button" class="btn-mic" id="adminMicBtn" title="Record voice reply">${micSvg()}</button>
            <input type="text" id="adminChatInput" class="form-control" placeholder="Reply privately..." maxlength="1000" required autocomplete="off" />
            <button type="submit" class="btn btn-electric btn-sm">Reply</button>
          </form>
        </div>
      </div>
    `;

    const threadsListEl = document.getElementById("adminThreadsList");
    const msgBox = document.getElementById("adminChatMessages");
    const nameEl = document.getElementById("adminChatUserName");
    const emailEl = document.getElementById("adminChatUserEmail");
    const inputEl = document.getElementById("adminChatInput");
    const adminCallBtn = document.getElementById("btnAdminVoiceCall");

    let currentThreads = threads;
    let activePeerName = "Student";

    if (adminCallBtn && window.MechVoice) {
      adminCallBtn.addEventListener("click", () => {
        if (!state.adminSelectedChatUserId) return;
        MechVoice.startAdminCall(state.adminSelectedChatUserId, activePeerName, toast);
      });
    }

    function drawThreadsList() {
      threadsListEl.innerHTML = currentThreads
        .map((t) => {
          const active = t.userId === state.adminSelectedChatUserId;
          return `
            <button type="button" class="chat-thread-item ${active ? "active" : ""}" data-chat-user="${esc(t.userId)}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong style="font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  <span class="online-dot ${t.isOnline ? "" : "offline"}"></span>${esc(t.name)}
                </strong>
                ${t.unreadCount > 0 ? `<span class="badge-count">${t.unreadCount}</span>` : ""}
              </div>
              <div style="font-size:0.75rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${t.lastMessage ? esc((t.lastSenderRole === "admin" ? "You: " : "") + t.lastMessage) : esc(t.email) + " • No messages yet"}
              </div>
            </button>`;
        })
        .join("");

      threadsListEl.querySelectorAll("[data-chat-user]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          state.adminSelectedChatUserId = btn.getAttribute("data-chat-user");
          drawThreadsList();
          await loadThread(true);
        });
      });
    }

    async function loadThread(scrollToBottom) {
      const uid = state.adminSelectedChatUserId;
      if (!uid) return;
      try {
        const res = await MechAPI.adminChatThread(uid);
        activePeerName = res.user.name;
        nameEl.textContent = res.user.name;
        emailEl.innerHTML = `<span class="online-dot ${res.user.isOnline ? "" : "offline"}"></span>${res.user.isOnline ? "Online • Voice Call available" : "Offline"} • ${esc(res.user.email)}`;
        if (adminCallBtn) adminCallBtn.disabled = !res.user.isOnline;
        const msgs = res.messages || [];
        const sig = uid + ":" + msgs.map((m) => m.id).join(",");
        if (msgBox.dataset.sig !== sig) {
          msgBox.dataset.sig = sig;
          if (msgs.length === 0) {
            msgBox.innerHTML = `
              <div class="empty-state" style="margin:auto;max-width:340px;">
                <h4>No Messages Yet</h4>
                <p>Send a private welcome message to ${esc(res.user.name)} below.</p>
              </div>`;
          } else {
            const prevAtBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 60;
            msgBox.innerHTML = msgs.map((m) => renderChatBubble(m, "admin")).join("");
            if (scrollToBottom || prevAtBottom) {
              msgBox.scrollTop = msgBox.scrollHeight;
            }
          }
        }

        // Refresh thread badges
        const refreshed = await MechAPI.adminChats();
        currentThreads = refreshed.threads || [];
        if (state.admin) {
          state.admin.unreadChats = refreshed.totalUnread || 0;
        }
        drawThreadsList();
      } catch (err) {
        if (err.status === 401) location.hash = "#/admin-login";
      }
    }

    drawThreadsList();
    await loadThread(true);
    state.chatPollTimer = setInterval(() => loadThread(false), 4000);

    if (window.MechVoice) {
      MechVoice.attachRecorder(
        document.getElementById("adminMicBtn"),
        inputEl,
        async (blob, duration) => {
          if (!state.adminSelectedChatUserId) return;
          const fd = new FormData();
          fd.append("duration", String(duration));
          fd.append("audio", blob, "voice.webm");
          await MechAPI.adminChatSendVoice(state.adminSelectedChatUserId, fd);
          await loadThread(true);
        },
        (errMsg) => toast(errMsg, "error")
      );
    }

    document.getElementById("adminChatReplyForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = inputEl.value.trim();
      if (!text || !state.adminSelectedChatUserId) return;
      inputEl.value = "";
      try {
        await MechAPI.adminChatSend(state.adminSelectedChatUserId, text);
        await loadThread(true);
      } catch (err) {
        inputEl.value = text;
        toast(err.message, "error");
      }
    });
  }

  // ==================== COLLEGE COMMUNITY GROUPS (TEXT-ONLY) ====================
  async function renderCommunity(selectedGroupId) {
    appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Loading Community Groups...</h4></div></div>`;
    try {
      const data = await MechAPI.communities();
      const groups = data.groups || [];
      const canJoin = Boolean(state.user || state.admin);

      if (selectedGroupId) {
        if (!canJoin) {
          appEl.innerHTML = `
            <div class="container"><div class="auth-wrapper"><div class="panel-card" style="text-align:center;">
              <h2 style="margin:0 0 8px;">Sign In to Enter Community Chat</h2>
              <p style="color:var(--text-muted);font-size:0.9rem;margin-bottom:16px;">Only registered students who join a group can chat inside it.</p>
              <a href="#/login" class="btn btn-primary">Student Sign In / Register</a>
            </div></div></div>`;
          return;
        }
        return renderCommunityChatRoom(selectedGroupId);
      }

      appEl.innerHTML = `
        <div class="container">
          <div class="section-header">
            <div>
              <h1 class="section-title">College Community Groups</h1>
              <p class="section-subtitle">
                Join official MechJourney college groups (text-only) created &amp; moderated by Subham Ghosh. Only joined members can chat inside a group.
              </p>
            </div>
            ${state.admin ? `<button type="button" class="btn btn-electric btn-sm" id="btnGoAdminComm">Manage Groups in Admin</button>` : ""}
          </div>

          ${
            !canJoin
              ? `<div class="lock-banner">
                  <div>
                    <strong>Student Login Required to Join &amp; Chat</strong>
                    <p>Sign in with your student account, then click "Join Group" on any community below.</p>
                  </div>
                  <a href="#/login" class="btn hero-btn-light btn-sm">Sign In / Register</a>
                </div>`
              : ""
          }

          ${
            groups.length === 0
              ? `<div class="empty-state">
                  <h4>No Community Groups Created Yet</h4>
                  <p>Subham Ghosh (Admin) will create college study &amp; discussion groups from the Admin Dashboard.</p>
                </div>`
              : `
            <div class="subjects-grid">
              ${groups
                .map(
                  (g) => `
                <article class="subject-card">
                  <div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                      <span class="subject-code">${g.memberCount} ${g.memberCount === 1 ? "Member" : "Members"}</span>
                      <span class="status-pill ${g.isLocked ? "status-upcoming" : "status-completed"}">${g.isLocked ? "Locked" : "Text Chat Active"}</span>
                    </div>
                    <h3 style="margin:0 0 6px;font-size:1.1rem;font-weight:800;">${esc(g.name)}</h3>
                    <p style="margin:0;font-size:0.84rem;color:var(--text-muted);">${esc(g.description || "Official college community discussion group (text-only).")}</p>
                    ${g.lastMessage ? `<p style="margin:10px 0 0;font-size:0.78rem;color:var(--cobalt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(g.lastMessage)}</p>` : ""}
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:12px;">
                    ${
                      !canJoin
                        ? `<a href="#/login" class="btn btn-primary btn-sm">Login to Join</a>`
                        : g.isMember
                        ? `<a href="#/community/${esc(g.id)}" class="btn btn-electric btn-sm" style="flex:1;">Open Group Chat</a>
                           ${!state.admin ? `<button type="button" class="btn btn-secondary btn-sm" data-leave-comm="${esc(g.id)}">Leave</button>` : ""}`
                        : `<button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-join-comm="${esc(g.id)}">Join Group</button>`
                    }
                  </div>
                </article>`
                )
                .join("")}
            </div>`
          }
        </div>
      `;

      const goAdminBtn = document.getElementById("btnGoAdminComm");
      if (goAdminBtn) {
        goAdminBtn.addEventListener("click", () => {
          state.adminTab = "communities";
          location.hash = "#/admin";
        });
      }

      appEl.querySelectorAll("[data-join-comm]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const gid = btn.getAttribute("data-join-comm");
          try {
            await MechAPI.communityJoin(gid);
            toast("Joined community group!");
            renderCommunity(null);
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });

      appEl.querySelectorAll("[data-leave-comm]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const gid = btn.getAttribute("data-leave-comm");
          try {
            await MechAPI.communityLeave(gid);
            toast("Left community group.");
            renderCommunity(null);
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });
    } catch (err) {
      appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Error</h4><p>${esc(err.message)}</p></div></div>`;
    }
  }

  async function renderCommunityChatRoom(groupId) {
    appEl.innerHTML = `
      <div class="container">
        <div class="breadcrumb">
          <a href="#/">Home</a><span>/</span>
          <a href="#/community">Community</a><span>/</span>
          <span id="commRoomCrumb">Group Chat</span>
        </div>

        <div class="chat-shell">
          <div class="chat-panel-head">
            <div>
              <h1 id="commRoomTitle" style="margin:0;font-size:1.05rem;font-weight:800;">Loading Group...</h1>
              <p id="commRoomMeta" style="margin:2px 0 0;font-size:0.76rem;color:var(--text-muted);">Text-only community chat</p>
            </div>
            <a href="#/community" class="btn btn-secondary btn-sm">All Groups</a>
          </div>

          <div class="chat-messages" id="commMessagesBox">
            <div class="empty-state" style="margin:auto;"><p>Loading messages...</p></div>
          </div>

          <form class="chat-compose" id="commChatForm">
            <input type="text" id="commChatInput" class="form-control" placeholder="Write a text message to this group..." maxlength="1000" required autocomplete="off" />
            <button type="submit" class="btn btn-electric btn-sm" id="commSendBtn">Send</button>
          </form>
        </div>
      </div>
    `;

    const msgBox = document.getElementById("commMessagesBox");
    const inputEl = document.getElementById("commChatInput");
    const sendBtn = document.getElementById("commSendBtn");

    async function loadRoom(scrollToBottom) {
      try {
        const res = await MechAPI.communityMessages(groupId);
        const g = res.group;
        document.getElementById("commRoomCrumb").textContent = g.name;
        document.getElementById("commRoomTitle").textContent = g.name;
        document.getElementById("commRoomMeta").textContent =
          `${g.memberCount} members • Text-Only${g.isLocked ? " • Locked by Admin" : ""}`;

        if (g.isLocked && !state.admin) {
          inputEl.disabled = true;
          sendBtn.disabled = true;
          inputEl.placeholder = "This group is locked by Admin (read-only).";
        } else {
          inputEl.disabled = false;
          sendBtn.disabled = false;
          inputEl.placeholder = "Write a text message to this group...";
        }

        const msgs = res.messages || [];
        const sig = msgs.map((m) => m.id).join(",");
        if (msgBox.dataset.sig !== sig) {
          msgBox.dataset.sig = sig;
          if (msgs.length === 0) {
            msgBox.innerHTML = `<div class="empty-state" style="margin:auto;max-width:340px;background:rgba(255,255,255,0.88);"><h4>No Messages Yet</h4><p>Say hello to your college community!</p></div>`;
          } else {
            const prevAtBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 60;
            const myId = state.admin ? state.admin.id : state.user ? state.user.id : "";
            msgBox.innerHTML = msgs
              .map((m) => {
                const mine = m.senderId === myId;
                const badge = m.senderRole === "admin" ? " (Admin)" : "";
                return `<div class="chat-bubble ${mine ? "mine" : "theirs"}">
                  ${!mine ? `<div style="font-size:0.72rem;font-weight:800;color:var(--cobalt);margin-bottom:2px;">${esc(m.senderName + badge)}</div>` : ""}
                  <div class="chat-text">${esc(m.text)}</div>
                  <div class="chat-meta" style="display:flex;justify-content:flex-end;align-items:center;gap:6px;">
                    <span>${formatTime(m.createdAt)}</span>
                    ${state.admin ? `<button type="button" data-del-cmsg="${esc(m.id)}" style="background:none;border:none;color:#ef4444;font-size:0.68rem;font-weight:700;cursor:pointer;padding:0;">Del</button>` : ""}
                  </div>
                </div>`;
              })
              .join("");

            msgBox.querySelectorAll("[data-del-cmsg]").forEach((btn) => {
              btn.addEventListener("click", async () => {
                await MechAPI.adminDeleteCommunityMessage(groupId, btn.getAttribute("data-del-cmsg"));
                loadRoom(false);
              });
            });
            if (scrollToBottom || prevAtBottom) msgBox.scrollTop = msgBox.scrollHeight;
          }
        }
      } catch (err) {
        clearChatPoll();
        appEl.innerHTML = `<div class="container"><div class="empty-state"><h4>Access Restricted</h4><p>${esc(err.message)}</p><div style="margin-top:12px;"><a href="#/community" class="btn btn-primary btn-sm">Back to Community Groups</a></div></div></div>`;
      }
    }

    await loadRoom(true);
    state.chatPollTimer = setInterval(() => loadRoom(false), 4000);

    document.getElementById("commChatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = inputEl.value.trim();
      if (!text) return;
      inputEl.value = "";
      try {
        await MechAPI.communitySend(groupId, text);
        await loadRoom(true);
      } catch (err) {
        inputEl.value = text;
        toast(err.message, "error");
      }
    });
  }

  async function renderAdminCommunitiesTab(mount) {
    const res = await MechAPI.communities();
    const groups = res.groups || [];

    mount.innerHTML = `
      <div class="admin-grid-2" style="margin-top:0;">
        <div class="panel-card">
          <h3 style="margin:0 0 12px;font-size:1.1rem;">Create College Community Group</h3>
          <p style="margin:0 0 14px;font-size:0.83rem;color:var(--text-muted);">
            Only Admin can create, lock, moderate, or delete community groups. Students join with one click and send text-only messages.
          </p>
          <form id="createCommForm">
            <div class="form-group">
              <label class="form-label">Group Name</label>
              <input type="text" id="commNewName" class="form-control" placeholder="e.g. Mechanical 2024 Batch" required />
            </div>
            <div class="form-group">
              <label class="form-label">Description</label>
              <textarea id="commNewDesc" class="form-control" rows="2" placeholder="Doubts, exam updates, college discussions..."></textarea>
            </div>
            <button type="submit" class="btn btn-electric">Create Community Group</button>
          </form>
        </div>

        <div class="panel-card">
          <h3 style="margin:0 0 12px;font-size:1.1rem;">Manage Community Groups (${groups.length})</h3>
          ${
            groups.length === 0
              ? `<div class="empty-state"><p>No community groups yet. Create your first college group on the left.</p></div>`
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Group</th><th>Members</th><th>Status</th><th>Controls</th></tr></thead>
                <tbody>
                  ${groups
                    .map(
                      (g) => `
                    <tr>
                      <td>
                        <strong>${esc(g.name)}</strong>
                        <div style="font-size:0.75rem;color:var(--text-muted);">${g.messageCount} messages</div>
                      </td>
                      <td>${g.memberCount}</td>
                      <td><span class="status-pill ${g.isLocked ? "status-upcoming" : "status-completed"}">${g.isLocked ? "Locked" : "Active"}</span></td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <a href="#/community/${esc(g.id)}" class="btn btn-secondary btn-sm">Open</a>
                          <button type="button" class="btn btn-secondary btn-sm" data-comm-members="${esc(g.id)}">Members</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-comm-lock="${esc(g.id)}" data-locked="${g.isLocked ? "1" : "0"}">${g.isLocked ? "Unlock" : "Lock"}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-comm-del="${esc(g.id)}">Delete</button>
                        </div>
                      </td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
          }
        </div>
      </div>
    `;

    document.getElementById("createCommForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await MechAPI.adminCreateCommunity({
          name: document.getElementById("commNewName").value.trim(),
          description: document.getElementById("commNewDesc").value.trim(),
        });
        toast("Community group created!");
        renderAdminCommunitiesTab(mount);
      } catch (err) {
        toast(err.message, "error");
      }
    });

    mount.querySelectorAll("[data-comm-lock]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const gid = btn.getAttribute("data-comm-lock");
        const nextLock = btn.getAttribute("data-locked") !== "1";
        await MechAPI.adminUpdateCommunity(gid, { isLocked: nextLock });
        toast(nextLock ? "Group locked." : "Group unlocked.");
        renderAdminCommunitiesTab(mount);
      });
    });

    mount.querySelectorAll("[data-comm-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const gid = btn.getAttribute("data-comm-del");
        if (!confirm("Delete this community group and all its messages?")) return;
        await MechAPI.adminDeleteCommunity(gid);
        toast("Community group deleted.");
        renderAdminCommunitiesTab(mount);
      });
    });

    mount.querySelectorAll("[data-comm-members]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const gid = btn.getAttribute("data-comm-members");
        const res = await MechAPI.adminCommunityMembers(gid);
        const members = res.members || [];
        openModal({
          title: "Members — " + res.name,
          narrow: true,
          bodyHtml:
            members.length === 0
              ? `<div class="empty-state"><p>No students have joined this group yet.</p></div>`
              : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Name</th><th>Email</th><th>Action</th></tr></thead><tbody>${members
                  .map(
                    (m) => `<tr><td><strong>${esc(m.name)}</strong></td><td>${esc(m.email)}</td><td><button type="button" class="btn btn-danger btn-sm" data-kick-uid="${esc(m.id)}">Remove</button></td></tr>`
                  )
                  .join("")}</tbody></table></div>`,
        });
        modalBody.querySelectorAll("[data-kick-uid]").forEach((kbtn) => {
          kbtn.addEventListener("click", async () => {
            await MechAPI.adminRemoveCommunityMember(gid, kbtn.getAttribute("data-kick-uid"));
            toast("Member removed from group.");
            closeModal();
            renderAdminCommunitiesTab(mount);
          });
        });
      });
    });
  }

  async function renderAdminSecurityTab(mount) {
    let smtp = { host: "smtp.gmail.com", port: 587, username: "", fromEmail: "", hasPassword: false, enabled: false };
    try {
      const res = await MechAPI.adminGetSmtp();
      if (res.smtp) smtp = res.smtp;
    } catch (_) {}

    mount.innerHTML = `
      <div class="admin-grid-2" style="margin-top:0;">
        <div class="panel-card admin-card">
          <h3 style="margin:0 0 8px;font-size:1.15rem;">Change Administrator Password</h3>
          <p style="margin:0 0 16px;font-size:0.86rem;color:var(--text-muted);">
            Update your single administrator password securely (stored with salted PBKDF2-SHA256).
          </p>
          <form id="changeAdminPassForm">
            <div class="form-group">
              <label class="form-label">Current Password</label>
              <input type="password" id="cpCurrent" class="form-control" required />
            </div>
            <div class="form-group">
              <label class="form-label">New Password (min 8 chars)</label>
              <input type="password" id="cpNew" class="form-control" required minlength="8" />
            </div>
            <div class="form-group">
              <label class="form-label">Confirm New Password</label>
              <input type="password" id="cpConfirm" class="form-control" required minlength="8" />
            </div>
            <button type="submit" class="btn btn-electric">Update Admin Password</button>
          </form>
        </div>

        <div class="panel-card admin-card">
          <h3 style="margin:0 0 8px;font-size:1.15rem;">Email / SMTP Notification Settings</h3>
          <p style="margin:0 0 16px;font-size:0.84rem;color:var(--text-muted);">
            Configure Gmail SMTP so registered students receive automatic emails when you upload new notes/PDFs and when recovering forgotten passwords.
          </p>
          <form id="smtpSettingsForm">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">SMTP Host</label>
                <input type="text" id="smtpHost" class="form-control" value="${esc(smtp.host || "smtp.gmail.com")}" required />
              </div>
              <div class="form-group">
                <label class="form-label">SMTP Port</label>
                <input type="number" id="smtpPort" class="form-control" value="${esc(smtp.port || 587)}" required />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Sender Email (e.g. subhamghosh8260@gmail.com)</label>
              <input type="email" id="smtpUser" class="form-control" value="${esc(smtp.username || "")}" placeholder="your-gmail@gmail.com" />
            </div>
            <div class="form-group">
              <label class="form-label">Gmail App Password ${smtp.hasPassword ? "(saved — leave blank to keep)" : ""}</label>
              <input type="password" id="smtpPass" class="form-control" placeholder="16-char Gmail App Password" />
            </div>
            <div class="form-group" style="display:flex;align-items:center;gap:8px;">
              <input type="checkbox" id="smtpEnabled" ${smtp.enabled ? "checked" : ""} />
              <label for="smtpEnabled" style="font-size:0.86rem;font-weight:700;cursor:pointer;">Enable Email Notifications &amp; Password Recovery Emails</label>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="submit" class="btn btn-primary btn-sm">Save Email Settings</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btnTestSmtp">Send Test Email</button>
            </div>
          </form>
        </div>
      </div>
    `;

    document.getElementById("changeAdminPassForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const curr = document.getElementById("cpCurrent").value;
      const next = document.getElementById("cpNew").value;
      const conf = document.getElementById("cpConfirm").value;
      if (next !== conf) return toast("New passwords do not match.", "error");
      try {
        await MechAPI.adminChangePassword({ currentPassword: curr, newPassword: next });
        toast("Administrator password updated.");
        e.target.reset();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("smtpSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await MechAPI.adminSaveSmtp({
          host: document.getElementById("smtpHost").value.trim(),
          port: Number(document.getElementById("smtpPort").value),
          username: document.getElementById("smtpUser").value.trim(),
          password: document.getElementById("smtpPass").value,
          fromEmail: document.getElementById("smtpUser").value.trim(),
          enabled: document.getElementById("smtpEnabled").checked,
        });
        toast("Email/SMTP settings saved!");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("btnTestSmtp").addEventListener("click", async () => {
      try {
        const r = await MechAPI.adminTestSmtp();
        toast(r.message || "Test email sent!");
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  // ==================== BOOTSTRAP ====================
  window.addEventListener("hashchange", routeView);
  window.addEventListener("DOMContentLoaded", async () => {
    if (!state.visitTracked) {
      state.visitTracked = true;
      MechAPI.track("visit");
    }
    await routeView();
  });
})();
