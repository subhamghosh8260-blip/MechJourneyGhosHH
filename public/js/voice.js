(function (global) {
  "use strict";

  const RTC_CFG = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ":" + (r < 10 ? "0" + r : r);
  }

  function escHtml(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function playChime() {
    try {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch (_) {}
  }

  function ensureCallWidget() {
    let el = document.getElementById("callWidget");
    if (!el) {
      el = document.createElement("div");
      el.id = "callWidget";
      el.className = "call-widget";
      el.hidden = true;
      document.body.appendChild(el);
    }
    let audioEl = document.getElementById("remoteCallAudio");
    if (!audioEl) {
      audioEl = document.createElement("audio");
      audioEl.id = "remoteCallAudio";
      audioEl.autoplay = true;
      audioEl.playsInline = true;
      document.body.appendChild(audioEl);
    }
    return { widget: el, remoteAudio: audioEl };
  }

  // ==================== VOICE MESSAGE RECORDER ====================
  function attachRecorder(btnEl, inputEl, onSendBlob, onError) {
    if (!btnEl) return;
    let recorder = null;
    let stream = null;
    let chunks = [];
    let startTs = 0;
    let timer = null;
    const origPlaceholder = inputEl ? inputEl.placeholder : "";

    function resetUi() {
      btnEl.classList.remove("recording");
      btnEl.title = "Record voice message";
      if (inputEl) {
        inputEl.disabled = false;
        inputEl.placeholder = origPlaceholder;
      }
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    btnEl.addEventListener("click", async () => {
      if (recorder && recorder.state === "recording") {
        recorder.stop();
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !global.MediaRecorder) {
        if (onError) onError("Microphone recording requires localhost or HTTPS in your browser.");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
        recorder = mimeType ? new MediaRecorder(stream, { mimeType: mimeType }) : new MediaRecorder(stream);
        chunks = [];
        startTs = Date.now();

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = async () => {
          const duration = Math.max(1, Math.round((Date.now() - startTs) / 1000));
          const blobType = (recorder.mimeType || "audio/webm").split(";")[0];
          const blob = new Blob(chunks, { type: blobType });
          stream.getTracks().forEach((t) => t.stop());
          resetUi();
          if (blob.size < 100) {
            if (onError) onError("Recording too short — speak for at least 1 second.");
            return;
          }
          if (onSendBlob) {
            await onSendBlob(blob, duration);
          }
        };

        recorder.start(250);
        btnEl.classList.add("recording");
        btnEl.title = "Tap again to send voice message";
        if (inputEl) {
          inputEl.disabled = true;
          inputEl.placeholder = "Recording 0:00 — tap red mic to send...";
        }
        timer = setInterval(() => {
          const sec = Math.floor((Date.now() - startTs) / 1000);
          if (inputEl) inputEl.placeholder = "Recording " + formatSec(sec) + " — tap red mic to send...";
          if (sec >= 120 && recorder && recorder.state === "recording") recorder.stop();
        }, 500);
      } catch (err) {
        resetUi();
        if (onError) onError("Microphone permission denied or unavailable.");
      }
    });
  }

  // ==================== BIDIRECTIONAL WEBRTC VOICE CALLS ====================
  let activePc = null;
  let activeStream = null;
  let activeCallId = null;
  let callPollTimer = null;
  let callTimerInterval = null;
  let appliedIce = new Set();
  let isMuted = false;

  function cleanupCall() {
    if (callPollTimer) { clearInterval(callPollTimer); callPollTimer = null; }
    if (callTimerInterval) { clearInterval(callTimerInterval); callTimerInterval = null; }
    if (activePc) { try { activePc.close(); } catch (_) {} activePc = null; }
    if (activeStream) { activeStream.getTracks().forEach((t) => t.stop()); activeStream = null; }
    activeCallId = null;
    appliedIce = new Set();
    isMuted = false;
    const { widget, remoteAudio } = ensureCallWidget();
    widget.hidden = true;
    widget.innerHTML = "";
    remoteAudio.srcObject = null;
  }

  function renderActiveCallBox(peerLabel, statusLabel, role, onHangup) {
    const { widget } = ensureCallWidget();
    widget.hidden = false;
    widget.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <strong style="font-size:0.98rem;">${escHtml(peerLabel)}</strong>
          <div id="callStatusLine" style="font-size:0.78rem;color:#93c5fd;">${escHtml(statusLabel)}</div>
        </div>
        <span class="chip" style="background:rgba(255,255,255,0.12);color:#fff;">Voice Call</span>
      </div>
      <div style="display:flex;gap:8px;">
        <button type="button" id="btnCallMute" class="btn btn-secondary btn-sm" style="flex:1;">Mute</button>
        <button type="button" id="btnCallEnd" class="btn btn-danger btn-sm" style="flex:1;">End Call</button>
      </div>
    `;

    document.getElementById("btnCallMute").addEventListener("click", (e) => {
      isMuted = !isMuted;
      if (activeStream) activeStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
      e.target.textContent = isMuted ? "Unmute" : "Mute";
    });

    document.getElementById("btnCallEnd").addEventListener("click", async () => {
      const id = activeCallId;
      cleanupCall();
      if (id) {
        if (role === "user") await MechAPI.chatCallEnd(id, "ended").catch(() => {});
        else await MechAPI.adminCallEnd(id, "ended").catch(() => {});
      }
      if (onHangup) onHangup();
    });
  }

  function startConnectedTimer() {
    if (callTimerInterval) return;
    const started = Date.now();
    callTimerInterval = setInterval(() => {
      const el = document.getElementById("callStatusLine");
      if (el) el.textContent = "Connected • " + formatSec((Date.now() - started) / 1000);
    }, 1000);
  }

  async function applyCandidates(list) {
    if (!Array.isArray(list) || !activePc) return;
    for (const cStr of list) {
      if (cStr && !appliedIce.has(cStr)) {
        appliedIce.add(cStr);
        await activePc.addIceCandidate(new RTCIceCandidate(JSON.parse(cStr))).catch(() => {});
      }
    }
  }

  async function startOutgoingCall(role, targetUserId, peerLabel, onToast) {
    if (activeCallId) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !global.RTCPeerConnection) {
      if (onToast) onToast("Voice calls require localhost or HTTPS in your browser.", "error");
      return;
    }

    try {
      activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { remoteAudio } = ensureCallWidget();
      activePc = new RTCPeerConnection(RTC_CFG);
      activeStream.getTracks().forEach((t) => activePc.addTrack(t, activeStream));

      activePc.ontrack = (ev) => {
        if (ev.streams && ev.streams[0]) remoteAudio.srcObject = ev.streams[0];
      };

      const pendingCandidates = [];
      const sendIce = (id, json) =>
        role === "user" ? MechAPI.chatCallIce(id, json) : MechAPI.adminCallIce(id, json);

      activePc.onicecandidate = (ev) => {
        if (ev.candidate) {
          const json = JSON.stringify(ev.candidate);
          if (activeCallId) sendIce(activeCallId, json).catch(() => {});
          else pendingCandidates.push(json);
        }
      };

      const offer = await activePc.createOffer();
      await activePc.setLocalDescription(offer);

      const res =
        role === "user"
          ? await MechAPI.chatCallStart(JSON.stringify(offer))
          : await MechAPI.adminCallStart(targetUserId, JSON.stringify(offer));
      activeCallId = res.call.callId;
      for (const c of pendingCandidates) sendIce(activeCallId, c).catch(() => {});

      renderActiveCallBox(peerLabel, "Ringing...", role, () => {
        if (onToast) onToast("Call ended.");
      });

      callPollTimer = setInterval(async () => {
        try {
          const st =
            role === "user"
              ? await MechAPI.chatCallStatus()
              : await MechAPI.adminCallStatus(targetUserId);
          const call = st.call;
          if (!call || call.callId !== activeCallId || call.status === "ended" || call.status === "declined") {
            const msg = call && call.status === "declined" ? peerLabel + " declined the call." : "Call ended.";
            cleanupCall();
            if (onToast) onToast(msg);
            return;
          }
          if (call.answerSdp && activePc.signalingState !== "stable") {
            await activePc.setRemoteDescription(new RTCSessionDescription(JSON.parse(call.answerSdp)));
            startConnectedTimer();
          }
          await applyCandidates(call.calleeCandidates);
        } catch (_) {}
      }, 1000);
    } catch (err) {
      cleanupCall();
      if (onToast) onToast(err.message || "Could not start voice call.", "error");
    }
  }

  async function acceptIncomingCall(role, incoming, peerLabel, onToast) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !global.RTCPeerConnection) {
      if (onToast) onToast("Voice calls require localhost or HTTPS in your browser.", "error");
      return;
    }

    try {
      activeCallId = incoming.callId;
      activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { remoteAudio } = ensureCallWidget();
      activePc = new RTCPeerConnection(RTC_CFG);
      activeStream.getTracks().forEach((t) => activePc.addTrack(t, activeStream));

      activePc.ontrack = (ev) => {
        if (ev.streams && ev.streams[0]) remoteAudio.srcObject = ev.streams[0];
      };

      const sendIce = (id, json) =>
        role === "admin" ? MechAPI.adminCallIce(id, json) : MechAPI.chatCallIce(id, json);

      activePc.onicecandidate = (ev) => {
        if (ev.candidate && activeCallId) {
          sendIce(activeCallId, JSON.stringify(ev.candidate)).catch(() => {});
        }
      };

      await activePc.setRemoteDescription(new RTCSessionDescription(JSON.parse(incoming.offerSdp)));
      const answer = await activePc.createAnswer();
      await activePc.setLocalDescription(answer);

      const ansRes =
        role === "admin"
          ? await MechAPI.adminCallAnswer(activeCallId, JSON.stringify(answer))
          : await MechAPI.chatCallAnswer(activeCallId, JSON.stringify(answer));

      if (ansRes.call) await applyCandidates(ansRes.call.callerCandidates);

      renderActiveCallBox(peerLabel, "Connected • 0:00", role, () => {
        if (onToast) onToast("Voice call ended.");
      });
      startConnectedTimer();

      callPollTimer = setInterval(async () => {
        try {
          const res =
            role === "admin" ? await MechAPI.adminHeartbeat() : await MechAPI.chatHeartbeat();
          const inc = res.incomingCall;
          if (!inc || inc.callId !== activeCallId || inc.status === "ended") {
            cleanupCall();
            if (onToast) onToast(peerLabel + " ended the call.");
            return;
          }
          await applyCandidates(inc.callerCandidates);
        } catch (_) {}
      }, 1000);
    } catch (err) {
      cleanupCall();
      if (onToast) onToast(err.message || "Could not answer voice call.", "error");
    }
  }

  // ==================== HEARTBEATS (ADMIN & STUDENT) ====================
  let adminBeatTimer = null;
  let adminLastRungId = null;
  let adminHasRinging = false;
  let userBeatTimer = null;
  let userLastRungId = null;
  let userHasRinging = false;

  function showIncomingCallPrompt(role, inc, callerName, subtitle, onToast) {
    const { widget } = ensureCallWidget();
    widget.hidden = false;
    widget.innerHTML = `
      <div style="margin-bottom:10px;">
        <span class="chip" style="background:#22c55e;color:#fff;margin-bottom:6px;">Incoming Voice Call</span>
        <div style="font-size:1rem;font-weight:800;">${escHtml(callerName)}</div>
        <div style="font-size:0.78rem;color:#cbd5e1;">${escHtml(subtitle)}</div>
      </div>
      <div style="display:flex;gap:8px;">
        <button type="button" id="btnAcceptCall" class="btn btn-electric btn-sm" style="flex:1;">Accept</button>
        <button type="button" id="btnDeclineCall" class="btn btn-danger btn-sm" style="flex:1;">Decline</button>
      </div>
    `;
    document.getElementById("btnAcceptCall").addEventListener("click", () => {
      adminHasRinging = false;
      userHasRinging = false;
      acceptIncomingCall(role, inc, callerName, onToast);
    });
    document.getElementById("btnDeclineCall").addEventListener("click", async () => {
      adminHasRinging = false;
      userHasRinging = false;
      widget.hidden = true;
      if (role === "admin") await MechAPI.adminCallEnd(inc.callId, "declined").catch(() => {});
      else await MechAPI.chatCallEnd(inc.callId, "declined").catch(() => {});
    });
  }

  function syncAdminHeartbeat(isAdmin, onToast) {
    if (!isAdmin) {
      adminHasRinging = false;
      if (adminBeatTimer) { clearInterval(adminBeatTimer); adminBeatTimer = null; }
      return;
    }
    if (adminBeatTimer) return;

    async function beat() {
      try {
        const res = await MechAPI.adminHeartbeat();
        const inc = res.incomingCall;
        if (inc && inc.status === "ringing" && !activeCallId) {
          adminHasRinging = true;
          if (adminLastRungId !== inc.callId) {
            adminLastRungId = inc.callId;
            playChime();
          }
          showIncomingCallPrompt("admin", inc, inc.userName || "Student", "Calling you for help on MechJourney...", onToast);
        } else {
          adminHasRinging = false;
          if (!activeCallId && !userHasRinging) {
            const w = document.getElementById("callWidget");
            if (w) w.hidden = true;
          }
        }
      } catch (_) {}
    }

    beat();
    adminBeatTimer = setInterval(beat, 3500);
  }

  function syncStudentHeartbeat(isUser, onToast) {
    if (!isUser) {
      userHasRinging = false;
      if (userBeatTimer) { clearInterval(userBeatTimer); userBeatTimer = null; }
      return;
    }
    if (userBeatTimer) return;

    async function beat() {
      try {
        const res = await MechAPI.chatHeartbeat();
        const inc = res.incomingCall;
        if (inc && inc.status === "ringing" && !activeCallId) {
          userHasRinging = true;
          if (userLastRungId !== inc.callId) {
            userLastRungId = inc.callId;
            playChime();
          }
          showIncomingCallPrompt("user", inc, (inc.adminName || "Subham Ghosh") + " (Admin)", "Calling you on MechJourney...", onToast);
        } else {
          userHasRinging = false;
          if (!activeCallId && !adminHasRinging) {
            const w = document.getElementById("callWidget");
            if (w) w.hidden = true;
          }
        }
      } catch (_) {}
    }

    beat();
    userBeatTimer = setInterval(beat, 3500);
  }

  global.MechVoice = {
    attachRecorder: attachRecorder,
    startStudentCall: (adminName, onToast) => startOutgoingCall("user", null, adminName || "Subham Ghosh", onToast),
    startAdminCall: (userId, userName, onToast) => startOutgoingCall("admin", userId, userName || "Student", onToast),
    syncAdminHeartbeat: syncAdminHeartbeat,
    syncStudentHeartbeat: syncStudentHeartbeat,
  };
})(window);
