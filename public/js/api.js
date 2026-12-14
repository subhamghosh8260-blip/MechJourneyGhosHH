(function (global) {
  "use strict";

  async function request(url, options) {
    const opts = Object.assign({ credentials: "same-origin" }, options || {});
    const isFormData = opts.body instanceof FormData;
    if (opts.body && !isFormData && typeof opts.body === "object") {
      opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(url, opts);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { error: text || "Unexpected server response." };
    }

    if (!res.ok) {
      const err = new Error((data && data.error) || ("Request failed (" + res.status + ")"));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  global.MechAPI = {
    overview: () => request("/api/overview"),
    semesters: () => request("/api/semesters"),
    semesterDetail: (id) => request("/api/semesters/" + encodeURIComponent(id)),
    subjectDetail: (id) => request("/api/subjects/" + encodeURIComponent(id)),
    search: (q, semester, category) => {
      const p = new URLSearchParams();
      if (q) p.set("q", q);
      if (semester) p.set("semester", String(semester));
      if (category) p.set("category", category);
      return request("/api/search?" + p.toString());
    },

    track: (type, extra) =>
      request("/api/analytics/track", {
        method: "POST",
        body: Object.assign({ type: type }, extra || {}),
      }).catch(() => {}),

    trackMaterialView: (id) =>
      request("/api/materials/" + encodeURIComponent(id) + "/view", { method: "POST" }).catch(() => {}),

    // User Auth
    userRegister: (payload) => request("/api/auth/register", { method: "POST", body: payload }),
    userLogin: (payload) => request("/api/auth/login", { method: "POST", body: payload }),
    userLogout: () => request("/api/auth/logout", { method: "POST" }),
    userMe: () => request("/api/auth/me"),
    userForgotPassword: (email) =>
      request("/api/auth/forgot-password", { method: "POST", body: { email: email } }),
    userResetPassword: (payload) =>
      request("/api/auth/reset-password", { method: "POST", body: payload }),

    // Admin Auth (Separated)
    adminLogin: (payload) => request("/api/admin/login", { method: "POST", body: payload }),
    adminLogout: () => request("/api/admin/logout", { method: "POST" }),
    adminMe: () => request("/api/admin/me"),
    adminChangePassword: (payload) => request("/api/admin/change-password", { method: "POST", body: payload }),

    // Admin Analytics & CRUD
    adminAnalytics: () => request("/api/admin/analytics"),
    adminUpdateMotivationNote: (payload) =>
      request("/api/admin/motivation-note", { method: "PUT", body: payload }),
    adminUpdateSemester: (id, payload) =>
      request("/api/admin/semesters/" + encodeURIComponent(id), { method: "PUT", body: payload }),

    adminCreateSubject: (payload) => request("/api/admin/subjects", { method: "POST", body: payload }),
    adminUpdateSubject: (id, payload) =>
      request("/api/admin/subjects/" + encodeURIComponent(id), { method: "PUT", body: payload }),
    adminDeleteSubject: (id) =>
      request("/api/admin/subjects/" + encodeURIComponent(id), { method: "DELETE" }),

    adminUploadPdf: (formData) =>
      request("/api/admin/materials/pdf", { method: "POST", body: formData }),
    adminCreateYoutube: (payload) =>
      request("/api/admin/materials/youtube", { method: "POST", body: payload }),
    adminUpdateMaterial: (id, payload) =>
      request("/api/admin/materials/" + encodeURIComponent(id), { method: "PUT", body: payload }),
    adminDeleteMaterial: (id) =>
      request("/api/admin/materials/" + encodeURIComponent(id), { method: "DELETE" }),

    // Individual 1-to-1 Chat, Voice Notes & Voice Calls (Student <-> Admin)
    chatMessages: () => request("/api/chat/messages"),
    chatSend: (text) => request("/api/chat/messages", { method: "POST", body: { text: text } }),
    chatSendVoice: (formData) => request("/api/chat/voice", { method: "POST", body: formData }),
    chatHeartbeat: () => request("/api/chat/heartbeat", { method: "POST" }),
    chatCallStart: (offerSdp) => request("/api/chat/call/start", { method: "POST", body: { offerSdp: offerSdp } }),
    chatCallAnswer: (callId, answerSdp) => request("/api/chat/call/answer", { method: "POST", body: { callId: callId, answerSdp: answerSdp } }),
    chatCallIce: (callId, candidate) => request("/api/chat/call/ice", { method: "POST", body: { callId: callId, candidate: candidate } }),
    chatCallStatus: () => request("/api/chat/call/status"),
    chatCallEnd: (callId, status) => request("/api/chat/call/end", { method: "POST", body: { callId: callId, status: status || "ended" } }),

    adminHeartbeat: () => request("/api/admin/heartbeat", { method: "POST" }),
    adminCallStart: (userId, offerSdp) => request("/api/admin/call/start", { method: "POST", body: { userId: userId, offerSdp: offerSdp } }),
    adminCallStatus: (userId) => request("/api/admin/call/status?userId=" + encodeURIComponent(userId)),
    adminCallAnswer: (callId, answerSdp) => request("/api/admin/call/answer", { method: "POST", body: { callId: callId, answerSdp: answerSdp } }),
    adminCallIce: (callId, candidate) => request("/api/admin/call/ice", { method: "POST", body: { callId: callId, candidate: candidate } }),
    adminCallEnd: (callId, status) => request("/api/admin/call/end", { method: "POST", body: { callId: callId, status: status } }),

    adminChats: () => request("/api/admin/chats"),
    adminChatThread: (userId) => request("/api/admin/chats/" + encodeURIComponent(userId)),
    adminChatSend: (userId, text) =>
      request("/api/admin/chats/" + encodeURIComponent(userId), { method: "POST", body: { text: text } }),
    adminChatSendVoice: (userId, formData) =>
      request("/api/admin/chats/" + encodeURIComponent(userId) + "/voice", { method: "POST", body: formData }),

    // Notifications & SMTP Settings
    notifications: () => request("/api/notifications"),
    adminGetSmtp: () => request("/api/admin/smtp"),
    adminSaveSmtp: (payload) => request("/api/admin/smtp", { method: "PUT", body: payload }),
    adminTestSmtp: () => request("/api/admin/smtp/test", { method: "POST" }),

    // College Community Groups (Text-Only, Admin-Controlled)
    communities: () => request("/api/communities"),
    communityJoin: (id) => request("/api/communities/" + encodeURIComponent(id) + "/join", { method: "POST" }),
    communityLeave: (id) => request("/api/communities/" + encodeURIComponent(id) + "/leave", { method: "POST" }),
    communityMessages: (id) => request("/api/communities/" + encodeURIComponent(id) + "/messages"),
    communitySend: (id, text) =>
      request("/api/communities/" + encodeURIComponent(id) + "/messages", { method: "POST", body: { text: text } }),
    adminCreateCommunity: (payload) => request("/api/admin/communities", { method: "POST", body: payload }),
    adminUpdateCommunity: (id, payload) =>
      request("/api/admin/communities/" + encodeURIComponent(id), { method: "PUT", body: payload }),
    adminDeleteCommunity: (id) =>
      request("/api/admin/communities/" + encodeURIComponent(id), { method: "DELETE" }),
    adminCommunityMembers: (id) =>
      request("/api/admin/communities/" + encodeURIComponent(id) + "/members"),
    adminRemoveCommunityMember: (gid, uid) =>
      request("/api/admin/communities/" + encodeURIComponent(gid) + "/members/" + encodeURIComponent(uid), { method: "DELETE" }),
    adminDeleteCommunityMessage: (gid, mid) =>
      request("/api/admin/communities/" + encodeURIComponent(gid) + "/messages/" + encodeURIComponent(mid), { method: "DELETE" }),
  };
})(window);
