// CommunityLink — user.js
// Connected to Flask backend. JWT stored in localStorage.
// JSearch jobs proxied through /api/jobs/search (API key stays server-side).
(function () {
  'use strict';

  // Keep Render free tier alive — ping every 10 min
  setInterval(() => fetch('/api/health').catch(() => {}), 10 * 60 * 1000);

  // ── API ──────────────────────────────────────────────────────────────────
  const API = (window.location.hostname === 'localhost' ||
               window.location.hostname === '127.0.0.1')
               ? 'http://127.0.0.1:5000' : '';

  async function api(path, opts = {}) {
    const tok = localStorage.getItem('cl_token') || '';
    const h   = { 'Content-Type': 'application/json' };
    if (tok) h['Authorization'] = `Bearer ${tok}`;
    try {
      const r    = await fetch(API + path, { ...opts, headers: h });
      const text = await r.text();
      let d; try { d = JSON.parse(text); } catch { d = {}; }
      if (r.status === 401 || r.status === 422) {
        clearSess();
        Object.assign(S, { role:'guest', me:null, bmarks:new Set() });
        render();
      }
      return { ok: r.ok, status: r.status, data: d };
    } catch {
      return { ok: false, status: 0, data: {} };
    }
  }

  // ── SESSION ───────────────────────────────────────────────────────────────
  function getSess() { try { return JSON.parse(localStorage.getItem('cl_sess') || 'null'); } catch { return null; } }
  function setSess(u) { localStorage.setItem('cl_sess', JSON.stringify(u)); }
  function clearSess() { localStorage.removeItem('cl_sess'); localStorage.removeItem('cl_token'); }

  // ── CONSTANTS ─────────────────────────────────────────────────────────────
  const TYPES = ['Scholarship','Internship','Fellowship','Training','Mentorship','NGO service','Entrepreneurship Support','Job','Event'];
  const TICON = { Scholarship:'cap', Training:'bulb', Fellowship:'sprout', 'Entrepreneurship Support':'rocket',
                  Internship:'medical', Mentorship:'handshake', 'NGO service':'bank', Job:'people', Event:'clock' };
  const IMG   = { choir:'assets/images/choir.jpeg', mentor:'assets/images/mentor.jpeg' };

  // ── LIVE JOBS ─────────────────────────────────────────────────────────────
  let jCache = null, jLoading = false, jError = null, lLoading = false;
  async function fetchJobs(q, page, force = false) {
    if (jLoading && !force) return;
    jLoading = true; jError = null; render();
    const { ok, data } = await api(`/api/jobs/search?q=${encodeURIComponent(q)}&page=${page}`);
    if (ok && Array.isArray(data)) {
      jCache = data;
    } else {
      // Keep whatever jobs we already had — a transient fetch failure shouldn't blank the list.
      jError = 'Could not load live jobs right now.';
      if (jCache === null) jCache = [];
    }
    jLoading = false; render();
  }

  // ── STATE ─────────────────────────────────────────────────────────────────
  const _s = getSess();
  let S = {
    role: _s ? _s.user_type : 'guest', me: _s || null,
    listings: [], lLoaded: false,
    q: '', cats: new Set(), loc: 'all', dl: 'all',
    detail: null, dRevs: [],
    bmarks: new Set(),
    authOpen: false, authMode: 'login', authType: 'community',
    authErr: [], authOk: '', flds: {},
    org: null, orgList: [], orgLoaded: false,
    orgStep: 'dash', orgErr: [], lstFlds: {}, orgFlds: {},
    aStats: {}, aPOrgs: [], aPList: [], aLList: [], aUsers: [], aReports: [], aLoaded: false,
    featPg: 0, jobQ: '', jobPg: 1,
    profileOpen: false, profileErr: [], profileOk: '', profileFlds: null,
    recommended: [], recLoaded: false,
    reportOpen: null, reportErr: [],
    editingId: null,
    // Notifications (FR-7.4)
    notifOpen: false, notifs: [], notifUnread: 0, notifLoaded: false,
    // Auth: forgot/reset password (FR-1.4)
    authForgotOk: '', authForgotErr: [], resetToken: '',
    // Profile modal tabs + account deletion (FR-1.6)
    profileTab: 'info', deleteOpen: false, deletePw: '', deleteErr: [],
    // Org dashboard tabs: Listings / Analytics (FR-4.4) / Staff (FR-4.5)
    orgTab: 'listings', orgAnalytics: null, orgStaff: [], staffErr: [], staffOk: '',
    // Admin dashboard tabs: Overview / Users (FR-6.3) / Broadcast (FR-6.5) / Audit log (NFR-18)
    adminTab: 'overview', auditLogs: [], auditLoaded: false,
    broadcastErr: [], broadcastOk: '',
    // Opportunity detail: discussion forum (FR-5.4), peer sharing (FR-5.5), review dwell-time (BR-3)
    forum: [], forumText: '', detailOpenedAt: null,
    shareOpen: false, shareEmail: '', shareErr: [], shareOk: '',
  };
  const ROOT = document.getElementById('cl-root');

  // ── UTILS ─────────────────────────────────────────────────────────────────
  function esc(s) { return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function dUntil(d) { if(!d) return 999; return Math.ceil((new Date(d)-new Date())/86400000); }
  function fmt(d) { if(!d) return '—'; return new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric'}); }
  function visible() {
    return [...S.listings,...(jCache||[])].filter(o => {
      const q = S.q.toLowerCase();
      if (q && !(o.title+o.org+o.type).toLowerCase().includes(q)) return false;
      if (S.cats.size && !S.cats.has(o.type)) return false;
      if (S.loc==='remote' && !(o.location||'').toLowerCase().includes('remote')) return false;
      if (S.loc==='juba'   && !(o.location||'').toLowerCase().includes('juba'))   return false;
      if (S.dl==='7'  && dUntil(o.deadline)>7)  return false;
      if (S.dl==='30' && dUntil(o.deadline)>30) return false;
      return true;
    });
  }

  // ── DATA LOADERS ──────────────────────────────────────────────────────────
  async function loadListings() {
    lLoading = true;
    const qs = S.q ? `?q=${encodeURIComponent(S.q)}` : '';
    const { ok, data } = await api(`/api/opportunities/${qs}`);
    if (ok && Array.isArray(data)) { S.listings = data; S.lLoaded = true; }
    lLoading = false; render();
  }
  async function loadBmarks() {
    if (!localStorage.getItem('cl_token')) return;
    const { ok, data } = await api('/api/community/bookmarks');
    if (ok && Array.isArray(data)) S.bmarks = new Set(data.map(o => o.id));
  }
  async function loadRecommended() {
    if (!localStorage.getItem('cl_token')) return;
    const { ok, data } = await api('/api/opportunities/recommended');
    if (ok && Array.isArray(data)) S.recommended = data;
    S.recLoaded = true; render();
  }
  async function loadOrg() {
    const [oR, lR] = await Promise.all([api('/api/organizations/mine'), api('/api/organizations/my-listings')]);
    S.org     = (oR.ok && oR.data && typeof oR.data === 'object' && oR.data.id) ? oR.data : null;
    S.orgList = (lR.ok && Array.isArray(lR.data)) ? lR.data : [];
    S.orgLoaded = true; render();
  }
  async function loadAdmin() {
    const [sR, poR, plR, olR, uR, repR] = await Promise.all([
      api('/api/admin/stats'), api('/api/admin/orgs/pending'),
      api('/api/admin/listings/pending'), api('/api/opportunities/'), api('/api/admin/users'),
      api('/api/admin/reports')
    ]);
    S.aStats   = sR.ok  ? sR.data  : {};
    S.aPOrgs   = poR.ok ? poR.data : [];
    S.aPList   = plR.ok ? plR.data : [];
    S.aLList   = (olR.ok && Array.isArray(olR.data)) ? olR.data.filter(l=>l.status==='approved') : [];
    S.aUsers   = uR.ok  ? uR.data  : [];
    S.aReports = repR.ok ? repR.data : [];
    S.aLoaded  = true; render();
  }
  async function loadNotifs() {
    if (!localStorage.getItem('cl_token')) return;
    const [nR, cR] = await Promise.all([api('/api/notifications/'), api('/api/notifications/unread-count')]);
    if (nR.ok && Array.isArray(nR.data)) S.notifs = nR.data;
    if (cR.ok) S.notifUnread = cR.data.unread || 0;
    S.notifLoaded = true; render();
  }
  async function loadOrgAnalytics() {
    const { ok, data } = await api('/api/organizations/analytics');
    if (ok) S.orgAnalytics = data;
    render();
  }
  async function loadOrgStaff() {
    const { ok, data } = await api('/api/organizations/staff');
    if (ok && Array.isArray(data)) S.orgStaff = data;
    render();
  }
  async function loadAuditLogs() {
    const { ok, data } = await api('/api/admin/audit-logs');
    if (ok && Array.isArray(data)) S.auditLogs = data;
    S.auditLoaded = true; render();
  }
  async function loadForum(oppId) {
    const { ok, data } = await api(`/api/opportunities/${oppId}/forum`);
    if (ok && Array.isArray(data)) S.forum = data;
    render();
  }

  // ── AUTH ACTIONS ──────────────────────────────────────────────────────────
  async function doLogin(email, pw) {
    const { ok, data } = await api('/api/auth/login', { method:'POST', body:JSON.stringify({email,password:pw}) });
    if (!ok) return { ok:false, errors: data.errors||['Login failed.'] };
    localStorage.setItem('cl_token', data.token);
    setSess(data.user); return { ok:true, user:data.user };
  }
  async function doRegister(name, email, pw, country, user_type, dob) {
    const { ok, data } = await api('/api/auth/register', {
      method:'POST', body:JSON.stringify({name,email,password:pw,country,user_type,dob})
    });
    if (!ok) return { ok:false, errors: data.errors || (data.error ? [data.error] : ['Registration failed.']) };
    localStorage.setItem('cl_token', data.token);
    setSess(data.user);
    return { ok:true, user:data.user };
  }
  function doLogout() {
    clearSess();
    Object.assign(S, { role:'guest', me:null, bmarks:new Set(), listings:[], lLoaded:false,
      org:null, orgList:[], orgLoaded:false, aLoaded:false, recommended:[], recLoaded:false,
      notifs:[], notifUnread:0, notifLoaded:false, notifOpen:false });
    jCache = null; render(); loadListings(); fetchJobs('', 1);
  }

  // ── FR-1.4 Password recovery ──────────────────────────────────────────────
  async function doForgotPassword(email) {
    const { ok, data } = await api('/api/auth/forgot-password', { method:'POST', body:JSON.stringify({email}) });
    if (data && data.dev_reset_link) console.info('[DEV] Password reset link:', data.dev_reset_link);
    return { ok, message: data.message };
  }
  async function doResetPassword(token, password) {
    const { ok, data } = await api('/api/auth/reset-password', { method:'POST', body:JSON.stringify({token, password}) });
    if (!ok) return { ok:false, errors: data.errors || ['Could not reset password.'] };
    return { ok:true, message: data.message };
  }

  // ── FR-1.6 Account deletion ───────────────────────────────────────────────
  async function doDeleteAccount(password) {
    const { ok, data } = await api('/api/auth/account', { method:'DELETE', body:JSON.stringify({password}) });
    if (!ok) return { ok:false, errors: data.errors || ['Could not delete account.'] };
    doLogout();
    return { ok:true };
  }

  // ── FR-7.4 Notifications ──────────────────────────────────────────────────
  async function doMarkNotifRead(id) {
    await api(`/api/notifications/${id}/read`, { method:'POST' });
    await loadNotifs();
  }
  async function doMarkAllRead() {
    await api('/api/notifications/read-all', { method:'POST' });
    await loadNotifs();
  }

  // ── FR-4.5 Staff accounts ─────────────────────────────────────────────────
  async function doInviteStaff(email, name) {
    const { ok, data } = await api('/api/organizations/staff/invite', {
      method:'POST', body:JSON.stringify({email, name})
    });
    if (!ok) return { ok:false, errors: data.errors || (data.error?[data.error]:['Could not invite staff.']) };
    return { ok:true };
  }
  async function doRemoveStaff(id) { await api(`/api/organizations/staff/${id}`, {method:'DELETE'}); loadOrgStaff(); }

  // ── FR-6.3 Admin user management ──────────────────────────────────────────
  async function doSuspendUser(id)   { await api(`/api/admin/users/${id}/suspend`,   {method:'POST'});   loadAdmin(); }
  async function doUnsuspendUser(id) { await api(`/api/admin/users/${id}/unsuspend`, {method:'POST'}); loadAdmin(); }
  async function doDeleteUser(id) {
    if (!confirm('Permanently delete this user and all their data? This cannot be undone.')) return;
    await api(`/api/admin/users/${id}`, {method:'DELETE'}); loadAdmin();
  }

  // ── FR-6.5 Broadcast notifications ────────────────────────────────────────
  async function doBroadcast(message, segment, value) {
    const { ok, data } = await api('/api/admin/broadcast', {
      method:'POST', body:JSON.stringify({message, segment, value})
    });
    if (!ok) return { ok:false, errors: data.errors || ['Could not send broadcast.'] };
    return { ok:true, message: data.message };
  }

  // ── FR-5.4 Discussion forum ───────────────────────────────────────────────
  async function doForumPost(oppId, text) {
    const { ok } = await api(`/api/opportunities/${oppId}/forum`, {
      method:'POST', body:JSON.stringify({text})
    });
    if (ok) await loadForum(oppId);
    return { ok };
  }

  // ── FR-5.5 Peer sharing ───────────────────────────────────────────────────
  async function doShare(oppId, toEmail) {
    const { ok, data } = await api(`/api/opportunities/${oppId}/share`, {
      method:'POST', body:JSON.stringify({to_email: toEmail})
    });
    if (!ok) return { ok:false, errors: data.errors || (data.error?[data.error]:['Could not share.']) };
    return { ok:true, message: data.message };
  }

  // ── ORG ACTIONS ───────────────────────────────────────────────────────────
  async function doRegOrg(f) {
    const { ok, data } = await api('/api/organizations/register', {
      method:'POST', body:JSON.stringify({name:f.name,org_type:f.type,country:f.country,
        contact_email:f.contactEmail||'',website:f.website||'',description:f.description||''})
    });
    if (!ok) return { ok:false, errors: data.errors || (data.error ? [data.error] : ['Failed.']) };
    const mR = await api('/api/auth/me');
    if (mR.ok) { setSess(mR.data); S.me = mR.data; S.role = mR.data.user_type; }
    return { ok:true };
  }
  async function doSubmitListing(f, posterFile) {
    const fd = new FormData();
    fd.append('title', f.title); fd.append('type', f.type);
    fd.append('location', f.location); fd.append('deadline', f.deadline);
    fd.append('elig', f.elig); fd.append('url', f.url || '#');
    fd.append('desc', f.desc);
    if (f.eventDate) fd.append('event_date', f.eventDate);
    if (posterFile)  fd.append('poster_image', posterFile);
    const tok = localStorage.getItem('cl_token') || '';
    try {
      const r    = await fetch(API + '/api/opportunities/', { method: 'POST', headers: tok ? { Authorization: `Bearer ${tok}` } : {}, body: fd });
      const text = await r.text();
      let d; try { d = JSON.parse(text); } catch { d = {}; }
      if (!r.ok) return { ok: false, errors: d.errors || (d.error ? [d.error] : ['Failed.']) };
      return { ok: true };
    } catch { return { ok: false, errors: ['Network error.'] }; }
  }
  async function doBookmark(id) {
    await api(`/api/opportunities/${id}/bookmark`, {method:'POST'});
    await loadBmarks(); render();
  }
  async function doReview(oppId, text, rating, viewedSeconds) {
    const { ok, data } = await api(`/api/opportunities/${oppId}/reviews`, {
      method:'POST', body:JSON.stringify({text, rating:parseInt(rating)||5, viewed_seconds: viewedSeconds})
    });
    if (ok) {
      const { ok:ok2, data:d2 } = await api(`/api/opportunities/${oppId}`);
      if (ok2) { S.detail = d2; S.dRevs = d2.review_list||[]; }
      render();
    }
    return { ok, errors: data && data.errors };
  }

  // ── ADMIN ACTIONS ─────────────────────────────────────────────────────────
  async function doAOrgApprove(id)  { await api(`/api/admin/orgs/${id}/approve`,     {method:'POST'}); loadAdmin(); }
  async function doAOrgReject(id)   { await api(`/api/admin/orgs/${id}/reject`,      {method:'POST'}); loadAdmin(); }
  async function doAListApprove(id) { await api(`/api/admin/listings/${id}/approve`, {method:'POST'}); loadAdmin(); loadListings(); }
  async function doAListReject(id)  { await api(`/api/admin/listings/${id}/reject`,  {method:'POST'}); loadAdmin(); }
  async function doAReportResolve(id) { await api(`/api/admin/reports/${id}/resolve`, {method:'POST'}); loadAdmin(); }
  async function doAReportDismiss(id) { await api(`/api/admin/reports/${id}/dismiss`, {method:'POST'}); loadAdmin(); }

  // ── PROFILE ───────────────────────────────────────────────────────────────
  async function doUpdateProfile(f) {
    const { ok, data } = await api('/api/auth/profile', { method:'PUT', body:JSON.stringify(f) });
    if (!ok) return { ok:false, errors: data.errors || ['Could not update profile.'] };
    setSess(data); S.me = data; return { ok:true };
  }

  // ── LISTING EDIT / DEACTIVATE ────────────────────────────────────────────
  async function doEditListing(id, f) {
    const { ok, data } = await api(`/api/opportunities/${id}`, { method:'PUT', body:JSON.stringify(f) });
    if (!ok) return { ok:false, errors: data.errors || (data.error?[data.error]:['Could not update listing.']) };
    return { ok:true };
  }
  async function doDeactivateListing(id) { await api(`/api/opportunities/${id}/deactivate`, {method:'POST'}); loadOrg(); }
  async function doReactivateListing(id) { await api(`/api/opportunities/${id}/reactivate`, {method:'POST'}); loadOrg(); }

  // ── REPORT LISTING ────────────────────────────────────────────────────────
  async function doReport(id, reason) {
    const { ok, data } = await api(`/api/opportunities/${id}/report`, { method:'POST', body:JSON.stringify({reason}) });
    if (!ok) return { ok:false, errors: data.errors || ['Could not submit report.'] };
    return { ok:true };
  }

  // ── ICONS ─────────────────────────────────────────────────────────────────
  function ic(n) {
    const M = {
      leaf:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 21c8-1 13-6 14-14-8 1-13 6-14 14Z"/><path d="M5 21c1-5 4-9 9-12"/></svg>',
      bOut:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 4h12v17l-6-4-6 4V4Z"/></svg>',
      bFill:   '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h12v17l-6-4-6 4V4Z"/></svg>',
      arrow:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
      cap:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 9 12 4l10 5-10 5L2 9Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M21 9v6"/></svg>',
      bulb:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.45.9 1 .9 1.6v.5h5.2v-.5c0-.6.3-1.15.9-1.6A6 6 0 0 0 12 3Z"/></svg>',
      sprout:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21V10"/><path d="M12 10C12 6 9 4 5 4c0 4 3 6.5 7 6Z"/><path d="M12 13c0-3.5 2.5-5.5 6-5.5 0 3.5-2.5 5.5-6 5.5Z"/></svg>',
      rocket:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 2c2.5 2 4 5.5 4 9.5 0 2-1 3.8-1 3.8h-6s-1-1.8-1-3.8C8 7.5 9.5 4 12 2Z"/><circle cx="12" cy="10" r="1.4"/><path d="M9 15.5 6.5 18M15 15.5 17.5 18M10 19.5h4"/></svg>',
      medical: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M12 10v6M9 13h6M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6"/></svg>',
      hands:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 11l4-3 4 2.5 3-2 4 3 3-2 2 2-4 4-3-2-3.5 2.5L4 12Z"/><path d="M9 10.5l3 2.5-2 2"/></svg>',
      bank:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 10 12 4l9 6"/><path d="M5 10v9M9.5 10v9M14.5 10v9M19 10v9"/><path d="M3 19h18"/></svg>',
      search:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.5-4.5"/></svg>',
      target:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none"/></svg>',
      shield:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z"/><path d="M9 12l2 2 4-4"/></svg>',
      clock:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
      people:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="8" r="3"/><path d="M2.5 19c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 13.6c2.6.4 4.5 2.2 4.5 4.9"/></svg>',
      mail:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/></svg>',
      li:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7.5 10v6.5M7.5 7.2v.1M12 16.5V13c0-1.4.9-2.3 2.2-2.3 1.2 0 2 .8 2 2.3v3.5"/></svg>',
      user:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
      lock:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
      eye:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
      eyeOff:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20C5 20 1 12 1 12a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/></svg>',
      check:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 6 9 17l-5-5"/></svg>',
      bldg:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5"/><path d="M9 11h.01M15 11h.01M9 15h.01M15 15h.01"/></svg>',
      plus:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
      bell:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
      share:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.7 15.7 6.3M8.3 13.3l7.4 4.4"/></svg>',
    };
    // Map icon() call names to M keys
    const alias = { bookmarkOutline:'bOut',bookmarkFilled:'bFill',handshake:'hands',building:'bldg',
                    linkedin:'li',sprout:'sprout',rocket:'rocket',medical:'medical' };
    return M[alias[n]||n] || '';
  }

  // ── RENDER ────────────────────────────────────────────────────────────────
  function render() {
    ROOT.innerHTML =
      renderNav() +
      ((S.role==='guest'||S.role==='community') ? renderPublic() : '') +
      (S.role==='org'   ? renderOrgDash()    : '') +
      (S.role==='admin' ? renderAdminDash()  : '') +
      renderFooter() +
      (S.detail     ? renderDetail()      : '') +
      (S.authOpen   ? renderAuthModal()   : '') +
      (S.profileOpen? renderProfileModal(): '');
    attachEvents();
    ROOT.querySelectorAll('.cl-reveal,.cl-reveal-stagger').forEach(el => {
      new IntersectionObserver((es,o)=>{ es.forEach(e=>{ if(e.isIntersecting){e.target.classList.add('visible');o.unobserve(e.target);} }); },{threshold:0.1}).observe(el);
    });
  }

  // ── NOTIFICATION BELL (FR-7.4) ───────────────────────────────────────────
  function renderBell() {
    const items = S.notifs.slice(0, 20);
    return `<div style="position:relative">
      <button class="cl-btn cl-btn-ghost-light cl-btn-sm" data-action="toggle-notif" style="position:relative;padding:8px 10px" aria-label="Notifications">
        ${ic('bell')}
        ${S.notifUnread>0?`<span style="position:absolute;top:-4px;right:-4px;background:var(--peach-dark);color:#fff;font-size:10px;font-weight:700;min-width:16px;height:16px;border-radius:999px;display:grid;place-items:center;padding:0 3px">${S.notifUnread>9?'9+':S.notifUnread}</span>`:''}
      </button>
      ${S.notifOpen ? `<div style="position:absolute;right:0;top:calc(100% + 10px);width:340px;max-height:420px;overflow-y:auto;background:#fff;border-radius:14px;box-shadow:0 18px 44px rgba(0,0,0,.18);border:1px solid var(--line);z-index:60" data-stop>
        <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line)">
          <strong style="font-size:13px;color:var(--forest)">Notifications</strong>
          ${S.notifUnread>0?`<button data-action="mark-all-read" style="border:none;background:none;color:var(--peach-dark);font-size:12px;cursor:pointer">Mark all read</button>`:''}
        </div>
        ${items.length ? items.map(n=>`
          <div data-action="read-notif" data-id="${n.id}" style="padding:12px 16px;border-bottom:1px solid var(--line);cursor:pointer;background:${n.is_read?'#fff':'var(--cream-dark)'}">
            <div style="font-size:13px;color:var(--ink-mid);line-height:1.5">${esc(n.message)}</div>
            <div style="font-size:11px;color:var(--ink-lite);margin-top:4px">${new Date(n.created_at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</div>
          </div>`).join('')
          : `<div style="padding:28px 16px;text-align:center;color:var(--ink-lite);font-size:13px">No notifications yet.</div>`}
      </div>` : ''}
    </div>`;
  }

  // ── NAV ───────────────────────────────────────────────────────────────────
  function renderNav() {
    const u = S.me;
    const ini = u ? u.name.split(' ').map(c=>c[0]).join('').toUpperCase().slice(0,2) : '';
    return `
    <nav class="cl-nav">
      <div class="cl-logo">CommunityLink</div>
      <div class="cl-nav-links">
        <span data-scroll="featured">Opportunities</span>
        <span data-scroll="catalogue">Full Catalogue</span>
        <span data-scroll="mission">Our Mission</span>
        <span data-scroll="orgs-info">For Organisations</span>
      </div>
      <div class="cl-nav-right">
        ${S.role==='guest'
          ? `<button class="cl-btn cl-btn-ghost-light cl-btn-sm" data-auth="login">Sign in</button>
             <button class="cl-btn cl-btn-primary cl-btn-sm" data-auth="register">Get Started</button>`
          : `${renderBell()}
             <span style="color:rgba(255,255,255,.8);font-size:13px;display:flex;align-items:center;gap:8px;cursor:pointer" data-action="open-profile" role="button" tabindex="0">
               <span style="width:30px;height:30px;border-radius:50%;background:var(--peach);display:grid;place-items:center;font-weight:700;font-size:12px;color:#fff">${esc(ini)}</span>
               ${esc(u.name.split(' ')[0])}
             </span>
             <button class="cl-btn cl-btn-ghost-light cl-btn-sm" data-action="logout">Log out</button>`}
      </div>
      <button class="cl-hamburger" id="cl-hbg" aria-label="Open menu"><span></span><span></span><span></span></button>
    </nav>
    <div class="cl-mobile-menu" id="cl-mmn">
      <span data-scroll="featured" data-cm>Opportunities</span>
      <span data-scroll="catalogue" data-cm>Full Catalogue</span>
      <span data-scroll="mission"   data-cm>Our Mission</span>
      ${S.role==='guest'
        ? `<button class="cl-btn cl-btn-ghost-light" data-auth="login" data-cm>Sign in</button>`
        : `<button class="cl-btn cl-btn-ghost-light" data-action="logout" data-cm>Log out</button>`}
    </div>`;
  }

  // ── AUTH MODAL ────────────────────────────────────────────────────────────
  function renderAuthModal() {
    const err = S.authErr.length
      ? `<div class="cl-auth-errors">${S.authErr.map(e=>`<div class="cl-auth-error-item">${ic('lock')} ${esc(e)}</div>`).join('')}</div>` : '';
    const ok  = S.authOk ? `<div class="cl-auth-success">${ic('check')} ${esc(S.authOk)}</div>` : '';
    const f   = S.flds;

    if (S.authMode === 'admin') return `
    <div class="cl-overlay" data-co="auth">
      <div class="cl-modal cl-modal-auth" data-stop>
        <button class="cl-modal-close" data-close="auth">✕</button>
        <div style="text-align:center;margin-bottom:22px">
          <div style="width:52px;height:52px;border-radius:50%;background:var(--forest);display:grid;place-items:center;margin:0 auto 12px;color:var(--peach)">${ic('shield')}</div>
          <h2 style="font-size:20px;color:var(--forest)">Admin Sign In</h2>
          <p style="font-size:12px;color:var(--ink-lite)">Platform administrators only</p>
        </div>${err}${ok}
        <form id="f-admin">
          <label class="cl-label">Email</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('mail')}</span>
            <input class="cl-input cl-input-icon-pad" id="adm-e" type="email" placeholder="thoncisse@gmail.com" value="${esc(f.ae||'')}" /></div>
          <label class="cl-label">Password</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('lock')}</span>
            <input class="cl-input cl-input-icon-pad" id="adm-p" type="password" placeholder="••••••••" />
            <button type="button" class="cl-pw-toggle" data-tp="adm-p">${ic('eye')}</button></div>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Sign in as Admin</button>
        </form>
        <div style="text-align:center;margin-top:14px;font-size:12px">
          <a href="#" data-auth="login" style="color:var(--peach)">← Community login</a>
        </div>
      </div></div>`;

    if (S.authMode === 'login') return `
    <div class="cl-overlay" data-co="auth">
      <div class="cl-modal cl-modal-auth" data-stop>
        <button class="cl-modal-close" data-close="auth">✕</button>
        <h2 style="font-size:20px;color:var(--forest);margin-bottom:6px">Welcome back</h2>
        <p style="font-size:13px;color:var(--ink-lite);margin-bottom:18px">Sign in to your account.</p>
        <div class="cl-toggle-row" style="margin-bottom:20px">
          <button data-am="login" class="active">Sign in</button>
          <button data-am="register">Create account</button>
        </div>${err}${ok}
        <form id="f-login">
          <label class="cl-label">Email</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('mail')}</span>
            <input class="cl-input cl-input-icon-pad" id="log-e" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(f.le||'')}" /></div>
          <label class="cl-label">Password</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('lock')}</span>
            <input class="cl-input cl-input-icon-pad" id="log-p" type="password" autocomplete="current-password" placeholder="••••••••" />
            <button type="button" class="cl-pw-toggle" data-tp="log-p">${ic('eye')}</button></div>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Sign in</button>
        </form>
        <div style="text-align:center;margin-top:14px;font-size:12px">
          <a href="#" data-am="forgot" style="color:var(--peach-dark)">Forgot your password?</a>
        </div>
      </div></div>`;

    // FR-1.4 — request a password-reset link
    if (S.authMode === 'forgot') return `
    <div class="cl-overlay" data-co="auth">
      <div class="cl-modal cl-modal-auth" data-stop>
        <button class="cl-modal-close" data-close="auth">✕</button>
        <h2 style="font-size:20px;color:var(--forest);margin-bottom:6px">Reset your password</h2>
        <p style="font-size:13px;color:var(--ink-lite);margin-bottom:18px">Enter your email and we'll send you a reset link.</p>
        ${S.authForgotErr.length?`<div class="cl-auth-errors">${S.authForgotErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
        ${S.authForgotOk?`<div class="cl-auth-success">${ic('check')} ${esc(S.authForgotOk)}</div>`:''}
        <form id="f-forgot">
          <label class="cl-label">Email</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('mail')}</span>
            <input class="cl-input cl-input-icon-pad" id="forgot-e" type="email" placeholder="you@example.com" /></div>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Send reset link</button>
        </form>
        <div style="text-align:center;margin-top:14px;font-size:12px">
          <a href="#" data-am="login" style="color:var(--peach-dark)">← Back to sign in</a>
        </div>
      </div></div>`;

    // FR-1.4 — set a new password (arrived via emailed / dev-logged link)
    if (S.authMode === 'reset') return `
    <div class="cl-overlay" data-co="auth">
      <div class="cl-modal cl-modal-auth" data-stop>
        <button class="cl-modal-close" data-close="auth">✕</button>
        <h2 style="font-size:20px;color:var(--forest);margin-bottom:6px">Choose a new password</h2>
        <p style="font-size:13px;color:var(--ink-lite);margin-bottom:18px">This link is valid for 1 hour.</p>
        ${err}${ok}
        <form id="f-reset">
          <label class="cl-label">New password <span style="color:var(--ink-lite);font-weight:400">(8+ chars, uppercase + number)</span></label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('lock')}</span>
            <input class="cl-input cl-input-icon-pad" id="reset-p" type="password" autocomplete="new-password" placeholder="••••••••" />
            <button type="button" class="cl-pw-toggle" data-tp="reset-p">${ic('eye')}</button></div>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Set new password</button>
        </form>
      </div></div>`;

    // Register
    return `
    <div class="cl-overlay" data-co="auth">
      <div class="cl-modal cl-modal-auth" data-stop style="max-width:480px">
        <button class="cl-modal-close" data-close="auth">✕</button>
        <h2 style="font-size:20px;color:var(--forest);margin-bottom:6px">Create your account</h2>
        <p style="font-size:13px;color:var(--ink-lite);margin-bottom:14px">Join CommunityLink to discover and share opportunities.</p>
        <div class="cl-toggle-row" style="margin-bottom:14px">
          <button data-am="login">Sign in</button>
          <button data-am="register" class="active">Create account</button>
        </div>
        <label class="cl-label">I am a</label>
        <div class="cl-toggle-row" style="margin-bottom:14px">
          <button data-ut="community" class="${S.authType==='community'?'active':''}">Community Member</button>
          <button data-ut="org"       class="${S.authType==='org'      ?'active':''}">Organisation</button>
        </div>${err}${ok}
        <form id="f-reg">
          <label class="cl-label">Full name</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('user')}</span>
            <input class="cl-input cl-input-icon-pad" id="reg-n" type="text" autocomplete="name" placeholder="e.g. Achol Deng" value="${esc(f.rn||'')}" /></div>
          <label class="cl-label">Email</label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('mail')}</span>
            <input class="cl-input cl-input-icon-pad" id="reg-e" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(f.re||'')}" /></div>
          ${S.authType==='org'
            ? `<label class="cl-label">Date of establishment</label>
               <input class="cl-input" id="reg-d" type="date" value="${esc(f.rd||'')}" />`
            : `<label class="cl-label">Date of birth <span style="color:var(--ink-lite);font-weight:400">(must be 15+)</span></label>
               <input class="cl-input" id="reg-d" type="date" value="${esc(f.rd||'')}" />`}
          <label class="cl-label">Country</label>
          <input class="cl-input" id="reg-c" type="text" autocomplete="country-name" placeholder="South Sudan" value="${esc(f.rc||'')}" />
          <label class="cl-label">Password <span style="color:var(--ink-lite);font-weight:400">(8+ chars, uppercase + number)</span></label>
          <div class="cl-input-wrap"><span class="cl-input-icon">${ic('lock')}</span>
            <input class="cl-input cl-input-icon-pad" id="reg-p" type="password" autocomplete="new-password" placeholder="••••••••" />
            <button type="button" class="cl-pw-toggle" data-tp="reg-p">${ic('eye')}</button></div>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Create account</button>
        </form>
        <p style="font-size:11px;color:var(--ink-lite);margin-top:12px;text-align:center">By registering you agree to our Terms of Service.</p>
      </div></div>`;
  }

  // ── PROFILE MODAL (FR-1.5 / FR-1.6 / FR-7.3) ───────────────────
  function renderProfileModal() {
    const u   = S.profileFlds || S.me || {};
    const err = S.profileErr.length
      ? `<div class="cl-auth-errors">${S.profileErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>` : '';
    const ok  = S.profileOk ? `<div class="cl-auth-success">${ic('check')} ${esc(S.profileOk)}</div>` : '';

    const infoTab = `
        ${err}${ok}
        <form id="f-profile">
          <label class="cl-label">Full name</label>
          <input class="cl-input" id="pf-name" type="text" value="${esc(u.name||'')}" />
          <label class="cl-label">Location</label>
          <input class="cl-input" id="pf-loc" type="text" placeholder="e.g. Juba, South Sudan" value="${esc(u.location||'')}" />
          <label class="cl-label">Interests <span style="color:var(--ink-lite);font-weight:400">(comma-separated, e.g. technology, agriculture)</span></label>
          <input class="cl-input" id="pf-int" type="text" value="${esc(u.interests||'')}" />
          <label class="cl-label">Goals <span style="color:var(--ink-lite);font-weight:400">(comma-separated, e.g. scholarship, internship)</span></label>
          <input class="cl-input" id="pf-goals" type="text" value="${esc(u.goals||'')}" />
          <label class="cl-label">Bio</label>
          <textarea class="cl-input" id="pf-bio" rows="3" style="resize:vertical">${esc(u.bio||'')}</textarea>
          <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Save profile</button>
        </form>`;

    const accountTab = `
        ${err}${ok}
        <label class="cl-label" style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" id="pf-notify" ${(S.me&&S.me.notify_email!==false)?'checked':''} style="width:16px;height:16px" />
          Email me about new matches, deadlines and updates
        </label>
        <button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="save-notify-pref" style="margin-bottom:20px">Save preference</button>

        <div style="border-top:1px solid var(--line);padding-top:16px;margin-top:6px">
          <h4 style="font-size:13px;color:var(--peach-dark);margin-bottom:6px">Danger zone</h4>
          <p style="font-size:12px;color:var(--ink-lite);margin-bottom:10px">Permanently delete your account and all personal data (GDPR right to erasure).</p>
          ${!S.deleteOpen
            ? `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="open-delete" style="color:var(--peach-dark);border-color:var(--peach-dark)">Delete my account</button>`
            : `${S.deleteErr.length?`<div class="cl-auth-errors">${S.deleteErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
               <label class="cl-label">Confirm your password</label>
               <input class="cl-input" id="del-pw" type="password" placeholder="••••••••" />
               <div style="display:flex;gap:8px;margin-top:8px">
                 <button class="cl-btn cl-btn-primary cl-btn-sm" style="background:var(--peach-dark)" data-action="confirm-delete">Permanently delete</button>
                 <button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="cancel-delete">Cancel</button>
               </div>`}
        </div>`;

    return `<div class="cl-overlay" data-co="profile">
      <div class="cl-modal" data-stop style="max-width:480px">
        <button class="cl-modal-close" data-close="profile">✕</button>
        <h2 style="font-size:20px;color:var(--forest);margin-bottom:6px">Your profile</h2>
        <p style="font-size:13px;color:var(--ink-lite);margin-bottom:14px">Interests and goals power your personalised recommendations.</p>
        <div class="cl-toggle-row" style="margin-bottom:16px">
          <button data-ptab="info"    class="${S.profileTab==='info'?'active':''}">Profile info</button>
          <button data-ptab="account" class="${S.profileTab==='account'?'active':''}">Account</button>
        </div>
        ${S.profileTab==='account' ? accountTab : infoTab}
      </div></div>`;
  }

  // ── PUBLIC PAGE ───────────────────────────────────────────────────────────
  function renderPublic() {
    const allL   = [...S.listings, ...(jCache||[])];
    const feat   = S.listings.slice(S.featPg*3, S.featPg*3+3);
    const totPg  = Math.max(1, Math.ceil(S.listings.length/3));
    const vis    = visible();
    const total  = allL.length;

    // Jobs status
    let jBar = '';
    if (jLoading) jBar = `<div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink-lite);padding:8px 0"><div class="cl-spinner" style="width:16px;height:16px;border-width:2px"></div>Loading live jobs…</div>`;
    else if (jError) jBar = `<div style="display:flex;align-items:center;gap:10px;font-size:13px;color:var(--peach-dark);padding:8px 0">${esc(jError)}<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="retry-jobs">Retry</button></div>`;

    return `
    <div class="cl-hero-wrap">
      <div class="cl-hero2-text">
        <span class="cl-hero2-eyebrow">Community Opportunity Navigator</span>
        <h1>Find Your Next Opportunity</h1>
        <p class="sub">Jobs, scholarships, training and NGO support — from verified organisations and live job boards.</p>
        <div class="cl-hero2-cta">
          <button class="cl-btn cl-btn-primary cl-btn-lg" data-scroll="catalogue">Browse Now</button>
          <span class="cl-link-cta" data-scroll="mission">${ic('arrow')} How it works</span>
        </div>
      </div>
    </div>
    <div class="cl-float-wrap">
      <div class="cl-float-panel">
        <div class="cl-float-field"><label>Keyword</label>
          <input id="cl-search" placeholder="Search opportunities…" value="${esc(S.q)}" /></div>
        <div class="cl-float-divider"></div>
        <div class="cl-float-field"><label>Category</label>
          <select id="cl-cat"><option value="">All categories</option>
            ${TYPES.map(t=>`<option value="${t}" ${S.cats.has(t)?'selected':''}>${t}</option>`).join('')}
          </select></div>
        <div class="cl-float-divider"></div>
        <div class="cl-float-field"><label>Location</label>
          <select id="cl-loc">
            <option value="all"    ${S.loc==='all'?   'selected':''}>All locations</option>
            <option value="juba"   ${S.loc==='juba'?  'selected':''}>Juba</option>
            <option value="remote" ${S.loc==='remote'?'selected':''}>Remote</option>
          </select></div>
        <div class="cl-float-stat"><div class="n">${total}</div><div class="l">Listings</div></div>
        <button class="cl-btn cl-btn-primary" data-scroll="catalogue">Search</button>
      </div>
    </div>

    ${S.role==='community' ? `
    <div class="cl-section" id="recommended-section">
      <div class="cl-section-head"><div><span class="cl-eyebrow">Matched to your profile</span><h2>Recommended For You</h2></div></div>
      ${!S.recLoaded ? `<div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink-lite);padding:8px 0"><div class="cl-spinner" style="width:16px;height:16px;border-width:2px"></div>Finding matches…</div>`
        : S.recommended.length ? `
      <div class="cl-feat-row cl-reveal-stagger">
        ${S.recommended.slice(0,3).map(o => { const urg=dUntil(o.deadline)<=7; return `
        <div class="cl-feat-card" data-open="${o.id}" role="button" tabindex="0">
          <div class="cl-feat-img">${ic(TICON[o.type]||'sprout')}</div>
          <div class="cl-feat-body">
            <span class="cl-tag">${esc(o.type)}</span>
            <h3>${esc(o.title)}</h3>
            <div class="org">${esc(o.org)} · ${esc(o.location)}</div>
            <div class="cl-feat-foot">
              <span class="${urg?'cl-deadline urgent':''}">Closes ${fmt(o.deadline)}</span>
              <span class="cl-stars">${o.rating?'★ '+o.rating:'New'}</span>
            </div>
          </div>
        </div>`; }).join('')}
      </div>` : `
      <div class="cl-empty" style="text-align:center;padding:32px 0">
        <p style="font-weight:700;color:var(--forest)">No matches yet</p>
        <p style="color:var(--ink-lite);font-size:13px;margin-top:6px">Add your interests and goals to your <span style="color:var(--peach);cursor:pointer" data-action="open-profile">profile</span> to get personalised matches.</p>
       </div>`}
    </div>` : ''}

    <div class="cl-section" id="featured-section">
      <div class="cl-section-head"><div><span class="cl-eyebrow">Curated for you</span><h2>Featured Opportunities</h2></div></div>
      ${feat.length ? `
      <div class="cl-feat-row cl-reveal-stagger">
        ${feat.map(o => { const urg=dUntil(o.deadline)<=7; return `
        <div class="cl-feat-card" data-open="${o.id}" role="button" tabindex="0">
          <div class="cl-feat-img">${ic(TICON[o.type]||'sprout')}</div>
          <div class="cl-feat-body">
            <span class="cl-tag">${esc(o.type)}</span>
            <h3>${esc(o.title)}</h3>
            <div class="org">${esc(o.org)} · ${esc(o.location)}</div>
            <div class="cl-feat-foot">
              <span class="${urg?'cl-deadline urgent':''}">Closes ${fmt(o.deadline)}</span>
              <span class="cl-stars">${o.rating?'★ '+o.rating:'New'}</span>
            </div>
          </div>
        </div>`; }).join('')}
      </div>
      ${totPg>1?`<div class="cl-dots">${Array.from({length:totPg},(_,i)=>`<div class="d ${i===S.featPg?'active':''}" data-fp="${i}"></div>`).join('')}</div>`:''}` :
      `<div class="cl-empty" style="text-align:center;padding:40px 0">
        <p style="font-weight:700;color:var(--forest)">No listings from organisations yet</p>
        <p style="color:var(--ink-lite);font-size:13px;margin-top:6px">Live jobs from JSearch appear in the catalogue below.</p>
       </div>`}
    </div>

    <div class="cl-section" id="catalogue" style="padding-top:64px">
      <div class="cl-results-head" style="margin-bottom:16px">
        <div><h2 style="font-size:22px">Full Opportunity Catalogue</h2>
             <div style="font-size:12px;color:var(--ink-lite);margin-top:2px">Community listings + live jobs from JSearch · ${vis.length} result${vis.length!==1?'s':''}</div></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input id="job-search" class="cl-input" style="width:190px;margin:0;font-size:13px" placeholder="Search live jobs…" value="${esc(S.jobQ)}" />
          <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="search-jobs">Go</button>
        </div>
      </div>
      ${jBar}
      <div class="cl-browse-layout">
        <div class="cl-filters">
          <h4>Category</h4>
          <div class="cl-filter-group">
            ${TYPES.map(t=>`<label class="cl-check"><input type="checkbox" data-cat="${t}" ${S.cats.has(t)?'checked':''}/> ${t}</label>`).join('')}
          </div>
          <h4>Deadline</h4>
          <div class="cl-filter-group">
            <label class="cl-check"><input type="radio" name="dl" data-dl="all" ${S.dl==='all'?'checked':''}/>Any time</label>
            <label class="cl-check"><input type="radio" name="dl" data-dl="7"   ${S.dl==='7'?  'checked':''}/>Within 7 days</label>
            <label class="cl-check"><input type="radio" name="dl" data-dl="30"  ${S.dl==='30'? 'checked':''}/>Within 30 days</label>
          </div>
        </div>
        <div>${renderGrid()}</div>
      </div>
    </div>

    <div class="cl-testimonials">
      <div style="max-width:1260px;margin:0 auto">
        <div class="cl-section-head" style="margin-bottom:42px"><div><span class="cl-eyebrow">Community voices</span><h2 style="color:#fff">What our community says</h2></div></div>
        <div class="cl-testi-grid cl-reveal-stagger">
          <div class="cl-testi-card"><p class="cl-testi-quote">Application process was clear and the mentorship after acceptance has been incredible.</p><div class="cl-testi-foot"><div class="cl-testi-avatar">A</div><div><div class="cl-testi-name">Achol M.</div><div class="cl-testi-role">Scholarship recipient</div><div class="cl-testi-stars">★★★★★</div></div></div></div>
          <div class="cl-testi-card"><p class="cl-testi-quote">I never would have found the grant without this platform. It changed everything for my business.</p><div class="cl-testi-foot"><div class="cl-testi-avatar">N</div><div><div class="cl-testi-name">Nyibol A.</div><div class="cl-testi-role">Grant recipient</div><div class="cl-testi-stars">★★★★★</div></div></div></div>
          <div class="cl-testi-card"><p class="cl-testi-quote">Posting our bootcamp brought in more applicants than every other channel combined.</p><div class="cl-testi-foot"><div class="cl-testi-avatar">D</div><div><div class="cl-testi-name">Deng K.</div><div class="cl-testi-role">Organisation partner</div><div class="cl-testi-stars">★★★★★</div></div></div></div>
        </div>
      </div>
    </div>

    <div style="padding:0 64px 72px;max-width:1260px;margin:0 auto" id="mission-section">
      <div class="cl-mission cl-reveal">
        <div class="cl-mission-img-side">
          <div class="cl-mission-arch-tall"><img src="${IMG.choir}" alt="Community members" /></div>
          <div class="cl-mission-arch-short"><img src="${IMG.mentor}" alt="Mentor and student" /></div>
        </div>
        <div class="cl-mission-text-side">
          <span class="tag">Our Mission</span>
          <h2>Closing South Sudan's opportunity information gap.</h2>
          <p>Only 15.7% of the population is online, yet the opportunities exist. CommunityLink makes them visible, searchable and personal.</p>
          <div class="cl-stats-row">
            <div class="cl-stat-item"><div class="n">${S.listings.length+(jCache||[]).length}</div><div class="l">Total listings</div></div>
            <div class="cl-stat-item"><div class="n">${S.aStats.active_orgs||0}</div><div class="l">Verified orgs</div></div>
            <div class="cl-stat-item"><div class="n">${S.aStats.total_users||'—'}</div><div class="l">Members</div></div>
          </div>
          <div class="cl-why-list">
            <div class="cl-why-item"><div class="cl-why-icon">${ic('search')}</div><div><h4>Discover</h4><p>Search local listings and live jobs in one place.</p></div></div>
            <div class="cl-why-item"><div class="cl-why-icon">${ic('target')}</div><div><h4>Get Matched</h4><p>Personalised results based on your interests.</p></div></div>
            <div class="cl-why-item"><div class="cl-why-icon">${ic('shield')}</div><div><h4>Trusted Listings</h4><p>Every organisation is admin-approved before going live.</p></div></div>
          </div>
        </div>
      </div>
    </div>

    <div id="orgs-info" style="background:var(--cream-dark);padding:56px 64px;border-top:1px solid var(--line)">
      <div style="max-width:860px;margin:0 auto;text-align:center">
        <span class="cl-eyebrow">For Organisations</span>
        <h2 style="margin-bottom:12px">Reach South Sudan's next generation</h2>
        <p style="color:var(--ink-mid);font-size:14px;max-width:580px;margin:0 auto 28px;line-height:1.7">Register your organisation, post opportunities, and connect with thousands of students and entrepreneurs — free.</p>
        <button class="cl-btn cl-btn-primary cl-btn-lg" data-auth="register">Register Your Organisation</button>
      </div>
    </div>`;
  }

  // ── GRID ──────────────────────────────────────────────────────────────────
  function renderGrid() {
    const list = visible();
    if (!list.length && (jLoading || lLoading)) return `<div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink-lite);padding:24px 0"><div class="cl-spinner" style="width:16px;height:16px;border-width:2px"></div>Loading opportunities…</div>`;
    if (!list.length) return `<div class="cl-empty"><p style="font-weight:700;color:var(--forest)">No results match your filters</p><p style="color:var(--ink-lite);font-size:13px;margin-top:4px">Try widening your search or refreshing live jobs.</p></div>`;
    const GL = 5; // guest limit
    return `<div class="cl-grid">${list.map((o,i) => {
      if (S.role==='guest' && i===GL) return `<div class="cl-card" style="display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;background:var(--cream-dark);border-style:dashed;border-color:var(--peach)">
        <div style="font-size:28px;margin-bottom:8px;color:var(--peach)">${ic('leaf')}</div>
        <div style="font-weight:700;color:var(--forest);margin-bottom:6px">See ${list.length-GL} more</div>
        <div style="font-size:12px;color:var(--ink-lite);margin-bottom:14px">Create a free account to unlock all listings.</div>
        <button class="cl-btn cl-btn-primary cl-btn-sm" data-auth="register">Register Free</button></div>`;
      if (S.role==='guest' && i>GL) return '';
      const urg  = dUntil(o.deadline) <= 7;
      const bkd  = S.bmarks.has(o.id);
      const live = o.source === 'jsearch';
      return `<div class="cl-card" ${live?'':`data-open="${o.id}"`} role="button" tabindex="0" ${live?`onclick="window.open('${esc(o.url)}','_blank')"`:''}>
        ${live ? `<span class="cl-tag" style="background:rgba(11,60,38,.08);color:var(--forest)">Job · Live</span>` : ''}
        ${!live && S.role!=='guest' ? `<button class="cl-bookmark ${bkd?'saved':''}" data-bm="${o.id}">${ic(bkd?'bookmarkFilled':'bookmarkOutline')}</button>` : ''}
        ${!live ? `<span class="cl-tag">${esc(o.type)}</span>` : ''}
        ${o.poster_image ? `<img src="${esc(o.poster_image)}" alt="Event poster" class="cl-card-poster" onerror="this.remove()"/>` : ''}
        ${o.employer_logo ? `<img src="${esc(o.employer_logo)}" alt="" style="width:32px;height:32px;border-radius:6px;object-fit:contain;border:1px solid var(--line);margin-bottom:6px" onerror="this.remove()"/>` : ''}
        <h3>${esc(o.title)}</h3>
        <div class="org">${esc(o.org)} · ${esc(o.location||'')}</div>
        ${o.salary?`<div style="font-size:12px;font-weight:700;color:var(--forest);margin-top:4px">${esc(o.salary)}</div>`:''}
        ${o.event_date?`<div style="font-size:12px;color:var(--ink-mid);margin-top:4px">Event: ${fmt(o.event_date)}</div>`:''}
        ${o.desc?`<div style="font-size:12px;color:var(--ink-mid);margin-top:6px;line-height:1.5">${esc(o.desc.slice(0,120))}${o.desc.length>120?'…':''}</div>`:''}
        <div class="meta-row" style="margin-top:10px">
          <span class="cl-deadline ${urg?'urgent':''}">${o.deadline?'Closes '+fmt(o.deadline):'Apply directly'}</span>
          ${live?`<a href="${esc(o.url)}" target="_blank" rel="noopener noreferrer" class="cl-btn cl-btn-primary cl-btn-sm" onclick="event.stopPropagation()">Apply</a>`:''}
          ${urg&&!live?`<span style="color:var(--peach-dark);font-size:11px">${ic('clock')} Soon</span>`:''}
        </div></div>`;
    }).join('')}</div>`;
  }

  // ── DETAIL MODAL ──────────────────────────────────────────────────────────
  function renderDetail() {
    const o = S.detail; if (!o) return '';
    const bkd  = S.bmarks.has(o.id);
    const revs = S.dRevs || [];
    return `<div class="cl-overlay" data-co="detail">
      <div class="cl-modal cl-detail" data-stop>
        <button class="cl-modal-close" data-close="detail">✕</button>
        <div class="cl-detail-badge-row"><span class="cl-tag">${esc(o.type)}</span></div>
        <h2>${esc(o.title)}</h2>
        <div class="org">${esc(o.org)} · ${esc(o.location)}</div>
        ${o.poster_image ? `<img src="${esc(o.poster_image)}" alt="Event poster" class="cl-detail-poster" onerror="this.remove()"/>` : ''}
        ${o.rating?`<div class="cl-stars">${'★'.repeat(Math.round(o.rating))}${'☆'.repeat(5-Math.round(o.rating))} <span style="color:var(--ink-lite)">${o.rating}/5 · ${o.reviewCount||0} reviews</span></div>`:''}
        <p class="desc">${esc(o.desc)}</p>
        <div class="cl-detail-grid">
          <div class="box"><div class="k">Eligibility</div><div class="v">${esc(o.elig||'Open to all')}</div></div>
          <div class="box"><div class="k">Deadline</div><div class="v">${fmt(o.deadline)}</div></div>
          ${o.event_date?`<div class="box"><div class="k">Event date</div><div class="v">${fmt(o.event_date)}</div></div>`:''}
        </div>
        <div class="cl-detail-actions">
          <a href="${esc(o.url)}" class="cl-btn cl-btn-primary" target="_blank" rel="noopener noreferrer">Apply / Learn more</a>
          ${S.role!=='guest'
            ? `<button class="cl-btn cl-btn-ghost" data-bm="${o.id}">${bkd?'Saved ✓':'Save for later'}</button>`
            : `<button class="cl-btn cl-btn-ghost" data-auth="register">Sign in to save</button>`}
        </div>
        ${revs.length?`<div style="margin-top:20px"><h4 style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-lite);margin-bottom:8px">Reviews</h4>${revs.map(r=>`<div class="cl-review"><div class="who">${esc(r.who)}</div><p>${esc(r.text)}</p></div>`).join('')}</div>`:''}
        ${S.role==='community'?`<div style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px">
          <h4 style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-lite);margin-bottom:10px">Write a review</h4>
          <p style="font-size:11px;color:var(--ink-lite);margin-bottom:8px">You can submit a review once you've spent a little time viewing this opportunity.</p>
          <textarea class="cl-input" id="rev-text" placeholder="Share your experience…" maxlength="500" style="min-height:80px;resize:vertical"></textarea>
          <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="submit-review" data-oid="${o.id}">Submit</button>
        </div>`:''}

        <!-- FR-5.5 Peer Sharing -->
        ${S.role!=='guest'?`<div style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px">
          ${!S.shareOpen ? `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="open-share" data-oid="${o.id}">${ic('share')} Share with a friend</button>`
          : `${S.shareErr.length?`<div class="cl-auth-errors">${S.shareErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
             ${S.shareOk?`<div class="cl-auth-success">${ic('check')} ${esc(S.shareOk)}</div>`:''}
             <label class="cl-label">Friend's CommunityLink email</label>
             <input class="cl-input" id="share-email" type="email" placeholder="friend@example.com" />
             <div style="display:flex;gap:8px;margin-top:6px">
               <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="submit-share" data-oid="${o.id}">Send</button>
               <button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="cancel-share">Cancel</button>
             </div>
             <p style="font-size:11px;color:var(--ink-lite);margin-top:8px">Or just copy the page URL to share this listing anywhere.</p>`}
        </div>`:''}

        <!-- FR-5.4 Discussion Forum -->
        <div style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px">
          <h4 style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-lite);margin-bottom:10px">Discussion</h4>
          ${S.forum.length ? S.forum.map(p=>`<div class="cl-review"><div class="who">${esc(p.who)} <span style="font-weight:400;color:var(--ink-lite)">· ${new Date(p.created_at).toLocaleDateString('en-US',{month:'short',day:'numeric'})}</span></div><p>${esc(p.text)}</p></div>`).join('')
            : `<p style="font-size:12px;color:var(--ink-lite)">No questions yet — be the first to ask.</p>`}
          ${S.role!=='guest' ? `
            <textarea class="cl-input" id="forum-text" placeholder="Ask a question about this opportunity…" maxlength="1000" style="min-height:60px;resize:vertical;margin-top:8px"></textarea>
            <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="submit-forum" data-oid="${o.id}">Post</button>`
          : `<p style="font-size:12px;color:var(--ink-lite);margin-top:6px"><a href="#" data-auth="login" style="color:var(--peach-dark)">Sign in</a> to join the discussion.</p>`}
        </div>

        ${S.role!=='guest'?`<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
          ${S.reportOpen===o.id ? `
            ${S.reportErr.length?`<div class="cl-auth-errors">${S.reportErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
            <textarea class="cl-input" id="report-text" placeholder="Why are you reporting this listing? (inaccurate, outdated, inappropriate…)" style="min-height:60px;resize:vertical"></textarea>
            <div style="display:flex;gap:8px;margin-top:6px">
              <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="submit-report" data-oid="${o.id}">Submit report</button>
              <button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="cancel-report">Cancel</button>
            </div>`
          : `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="open-report" data-oid="${o.id}" style="color:var(--ink-lite);font-size:12px">Report this listing</button>`}
        </div>`:''}
      </div></div>`;
  }

  // ── ORG DASHBOARD ─────────────────────────────────────────────────────────
  function renderOrgDash() {
    if (!S.orgLoaded) return `<div class="cl-section" style="padding-top:80px;text-align:center"><div class="cl-spinner"></div><p style="margin-top:14px;color:var(--ink-lite)">Loading dashboard…</p></div>`;
    const org = S.org;

    // No org yet — show registration form
    if (!org) return `
    <div class="cl-section" style="padding-top:64px;max-width:640px">
      <div style="text-align:center;margin-bottom:32px">
        <div style="width:64px;height:64px;border-radius:18px;background:var(--peach-pale);display:grid;place-items:center;margin:0 auto 16px;color:var(--peach)">${ic('bldg')}</div>
        <h2 style="margin-bottom:8px">Register your organisation</h2>
        <p style="color:var(--ink-mid);font-size:14px">After admin approval you can post listings.</p>
      </div>
      ${S.orgErr.length?`<div class="cl-auth-errors">${S.orgErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
      <form id="f-org">
        <label class="cl-label">Organisation name *</label>
        <input class="cl-input" id="on" type="text" placeholder="e.g. TechHer South Sudan" value="${esc((S.orgFlds||{}).name||'')}" required />
        <label class="cl-label">Type *</label>
        <select class="cl-input" id="ot">
          ${['NGO','Training provider','Scholarship body','Innovation hub','Employer','Government agency','Other'].map(t=>`<option value="${t}" ${(S.orgFlds||{}).type===t?'selected':''}>${t}</option>`).join('')}
        </select>
        <label class="cl-label">Country *</label>
        <input class="cl-input" id="oc" type="text" placeholder="South Sudan" value="${esc((S.orgFlds||{}).country||'')}" required />
        <label class="cl-label">Contact email</label>
        <input class="cl-input" id="oe" type="email" placeholder="contact@yourorg.org" value="${esc((S.orgFlds||{}).contactEmail||'')}" />
        <label class="cl-label">Website</label>
        <input class="cl-input" id="ow" type="url" placeholder="https://yourorg.org" value="${esc((S.orgFlds||{}).website||'')}" />
        <label class="cl-label">Description</label>
        <textarea class="cl-input" id="od" rows="3" style="resize:vertical">${esc((S.orgFlds||{}).description||'')}</textarea>
        <button type="submit" class="cl-btn cl-btn-primary" style="width:100%;padding:13px;margin-top:8px">Submit for admin review</button>
      </form>
    </div>`;

    if (!org.is_approved && !org.is_rejected) return `
    <div class="cl-section" style="padding-top:64px;max-width:560px;text-align:center">
      <h2 style="margin-bottom:10px">Pending admin approval</h2>
      <p style="color:var(--ink-mid);font-size:14px;line-height:1.7"><strong>${esc(org.name)}</strong> is under review. Once approved you can post listings.</p>
    </div>`;

    if (org.is_rejected) return `
    <div class="cl-section" style="padding-top:64px;max-width:560px;text-align:center">
      <h2 style="margin-bottom:10px">Application not approved</h2>
      <p style="color:var(--ink-mid);font-size:14px">Please contact the admin for more information.</p>
    </div>`;

    const ls = S.orgList;
    const lRows = ls.length
      ? ls.map(l=>`<tr>
          <td><strong>${esc(l.title)}</strong><div style="font-size:12px;color:var(--ink-lite)">${esc(l.type)} · ${l.views||0} views · ${l.saves||0} saves</div></td>
          <td><span class="cl-pill ${l.status==='approved'?'approved':l.status==='inactive'?'':'pending'}">${l.status==='approved'?'Live':l.status==='rejected'?'Rejected':l.status==='inactive'?'Deactivated':'Pending'}</span></td>
          <td style="color:var(--ink-lite)">${fmt(l.deadline)}</td>
          <td style="white-space:nowrap">
            <button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="open-edit-lst" data-id="${l.id}">Edit</button>
            ${l.status==='inactive'
              ? `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="reactivate-lst" data-id="${l.id}">Reactivate</button>`
              : `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="deactivate-lst" data-id="${l.id}">Deactivate</button>`}
          </td>
        </tr>`).join('')
      : `<tr><td colspan="4" style="color:var(--ink-lite);text-align:center;padding:24px">No listings yet.</td></tr>`;

    const form = (S.orgStep === 'create-listing' || S.orgStep === 'edit-listing') ? `
    <div style="background:var(--cream-dark);border:1px solid var(--line);border-radius:18px;padding:28px;margin-top:24px">
      <h3 style="font-size:17px;color:var(--forest);margin-bottom:18px">${S.orgStep==='edit-listing'?'Edit listing':'Post a new listing'}</h3>
      ${S.orgErr.length?`<div class="cl-auth-errors">${S.orgErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
      <form id="f-lst">
        <label class="cl-label">Title *</label>
        <input class="cl-input" id="lt" type="text" placeholder="e.g. Youth Workshop" value="${esc((S.lstFlds||{}).title||'')}" required />
        <label class="cl-label">Type *</label>
        <select class="cl-input" id="lty">
          ${TYPES.map(t=>`<option value="${t}" ${(S.lstFlds||{}).type===t?'selected':''}>${t}</option>`).join('')}
        </select>
        <label class="cl-label">Location *</label>
        <input class="cl-input" id="ll" type="text" placeholder="e.g. Juba, South Sudan" value="${esc((S.lstFlds||{}).location||'')}" required />
        <label class="cl-label">Deadline *</label>
        <input class="cl-input" id="ld" type="date" value="${esc((S.lstFlds||{}).deadline||'')}" required />
        ${S.orgStep==='create-listing'?`
        <label class="cl-label">Event date <span style="color:var(--ink-lite);font-weight:400">(optional)</span></label>
        <input class="cl-input" id="lev" type="date" value="${esc((S.lstFlds||{}).eventDate||'')}" />`:''}
        <label class="cl-label">Eligibility *</label>
        <input class="cl-input" id="le" type="text" placeholder="e.g. Open to youth aged 18–30" value="${esc((S.lstFlds||{}).elig||'')}" required />
        <label class="cl-label">Application URL</label>
        <input class="cl-input" id="lu" type="url" placeholder="https://yourorg.org/apply" value="${esc((S.lstFlds||{}).url||'')}" />
        ${S.orgStep==='create-listing'?`
        <label class="cl-label">Event / Poster Image <span style="color:var(--ink-lite);font-weight:400">(optional, max 5 MB)</span></label>
        <input class="cl-input" id="lposter" type="file" accept="image/*" style="padding:8px" />`:''}
        <label class="cl-label">Description *</label>
        <textarea class="cl-input" id="ldes" rows="4" style="resize:vertical">${esc((S.lstFlds||{}).desc||'')}</textarea>
        <div style="display:flex;gap:10px;margin-top:8px">
          <button type="submit" class="cl-btn cl-btn-primary">${S.orgStep==='edit-listing'?'Save changes':'Submit for approval'}</button>
          <button type="button" class="cl-btn cl-btn-ghost" data-action="cancel-lst">Cancel</button>
        </div>
        ${S.orgStep==='edit-listing'?`<p style="font-size:11px;color:var(--ink-lite);margin-top:8px">Edits are re-reviewed by an admin before going live again.</p>`:''}
      </form>
    </div>` : '';

    const analytics = S.orgAnalytics;
    const analyticsTab = `
      ${!analytics ? `<div style="text-align:center;padding:40px 0"><div class="cl-spinner"></div></div>` : `
      <div class="cl-dash-cards" style="margin-bottom:24px">
        <div class="cl-dash-card"><div class="num">${analytics.totals.listings}</div><div class="lbl">Listings</div></div>
        <div class="cl-dash-card"><div class="num">${analytics.totals.live}</div><div class="lbl">Live</div></div>
        <div class="cl-dash-card"><div class="num">${analytics.totals.total_views}</div><div class="lbl">Total views</div></div>
        <div class="cl-dash-card"><div class="num">${analytics.totals.total_saves}</div><div class="lbl">Total saves</div></div>
      </div>
      <table class="cl-table"><thead><tr><th>Listing</th><th>Status</th><th>Views</th><th>Saves</th><th>Rating</th></tr></thead><tbody>
        ${analytics.listings.length ? analytics.listings.map(l=>`<tr>
          <td><strong>${esc(l.title)}</strong></td>
          <td><span class="cl-pill ${l.status==='approved'?'approved':'pending'}">${esc(l.status)}</span></td>
          <td>${l.views}</td><td>${l.saves}</td>
          <td>${l.rating?`★ ${l.rating} (${l.reviewCount})`:'—'}</td>
        </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--ink-lite);padding:20px">No listings yet.</td></tr>`}
      </tbody></table>`}`;

    const staffTab = `
      ${S.staffErr.length?`<div class="cl-auth-errors">${S.staffErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
      ${S.staffOk?`<div class="cl-auth-success">${ic('check')} ${esc(S.staffOk)}</div>`:''}
      <p style="font-size:13px;color:var(--ink-mid);margin-bottom:14px">Invite up to 5 colleagues to help manage listings for ${esc(org.name)}.</p>
      <form id="f-staff-invite" style="display:flex;gap:8px;margin-bottom:20px;flex-wrap:wrap">
        <input class="cl-input" id="staff-name" type="text" placeholder="Name (optional)" style="flex:1;min-width:140px" />
        <input class="cl-input" id="staff-email" type="email" placeholder="colleague@yourorg.org" style="flex:1;min-width:200px" required />
        <button type="submit" class="cl-btn cl-btn-primary cl-btn-sm">Invite</button>
      </form>
      <table class="cl-table"><thead><tr><th>Name</th><th>Email</th><th></th></tr></thead><tbody>
        ${S.orgStaff.length ? S.orgStaff.map(s=>`<tr>
          <td>${esc(s.name||'—')}</td><td style="color:var(--ink-lite)">${esc(s.email)}</td>
          <td><button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="remove-staff" data-id="${s.id}">Remove</button></td>
        </tr>`).join('') : `<tr><td colspan="3" style="text-align:center;color:var(--ink-lite);padding:20px">No staff added yet.</td></tr>`}
      </tbody></table>`;

    return `
    <div class="cl-section" style="padding-top:64px">
      <div class="cl-section-head">
        <div><h2>${esc(org.name)}</h2><div style="font-size:13px;color:var(--ink-lite);margin-top:4px">${esc(org.org_type)} · ${esc(org.country)} · <span class="cl-pill approved">Approved</span></div></div>
        ${S.orgTab==='listings' && S.orgStep==='dash'?`<button class="cl-btn cl-btn-primary" data-action="open-lst">+ Post Listing</button>`:''}
      </div>
      <div class="cl-toggle-row" style="margin-bottom:24px;max-width:420px">
        <button data-otab="listings"  class="${S.orgTab==='listings' ?'active':''}">Listings</button>
        <button data-otab="analytics" class="${S.orgTab==='analytics'?'active':''}">Analytics</button>
        <button data-otab="staff"     class="${S.orgTab==='staff'    ?'active':''}">Staff</button>
      </div>

      ${S.orgTab==='listings' ? `
      <div class="cl-dash-cards">
        <div class="cl-dash-card"><div class="num">${ls.length}</div><div class="lbl">Total</div></div>
        <div class="cl-dash-card"><div class="num">${ls.filter(l=>l.status==='approved').length}</div><div class="lbl">Live</div></div>
        <div class="cl-dash-card"><div class="num" style="color:var(--peach)">${ls.filter(l=>l.status==='pending').length}</div><div class="lbl">Pending</div></div>
        <div class="cl-dash-card"><div class="num">${ls.filter(l=>l.status==='rejected').length}</div><div class="lbl">Rejected</div></div>
      </div>
      <table class="cl-table"><thead><tr><th>Listing</th><th>Status</th><th>Deadline</th><th>Actions</th></tr></thead><tbody>${lRows}</tbody></table>
      ${form}` : ''}

      ${S.orgTab==='analytics' ? analyticsTab : ''}
      ${S.orgTab==='staff'     ? staffTab     : ''}
    </div>`;
  }


  // ── ADMIN DASHBOARD ───────────────────────────────────────────────────────
  function renderAdminDash() {
    if (!S.aLoaded) return `<div class="cl-section" style="padding-top:80px;text-align:center"><div class="cl-spinner"></div><p style="margin-top:14px;color:var(--ink-lite)">Loading admin data…</p></div>`;
    const st = S.aStats;
    const poRows = S.aPOrgs.length
      ? S.aPOrgs.map(o=>`<tr>
          <td><strong>${esc(o.name)}</strong><div style="font-size:12px;color:var(--ink-lite)">${esc(o.org_type)} · ${esc(o.country)}</div>${o.description?`<div style="font-size:12px;color:var(--ink-mid);max-width:360px;margin-top:3px">${esc(o.description.slice(0,100))}…</div>`:''}</td>
          <td style="white-space:nowrap;vertical-align:top;padding-top:14px">
            <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="aoa" data-id="${o.id}">Approve</button>
            <button class="cl-btn cl-btn-ghost   cl-btn-sm" style="margin-top:6px" data-action="aor" data-id="${o.id}">Reject</button>
          </td></tr>`).join('')
      : `<tr><td colspan="2" style="color:var(--ink-lite);text-align:center;padding:20px">None pending.</td></tr>`;

    const plRows = S.aPList.length
      ? S.aPList.map(l=>`<tr>
          <td><strong>${esc(l.title)}</strong><div style="font-size:12px;color:var(--ink-lite)">${esc(l.org)} · ${esc(l.type)} · ${esc(l.location)}</div><div style="font-size:12px;color:var(--ink-mid);max-width:380px;margin-top:3px">${esc((l.desc||'').slice(0,120))}…</div></td>
          <td style="white-space:nowrap;vertical-align:top;padding-top:14px">
            <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="ala" data-id="${l.id}">Approve</button>
            <button class="cl-btn cl-btn-ghost   cl-btn-sm" style="margin-top:6px" data-action="alr" data-id="${l.id}">Reject</button>
          </td></tr>`).join('')
      : `<tr><td colspan="2" style="color:var(--ink-lite);text-align:center;padding:20px">None pending.</td></tr>`;

    const liveRows = S.aLList.length
      ? S.aLList.map(l=>`<tr>
          <td><strong>${esc(l.title)}</strong><div style="font-size:12px;color:var(--ink-lite)">${esc(l.org)} · ${esc(l.type)}</div></td>
          <td><span class="cl-pill approved">Live</span></td>
          <td style="color:var(--ink-lite)">${fmt(l.deadline)}</td></tr>`).join('')
      : `<tr><td colspan="3" style="color:var(--ink-lite);text-align:center;padding:16px">No live listings.</td></tr>`;

    const repRows = S.aReports.length
      ? S.aReports.map(r=>`<tr>
          <td><strong>${esc(r.opportunity_title||'—')}</strong><div style="font-size:12px;color:var(--ink-mid);max-width:380px;margin-top:3px">${esc(r.reason)}</div></td>
          <td style="white-space:nowrap;vertical-align:top;padding-top:14px">
            <button class="cl-btn cl-btn-primary cl-btn-sm" data-action="repres" data-id="${r.id}">Resolve</button>
            <button class="cl-btn cl-btn-ghost   cl-btn-sm" style="margin-top:6px" data-action="repdis" data-id="${r.id}">Dismiss</button>
          </td></tr>`).join('')
      : `<tr><td colspan="2" style="color:var(--ink-lite);text-align:center;padding:20px">No open reports.</td></tr>`;

    const uRows = S.aUsers.length
      ? `<table class="cl-table"><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Joined</th><th>Status</th><th></th></tr></thead><tbody>${
          S.aUsers.map(u=>`<tr>
            <td><strong>${esc(u.name)}</strong></td>
            <td style="color:var(--ink-lite)">${esc(u.email)}</td>
            <td><span class="cl-pill ${u.user_type==='org'?'approved':'pending'}">${esc(u.user_type)}</span></td>
            <td style="color:var(--ink-lite);font-size:12px">${new Date(u.created_at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</td>
            <td>${u.is_suspended?`<span class="cl-pill" style="background:rgba(196,90,50,.12);color:var(--peach-dark)">Suspended</span>`:`<span class="cl-pill approved">Active</span>`}</td>
            <td style="white-space:nowrap">
              ${u.user_type!=='admin' ? (u.is_suspended
                ? `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="unsuspend-user" data-id="${u.id}">Unsuspend</button>`
                : `<button class="cl-btn cl-btn-ghost cl-btn-sm" data-action="suspend-user" data-id="${u.id}">Suspend</button>`) : ''}
              ${u.user_type!=='admin' ? `<button class="cl-btn cl-btn-ghost cl-btn-sm" style="color:var(--peach-dark)" data-action="delete-user" data-id="${u.id}">Delete</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody></table>`
      : `<p style="color:var(--ink-lite);font-size:13px">No users yet.</p>`;

    const overviewTab = `
      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Reported listings ${S.aReports.length?`<span style="background:var(--peach-dark);color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;margin-left:8px">${S.aReports.length}</span>`:''}</h3>
      <table class="cl-table" style="margin-bottom:36px">
        <thead><tr><th>Report</th><th style="width:140px">Action</th></tr></thead>
        <tbody>${repRows}</tbody>
      </table>

      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Pending organisations ${S.aPOrgs.length?`<span style="background:var(--peach);color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;margin-left:8px">${S.aPOrgs.length}</span>`:''}</h3>
      <table class="cl-table" style="margin-bottom:36px">
        <thead><tr><th>Organisation</th><th style="width:140px">Action</th></tr></thead>
        <tbody>${poRows}</tbody>
      </table>

      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Pending listings ${S.aPList.length?`<span style="background:var(--peach);color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;margin-left:8px">${S.aPList.length}</span>`:''}</h3>
      <table class="cl-table" style="margin-bottom:36px">
        <thead><tr><th>Listing</th><th style="width:140px">Action</th></tr></thead>
        <tbody>${plRows}</tbody>
      </table>

      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Live in catalogue</h3>
      <table class="cl-table" style="margin-bottom:8px">
        <thead><tr><th>Listing</th><th>Status</th><th>Deadline</th></tr></thead>
        <tbody>${liveRows}</tbody>
      </table>`;

    const usersTab = `
      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Registered users</h3>
      <div style="background:var(--cream-dark);border-radius:14px;padding:16px 20px;border:1px solid var(--line)">${uRows}</div>`;

    const broadcastTab = `
      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Send a platform notification</h3>
      ${S.broadcastErr.length?`<div class="cl-auth-errors">${S.broadcastErr.map(e=>`<div class="cl-auth-error-item">${esc(e)}</div>`).join('')}</div>`:''}
      ${S.broadcastOk?`<div class="cl-auth-success">${ic('check')} ${esc(S.broadcastOk)}</div>`:''}
      <form id="f-broadcast" style="max-width:520px">
        <label class="cl-label">Audience</label>
        <select class="cl-input" id="bc-segment">
          <option value="all">All users</option>
          <option value="user_type">By account type</option>
          <option value="country">By country</option>
        </select>
        <label class="cl-label" id="bc-value-label" style="display:none">Value</label>
        <input class="cl-input" id="bc-value" type="text" placeholder="e.g. community, org — or a country name" style="display:none" />
        <label class="cl-label">Message</label>
        <textarea class="cl-input" id="bc-message" rows="3" style="resize:vertical" placeholder="e.g. Platform maintenance this Saturday from 10pm–midnight."></textarea>
        <button type="submit" class="cl-btn cl-btn-primary" style="margin-top:8px">Send broadcast</button>
      </form>`;

    const auditTab = `
      <h3 style="font-size:16px;margin-bottom:14px;color:var(--forest)">Admin audit log</h3>
      ${!S.auditLoaded ? `<div style="text-align:center;padding:30px 0"><div class="cl-spinner"></div></div>` : `
      <table class="cl-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>
        ${S.auditLogs.length ? S.auditLogs.map(l=>`<tr>
          <td style="white-space:nowrap;color:var(--ink-lite);font-size:12px">${new Date(l.created_at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</td>
          <td>${esc(l.admin_name||'—')}</td>
          <td><span class="cl-pill pending">${esc(l.action)}</span></td>
          <td style="color:var(--ink-lite)">${esc(l.target_type||'')}${l.target_id?` #${l.target_id}`:''}</td>
          <td style="color:var(--ink-mid);font-size:12px;max-width:280px">${esc(l.details||'')}</td>
        </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--ink-lite);padding:20px">No actions logged yet.</td></tr>`}
      </tbody></table>`}`;

    return `
    <div class="cl-section" style="padding-top:64px">
      <div style="background:var(--forest);border-radius:22px;padding:28px 36px;margin-bottom:28px;color:#fff;position:relative;overflow:hidden">
        <div style="position:absolute;width:200px;height:200px;border-radius:50%;background:rgba(255,255,255,.04);top:-60px;right:5%"></div>
        <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--peach);display:block;margin-bottom:8px">Administration</span>
        <h2 style="color:#fff;margin-bottom:6px">Welcome back, ${esc(S.me?S.me.name.split(' ')[0]:'Admin')}</h2>
        <p style="color:rgba(255,255,255,.7);font-size:14px">Review organisations and listings before they go live.</p>
      </div>
      <div class="cl-dash-cards" style="margin-bottom:28px">
        <div class="cl-dash-card"><div class="num">${st.total_users||0}</div><div class="lbl">Users</div></div>
        <div class="cl-dash-card"><div class="num">${st.active_orgs||0}</div><div class="lbl">Approved orgs</div></div>
        <div class="cl-dash-card"><div class="num">${st.live_listings||0}</div><div class="lbl">Live listings</div></div>
        <div class="cl-dash-card"><div class="num" style="color:var(--peach)">${st.pending_approvals||0}</div><div class="lbl">Pending</div></div>
        <div class="cl-dash-card"><div class="num" style="color:var(--peach-dark)">${st.open_reports||0}</div><div class="lbl">Open reports</div></div>
      </div>

      <div class="cl-toggle-row" style="margin-bottom:28px;max-width:560px">
        <button data-atab="overview"  class="${S.adminTab==='overview' ?'active':''}">Overview</button>
        <button data-atab="users"     class="${S.adminTab==='users'    ?'active':''}">Users</button>
        <button data-atab="broadcast" class="${S.adminTab==='broadcast'?'active':''}">Broadcast</button>
        <button data-atab="audit"     class="${S.adminTab==='audit'    ?'active':''}">Audit log</button>
      </div>

      ${S.adminTab==='overview'  ? overviewTab  : ''}
      ${S.adminTab==='users'     ? usersTab     : ''}
      ${S.adminTab==='broadcast' ? broadcastTab : ''}
      ${S.adminTab==='audit'     ? auditTab     : ''}
    </div>`;
  }

  // ── FOOTER ────────────────────────────────────────────────────────────────
  function renderFooter() {
    return `<footer class="cl-footer">
      <div class="cl-footer-top">
        <div class="cl-footer-brand">
          <div class="cl-logo">CommunityLink</div>
          <p>An opportunity amplifier for underserved youth, students and entrepreneurs across South Sudan.</p>
          <div class="cl-footer-sdg-row">
            <span class="cl-sdg">SDG 4 · Education</span>
            <span class="cl-sdg">SDG 8 · Decent Work</span>
            <span class="cl-sdg">SDG 10 · Reduced Inequalities</span>
          </div>
        </div>
        <div class="cl-footer-col"><h4>Platform</h4><ul>
          <li><a data-scroll="featured">Browse Opportunities</a></li>
          <li><a data-scroll="catalogue">Full Catalogue</a></li>
          <li><a data-scroll="mission">Our Mission</a></li>
          <li><a data-auth="register">Create Account</a></li>
        </ul></div>
        <div class="cl-footer-col"><h4>Organisations</h4><ul>
          <li><a data-scroll="orgs-info">How it works</a></li>
          <li><a data-auth="register">Register Your Org</a></li>
          <li><a href="#">Help Centre</a></li>
        </ul></div>
        <div class="cl-footer-col"><h4>Company</h4><ul>
          <li><a href="#">About CommunityLink</a></li>
          <li><a href="#">Privacy Policy</a></li>
          <li><a href="#">Terms of Service</a></li>
        </ul></div>
      </div>
      <div class="cl-footer-bottom">
        <span>© 2026 CommunityLink. Built by Andrew Thon Riem Alier — African Leadership University.</span>
        <div class="cl-footer-social">
          <a href="#" title="Email">${ic('mail')}</a>
          <a href="#" title="LinkedIn">${ic('li')}</a>
        </div>
      </div>
    </footer>`;
  }

  // ── EVENTS ────────────────────────────────────────────────────────────────
  function attachEvents() {
    // Hamburger
    const hbg = document.getElementById('cl-hbg');
    const mmn = document.getElementById('cl-mmn');
    if (hbg&&mmn) hbg.addEventListener('click', () => { const o=mmn.classList.toggle('open'); hbg.classList.toggle('open',o); });
    ROOT.querySelectorAll('[data-cm]').forEach(el => el.addEventListener('click', () => { mmn&&mmn.classList.remove('open'); hbg&&hbg.classList.remove('open'); }));

    // Logout
    ROOT.querySelectorAll('[data-action="logout"]').forEach(el => el.addEventListener('click', () => doLogout()));

    // Auth modal open
    ROOT.querySelectorAll('[data-auth]').forEach(el => el.addEventListener('click', e => {
      e.preventDefault(); S.authOpen=true; S.authMode=el.dataset.auth; S.authErr=[]; S.authOk=''; S.flds={}; render();
    }));
    ROOT.querySelectorAll('[data-am]').forEach(el => el.addEventListener('click', () => { S.authMode=el.dataset.am; S.authErr=[]; render(); }));
    ROOT.querySelectorAll('[data-ut]').forEach(el => el.addEventListener('click', () => { S.authType=el.dataset.ut; render(); }));

    // Open profile modal
    ROOT.querySelectorAll('[data-action="open-profile"]').forEach(el => el.addEventListener('click', () => {
      S.profileOpen=true; S.profileErr=[]; S.profileOk=''; S.profileFlds=null; S.profileTab='info';
      S.deleteOpen=false; S.deleteErr=[]; render();
    }));
    // Profile tabs (FR-1.5 / Account)
    ROOT.querySelectorAll('[data-ptab]').forEach(el => el.addEventListener('click', () => {
      S.profileTab = el.dataset.ptab; S.profileErr=[]; S.profileOk=''; render();
    }));

    // Notification bell (FR-7.4)
    ROOT.querySelectorAll('[data-action="toggle-notif"]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); S.notifOpen = !S.notifOpen; render();
      if (S.notifOpen) document.addEventListener('click', function closeNotif(){ S.notifOpen=false; render(); document.removeEventListener('click', closeNotif); }, { once:true });
    }));
    ROOT.querySelectorAll('[data-action="read-notif"]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); doMarkNotifRead(+el.dataset.id);
    }));
    ROOT.querySelectorAll('[data-action="mark-all-read"]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); doMarkAllRead();
    }));

    // Notification preference (FR-7.3)
    ROOT.querySelectorAll('[data-action="save-notify-pref"]').forEach(el => el.addEventListener('click', async () => {
      const cb = document.getElementById('pf-notify');
      const r = await doUpdateProfile({ notify_email: cb ? cb.checked : true });
      S.profileOk = r.ok ? 'Preference saved.' : ''; S.profileErr = r.ok ? [] : r.errors;
      render();
    }));

    // Account deletion (FR-1.6)
    ROOT.querySelectorAll('[data-action="open-delete"]').forEach(el => el.addEventListener('click', () => { S.deleteOpen=true; S.deleteErr=[]; render(); }));
    ROOT.querySelectorAll('[data-action="cancel-delete"]').forEach(el => el.addEventListener('click', () => { S.deleteOpen=false; S.deleteErr=[]; render(); }));
    ROOT.querySelectorAll('[data-action="confirm-delete"]').forEach(el => el.addEventListener('click', async () => {
      const pw = document.getElementById('del-pw');
      const password = pw ? pw.value : '';
      if (!password) { S.deleteErr = ['Please enter your password.']; render(); return; }
      if (!confirm('This will permanently delete your account and all your data. Continue?')) return;
      const r = await doDeleteAccount(password);
      if (!r.ok) { S.deleteErr = r.errors; render(); return; }
      S.profileOpen = false; render();
    }));

    // Close modal
    ROOT.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => {
      if (el.dataset.close==='detail')   { S.detail=null; S.reportOpen=null; S.reportErr=[]; S.shareOpen=false; S.shareErr=[]; S.shareOk=''; }
      if (el.dataset.close==='auth')     S.authOpen=false;
      if (el.dataset.close==='profile')  S.profileOpen=false;
      render();
    }));
    ROOT.querySelectorAll('[data-co]').forEach(el => el.addEventListener('click', e => {
      if (e.target!==el) return;
      if (el.dataset.co==='detail')  { S.detail=null; S.reportOpen=null; S.reportErr=[]; S.shareOpen=false; S.shareErr=[]; S.shareOk=''; }
      if (el.dataset.co==='auth')    S.authOpen=false;
      if (el.dataset.co==='profile') S.profileOpen=false;
      render();
    }));

    // Profile form submit
    const fProfile = document.getElementById('f-profile');
    if (fProfile) fProfile.addEventListener('submit', async e => {
      e.preventDefault();
      const f = {
        name: document.getElementById('pf-name').value.trim(),
        location: document.getElementById('pf-loc').value.trim(),
        interests: document.getElementById('pf-int').value.trim(),
        goals: document.getElementById('pf-goals').value.trim(),
        bio: document.getElementById('pf-bio').value.trim(),
      };
      S.profileFlds = f;
      const r = await doUpdateProfile(f);
      if (!r.ok) { S.profileErr=r.errors; S.profileOk=''; render(); return; }
      S.profileErr=[]; S.profileOk='Profile updated.'; S.profileFlds=null; render();
      if (S.role==='community') loadRecommended();
    });

    // Password toggle
    ROOT.querySelectorAll('[data-tp]').forEach(btn => btn.addEventListener('click', () => {
      const inp = document.getElementById(btn.dataset.tp); if (!inp) return;
      inp.type = inp.type==='password'?'text':'password';
      btn.innerHTML = inp.type==='text' ? ic('eyeOff') : ic('eye');
    }));

    // Login form
    const fLogin = document.getElementById('f-login');
    if (fLogin) fLogin.addEventListener('submit', async e => {
      e.preventDefault();
      const email = document.getElementById('log-e').value.trim();
      const pw    = document.getElementById('log-p').value;
      S.flds.le = email;
      const r = await doLogin(email, pw);
      if (!r.ok) { S.authErr=r.errors; render(); return; }
      S.me=r.user; S.role=r.user.user_type; S.authOpen=false; S.authErr=[];
      loadNotifs();
      if (S.role==='org')   { S.orgLoaded=false; loadOrg(); return; }
      if (S.role==='admin') { S.aLoaded=false;   loadAdmin(); return; }
      render();
      if (S.role==='community') { loadBmarks(); loadRecommended(); }
    });

    // Forgot password (FR-1.4)
    const fForgot = document.getElementById('f-forgot');
    if (fForgot) fForgot.addEventListener('submit', async e => {
      e.preventDefault();
      const email = document.getElementById('forgot-e').value.trim();
      const r = await doForgotPassword(email);
      S.authForgotOk = r.message || 'If that email exists, a reset link has been sent.';
      S.authForgotErr = [];
      render();
    });

    // Reset password (FR-1.4)
    const fReset = document.getElementById('f-reset');
    if (fReset) fReset.addEventListener('submit', async e => {
      e.preventDefault();
      const pw = document.getElementById('reset-p').value;
      const r = await doResetPassword(S.resetToken, pw);
      if (!r.ok) { S.authErr = r.errors; S.authOk=''; render(); return; }
      S.authErr = []; S.authOk = 'Password updated — you can now sign in.'; S.authMode = 'login'; render();
    });

    // Admin login
    const fAdmin = document.getElementById('f-admin');
    if (fAdmin) fAdmin.addEventListener('submit', async e => {
      e.preventDefault();
      const email = document.getElementById('adm-e').value.trim();
      const pw    = document.getElementById('adm-p').value;
      S.flds.ae = email;
      const r = await doLogin(email, pw);
      if (!r.ok || r.user.user_type!=='admin') {
        S.authErr = r.ok ? ['Access denied. Admin credentials required.'] : r.errors;
        render(); return;
      }
      S.me=r.user; S.role='admin'; S.authOpen=false; S.authErr=[];
      render(); loadAdmin(); loadNotifs();
    });

    // Register form
    const fReg = document.getElementById('f-reg');
    if (fReg) fReg.addEventListener('submit', async e => {
      e.preventDefault();
      const name    = document.getElementById('reg-n').value.trim();
      const email   = document.getElementById('reg-e').value.trim();
      const pw      = document.getElementById('reg-p').value;
      const country = document.getElementById('reg-c').value.trim();
      const dob     = document.getElementById('reg-d').value;
      S.flds = { rn:name, re:email, rc:country, rd:dob };
      const r = await doRegister(name, email, pw, country, S.authType, dob);
      if (!r.ok) { S.authErr=r.errors; render(); return; }
      S.me=r.user; S.role=r.user.user_type; S.authOpen=false; S.authErr=[];
      loadNotifs();
      if (S.role==='org')   { S.orgLoaded=false; loadOrg(); return; }
      render();
      if (S.role==='community') { loadBmarks(); loadRecommended(); }
    });

    // Org register
    const fOrg = document.getElementById('f-org');
    if (fOrg) fOrg.addEventListener('submit', async e => {
      e.preventDefault();
      const f = {
        name:document.getElementById('on').value,         type:document.getElementById('ot').value,
        country:document.getElementById('oc').value,      contactEmail:document.getElementById('oe').value,
        website:document.getElementById('ow').value,      description:document.getElementById('od').value,
      };
      S.orgFlds = f;
      const r = await doRegOrg(f);
      if (!r.ok) { S.orgErr=r.errors; render(); return; }
      S.orgErr=[]; S.orgLoaded=false; loadOrg();
    });

    // Open / cancel listing form
    ROOT.querySelectorAll('[data-action="open-lst"]').forEach(el => el.addEventListener('click', () => { S.orgStep='create-listing'; S.orgErr=[]; S.lstFlds={}; S.editingId=null; render(); }));
    ROOT.querySelectorAll('[data-action="cancel-lst"]').forEach(el => el.addEventListener('click', () => { S.orgStep='dash'; S.editingId=null; render(); }));

    // Open edit-listing form (FR-4.3)
    ROOT.querySelectorAll('[data-action="open-edit-lst"]').forEach(btn => btn.addEventListener('click', () => {
      const id = +btn.dataset.id;
      const l = S.orgList.find(x=>x.id===id);
      if (!l) return;
      S.editingId = id; S.orgStep = 'edit-listing'; S.orgErr = [];
      S.lstFlds = { title:l.title, type:l.type, location:l.location, deadline:l.deadline||'',
                    elig:l.elig, url:l.url==='#'?'':l.url, desc:l.desc };
      render();
    }));
    ROOT.querySelectorAll('[data-action="deactivate-lst"]').forEach(btn => btn.addEventListener('click', () => doDeactivateListing(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="reactivate-lst"]').forEach(btn => btn.addEventListener('click', () => doReactivateListing(+btn.dataset.id)));

    // Submit listing (create or edit)
    const fLst = document.getElementById('f-lst');
    if (fLst) fLst.addEventListener('submit', async e => {
      e.preventDefault();
      const f = {
        title:document.getElementById('lt').value,   type:document.getElementById('lty').value,
        location:document.getElementById('ll').value, deadline:document.getElementById('ld').value,
        elig:document.getElementById('le').value,    url:document.getElementById('lu').value,
        desc:document.getElementById('ldes').value,
      };
      const isEdit = S.orgStep === 'edit-listing';
      if (!isEdit) { const lev=document.getElementById('lev'); f.eventDate = lev ? (lev.value||null) : null; }
      const posterInput = !isEdit ? document.getElementById('lposter') : null;
      const posterFile  = posterInput && posterInput.files[0] ? posterInput.files[0] : null;
      S.lstFlds = f;
      const errs = [];
      if (!f.title)    errs.push('Title is required.');
      if (!f.location) errs.push('Location is required.');
      if (!f.deadline) errs.push('Deadline is required.');
      if (!f.elig)     errs.push('Eligibility is required.');
      if (!f.desc)     errs.push('Description is required.');
      if (errs.length) { S.orgErr=errs; render(); return; }
      const r = isEdit ? await doEditListing(S.editingId, f) : await doSubmitListing(f, posterFile);
      if (!r.ok) { S.orgErr=r.errors; render(); return; }
      S.orgStep='dash'; S.orgErr=[]; S.lstFlds={}; S.editingId=null; loadOrg();
    });

    // Org dashboard tabs — Listings / Analytics (FR-4.4) / Staff (FR-4.5)
    ROOT.querySelectorAll('[data-otab]').forEach(el => el.addEventListener('click', () => {
      S.orgTab = el.dataset.otab; render();
      if (S.orgTab==='analytics' && !S.orgAnalytics) loadOrgAnalytics();
      if (S.orgTab==='staff') loadOrgStaff();
    }));
    const fStaff = document.getElementById('f-staff-invite');
    if (fStaff) fStaff.addEventListener('submit', async e => {
      e.preventDefault();
      const email = document.getElementById('staff-email').value.trim();
      const name  = document.getElementById('staff-name').value.trim();
      const r = await doInviteStaff(email, name);
      if (!r.ok) { S.staffErr = r.errors; S.staffOk=''; render(); return; }
      S.staffErr = []; S.staffOk = `Invited ${email}.`;
      loadOrgStaff();
    });
    ROOT.querySelectorAll('[data-action="remove-staff"]').forEach(btn => btn.addEventListener('click', () => doRemoveStaff(+btn.dataset.id)));

    // Admin actions
    ROOT.querySelectorAll('[data-action="aoa"]').forEach(btn => btn.addEventListener('click', () => doAOrgApprove(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="aor"]').forEach(btn => btn.addEventListener('click', () => doAOrgReject(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="ala"]').forEach(btn => btn.addEventListener('click', () => doAListApprove(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="alr"]').forEach(btn => btn.addEventListener('click', () => doAListReject(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="repres"]').forEach(btn => btn.addEventListener('click', () => doAReportResolve(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="repdis"]').forEach(btn => btn.addEventListener('click', () => doAReportDismiss(+btn.dataset.id)));

    // Admin dashboard tabs — Overview / Users (FR-6.3) / Broadcast (FR-6.5) / Audit log (NFR-18)
    ROOT.querySelectorAll('[data-atab]').forEach(el => el.addEventListener('click', () => {
      S.adminTab = el.dataset.atab; render();
      if (S.adminTab==='audit' && !S.auditLoaded) loadAuditLogs();
    }));
    ROOT.querySelectorAll('[data-action="suspend-user"]').forEach(btn => btn.addEventListener('click', () => doSuspendUser(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="unsuspend-user"]').forEach(btn => btn.addEventListener('click', () => doUnsuspendUser(+btn.dataset.id)));
    ROOT.querySelectorAll('[data-action="delete-user"]').forEach(btn => btn.addEventListener('click', () => doDeleteUser(+btn.dataset.id)));

    // Broadcast composer (FR-6.5)
    const bcSeg = document.getElementById('bc-segment');
    if (bcSeg) bcSeg.addEventListener('change', () => {
      const show = bcSeg.value !== 'all';
      document.getElementById('bc-value-label').style.display = show ? 'block' : 'none';
      document.getElementById('bc-value').style.display = show ? 'block' : 'none';
    });
    const fBroadcast = document.getElementById('f-broadcast');
    if (fBroadcast) fBroadcast.addEventListener('submit', async e => {
      e.preventDefault();
      const segment = document.getElementById('bc-segment').value;
      const value   = document.getElementById('bc-value').value.trim();
      const message = document.getElementById('bc-message').value.trim();
      if (!message) { S.broadcastErr = ['Please write a message.']; render(); return; }
      const r = await doBroadcast(message, segment, value);
      if (!r.ok) { S.broadcastErr = r.errors; S.broadcastOk=''; render(); return; }
      S.broadcastErr = []; S.broadcastOk = r.message; render();
    });

    // Open detail
    ROOT.querySelectorAll('[data-open]').forEach(el => {
      el.addEventListener('click', async () => {
        const { ok, data } = await api(`/api/opportunities/${el.dataset.open}`);
        if (ok) {
          S.detail=data; S.dRevs=data.review_list||[]; S.reportOpen=null; S.reportErr=[];
          S.shareOpen=false; S.shareErr=[]; S.shareOk=''; S.forum=[]; S.detailOpenedAt=Date.now();
          render(); loadForum(data.id);
        }
      });
      el.addEventListener('keydown', async e => {
        if (e.key==='Enter') {
          const { ok, data } = await api(`/api/opportunities/${el.dataset.open}`);
          if(ok){S.detail=data;S.dRevs=data.review_list||[];S.reportOpen=null;S.reportErr=[];
                 S.shareOpen=false;S.shareErr=[];S.shareOk='';S.forum=[];S.detailOpenedAt=Date.now();
                 render(); loadForum(data.id);}
        }
      });
    });

    // Bookmark
    ROOT.querySelectorAll('[data-bm]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); doBookmark(+el.dataset.bm);
    }));

    // Review submit — BR-3: requires >= 30s spent viewing the listing first
    ROOT.querySelectorAll('[data-action="submit-review"]').forEach(btn => btn.addEventListener('click', async () => {
      const ta = document.getElementById('rev-text');
      if (!ta||!ta.value.trim()) return;
      const viewedSeconds = S.detailOpenedAt ? (Date.now()-S.detailOpenedAt)/1000 : 0;
      const r = await doReview(+btn.dataset.oid, ta.value.trim(), 5, viewedSeconds);
      if (!r.ok && r.errors) alert(r.errors[0]);
    }));

    // Peer sharing (FR-5.5)
    ROOT.querySelectorAll('[data-action="open-share"]').forEach(btn => btn.addEventListener('click', () => {
      S.shareOpen=true; S.shareErr=[]; S.shareOk=''; render();
    }));
    ROOT.querySelectorAll('[data-action="cancel-share"]').forEach(btn => btn.addEventListener('click', () => {
      S.shareOpen=false; S.shareErr=[]; render();
    }));
    ROOT.querySelectorAll('[data-action="submit-share"]').forEach(btn => btn.addEventListener('click', async () => {
      const inp = document.getElementById('share-email');
      const email = inp && inp.value.trim();
      if (!email) { S.shareErr=['Please enter an email address.']; render(); return; }
      const r = await doShare(+btn.dataset.oid, email);
      if (!r.ok) { S.shareErr=r.errors; S.shareOk=''; render(); return; }
      S.shareErr=[]; S.shareOk=r.message; render();
    }));

    // Discussion forum (FR-5.4)
    ROOT.querySelectorAll('[data-action="submit-forum"]').forEach(btn => btn.addEventListener('click', async () => {
      const ta = document.getElementById('forum-text');
      if (!ta || !ta.value.trim()) return;
      const text = ta.value.trim();
      await doForumPost(+btn.dataset.oid, text);
    }));

    // Report listing (FR-5.3)
    ROOT.querySelectorAll('[data-action="open-report"]').forEach(btn => btn.addEventListener('click', () => {
      S.reportOpen = +btn.dataset.oid; S.reportErr = []; render();
    }));
    ROOT.querySelectorAll('[data-action="cancel-report"]').forEach(btn => btn.addEventListener('click', () => {
      S.reportOpen = null; S.reportErr = []; render();
    }));
    ROOT.querySelectorAll('[data-action="submit-report"]').forEach(btn => btn.addEventListener('click', async () => {
      const ta = document.getElementById('report-text');
      const reason = ta && ta.value.trim();
      if (!reason) { S.reportErr = ['Please describe the issue.']; render(); return; }
      const r = await doReport(+btn.dataset.oid, reason);
      if (!r.ok) { S.reportErr = r.errors; render(); return; }
      S.reportOpen = null; S.reportErr = [];
      render();
    }));

    // Jobs search
    ROOT.querySelectorAll('[data-action="retry-jobs"]').forEach(btn => btn.addEventListener('click', () => {
      fetchJobs(S.jobQ, S.jobPg, true);
    }));

    ROOT.querySelectorAll('[data-action="search-jobs"]').forEach(btn => btn.addEventListener('click', () => {
      const inp = document.getElementById('job-search');
      if (inp&&inp.value.trim()) S.jobQ = inp.value.trim();
      S.jobPg=1; jCache=null; fetchJobs(S.jobQ, 1);
    }));
    const jsi = document.getElementById('job-search');
    if (jsi) jsi.addEventListener('keydown', e => { if(e.key==='Enter'){S.jobQ=jsi.value.trim()||S.jobQ;S.jobPg=1;jCache=null;fetchJobs(S.jobQ,1);} });

    // Featured dots
    ROOT.querySelectorAll('[data-fp]').forEach(el => el.addEventListener('click', () => { S.featPg=+el.dataset.fp; render(); }));

    // Filters
    ROOT.querySelectorAll('[data-cat]').forEach(el => el.addEventListener('change', () => { const c=el.dataset.cat; S.cats.has(c)?S.cats.delete(c):S.cats.add(c); render(); }));
    ROOT.querySelectorAll('[data-dl]').forEach(el => el.addEventListener('change', () => { S.dl=el.dataset.dl; render(); }));
    const loc = ROOT.querySelector('#cl-loc'); if(loc) loc.addEventListener('change', () => { S.loc=loc.value; render(); });
    const cat = ROOT.querySelector('#cl-cat'); if(cat) cat.addEventListener('change', () => { S.cats.clear(); if(cat.value)S.cats.add(cat.value); render(); });
    const si  = ROOT.querySelector('#cl-search');
    if (si) {
      clearTimeout(si._t);
      si.addEventListener('input', () => {
        clearTimeout(si._t);
        si._t = setTimeout(() => { S.q = si.value; loadListings(); }, 400);
      });
    }

    // Scroll anchors
    ROOT.querySelectorAll('[data-scroll]').forEach(el => el.addEventListener('click', () => {
      const map={featured:'featured-section',mission:'mission-section',catalogue:'catalogue','orgs-info':'orgs-info'};
      const t = document.getElementById(map[el.dataset.scroll]||el.dataset.scroll);
      if (t) t.scrollIntoView({behavior:'smooth',block:'start'});
    }));
  }

  // Secret admin shortcut — press Ctrl+Shift+A to open admin login
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && e.key === 'A') {
      S.authOpen = true; S.authMode = 'admin'; S.authErr = []; S.flds = {}; render();
    }
  });

  // ── INIT ──────────────────────────────────────────────────────────────────
  lLoading = true; jLoading = true;

  // FR-1.4 — handle ?reset_token= deep links from emails
  (function handleAuthLinks() {
    const params = new URLSearchParams(window.location.search);
    const rt = params.get('reset_token');
    if (rt) {
      S.authOpen = true; S.authMode = 'reset'; S.resetToken = rt; render();
      window.history.replaceState({}, '', window.location.pathname);
    }
  })();

  render();
  loadListings();
  fetchJobs('', 1, true);
  if (S.role==='org')       { S.orgLoaded=false;   loadOrg(); }
  if (S.role==='admin')     { S.aLoaded=false;      loadAdmin(); }
  if (S.role==='community') { loadBmarks(); loadRecommended(); }
  if (S.role!=='guest')     { loadNotifs(); }

})();
