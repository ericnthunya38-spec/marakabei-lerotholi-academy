// Screens that fill themselves after drawing register here (must exist before anything else runs)
window.__hooks = window.__hooks || {};

// Marakabei Lerotholi Academy - Central JavaScript Application Engine

// Global Storage Wrapper to safely fall back if localStorage throws a SecurityError in file:// mode
const safeStorage = {
    fallback: {},
    getItem(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            console.warn("localStorage.getItem blocked, using in-memory storage fallback:", e);
            return this.fallback[key] || null;
        }
    },
    setItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            console.warn("localStorage.setItem blocked, using in-memory storage fallback:", e);
            this.fallback[key] = value;
        }
    },
    removeItem(key) {
        try {
            localStorage.removeItem(key);
        } catch (e) {
            console.warn("localStorage.removeItem blocked, using in-memory storage fallback:", e);
            delete this.fallback[key];
        }
    },
    clear() {
        try {
            localStorage.clear();
        } catch (e) {
            console.warn("localStorage.clear blocked, resetting in-memory fallback:", e);
            this.fallback = {};
        }
    }
};

// ====================================
// GLOBAL SYSTEM CONFIGURATION
// ====================================
const APP_CONFIG = {
    ENABLE_DEMO_MODE: false, // Disables local mock offline mode; routes directly to live Firebase Cloud
    SHOW_DEMO_BANNER: false, // Hides demo hints & demo role selectors on login screen
    SCHOOL_NAME: "Marakabei Lerotholi Academy",
    SCHOOL_MOTTO: "The University of Life",
    DEFAULT_CURRENCY: "M", // Lesotho Maloti (M / LSL)
    MOPAY_PROXY_URL: "",   // Configurable MoPay Proxy URL
    EMAILJS: {
        publicKey: "",
        serviceId: "",
        templateId: "",
        recipientEmail: ""
    },
    BANK_DETAILS: {
        accountName: "",
        bankName: "",       // Bank details are managed in Admin > Payment Methods (cloud database)
        accountNumber: "",
        branchCode: "",
        accountType: "",
        referenceFormat: "Student ID / Invoice #"
    }
};

// ====================================
// SECURITY & GLOBAL HELPER UTILITIES
// ====================================

// XSS Prevention: Safe HTML entity escaping for user & database inputs
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Currency Formatter supporting dynamic currency symbol (Maloti M / ZAR R / USD $)
function formatMoney(amount, currencyOverride = null) {
    let sym = currencyOverride;
    if (!sym) {
        try {
            const local = getLocalDB();
            sym = local.site_settings?.currency || APP_CONFIG.DEFAULT_CURRENCY || 'M';
        } catch(e) {
            sym = APP_CONFIG.DEFAULT_CURRENCY || 'M';
        }
    }
    const val = Number(amount) || 0;
    return `${sym} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Collision-free unique ID generator
function generateUniqueId(prefix = 'REF') {
    const timePart = Date.now().toString(36).toUpperCase().slice(-5);
    const randPart = Math.floor(1000 + Math.random() * 9000);
    return `${prefix}-${timePart}-${randPart}`;
}

// Human-readable file size formatter
function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// ---------- File / picture upload helpers ----------
// Files are stored inside the database record (no paid file storage needed), so each file must stay small.
const MAX_UPLOAD_BYTES = 700 * 1024;

function readFileForUpload(file, maxBytes = MAX_UPLOAD_BYTES) {
    return new Promise((resolve, reject) => {
        const tooBig = () => new Error('That file is too large. The limit is ' + Math.round(maxBytes / 1024) + ' KB. Save it as a smaller PDF or photo, or share a link instead.');
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read that file.'));
        reader.onload = () => {
            const isPhoto = /^image\/(png|jpe?g|webp)$/i.test(file.type);
            if (!isPhoto) {
                if (file.size > maxBytes) return reject(tooBig());
                return resolve({ dataUrl: reader.result, name: file.name, size: file.size });
            }
            // Photos are shrunk automatically so phone pictures fit
            const img = new Image();
            img.onerror = () => reject(new Error('That image could not be opened.'));
            img.onload = () => {
                let w = img.width, h = img.height;
                const longest = Math.max(w, h);
                if (longest > 1600) { const r = 1600 / longest; w = Math.round(w * r); h = Math.round(h * r); }
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                let q = 0.8, out = c.toDataURL('image/jpeg', q);
                while (out.length * 0.75 > maxBytes && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
                if (out.length * 0.75 > maxBytes) return reject(tooBig());
                resolve({ dataUrl: out, name: file.name.replace(/\.[^.]+$/, '') + '.jpg', size: Math.round(out.length * 0.75) });
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

// Square 256px profile picture, small enough to live in the user's record
function readAvatarImage(file) {
    return new Promise((resolve, reject) => {
        if (!file || !/^image\//i.test(file.type)) return reject(new Error('Please choose a picture (JPG or PNG).'));
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read that picture.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('That picture could not be opened.'));
            img.onload = () => {
                const size = 128, c = document.createElement('canvas');
                c.width = size; c.height = size;
                const ctx = c.getContext('2d');
                const side = Math.min(img.width, img.height);
                ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
                resolve(c.toDataURL('image/jpeg', 0.78));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

// ---------- Messaging helpers (shared by students, teachers, parents) ----------
async function sendRoleMessage(sender, selectId, inputId, afterFn) {
    const sel = document.getElementById(selectId), inp = document.getElementById(inputId);
    if (!sel || !inp || !sel.value) { showToast("Choose who to message first.", "error"); return; }
    const content = inp.value.trim();
    if (!content) return;
    const sess = getLocalSession() || {};
    const recipientName = (sel.options[sel.selectedIndex].text || '').replace(/\s*\([^)]*\)\s*$/, '');
    const ok = await dbService.sendMessage(sender, sel.value, content, { senderName: sess.name || '', recipientName });
    if (!ok) return;
    showToast("Message sent successfully!", "success");
    afterFn();
}

window.replyToMessage = function(selectId, inputId, uid, name) {
    const sel = document.getElementById(selectId);
    if (sel) {
        if (![...sel.options].some(o => o.value === uid)) sel.add(new Option(name || uid, uid));
        sel.value = uid;
    }
    const inp = document.getElementById(inputId);
    if (inp) { inp.placeholder = 'Reply to ' + (name || 'sender') + '...'; inp.focus(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
};

window.__hooks.messageFeed = async function(el) {
    const uid = el.dataset.uid, selId = el.dataset.select, inId = el.dataset.input;
    const messages = await dbService.getMessages(uid);
    if (!messages.length) { el.innerHTML = '<p style="color: var(--gray);">No messages yet.</p>'; return; }
    el.innerHTML = messages.map(msg => {
        const mine = msg.sender === uid;
        const who = mine ? 'You' : (msg.senderName || 'Message');
        const reply = mine ? '' : `<button type="button" class="btn btn-secondary" style="padding: 0.25rem 0.8rem; font-size: 0.75rem; margin-top: 0.5rem;" onclick="replyToMessage('${selId}', '${inId}', '${escapeHtml(msg.sender)}', '${escapeHtml(msg.senderName || '')}')"><i class="fas fa-reply"></i> Reply</button>`;
        return `<div style="background: ${mine ? 'var(--light-gray)' : 'rgba(27, 54, 93, 0.06)'}; padding: 1rem; border-radius: 10px; align-self: ${mine ? 'flex-end' : 'flex-start'}; max-width: 85%; min-width: 220px;">
            <strong style="color: var(--primary-blue); font-size: 0.85rem;">${escapeHtml(who)}${mine && msg.recipientName ? ' <span style="font-weight:400;color:var(--gray);">to ' + escapeHtml(msg.recipientName) + '</span>' : ''}</strong>
            <span style="color: var(--gray); font-size: 0.75rem; float: right; margin-left: 0.75rem;">${msg.timestamp ? new Date(msg.timestamp).toLocaleString() : ''}</span>
            <p style="margin-top: 0.5rem; font-size: 0.95rem; white-space: pre-wrap;">${escapeHtml(msg.content)}</p>
            ${reply}
        </div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
};

// ---------- Resource helpers ----------
function resourceCardsHtml(list, uid, role) {
    return list.map(res => {
        const hasFile = !!res.fileName || !!res.fileData;
        const icon = res.type === 'video' ? 'fa-video' : (hasFile ? 'fa-file-arrow-down' : 'fa-file-pdf');
        let action = '';
        if (hasFile) action += `<button type="button" class="btn btn-secondary" style="padding: 0.4rem 1rem; font-size: 0.8rem; margin-top: 0.5rem;" onclick="downloadResourceFile('${escapeHtml(res.id)}')"><i class="fas fa-download"></i> Download${res.fileSize ? ' (' + formatFileSize(res.fileSize) + ')' : ''}</button>`;
        if (res.link && /^https?:\/\//i.test(res.link)) action += ` <a href="${escapeHtml(res.link)}" target="_blank" rel="noopener" class="btn btn-secondary" style="padding: 0.4rem 1rem; font-size: 0.8rem; margin-top: 0.5rem;"><i class="fas fa-link"></i> Open link</a>`;
        const canDelete = role === 'admin' || (role === 'teacher' && res.authorId && res.authorId === uid);
        const del = canDelete ? `<button type="button" title="Delete" onclick="deleteResourceFlow('${escapeHtml(res.id)}')" style="position: absolute; right: 0.6rem; top: 0.6rem; background: none; border: none; color: var(--primary-orange); cursor: pointer;"><i class="fas fa-trash"></i></button>` : '';
        return `<div class="widget" style="position: relative; flex-direction: column; align-items: flex-start; gap: 0.5rem; justify-content: center; text-align: center;">
            ${del}
            <div class="widget-icon" style="background: rgba(26, 140, 61, 0.1); color: var(--primary-green); margin: 0 auto; margin-bottom: 0.5rem;"><i class="fas ${icon}"></i></div>
            <h4 style="color: var(--primary-blue); margin: 0;">${escapeHtml(res.title)}</h4>
            <span style="font-size: 0.8rem; color: var(--gray);">By: ${escapeHtml(res.author)} | ${escapeHtml(res.date)}</span>
            <div>${action || '<span style="font-size:0.8rem;color:var(--gray);">No file or link attached</span>'}</div>
        </div>`;
    }).join('');
}

window.downloadResourceFile = async function(id) {
    try {
        showToast("Preparing your download...", "info");
        const f = await dbService.getResourceFile(id);
        const blob = await (await fetch(f.dataUrl)).blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
        showToast("Could not download: " + (e.message || e), "error");
    }
};

window.deleteResourceFlow = async function(id) {
    if (!confirm("Delete this resource for everyone?")) return;
    const ok = await dbService.deleteResource(id);
    if (!ok) return;
    showToast("Resource deleted.", "success");
    router();
};

// ---------- Admin: parent <-> student links ----------
window.__hooks.adminParentLinks = async function(el) {
    const requests = (await dbService.getLinkRequests()).filter(r => r.status === 'pending');
    const users = (await dbService.getAllUsers()) || [];
    const parents = users.filter(u => u.role === 'parent');
    const students = users.filter(isActiveStudent);
    const nameOf = id => { const u = users.find(x => x.username === id); return u ? u.name : id; };
    const links = [];
    students.forEach(st => (st.linkedParents || []).forEach(pid => links.push({ student: st, parentId: pid })));
    el.innerHTML = `
        <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.5rem;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-inbox" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Link Requests from Parents (${requests.length})</h3>
            ${requests.length ? `<div class="admin-table-container"><table class="admin-table"><thead><tr><th>Parent</th><th>Child's email</th><th>Requested</th><th>Action</th></tr></thead><tbody>
                ${requests.map(r => `<tr><td style="font-weight:600;">${escapeHtml(r.parentName || nameOf(r.parent))}</td><td>${escapeHtml(r.childEmail)}</td><td style="font-size:0.85rem;">${escapeHtml((r.createdAt || '').slice(0, 10))}</td>
                    <td><button class="btn btn-primary" style="padding:0.25rem 0.7rem;font-size:0.75rem;" onclick="approveLinkRequestFlow('${escapeHtml(r.id)}')">Approve</button>
                    <button class="btn btn-primary" style="padding:0.25rem 0.7rem;font-size:0.75rem;background:#dc3545;" onclick="rejectLinkRequestFlow('${escapeHtml(r.id)}')">Reject</button></td></tr>`).join('')}
            </tbody></table></div>` : '<p style="color: var(--gray);">No pending requests.</p>'}
        </div>
        <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 300px;"><div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.15rem; margin-bottom: 1rem;"><i class="fas fa-link" style="color: var(--primary-green);"></i> Link Manually</h3>
                <div class="form-group"><label class="form-label">Parent</label><select id="pl-parent" class="form-control">${parents.length ? parents.map(p => `<option value="${escapeHtml(p.username)}">${escapeHtml(p.name)}</option>`).join('') : '<option value="">No parent accounts yet</option>'}</select></div>
                <div class="form-group"><label class="form-label">Student</label><select id="pl-student" class="form-control">${students.length ? students.map(x => `<option value="${escapeHtml(x.username)}">${escapeHtml(x.name)}</option>`).join('') : '<option value="">No students yet</option>'}</select></div>
                <button class="btn btn-primary" style="width: 100%; padding: 0.75rem;" onclick="adminLinkParentFlow()">Link Parent to Student</button>
            </div></div>
            <div style="flex: 2; min-width: 320px;"><div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.15rem; margin-bottom: 1rem;"><i class="fas fa-users" style="color: var(--primary-blue);"></i> Current Links (${links.length})</h3>
                ${links.length ? `<div class="admin-table-container"><table class="admin-table"><thead><tr><th>Student</th><th>Parent</th><th></th></tr></thead><tbody>
                    ${links.map(l => `<tr><td style="font-weight:600;">${escapeHtml(l.student.name)}</td><td>${escapeHtml(nameOf(l.parentId))}</td>
                        <td><button onclick="adminUnlinkParentFlow('${escapeHtml(l.parentId)}', '${escapeHtml(l.student.username)}')" style="background:none;border:none;color:var(--primary-orange);cursor:pointer;"><i class="fas fa-unlink"></i></button></td></tr>`).join('')}
                </tbody></table></div>` : '<p style="color: var(--gray);">No parents are linked to students yet.</p>'}
            </div></div>
        </div>`;
};

window.approveLinkRequestFlow = async function(id) {
    const reqs = await dbService.getLinkRequests();
    const r = reqs.find(x => x.id === id);
    if (!r) return;
    const users = (await dbService.getAllUsers()) || [];
    const student = users.find(u => u.role === 'student' && (u.email || '').trim().toLowerCase() === r.childEmail);
    if (!student) { showToast("No student account uses that email. Check it, or link manually below.", "error"); return; }
    if (!confirm(`Link ${r.parentName || 'this parent'} to ${student.name}?`)) return;
    const ok = await dbService.linkParentToStudent(r.parent, student.username);
    if (!ok) return;
    await dbService.setLinkRequestStatus(id, 'approved');
    showToast("Parent linked to " + student.name + ".", "success");
    adminDashboardView('parent-links');
};

window.rejectLinkRequestFlow = async function(id) {
    if (!confirm("Reject this link request?")) return;
    const ok = await dbService.setLinkRequestStatus(id, 'rejected');
    if (!ok) return;
    showToast("Request rejected.", "info");
    adminDashboardView('parent-links');
};

window.adminLinkParentFlow = async function() {
    const parent = document.getElementById('pl-parent').value, student = document.getElementById('pl-student').value;
    if (!parent || !student) { showToast("Choose a parent and a student.", "error"); return; }
    const ok = await dbService.linkParentToStudent(parent, student);
    if (!ok) return;
    showToast("Linked.", "success");
    adminDashboardView('parent-links');
};

window.adminUnlinkParentFlow = async function(parentUid, studentUid) {
    if (!confirm("Remove this parent-student link?")) return;
    const ok = await dbService.unlinkParentChild(parentUid, studentUid);
    if (ok === false) return;
    showToast("Link removed.", "info");
    adminDashboardView('parent-links');
};

// ---------- Daily register ----------
function isoToday() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function distanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = x => x * Math.PI / 180;
    const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

function getDevicePosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error('This device cannot share its location.'));
        navigator.geolocation.getCurrentPosition(p => resolve(p.coords), err => reject(new Error(err.code === 1 ? 'Location permission was denied. Allow location for this site and try again.' : 'Could not find your location. Try again outdoors or with location turned on.')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
}

// Teachers must be on school grounds to submit (if the admin switched this on). Admins are exempt.
async function checkOnCampus(st, role) {
    if (role === 'admin' || !st.register_geofence) return { ok: true, distance: null };
    const lat = Number(st.school_lat), lng = Number(st.school_lng), radius = Number(st.register_radius_m) || 300;
    if (!isFinite(lat) || !isFinite(lng)) return { ok: true, distance: null };
    const c = await getDevicePosition();
    const dist = distanceMeters(lat, lng, c.latitude, c.longitude);
    const slack = Math.min(c.accuracy || 0, 150);
    if (dist - slack > radius) return { ok: false, distance: dist, message: `You appear to be about ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'} from the school. The register can only be submitted on campus.` };
    return { ok: true, distance: dist };
}

window.useMyLocationFlow = async function() {
    try {
        showToast("Finding your location...", "info");
        const c = await getDevicePosition();
        document.getElementById('settingsSchoolLat').value = c.latitude.toFixed(6);
        document.getElementById('settingsSchoolLng').value = c.longitude.toFixed(6);
        showToast("Location filled in. Stand in the middle of the school grounds when you do this, then press Save.", "success");
    } catch (e) { showToast(e.message, "error"); }
};

window.__hooks.dailyRegister = async function(el) {
    const role = el.dataset.role, sess = getLocalSession() || {};
    const st = await dbService.getSiteSettings();
    const scReg = role === 'teacher' ? await dbService.getTeacherScope() : null;
    const users = ((role === 'teacher' ? await dbService.getLearnersInGrades([...scReg.grades]) : await dbService.getAllUsers()) || []).filter(isActiveStudent);
    let grades = (st.grade_levels || []).slice();
    users.forEach(u => { if (u.grade && !grades.includes(u.grade)) grades.push(u.grade); });
    if (role === 'teacher') grades = grades.filter(g => scReg.grades.has(g));
    const today = isoToday();
    let state = {}, existing = null;
    const geoOn = role !== 'admin' && !!st.register_geofence && isFinite(Number(st.school_lat)) && isFinite(Number(st.school_lng));

    el.innerHTML = `
        <div class="card" style="background: white; padding: 1.5rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.25rem;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.25rem;"><i class="fas fa-clipboard-user" style="color: var(--primary-orange);"></i> Daily Register</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin: 0 0 1rem;">Only teachers and the admin can mark the register. Learners cannot mark themselves.</p>
            <div style="display: flex; gap: 1rem; flex-wrap: wrap; align-items: flex-end;">
                <div><label class="form-label">Date</label>
                    ${role === 'admin' ? `<input type="date" id="reg-date" class="form-control" value="${today}" max="${today}">` : `<div class="form-control" style="background: var(--light-gray); font-weight: 600;">${escapeHtml(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: '2-digit', year: 'numeric' }))}</div>`}</div>
                <div><label class="form-label">Grade</label>
                    <select id="reg-grade" class="form-control" style="font-family: var(--font-main);">${grades.length ? grades.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('') : '<option value="">No grades set</option>'}</select></div>
            </div>
            ${geoOn ? `<p style="margin: 0.9rem 0 0; font-size: 0.8rem; color: #8a5a00;"><i class="fas fa-location-dot"></i> On-campus check is ON: you must be at school (within ${escapeHtml(String(st.register_radius_m || 300))} m) to submit.</p>` : ''}
        </div>
        <div id="reg-body"></div>
        <div class="card" style="background: white; padding: 1.5rem; border-radius: 12px; box-shadow: var(--shadow); margin-top: 1.25rem;">
            <h4 style="color: var(--primary-blue); margin: 0 0 0.75rem;">Recent registers</h4>
            <div id="reg-history" style="color: var(--gray); font-size: 0.9rem;">Loading...</div>
        </div>`;

    const body = el.querySelector('#reg-body');
    const dateVal = () => role === 'admin' ? (el.querySelector('#reg-date').value || today) : today;
    const gradeVal = () => el.querySelector('#reg-grade').value;

    const drawBody = () => {
        const learners = users.filter(u => (u.grade || '') === gradeVal()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const counts = { P: 0, A: 0, L: 0, none: 0 };
        learners.forEach(u => { const v = state[u.username]; if (v) counts[v]++; else counts.none++; });
        const locked = role === 'teacher' && dateVal() !== today;
        body.innerHTML = learners.length ? `
            <div class="card" style="background: white; padding: 1.25rem 1.5rem; border-radius: 12px; box-shadow: var(--shadow);">
                ${existing ? `<div style="background: rgba(26,140,61,0.1); color: #1e6b3a; padding: 0.7rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-size: 0.88rem;"><i class="fas fa-circle-check"></i> Already submitted by <strong>${escapeHtml(existing.markedByName || 'a teacher')}</strong> at ${escapeHtml(new Date(existing.markedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}. You can correct it below.</div>` : ''}
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1rem;">
                    <div style="font-size: 0.9rem; font-weight: 600;"><span style="color: var(--primary-green);">Present ${counts.P}</span> &middot; <span style="color: #c0392b;">Absent ${counts.A}</span> &middot; <span style="color: #b9770e;">Late ${counts.L}</span> &middot; <span style="color: var(--gray);">Not marked ${counts.none}</span></div>
                    <button type="button" class="btn btn-secondary" style="padding: 0.4rem 1rem; font-size: 0.8rem;" id="reg-all-present">Mark everyone present</button>
                </div>
                <div id="reg-rows">${learners.map(u => `
                    <div class="reg-row" style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.55rem 0; border-bottom: 1px solid var(--light-gray); flex-wrap: wrap;">
                        <span style="font-weight: 600; min-width: 150px;">${escapeHtml(u.name)}</span>
                        <span class="reg-btns" data-uid="${escapeHtml(u.username)}">
                            ${[['P', 'Present', '#1a8c3d'], ['A', 'Absent', '#c0392b'], ['L', 'Late', '#b9770e']].map(([k, label, col]) => `<button type="button" data-v="${k}" class="reg-btn" style="border: 2px solid ${col}; color: ${state[u.username] === k ? '#fff' : col}; background: ${state[u.username] === k ? col : '#fff'};">${label}</button>`).join('')}
                        </span>
                    </div>`).join('')}</div>
                <button type="button" id="reg-submit" class="btn btn-primary" style="width: 100%; margin-top: 1.25rem; padding: 0.85rem;" ${counts.none || locked ? 'disabled' : ''}>${counts.none ? `Mark all ${learners.length} learners to submit` : (existing ? 'Save corrections' : 'Submit register')}</button>
            </div>` : `<div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); color: var(--gray);">${role === 'teacher' && !grades.length ? 'You have not been assigned to any class yet. Ask the admin to add you in Class Timetable.' : 'No learners are set to ' + escapeHtml(gradeVal() || 'this grade') + ' yet. Set a learner\'s grade in God Mode, or when they register.'}</div>`;

        body.querySelectorAll('.reg-btn').forEach(b => b.onclick = () => { state[b.parentElement.dataset.uid] = b.dataset.v; drawBody(); });
        const all = body.querySelector('#reg-all-present');
        if (all) all.onclick = () => { learners.forEach(u => state[u.username] = 'P'); drawBody(); };
        const sub = body.querySelector('#reg-submit');
        if (sub) sub.onclick = async () => {
            sub.disabled = true; sub.textContent = role === 'teacher' && geoOn ? 'Checking your location...' : 'Saving...';
            let distance = null;
            try {
                const chk = await checkOnCampus(st, role);
                if (!chk.ok) { showToast(chk.message, "error"); drawBody(); return; }
                distance = chk.distance;
            } catch (e) { showToast(e.message, "error"); drawBody(); return; }
            const entries = {}, names = {};
            learners.forEach(u => { entries[u.username] = state[u.username]; names[u.username] = u.name; });
            const ok = await dbService.saveRegister({ iso: dateVal(), grade: gradeVal(), entries, names, distanceM: distance });
            if (!ok) { drawBody(); return; }
            showToast("Register saved.", "success");
            await load();
        };
    };

    const drawHistory = async () => {
        const list = await dbService.getRecentRegisters();
        el.querySelector('#reg-history').innerHTML = list.length ? `<div class="admin-table-container"><table class="admin-table"><thead><tr><th>Date</th><th>Grade</th><th>Present</th><th>Absent</th><th>Late</th><th>Marked by</th></tr></thead><tbody>
            ${list.map(r => { const v = Object.values(r.entries || {}); return `<tr><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.grade)}</td><td>${v.filter(x => x === 'P').length}</td><td>${v.filter(x => x === 'A').length}</td><td>${v.filter(x => x === 'L').length}</td><td>${escapeHtml(r.markedByName || '')}${(r.edits || []).length ? ` <small style="color: var(--gray);">(edited ${(r.edits || []).length}x)</small>` : ''}${r.distanceM != null ? ` <small style="color: var(--gray);">${r.distanceM} m from school</small>` : ''}</td></tr>`; }).join('')}
            </tbody></table></div>` : 'No registers yet.';
    };

    const load = async () => {
        state = {};
        existing = gradeVal() ? await dbService.getRegister(dateVal(), gradeVal()) : null;
        if (existing) state = { ...(existing.entries || {}) };
        drawBody();
        drawHistory();
    };
    el.querySelector('#reg-grade').addEventListener('change', load);
    const dateEl = el.querySelector('#reg-date'); if (dateEl) dateEl.addEventListener('change', load);
    await load();
};

// ---------- Admin: academic calendar, older records, year-end promotion ----------
window.__hooks.adminCalendar = async function(el) {
    const st = await dbService.getSiteSettings(true);
    const names = termNamesOf(st), cur = currentPeriodKey(st);
    const m = /^(\d{4})-T(\d+)$/.exec(cur), curYear = parseInt(m[1], 10), curTerm = parseInt(m[2], 10);
    const unt = await dbService.countUntagged();
    const untTotal = unt.marks + unt.absences + unt.registers;
    const users = (await dbService.getAllUsers()) || [];
    const active = users.filter(isActiveStudent);
    const levels = st.grade_levels || [];
    const count = g => active.filter(u => u.grade === g).length;
    const unlisted = active.filter(u => !levels.includes(u.grade)).length;
    const last = st.last_promotion;
    const card = 'background: white; padding: 1.75rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.5rem;';
    el.innerHTML = `
        <div class="card" style="${card}">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.25rem;"><i class="fas fa-calendar-check" style="color: var(--primary-orange);"></i> Current Term</h3>
            <p style="font-size: 1.6rem; font-weight: 800; color: var(--primary-blue); margin: 0.25rem 0 0.75rem;">${escapeHtml(periodLabel(cur, st))}</p>
            <p style="color: var(--gray); font-size: 0.88rem; margin: 0 0 1rem;">New marks, absences and registers are filed under this term. Reports, positions and attendance are worked out per term, and earlier terms are kept.</p>
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: flex-end; margin-bottom: 1.25rem;">
                <button class="btn btn-primary" style="padding: 0.75rem 1.25rem;" onclick="startNextTermFlow()"><i class="fas fa-forward"></i> Start next term</button>
                <div><label class="form-label">Or set it by hand</label>
                    <div style="display: flex; gap: 0.5rem;">
                        <input type="number" id="cal-year" class="form-control" style="width: 100px;" value="${curYear}" min="2000" max="2100">
                        <select id="cal-term" class="form-control" style="width: 150px; font-family: var(--font-main);">${names.map((n, i) => `<option value="${i + 1}" ${i + 1 === curTerm ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}</select>
                        <button class="btn btn-secondary" style="padding: 0.6rem 1rem;" onclick="setCurrentPeriodFlow()">Set</button>
                    </div></div>
            </div>
            <div class="form-group" style="max-width: 520px;">
                <label class="form-label">Term names (separate with commas)</label>
                <div style="display: flex; gap: 0.5rem;"><input type="text" id="cal-names" class="form-control" value="${escapeHtml(names.join(', '))}"><button class="btn btn-secondary" style="padding: 0.6rem 1rem;" onclick="saveTermNamesFlow()">Save</button></div>
            </div>
        </div>
        <div class="card" style="${card}">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.25rem;"><i class="fas fa-scale-balanced" style="color: var(--primary-orange);"></i> Assessment Types and Weights</h3>
            <p style="color: var(--gray); font-size: 0.88rem; margin: 0 0 1rem;">Decide how much each kind of assessment counts towards a subject mark, for example Tests 40% and Exams 60%. The weights must add up to 100. If a learner has no exam mark yet, the tests count fully until one is recorded. With a single type, every mark counts equally.</p>
            <div id="at-rows">${assessmentTypesOf(st).map(t => `<div class="at-row" style="display: flex; gap: 0.5rem; margin-bottom: 0.5rem; align-items: center;">
                <input type="text" class="form-control at-name" style="max-width: 240px;" value="${escapeHtml(t.name)}" placeholder="e.g. Test">
                <input type="number" class="form-control at-weight" style="width: 100px;" min="1" max="100" value="${escapeHtml(String(t.weight))}" oninput="updateAssessTotal()"> <span>%</span>
                <button type="button" class="btn btn-secondary" style="padding: 0.4rem 0.8rem;" onclick="this.closest('.at-row').remove(); updateAssessTotal();"><i class="fas fa-trash"></i></button>
            </div>`).join('')}</div>
            <div style="display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; margin-top: 0.75rem;">
                <button type="button" class="btn btn-secondary" style="padding: 0.5rem 1rem;" onclick="addAssessTypeRow()"><i class="fas fa-plus"></i> Add type</button>
                <strong id="at-total" style="font-size: 0.95rem;"></strong>
                <button type="button" class="btn btn-primary" style="padding: 0.6rem 1.25rem;" onclick="saveAssessTypesFlow()">Save weights</button>
            </div>
        </div>
        ${untTotal ? `
        <div class="card" style="${card} border-left: 5px solid #e67e22;">
            <h3 style="color: var(--primary-blue); font-size: 1.15rem; margin: 0 0 0.25rem;"><i class="fas fa-triangle-exclamation" style="color: #e67e22;"></i> Older records without a term</h3>
            <p style="color: var(--gray); font-size: 0.9rem; margin: 0 0 1rem;">${unt.marks} mark(s), ${unt.absences} absence(s) and ${unt.registers} register(s) were saved before terms existed. Until you assign them they count as <strong>${escapeHtml(periodLabel(cur, st))}</strong>.</p>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
                <div style="min-width: 240px;">${periodSelectHtml('cal-tag-period', st, cur)}</div>
                <button class="btn btn-primary" style="padding: 0.65rem 1.25rem;" onclick="tagUntaggedFlow()">Assign them to this term</button>
            </div>
        </div>` : ''}
        <div class="card" style="${card}">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.25rem;"><i class="fas fa-graduation-cap" style="color: var(--primary-green);"></i> Year-End Promotion</h3>
            <p style="color: var(--gray); font-size: 0.88rem; margin: 0 0 1rem;">Move whole grades up in one go. Marks, reports and history are kept. Learners who leave are archived: they can no longer sign in, but their records stay. You can undo the last promotion.</p>
            ${untTotal ? '<p style="color: #b45309; font-weight: 600;">Assign the older records to a term (box above) before promoting, so their grade history stays correct.</p>' : `
            <div class="admin-table-container"><table class="admin-table"><thead><tr><th>Grade</th><th>Learners</th><th>Move to</th></tr></thead><tbody>
                ${levels.map((g, i) => `<tr><td style="font-weight:600;">${escapeHtml(g)}</td><td>${count(g)}</td>
                    <td><select class="form-control promo-to" data-from="${escapeHtml(g)}" style="font-family: var(--font-main);">
                        ${levels.map((x, j) => `<option value="${escapeHtml(x)}" ${j === i + 1 ? 'selected' : ''}>${escapeHtml(x)}</option>`).join('')}
                        <option value="__stay">Stays in ${escapeHtml(g)} (repeats)</option>
                        <option value="__leave" ${i === levels.length - 1 ? 'selected' : ''}>Leaves the school (archive)</option>
                    </select></td></tr>`).join('')}
            </tbody></table></div>
            ${unlisted ? `<p style="color: var(--gray); font-size: 0.82rem;">${unlisted} learner(s) have no grade or a grade that is not in your list. They will not be changed.</p>` : ''}
            <button class="btn btn-primary" style="margin-top: 1rem; padding: 0.8rem 1.5rem; background: var(--primary-green);" onclick="promoteFlow()"><i class="fas fa-arrow-up"></i> Promote learners</button>`}
            ${last ? `<div style="margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--light-gray); font-size: 0.88rem; color: var(--gray);">Last promotion: ${last.count} learner(s) on ${escapeHtml(new Date(last.at).toLocaleDateString())}. <button class="btn btn-secondary" style="padding: 0.3rem 0.9rem; font-size: 0.8rem; margin-left: 0.5rem;" onclick="undoPromotionFlow()"><i class="fas fa-rotate-left"></i> Undo it</button></div>` : ''}
        </div>`;
    updateAssessTotal();
};

window.saveTermNamesFlow = async function() {
    const names = document.getElementById('cal-names').value.split(',').map(x => x.trim()).filter(Boolean).slice(0, 6);
    if (!names.length) { showToast("Enter at least one term name.", "error"); return; }
    const ok = await dbService.updateSiteSettings({ term_names: names });
    if (!ok) return;
    showToast("Term names saved.", "success");
    adminDashboardView('calendar');
};

window.setCurrentPeriodFlow = async function() {
    const y = parseInt(document.getElementById('cal-year').value, 10), t = parseInt(document.getElementById('cal-term').value, 10);
    if (!y || !t) return;
    const ok = await dbService.setCurrentPeriod(y, t);
    if (!ok) return;
    showToast("Current term updated.", "success");
    adminDashboardView('calendar');
};

window.startNextTermFlow = async function() {
    const st = await dbService.getSiteSettings(true);
    const next = (() => { const m = /^(\d{4})-T(\d+)$/.exec(currentPeriodKey(st)); let y = +m[1], t = +m[2]; if (t >= termNamesOf(st).length) { y++; t = 1; } else t++; return y + '-T' + t; })();
    if (!confirm(`Start ${periodLabel(next, st)}?\n\nNew marks and absences will go into the new term. Earlier terms are kept.`)) return;
    const key = await dbService.startNextTerm();
    if (!key) return;
    const newYear = /-T1$/.test(key);
    showToast(newYear ? "New academic year started. Remember to run the year-end promotion." : "New term started.", "success");
    adminDashboardView('calendar');
};

window.tagUntaggedFlow = async function() {
    const key = document.getElementById('cal-tag-period').value;
    const st = await dbService.getSiteSettings();
    if (!confirm(`Assign all older records to ${periodLabel(key, st)}?`)) return;
    showToast("Updating records...", "info");
    try {
        const n = await dbService.tagUntaggedRecords(key);
        showToast(`${n} record(s) assigned. Class statistics rebuilt.`, "success");
        adminDashboardView('calendar');
    } catch (e) { showToast("Could not finish: " + (e.code || e.message), "error"); }
};

window.promoteFlow = async function() {
    const mapping = {};
    document.querySelectorAll('.promo-to').forEach(sel => {
        if (sel.value === '__stay') return;
        mapping[sel.dataset.from] = sel.value === '__leave' ? null : sel.value;
    });
    const users = ((await dbService.getAllUsers()) || []).filter(isActiveStudent);
    const moving = users.filter(u => u.grade in mapping).length;
    const leaving = users.filter(u => u.grade in mapping && mapping[u.grade] === null).length;
    if (!moving) { showToast("No learners to move with these choices.", "info"); return; }
    if (!confirm(`Promote ${moving} learner(s)?\n${leaving ? leaving + ' will be archived (leave the school).\n' : ''}You can undo this afterwards.`)) return;
    showToast("Promoting learners...", "info");
    try {
        const n = await dbService.promoteStudents(mapping);
        if (n === null) return;
        showToast(`${n} learner(s) promoted.`, "success");
        adminDashboardView('calendar');
    } catch (e) { showToast("Could not finish: " + (e.code || e.message), "error"); }
};

window.undoPromotionFlow = async function() {
    if (!confirm("Undo the last promotion? Everyone moved by it goes back to their previous grade.")) return;
    try {
        const n = await dbService.undoPromotion();
        showToast(`${n} learner(s) restored.`, "success");
        adminDashboardView('calendar');
    } catch (e) { showToast("Could not undo: " + (e.code || e.message), "error"); }
};

window.updateAssessTotal = function() {
    const total = [...document.querySelectorAll('.at-weight')].reduce((a, i) => a + (Number(i.value) || 0), 0);
    const el = document.getElementById('at-total');
    if (el) { el.textContent = 'Total: ' + total + '%'; el.style.color = total === 100 ? 'var(--primary-green)' : '#c0392b'; }
};

window.addAssessTypeRow = function() {
    document.getElementById('at-rows').insertAdjacentHTML('beforeend', `<div class="at-row" style="display: flex; gap: 0.5rem; margin-bottom: 0.5rem; align-items: center;">
        <input type="text" class="form-control at-name" style="max-width: 240px;" placeholder="e.g. Exam">
        <input type="number" class="form-control at-weight" style="width: 100px;" min="1" max="100" value="0" oninput="updateAssessTotal()"> <span>%</span>
        <button type="button" class="btn btn-secondary" style="padding: 0.4rem 0.8rem;" onclick="this.closest('.at-row').remove(); updateAssessTotal();"><i class="fas fa-trash"></i></button>
    </div>`);
    updateAssessTotal();
};

window.saveAssessTypesFlow = async function() {
    const types = [...document.querySelectorAll('.at-row')].map(r => ({ name: r.querySelector('.at-name').value.trim(), weight: Number(r.querySelector('.at-weight').value) || 0 })).filter(t => t.name);
    if (!types.length) { showToast("Add at least one assessment type.", "error"); return; }
    if (new Set(types.map(t => t.name.toLowerCase())).size !== types.length) { showToast("Each type needs a different name.", "error"); return; }
    if (types.some(t => t.weight <= 0)) { showToast("Every weight must be above 0.", "error"); return; }
    const total = types.reduce((a, t) => a + t.weight, 0);
    if (total !== 100) { showToast("The weights add up to " + total + "%. They must add up to 100%.", "error"); return; }
    const ok = await dbService.updateSiteSettings({ assessment_types: types });
    if (!ok) return;
    showToast("Weights saved. Reports now use them.", "success");
    adminDashboardView('calendar');
};

// ---------- Admin class timetable ----------
window.__hooks.adminTimetable = async function(el) {
    await dbService.syncAllTeacherAssignments();
    const st = await dbService.getSiteSettings();
    const users = (await dbService.getAllUsers()) || [];
    const teachers = users.filter(u => u.role === 'teacher');
    const classes = await dbService.getAllClasses();
    el.innerHTML = `
        <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 320px;">
                <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-calendar-plus" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Add a Class</h3>
                    <div style="display: flex; flex-direction: column; gap: 1rem;">
                        <div class="form-group"><label class="form-label">Teacher</label>
                            <select id="tt-teacher" class="form-control">${teachers.length ? teachers.map(t => `<option value="${escapeHtml(t.username)}">${escapeHtml(t.name)}</option>`).join('') : '<option value="">No teachers yet</option>'}</select></div>
                        <div class="form-group"><label class="form-label">Subject</label>
                            <select id="tt-subject" class="form-control">${(st.subjects || []).map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')}</select></div>
                        <div class="form-group"><label class="form-label">Grade Level</label>
                            <select id="tt-grade" class="form-control">${(st.grade_levels || []).map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')}</select></div>
                        <div class="form-group"><label class="form-label">Day</label>
                            <select id="tt-day" class="form-control">${DAY_ORDER.map(d => `<option value="${d}">${d}</option>`).join('')}</select></div>
                        <div class="form-grid">
                            <div class="form-group"><label class="form-label">Starts</label><input type="time" id="tt-start" class="form-control"></div>
                            <div class="form-group"><label class="form-label">Ends</label><input type="time" id="tt-end" class="form-control"></div>
                        </div>
                        <div class="form-group"><label class="form-label">Room (optional)</label><input type="text" id="tt-room" class="form-control" placeholder="e.g. Room 12"></div>
                        <button class="btn btn-primary" style="padding: 0.75rem;" onclick="adminAddClassFlow()">Add to Timetable</button>
                    </div>
                </div>
            </div>
            <div style="flex: 2; min-width: 350px;">
                <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-calendar-days" style="color: var(--primary-green); margin-right: 0.5rem;"></i> School Timetable</h3>
                    ${(() => { const un = teachers.filter(t => !classes.some(c => c.teacherId === t.username)); return un.length ? `<div style="background: #fff4e0; border-left: 5px solid #e67e22; padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-size: 0.88rem; color: #7a4a00;"><strong>No classes yet for:</strong> ${un.map(t => escapeHtml(t.name)).join(', ')}. Until you add classes they cannot grade, mark registers or set homework.</div>` : ''; })()}
                    <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1rem;">This is what visitors see under Weekly Classes and what students see on their dashboard (matched by grade level).</p>
                    <div class="admin-table-container"><table class="admin-table">
                        <thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Grade</th><th>Teacher</th><th>Room</th><th></th></tr></thead>
                        <tbody>${classes.length ? classes.map(c => `<tr>
                            <td>${escapeHtml(c.day || '-')}</td><td>${escapeHtml(classTimeLabel(c) || '-')}</td><td style="font-weight:600;">${escapeHtml(c.subject)}</td>
                            <td>${escapeHtml(c.grade || '')}</td><td>${escapeHtml(c.teacherName || '')}</td><td>${escapeHtml(c.room || '')}</td>
                            <td><button onclick="adminDeleteClassFlow('${escapeHtml(c.id)}')" style="background:none;border:none;color:var(--primary-orange);cursor:pointer;"><i class="fas fa-trash"></i></button></td>
                        </tr>`).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--gray);">No classes on the timetable yet.</td></tr>'}</tbody>
                    </table></div>
                </div>
            </div>
        </div>`;
};

window.adminAddClassFlow = async function() {
    const sel = document.getElementById('tt-teacher');
    const teacherUid = sel.value;
    if (!teacherUid) { showToast("Add a teacher first (Teacher Manager).", "error"); return; }
    const start = document.getElementById('tt-start').value;
    if (!start) { showToast("Please set the start time.", "error"); return; }
    const teacherName = (sel.options[sel.selectedIndex].text || '');
    const ok = await dbService.addTeacherClass(teacherUid, teacherUid,
        document.getElementById('tt-subject').value, document.getElementById('tt-grade').value,
        { teacherName, day: document.getElementById('tt-day').value, startTime: start, endTime: document.getElementById('tt-end').value, room: document.getElementById('tt-room').value.trim() });
    if (!ok) return;
    showToast("Class added to the timetable!", "success");
    adminDashboardView('timetable');
};

window.adminDeleteClassFlow = async function(id) {
    if (!confirm("Remove this class from the timetable?")) return;
    const ok = await dbService.deleteTeacherClass(id);
    if (!ok) return;
    showToast("Class removed.", "success");
    adminDashboardView('timetable');
};

// ---------- Student-only notices (admin + teachers publish, students read) ----------
function studentNoticesManagerHtml(role, uid) {
    return `
        <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 320px;">
                <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-bullhorn" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> New Notice for Students</h3>
                    <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1rem;">Only logged-in students (and staff) can see these. They never appear on the public website.</p>
                    <div class="form-group">
                        <label class="form-label">Title</label>
                        <input type="text" id="studentNoticeTitle" class="form-control" placeholder="e.g. Maths test moved to Friday">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Message</label>
                        <textarea id="studentNoticeMessage" rows="5" class="form-control" style="resize: vertical;" placeholder="Write the notice for students..."></textarea>
                    </div>
                    <button class="btn btn-primary" style="width: 100%; padding: 0.75rem;" onclick="publishStudentNoticeFlow('${role}')"><i class="fas fa-paper-plane"></i> Publish to Students</button>
                </div>
            </div>
            <div style="flex: 2; min-width: 350px;">
                <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-list" style="color: var(--primary-green); margin-right: 0.5rem;"></i> Published Student Notices</h3>
                    <div id="student-notices-manager-list" data-hook="studentNoticeManager" data-role="${role}" data-uid="${escapeHtml(uid)}" style="display: flex; flex-direction: column; gap: 1rem;"><p style="color: var(--gray);">Loading...</p></div>
                </div>
            </div>
        </div>`;
}

window.__hooks.studentNoticeManager = async function(el) {
    const uid = el.dataset.uid, role = el.dataset.role;
    const list = await dbService.getStudentNotices();
    if (!list.length) { el.innerHTML = '<p style="color: var(--gray);">No student notices yet.</p>'; return; }
    el.innerHTML = list.map(n => `
        <div style="border-left: 3px solid var(--primary-orange); padding: 0.75rem 2.5rem 0.75rem 1rem; position: relative; background: rgba(27,54,93,0.03); border-radius: 0 8px 8px 0;">
            <h4 style="color: var(--primary-blue); font-size: 1rem; margin: 0 0 0.15rem;">${escapeHtml(n.title)}</h4>
            <p style="color: var(--gray); font-size: 0.8rem; margin: 0 0 0.35rem;">${escapeHtml(n.date)} | By: ${escapeHtml(n.author)}</p>
            <p style="font-size: 0.9rem; margin: 0; white-space: pre-wrap;">${escapeHtml(n.message)}</p>
            ${(role === 'admin' || n.authorId === uid) ? `<button title="Delete" onclick="deleteStudentNoticeFlow('${escapeHtml(n.id)}', '${role}')" style="position: absolute; right: 0.6rem; top: 0.6rem; background: none; border: none; color: var(--primary-orange); cursor: pointer;"><i class="fas fa-trash"></i></button>` : ''}
        </div>`).join('');
};

window.publishStudentNoticeFlow = async function(role) {
    const title = document.getElementById('studentNoticeTitle').value.trim();
    const message = document.getElementById('studentNoticeMessage').value.trim();
    if (!title || !message) { showToast("Please enter a title and a message.", "error"); return; }
    const sess = getLocalSession() || {};
    showToast("Publishing notice...", "info");
    const ok = await dbService.addStudentNotice({
        title, message,
        author: sess.name || 'Staff',
        authorId: sess.uid || sess.username || '',
        authorRole: sess.role || role,
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
    });
    if (!ok) return;
    showToast("Notice published for students!", "success");
    if (role === 'admin') adminDashboardView('student-notices'); else teacherDashboardView('student-notices');
};

window.deleteStudentNoticeFlow = async function(id, role) {
    if (!confirm("Delete this student notice?")) return;
    const ok = await dbService.deleteStudentNotice(id);
    if (!ok) return;
    showToast("Notice deleted.", "success");
    if (role === 'admin') adminDashboardView('student-notices'); else teacherDashboardView('student-notices');
};

// ---------- Class timetable helpers ----------
const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function classTimeLabel(c) {
    if (c.startTime) return c.endTime ? `${c.startTime} - ${c.endTime}` : c.startTime;
    return c.time || '';
}

function sortClasses(list) {
    const dayIdx = c => { const i = DAY_ORDER.indexOf(c.day); return i < 0 ? 99 : i; };
    return [...list].sort((a, b) => dayIdx(a) - dayIdx(b) || String(a.startTime || '').localeCompare(String(b.startTime || '')));
}

// The next session (today or later this week) from a list of classes
function nextClassFor(list) {
    const now = new Date();
    const todayIdx = (now.getDay() + 6) % 7;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let best = null;
    list.forEach(c => {
        const di = DAY_ORDER.indexOf(c.day);
        if (di < 0 || !/^\d{1,2}:\d{2}$/.test(c.startTime || '')) return;
        const [h, m] = c.startTime.split(':').map(Number);
        let mins = ((di - todayIdx + 7) % 7) * 1440 + (h * 60 + m) - nowMin;
        if (mins < 0) mins += 7 * 1440;
        if (!best || mins < best.mins) best = { c, mins, today: di === todayIdx && mins < 1440 };
    });
    return best;
}

const DEFAULT_HERO_TEXT = 'Quality teaching, caring teachers and secure student & parent portals, all in one place.';
const DEFAULT_WHY_CARDS = [
    { title: 'Academic Excellence', text: 'Focused teaching across the subjects we offer, with regular tests and clear feedback.' },
    { title: 'Transparent Portals', text: 'Personal dashboards for learners, teachers, and guardians to track homework, marks, reports, and fee balances.' },
    { title: 'Timetables & Exams', text: 'See our weekly class timetable and upcoming trial examinations at any time.' }
];

// ---------- Forum feed (students, teachers, parents) ----------
window.__hooks.forumFeed = async function(el) {
    const uid = el.dataset.uid, role = el.dataset.role;
    const forums = await dbService.getForums();
    if (!forums.length) { el.innerHTML = '<p style="color: var(--gray);">No topics yet. Start one!</p>'; return; }
    const canDel = (authorId) => role === 'admin' || (authorId && authorId === uid);
    el.innerHTML = forums.map(topic => `
        <div class="dynamic-list-item" style="border-left-color: var(--primary-blue); flex-direction: column; align-items: flex-start;">
            <div style="width: 100%; display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap;">
                <h4 style="color: var(--primary-blue); font-size: 1.1rem; margin-bottom: 0.5rem;">${escapeHtml(topic.title)}</h4>
                <span style="font-size: 0.8rem; color: var(--gray);">${escapeHtml(topic.date || '')} | By: ${escapeHtml(topic.authorName || topic.author || '')}
                    ${canDel(topic.authorId) ? `<button title="Delete topic" onclick="deleteForumTopicFlow('${escapeHtml(topic.id)}', '${role}')" style="background:none;border:none;color:var(--primary-orange);cursor:pointer;margin-left:0.4rem;"><i class="fas fa-trash"></i></button>` : ''}</span>
            </div>
            <p style="font-size: 0.9rem; color: var(--dark-text); margin-bottom: 1rem; white-space: pre-wrap;">${escapeHtml(topic.content)}</p>
            <div style="width: 100%; background: var(--light-bg); padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">
                <h5 style="color: var(--gray); margin-bottom: 0.5rem; font-size: 0.85rem; text-transform: uppercase;">Replies (${topic.replies.length})</h5>
                ${topic.replies.map(reply => `
                    <div style="margin-bottom: 0.5rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--light-gray);">
                        <strong style="color: var(--primary-blue); font-size: 0.85rem;">${escapeHtml(reply.authorName || reply.author || '')}</strong>
                        <span style="font-size: 0.75rem; color: var(--gray);"> | ${escapeHtml(reply.date || '')}</span>
                        ${canDel(reply.authorId) ? `<button title="Delete reply" onclick="deleteForumReplyFlow('${escapeHtml(topic.id)}', '${escapeHtml(reply.id || '')}', '${role}')" style="background:none;border:none;color:var(--primary-orange);cursor:pointer;float:right;"><i class="fas fa-trash"></i></button>` : ''}
                        <p style="font-size: 0.85rem; margin-top: 0.25rem; white-space: pre-wrap;">${escapeHtml(reply.content)}</p>
                    </div>`).join('')}
            </div>
            <div style="display: flex; gap: 0.5rem; width: 100%;">
                <input type="text" id="reply-input-${escapeHtml(topic.id)}" placeholder="Write a reply..." class="form-control" style="flex: 1; padding: 0.5rem;">
                <button class="btn btn-secondary" style="padding: 0.5rem 1rem;" onclick="submitForumReply('${escapeHtml(topic.id)}', '', '${role}')">Reply</button>
            </div>
        </div>`).join('');
};

function refreshForumView(role) {
    if (role === 'teacher') teacherDashboardView('forums');
    else if (role === 'parent') parentDashboardView('forums');
    else studentDashboardView('forums');
}

window.promptCreateForumTopic = function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) { overlay = document.createElement('div'); overlay.id = 'user-modal-overlay'; overlay.className = 'modal-overlay'; document.body.appendChild(overlay); }
    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-comments" style="color: var(--primary-blue);"></i> Start a Discussion</h3>
            <form onsubmit="submitForumTopicForm(event)">
                <div class="form-group"><label class="form-label">Topic title</label><input type="text" id="forum-topic-title" class="form-control" required maxlength="120"></div>
                <div class="form-group"><label class="form-label">Message</label><textarea id="forum-topic-content" rows="4" class="form-control" style="resize: vertical;" required maxlength="2000"></textarea></div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Post Topic</button>
            </form>
        </div>`;
    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitForumTopicForm = async function(event) {
    event.preventDefault();
    const sess = getLocalSession() || {};
    const ok = await dbService.addForumTopic({
        title: document.getElementById('forum-topic-title').value.trim(),
        content: document.getElementById('forum-topic-content').value.trim(),
        author: sess.name || '', authorName: sess.name || '', authorId: sess.uid || sess.username || '',
        authorRole: sess.role || '',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
    });
    if (!ok) return;
    showToast("Topic created successfully!", "success");
    closeUserModal();
    refreshForumView(sess.role);
};

window.submitForumReply = async function(topicId, author, viewContext) {
    const input = document.getElementById('reply-input-' + topicId);
    if (!input || !input.value.trim()) return;
    const sess = getLocalSession() || {};
    const ok = await dbService.addForumReply(topicId, {
        content: input.value.trim(),
        author: sess.name || '', authorName: sess.name || '', authorId: sess.uid || sess.username || '',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
    });
    if (!ok) return;
    showToast("Reply posted successfully!", "success");
    refreshForumView(viewContext || sess.role);
};

window.deleteForumTopicFlow = async function(id, role) {
    if (!confirm("Delete this topic and all its replies?")) return;
    const ok = await dbService.deleteForumTopic(id);
    if (!ok) return;
    showToast("Topic deleted.", "success");
    refreshForumView(role);
};

window.deleteForumReplyFlow = async function(topicId, replyId, role) {
    if (!confirm("Delete this reply?")) return;
    const ok = await dbService.deleteForumReply(topicId, replyId);
    if (!ok) return;
    showToast("Reply deleted.", "success");
    refreshForumView(role);
};

// ---------- Reports & performance graphs ----------
const DEFAULT_GRADE_SCALE_TEXT = "80 A Excellent\n70 B Very good\n60 C Good\n50 D Satisfactory\n40 E Needs improvement\n0 F Needs urgent support";

function parseGradeScale(text) {
    const bands = String(text || DEFAULT_GRADE_SCALE_TEXT).split('\n').map(line => {
        const m = line.trim().match(/^(\d{1,3})\s+(\S+)\s*(.*)$/);
        return m ? { min: parseInt(m[1], 10), symbol: m[2], remark: m[3] || '' } : null;
    }).filter(Boolean).sort((a, b) => b.min - a.min);
    return bands.length ? bands : parseGradeScale(DEFAULT_GRADE_SCALE_TEXT);
}

function gradeFor(pct, scale) {
    for (const b of scale) if (pct >= b.min) return b;
    return scale[scale.length - 1];
}

// A private, anonymous label for a learner (used only for class statistics)
function studentHash(uid) {
    let h = 5381;
    const str = String(uid);
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return 's' + h.toString(36);
}

// items: [{ value (0-100), me (bool), label (optional) }]
function barChartHtml(items, opts = {}) {
    if (!items.length) return '';
    const showVals = opts.showValues === 'all';
    const bars = items.map(it => `
        <div class="perf-col" title="${escapeHtml(it.title || (it.label ? it.label + ': ' : '') + Math.round(it.value) + '%')}">
            <div class="perf-bar ${it.me ? 'me' : ''}" style="height: ${Math.max(2, Math.min(100, it.value))}%;">
                ${(it.me || showVals) ? `<span class="perf-val">${Math.round(it.value)}%</span>` : ''}
            </div>
        </div>`).join('');
    const hasLabels = items.some(i => i.label);
    return `
        <div class="perf-wrap">
            <div class="perf-y" style="height: ${opts.height || 200}px;"><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div>
            <div class="perf-scroll">
                <div class="perf-chart" style="height: ${opts.height || 200}px; min-width: ${Math.max(0, items.length * 22)}px;">${bars}</div>
                ${hasLabels ? `<div class="perf-lbls" style="min-width: ${Math.max(0, items.length * 22)}px;">${items.map(i => `<span>${escapeHtml(i.label || '')}</span>`).join('')}</div>` : ''}
            </div>
        </div>`;
}

function averageOf(nums) { return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0; }

// who -> overall average (average of subject averages), from [{ who, subject, mark }]
function overallAveragesFrom(entries) {
    const by = {};
    entries.forEach(e => { ((by[e.who] = by[e.who] || {})[e.subject] = (by[e.who][e.subject] || [])).push({ mark: Number(e.mark), type: e.type }); });
    const out = {};
    Object.entries(by).forEach(([who, subs]) => { out[who] = averageOf(Object.values(subs).map(list => weightedSubjectAverage(list))); });
    return out;
}

async function buildReport(uid, studentName, studentGrade, staffMode, period) {
    const settings = await dbService.getSiteSettings();
    const scale = parseGradeScale(settings.grade_scale);
    const cur = currentPeriodKey(settings), sel = period || cur;
    const inPeriod = r => periodMatches(r.period, sel, cur);
    const users = staffMode ? ((await dbService.getLearnersInGrades([studentGrade])) || []) : [];
    const gradeOfUser = id => ((users.find(u => u.username === id) || {}).grade) || '';
    const allGrades = staffMode ? await dbService.getGradesForGrades([studentGrade]) : null;
    const marks = (await dbService.getStudentMarks(uid)).filter(inPeriod);

    const bySubject = {};
    marks.forEach(m => { (bySubject[m.subject] = bySubject[m.subject] || []).push(m); });
    const rows = Object.entries(bySubject).map(([subject, list]) => {
        const avg = Math.round(weightedSubjectAverage(list, assessmentTypesOf(settings)));
        const breakdown = typeBreakdown(list, assessmentTypesOf(settings));
        const latest = [...list].sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')))[0];
        const g = gradeFor(avg, scale);
        return { subject, tests: list.length, avg, breakdown, symbol: g.symbol, remark: g.remark, comment: latest ? (latest.feedback || '') : '' };
    }).sort((a, b) => a.subject.localeCompare(b.subject));

    const overall = rows.length ? Math.round(averageOf(rows.map(r => r.avg))) : null;

    // position among the learners of the SAME GRADE in the SAME term
    let rank = null, of = null;
    if (overall !== null) {
        let averages = {}, myKey = uid;
        if (staffMode) {
            const pool = allGrades.filter(g => inPeriod(g) && ((g.grade || gradeOfUser(g.student)) === (studentGrade || '')));
            averages = overallAveragesFrom(pool.map(g => ({ who: g.student, subject: g.subject, mark: g.mark, type: g.type })));
        } else {
            const stats = await dbService.getTestStats();
            const entries = [];
            stats.filter(st => inPeriod(st) && (st.grade || '') === (studentGrade || ''))
                .forEach(st => Object.entries(st.marks || {}).forEach(([h, v]) => entries.push({ who: h, subject: st.subject, mark: v, type: st.type })));
            averages = overallAveragesFrom(entries);
            myKey = studentHash(uid);
        }
        if (averages[myKey] !== undefined) {
            const mine = averages[myKey];
            rank = 1 + Object.values(averages).filter(v => v > mine + 0.0001).length;
            of = Object.keys(averages).length;
        }
    }

    const absences = (await dbService.getStudentAbsences(uid)).filter(inPeriod).length;
    const termDays = await dbService.getTermDays();
    const days = /^\d{4}-T\d+$/.test(sel) ? termDays : (/^\d{4}$/.test(sel) ? termDays * termNamesOf(settings).length : null);
    return {
        settings, scale, studentName, studentGrade: studentGrade || '', rows, overall,
        overallGrade: overall !== null ? gradeFor(overall, scale) : null,
        rank, of, absences, termDays, period: sel, periodLabel: periodLabel(sel, settings),
        attendance: days ? Math.max(0, Math.round(((days - absences) / days) * 100)) : null,
        generatedOn: new Date().toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' })
    };
}

function reportCardHtml(rep) {
    const st = rep.settings || {};
    const logo = (() => { try { return new URL('images/logo.jpg', location.href).href; } catch (e) { return 'images/logo.jpg'; } })();
    const navy = '#1b365d';
    const th = 'padding: 8px 10px; text-align: left; background: ' + navy + '; color: #fff; font-size: 12px;';
    const td = 'padding: 8px 10px; border-bottom: 1px solid #dde3ec; font-size: 13px; vertical-align: top;';
    return `
    <div class="report-card" style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; background: #fff; border: 2px solid ${navy}; border-radius: 8px; padding: 24px; max-width: 820px; margin: 0 auto;">
        <div style="display: flex; align-items: center; gap: 16px; border-bottom: 3px solid ${navy}; padding-bottom: 14px; margin-bottom: 16px;">
            <img src="${escapeHtml(logo)}" alt="" style="height: 64px; width: auto; border-radius: 6px;" onerror="this.style.display='none'">
            <div>
                <div style="font-size: 22px; font-weight: 800; color: ${navy};">${escapeHtml(st.school_name || APP_CONFIG.SCHOOL_NAME)}</div>
                <div style="font-size: 13px; color: #6b7785;">${escapeHtml(st.motto || '')}${st.address ? ' | ' + escapeHtml(st.address) : ''}</div>
                <div style="font-size: 15px; font-weight: 700; margin-top: 4px;">LEARNER PROGRESS REPORT${rep.periodLabel ? ' &mdash; ' + escapeHtml(rep.periodLabel) : ''}</div>
            </div>
        </div>
        <table style="width: 100%; font-size: 14px; margin-bottom: 16px;"><tr>
            <td><strong>Learner:</strong> ${escapeHtml(rep.studentName || '')}</td>
            <td><strong>Grade:</strong> ${escapeHtml(rep.studentGrade || '-')}</td>
            <td style="text-align: right;"><strong>Date:</strong> ${escapeHtml(rep.generatedOn)}</td>
        </tr></table>
        ${rep.rows.length ? `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
            <thead><tr><th style="${th}">Subject</th><th style="${th}">Tests</th><th style="${th}">Average</th><th style="${th}">Symbol</th><th style="${th}">Teacher's comment</th></tr></thead>
            <tbody>${rep.rows.map(r => `<tr>
                <td style="${td} font-weight: 700;">${escapeHtml(r.subject)}</td>
                <td style="${td}">${r.tests}${r.breakdown && r.breakdown.length > 1 ? `<div style="font-size: 10px; color: #6b7785; margin-top: 3px;">${r.breakdown.map(b => escapeHtml(b.type) + ' ' + b.avg + '% (' + b.weight + '%)').join('<br>')}</div>` : ''}</td>
                <td style="${td} font-weight: 700; color: ${navy};">${r.avg}%</td>
                <td style="${td} font-weight: 700;">${escapeHtml(r.symbol)} <span style="font-weight: 400; color: #6b7785; font-size: 11px;">${escapeHtml(r.remark)}</span></td>
                <td style="${td} font-style: italic; color: #4b5563;">${escapeHtml(r.comment)}</td></tr>`).join('')}</tbody>
        </table>
        <div style="display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 16px;">
            <div style="flex: 1; min-width: 150px; background: #eef3fa; border-radius: 8px; padding: 12px;"><div style="font-size: 11px; color: #6b7785; text-transform: uppercase;">Overall average</div><div style="font-size: 26px; font-weight: 800; color: ${navy};">${rep.overall}%</div></div>
            <div style="flex: 1; min-width: 150px; background: #eef3fa; border-radius: 8px; padding: 12px;"><div style="font-size: 11px; color: #6b7785; text-transform: uppercase;">Overall symbol</div><div style="font-size: 26px; font-weight: 800; color: ${navy};">${escapeHtml(rep.overallGrade.symbol)}</div></div>
            <div style="flex: 1; min-width: 150px; background: #eef3fa; border-radius: 8px; padding: 12px;"><div style="font-size: 11px; color: #6b7785; text-transform: uppercase;">Position in grade</div><div style="font-size: 26px; font-weight: 800; color: ${navy};">${rep.rank ? rep.rank + ' <span style="font-size: 14px; font-weight: 600;">of ' + rep.of + '</span>' : '-'}</div></div>
            <div style="flex: 1; min-width: 150px; background: #eef3fa; border-radius: 8px; padding: 12px;"><div style="font-size: 11px; color: #6b7785; text-transform: uppercase;">Attendance</div><div style="font-size: 26px; font-weight: 800; color: ${navy};">${rep.attendance === null ? '-' : rep.attendance + '%'}</div><div style="font-size: 11px; color: #6b7785;">${rep.absences} day(s) absent</div></div>
        </div>
        <p style="font-size: 14px; margin: 0 0 18px;"><strong>Overall remark:</strong> ${escapeHtml(rep.overallGrade.remark || '')}.</p>
        ` : '<p style="color: #6b7785; padding: 24px 0; text-align: center;">No marks have been recorded yet. The report is generated automatically as soon as marks are added.</p>'}
        <div style="display: flex; justify-content: space-between; gap: 24px; margin-top: 28px; font-size: 12px; color: #4b5563;">
            <div style="flex: 1; border-top: 1px solid #9ca3af; padding-top: 4px;">Class teacher</div>
            <div style="flex: 1; border-top: 1px solid #9ca3af; padding-top: 4px;">${escapeHtml(st.principal_name || 'Principal')}</div>
            <div style="flex: 1; border-top: 1px solid #9ca3af; padding-top: 4px;">Parent / Guardian</div>
        </div>
        <div style="margin-top: 12px; font-size: 10px; color: #9ca3af; text-align: center;">Generated automatically from recorded marks on ${escapeHtml(rep.generatedOn)}</div>
    </div>`;
}

function subjectAverageChart(rep) {
    return rep.rows.length ? `
        <h4 style="color: var(--primary-blue); margin: 0 0 0.25rem;">Average per subject</h4>
        <p style="color: var(--gray); font-size: 0.8rem; margin: 0 0 0.75rem;">Each bar is one subject.</p>
        ${barChartHtml(rep.rows.map(r => ({ value: r.avg, me: true, label: r.subject.slice(0, 5), title: r.subject + ': ' + r.avg + '%' })), { height: 190 })}` : '';
}

window.printReport = function() {
    const html = window.__reportHtml || '';
    const w = window.open('', '_blank');
    if (!w) { showToast("Please allow pop-ups to print the report.", "error"); return; }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Progress Report</title><style>body{margin:20px;background:#fff}@media print{body{margin:0}}</style></head><body>' + html + '</body></html>');
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
};

async function showReportInto(outEl, uid, name, grade, staffMode, period) {
    const st = await dbService.getSiteSettings();
    const sel = period || currentPeriodKey(st);
    outEl.innerHTML = '<p style="color: var(--gray);">Generating report...</p>';
    const rep = await buildReport(uid, name, grade, staffMode, sel);
    window.__reportHtml = reportCardHtml(rep);
    outEl.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.75rem;">
            <div style="min-width: 230px;"><label style="font-size: 0.8rem; font-weight: 700; color: var(--primary-blue);">Term</label>${periodSelectHtml('report-period', st, sel, { wholeYear: true, all: true })}</div>
            <button class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;" onclick="printReport()"><i class="fas fa-print"></i> Print / Save as PDF</button>
        </div>
        <div class="card" style="background: white; padding: 1.25rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.25rem;">${subjectAverageChart(rep) || ''}</div>
        <div style="overflow-x: auto;">${window.__reportHtml}</div>`;
    outEl.querySelector('#report-period').addEventListener('change', e => showReportInto(outEl, uid, name, grade, staffMode, e.target.value));
}

// ----- Student: where do I stand? -----
window.__hooks.studentPerformance = async function(el) {
    const uid = el.dataset.uid, me = studentHash(uid);
    const [marks, stats] = await Promise.all([dbService.getStudentMarks(uid), dbService.getTestStats()]);
    const stP = await dbService.getSiteSettings(), curP = currentPeriodKey(stP);
    const myGrade = ((await dbService.getUserProfile(uid)) || {}).grade || '';
    const keyOf = m => dbService._statKey({ ...m, period: m.period || curP, grade: m.grade || myGrade });
    if (!marks.length) {
        el.innerHTML = '<div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);"><h3 style="color: var(--primary-blue);">My Performance</h3><p style="color: var(--gray);">Your graph appears here as soon as a test has been graded.</p></div>';
        return;
    }
    const sorted = [...marks].sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));
    const chrono = [...sorted].reverse();
    el.innerHTML = `
        <div class="card" style="background: white; padding: 1.75rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.5rem;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.25rem;"><i class="fas fa-chart-column" style="color: var(--primary-orange);"></i> Where I Stand in the Class</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin: 0 0 1rem;">Every bar is one learner in your grade (names are hidden). <strong style="color: #1b365d;">The dark navy bar is you.</strong></p>
            <select id="perf-test" class="form-control" style="max-width: 420px; margin-bottom: 1rem; font-family: var(--font-main);">
                ${sorted.map((m, i) => `<option value="${i}">${escapeHtml(m.subject)} - ${escapeHtml(m.testName)} (${escapeHtml(m.mark)}%) &middot; ${escapeHtml(periodLabel(m.period || curP, stP))}</option>`).join('')}
            </select>
            <div id="perf-summary" style="margin-bottom: 0.75rem; font-size: 0.95rem;"></div>
            <div id="perf-class-chart"></div>
            <div class="perf-legend"><span><i class="perf-dot me"></i> You</span><span><i class="perf-dot"></i> Other learners</span></div>
        </div>
        <div class="card" style="background: white; padding: 1.75rem; border-radius: 12px; box-shadow: var(--shadow);">
            <h3 style="color: var(--primary-blue); font-size: 1.15rem; margin: 0 0 0.25rem;"><i class="fas fa-arrow-trend-up" style="color: var(--primary-green);"></i> My Progress Over Time</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin: 0 0 1rem;">Your marks, oldest to newest.</p>
            ${barChartHtml(chrono.map(m => ({ value: Number(m.mark), me: true, label: String(m.subject).slice(0, 5), title: m.subject + ' - ' + m.testName + ': ' + m.mark + '%' })), { height: 190 })}
        </div>`;
    const draw = (i) => {
        const m = sorted[i];
        const st = stats.find(x => x.id === keyOf(m));
        let vals = st ? Object.entries(st.marks || {}).map(([h, v]) => ({ h, v: Number(v) })) : [];
        if (!vals.some(x => x.h === me)) vals.push({ h: me, v: Number(m.mark) });
        vals.sort((a, b) => b.v - a.v);
        const mark = Number(m.mark);
        const pos = 1 + vals.filter(x => x.v > mark).length;
        const avg = Math.round(averageOf(vals.map(x => x.v)));
        document.getElementById('perf-summary').innerHTML = `You scored <strong style="color: #1b365d;">${mark}%</strong> &middot; position <strong>${pos}</strong> of ${vals.length} &middot; class average <strong>${avg}%</strong>${vals.length < 2 ? ' <span style="color: var(--gray);">(the class comparison appears as more learners are graded)</span>' : ''}`;
        document.getElementById('perf-class-chart').innerHTML = barChartHtml(vals.map(x => ({ value: x.v, me: x.h === me })), { height: 220 });
    };
    document.getElementById('perf-test').addEventListener('change', e => draw(parseInt(e.target.value, 10)));
    draw(0);
};

window.__hooks.studentReport = async function(el) {
    const uid = el.dataset.uid;
    const profile = await dbService.getUserProfile(uid);
    await showReportInto(el, uid, el.dataset.name || (profile && profile.name) || '', profile && profile.grade, false);
};

window.__hooks.parentReports = async function(el) {
    const uid = el.dataset.uid;
    const kids = await dbService.getParentChildren(uid);
    if (!kids.length) { el.innerHTML = '<div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);"><p style="color: var(--gray);">Link a child first (Linked Children tab) to see their report.</p></div>'; return; }
    el.innerHTML = `<div class="card" style="background: white; padding: 1.25rem 1.5rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.25rem;">
        <label style="font-weight: 700; color: var(--primary-blue);"><i class="fas fa-child"></i> Child:</label>
        <select id="parent-report-child" class="form-control" style="max-width: 320px; display: inline-block; margin-left: 0.5rem; font-family: var(--font-main);">${kids.map(k => `<option value="${escapeHtml(k.username)}">${escapeHtml(k.name)}</option>`).join('')}</select>
    </div><div id="parent-report-out"></div>`;
    const go = () => { const k = kids.find(x => x.username === document.getElementById('parent-report-child').value); showReportInto(document.getElementById('parent-report-out'), k.username, k.name, k.grade, false); };
    document.getElementById('parent-report-child').addEventListener('change', go);
    go();
};

window.__hooks.staffReports = async function(el) {
    const reportScope = await dbService.getTeacherScope();
    const users = (reportScope.all ? await dbService.getAllUsers() : await dbService.getLearnersInGrades([...reportScope.grades])) || [];
    const students = users.filter(isActiveStudent).filter(u => reportScope.all || reportScope.grades.has(u.grade)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const settings = await dbService.getSiteSettings();
    const scale = parseGradeScale(settings.grade_scale);
    const cur = currentPeriodKey(settings);
    const order = (settings.grade_levels || []);
    const gradeList = [...new Set(students.map(u => u.grade).filter(Boolean))].sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)));
    let rankPeriod = cur, rankGrade = gradeList[0] || '';
    el.innerHTML = `
        <div class="card" style="background: white; padding: 1.5rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.25rem;">
            <h3 style="color: var(--primary-blue); font-size: 1.2rem; margin: 0 0 0.25rem;"><i class="fas fa-file-lines" style="color: var(--primary-orange);"></i> Learner Reports</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin: 0 0 1rem;">Reports are built automatically from the marks you record, per term. Pick a learner to view or print.</p>
            <button class="btn btn-secondary" style="padding: 0.4rem 1rem; font-size: 0.8rem; margin-bottom: 1rem;" onclick="exportCsvFlow('results')"><i class="fas fa-file-excel"></i> Download this term's class results (Excel)</button>
            <select id="staff-report-student" class="form-control" style="max-width: 360px; font-family: var(--font-main);">
                ${students.length ? students.map(u => `<option value="${escapeHtml(u.username)}">${escapeHtml(u.name)}${u.grade ? ' (' + escapeHtml(u.grade) + ')' : ''}</option>`).join('') : '<option value="">No students yet</option>'}
            </select>
        </div>
        <div id="staff-report-out" style="margin-bottom: 1.5rem;"></div>
        <div class="card" style="background: white; padding: 1.5rem; border-radius: 12px; box-shadow: var(--shadow);">
            <h4 style="color: var(--primary-blue); margin: 0 0 0.75rem;">Class ranking</h4>
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1rem;">
                <div style="min-width: 220px;">${periodSelectHtml('rank-period', settings, cur, { wholeYear: true, all: true })}</div>
                <select id="rank-grade" class="form-control" style="max-width: 200px; font-family: var(--font-main);">${gradeList.length ? gradeList.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('') : '<option value="">No grades set</option>'}</select>
            </div>
            <div id="rank-table"></div>
        </div>`;
    const drawRanking = async () => {
        el.querySelector('#rank-table').innerHTML = '<p style="color: var(--gray);">Loading...</p>';
        const gradeOfRec = g => g.grade || ((users.find(u => u.username === g.student) || {}).grade) || '';
        const pool = (await dbService.getGradesForGrades([rankGrade])).filter(g => periodMatches(g.period, rankPeriod, cur) && gradeOfRec(g) === rankGrade);
        const avgs = overallAveragesFrom(pool.map(g => ({ who: g.student, subject: g.subject, mark: g.mark, type: g.type })));
        const ranking = Object.entries(avgs).sort((a, b) => b[1] - a[1]).map(([uid, v], i) => ({ name: (users.find(u => u.username === uid) || {}).name || uid, avg: Math.round(v), pos: i + 1 }));
        el.querySelector('#rank-table').innerHTML = ranking.length ? `<div class="admin-table-container"><table class="admin-table"><thead><tr><th>Position</th><th>Learner</th><th>Average</th><th>Symbol</th></tr></thead><tbody>
            ${ranking.map(r => `<tr><td style="font-weight:700;">${r.pos}</td><td>${escapeHtml(r.name)}</td><td style="font-weight:700;color:var(--primary-blue);">${r.avg}%</td><td>${escapeHtml(gradeFor(r.avg, scale).symbol)}</td></tr>`).join('')}
            </tbody></table></div>` : '<p style="color: var(--gray);">No marks recorded for this term and grade yet.</p>';
    };
    el.querySelector('#rank-period').addEventListener('change', e => { rankPeriod = e.target.value; drawRanking(); });
    el.querySelector('#rank-grade').addEventListener('change', e => { rankGrade = e.target.value; drawRanking(); });
    const go = () => {
        const sel = document.getElementById('staff-report-student');
        const u = students.find(x => x.username === sel.value);
        if (u) showReportInto(document.getElementById('staff-report-out'), u.username, u.name, u.grade, true);
    };
    document.getElementById('staff-report-student').addEventListener('change', go);
    drawRanking();
    if (students.length) go();
};

window.rebuildStatsFlow = async function() {
    showToast("Rebuilding class statistics...", "info");
    try {
        const n = await dbService.rebuildTestStats();
        showToast(`Class statistics rebuilt for ${n} test(s).`, "success");
    } catch (e) { showToast("Could not rebuild: " + (e.code || e.message), "error"); }
};

// ---------- Installable app + offline notice ----------
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const b = document.getElementById('install-app-btn');
    if (b) b.hidden = false;
});
window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    const b = document.getElementById('install-app-btn');
    if (b) b.hidden = true;
});
window.installApp = async function() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch (e) {}
    deferredInstallPrompt = null;
    const b = document.getElementById('install-app-btn');
    if (b) b.hidden = true;
};
function updateOnlineBanner() {
    const b = document.getElementById('offline-banner');
    if (b) b.hidden = navigator.onLine;
}
window.addEventListener('online', updateOnlineBanner);
window.addEventListener('offline', updateOnlineBanner);
window.addEventListener('load', () => {
    updateOnlineBanner();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }
});

window.__hooks.notifBell = async function(el) {
    if (!(isFirebaseConfigured && db)) return;
    const uid = el.dataset.uid, role = el.dataset.role;
    if (!uid) return;
    el.style.position = 'relative';
    let timer = null, open = false;
    const timeAgo = iso => {
        const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
        if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
        const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
        return Math.round(h / 24) + ' d ago';
    };
    const draw = (list) => {
        const unread = list.filter(n => !n.read).length;
        el.innerHTML = `
            <button type="button" class="notif-btn" aria-label="Notifications"><i class="fas fa-bell"></i>${unread ? `<span class="notif-badge">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
            <div class="notif-panel" ${open ? '' : 'hidden'}>
                <div class="notif-head"><strong>Notifications</strong>${unread ? '<button type="button" class="notif-markall">Mark all read</button>' : ''}</div>
                ${list.length ? list.map(n => `<div class="notif-item ${n.read ? '' : 'unread'}" data-id="${escapeHtml(n.id)}" data-tab="${escapeHtml((n.tabs && n.tabs[role]) || n.tab || 'overview')}">
                    <div>${escapeHtml(n.text)}</div><small>${escapeHtml(timeAgo(n.createdAt))}</small></div>`).join('') : '<div class="notif-empty">Nothing new yet.</div>'}
            </div>`;
        el.querySelector('.notif-btn').onclick = (e) => { e.stopPropagation(); open = !open; el.querySelector('.notif-panel').hidden = !open; };
        const markAll = el.querySelector('.notif-markall');
        if (markAll) markAll.onclick = async (e) => { e.stopPropagation(); await dbService.markNotificationsRead(list.filter(n => !n.read).map(n => n.id)); refresh(); };
        el.querySelectorAll('.notif-item').forEach(item => item.onclick = async () => {
            await dbService.markNotificationsRead([item.dataset.id]);
            const views = { student: studentDashboardView, teacher: teacherDashboardView, parent: parentDashboardView, admin: adminDashboardView };
            if (views[role]) views[role](item.dataset.tab);
        });
    };
    const refresh = async () => {
        if (!document.body.contains(el)) { clearInterval(timer); return; }
        draw(await dbService.getNotifications(uid));
    };
    document.addEventListener('click', (e) => { if (open && !el.contains(e.target)) { open = false; const p = el.querySelector('.notif-panel'); if (p) p.hidden = true; } });
    await refresh();
    timer = setInterval(refresh, 60000);
};

// ---------- Bulk import of learners from a spreadsheet ----------
function genPassword() {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const arr = new Uint32Array(10);
    crypto.getRandomValues(arr);
    return [...arr].map(n => chars[n % chars.length]).join('');
}

function normHeader(h) { return String(h == null ? '' : h).toLowerCase().replace(/[*]/g, '').replace(/\s+/g, ' ').trim(); }

function mapImportRows(rows, gradeLevels, existingEmails) {
    const syn = {
        name: ['full name', 'name', 'learner', 'learner name', 'student', 'student name'],
        email: ['email', 'e-mail', 'email address'],
        grade: ['grade', 'class', 'grade/class', 'grade level'],
        guardianName: ['guardian name', 'parent name', 'guardian', 'parent'],
        guardianPhone: ['guardian phone', 'parent phone', 'phone', 'guardian contact', 'contact', 'phone number']
    };
    let hi = rows.findIndex(r => r.some(c => ['email', 'e-mail', 'email address'].includes(normHeader(c))));
    if (hi < 0) return { error: "I couldn't find a column called Email. Please use the template." };
    const idx = {};
    rows[hi].forEach((h, i) => { const n = normHeader(h); Object.entries(syn).forEach(([k, list]) => { if (idx[k] === undefined && list.includes(n)) idx[k] = i; }); });
    if (idx.name === undefined) return { error: "I couldn't find a column called Full Name. Please use the template." };
    if (idx.grade === undefined) return { error: "I couldn't find a column called Grade. Please use the template." };
    const gradeMap = {}; (gradeLevels || []).forEach(g => { gradeMap[String(g).trim().toLowerCase()] = g; });
    const seen = new Set(existingEmails), items = [];
    rows.slice(hi + 1).forEach((r, k) => {
        if (!r.some(c => String(c).trim() !== '')) return;
        const get = key => idx[key] === undefined ? '' : String(r[idx[key]] == null ? '' : r[idx[key]]).trim();
        const it = { rowNum: hi + k + 2, name: get('name'), email: get('email').toLowerCase(), grade: get('grade'), guardianName: get('guardianName'), guardianPhone: get('guardianPhone'), error: '' };
        const g = gradeMap[it.grade.toLowerCase()];
        if (!it.name) it.error = 'Name is missing';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(it.email)) it.error = 'Email is not valid';
        else if (seen.has(it.email)) it.error = 'This email is already used (in the file or by an account)';
        else if (!g) it.error = 'Grade "' + it.grade + '" is not one of: ' + (gradeLevels || []).join(', ');
        else it.grade = g;
        if (!it.error) seen.add(it.email);
        items.push(it);
    });
    return { items };
}

window.__hooks.adminImport = async function(el) {
    const st = await dbService.getSiteSettings();
    el.innerHTML = `
        <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); max-width: 900px;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.5rem;"><i class="fas fa-file-import" style="color: var(--primary-orange);"></i> Import Learners from a Spreadsheet</h3>
            <p style="color: var(--gray); font-size: 0.9rem; margin: 0 0 1.25rem;">Add a whole class at once. Each learner gets a real account that works straight away.</p>
            <ol style="color: var(--dark-text); font-size: 0.92rem; line-height: 1.7; padding-left: 1.2rem; margin-bottom: 1.25rem;">
                <li>Download the template and fill in one learner per row (Excel or Google Sheets).</li>
                <li>Save it and choose the file below. You will see a check before anything is created.</li>
                <li>After importing, you get a file with each learner's temporary password. <strong>Hand these out privately.</strong></li>
            </ol>
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
                <button class="btn btn-secondary" style="padding: 0.7rem 1.25rem;" onclick="downloadImportTemplate()"><i class="fas fa-download"></i> Download template</button>
                <label class="btn btn-primary" style="padding: 0.7rem 1.25rem; cursor: pointer; margin: 0;"><i class="fas fa-upload"></i> Choose filled file
                    <input type="file" id="import-file" accept=".xlsx,.csv" style="display: none;" onchange="handleImportFile(event)">
                </label>
            </div>
            <div id="import-preview"></div>
        </div>`;
};

window.downloadImportTemplate = async function() {
    const st = await dbService.getSiteSettings();
    const grades = (st.grade_levels || []).join(', ');
    downloadBlob('learner-import-template.xlsx', xlsxBuild([
        { name: 'Learners', headers: ['Full Name', 'Email', 'Grade', 'Guardian Name', 'Guardian Phone'], rows: [['', '', '', '', '']], formats: { 0: 'text', 1: 'text', 2: 'text', 3: 'text', 4: 'text' }, widths: [30, 34, 18, 28, 20] },
        { name: 'Instructions', headers: ['How to fill this in'], widths: [90], formats: { 0: 'text' }, rows: [
            ['One learner per row, starting on row 2 of the Learners sheet.'],
            ['Full Name, Email and Grade are required. Guardian columns are optional.'],
            ['Email: each learner needs their own email address. It is their username.'],
            ['Grade must be spelled exactly like one of these: ' + grades],
            ['Example row:  Thabo Molapo | thabo@example.com | ' + ((st.grade_levels || [])[0] || 'Grade 8') + ' | Mme Lerato Molapo | +266 5123 4567']
        ] }
    ]));
};

window.handleImportFile = async function(event) {
    const file = event.target.files[0];
    const box = document.getElementById('import-preview');
    event.target.value = '';
    if (!file || !box) return;
    box.innerHTML = '<p style="color: var(--gray);">Reading file...</p>';
    try {
        const rows = await readSpreadsheetFile(file);
        const st = await dbService.getSiteSettings();
        const users = (await dbService.getAllUsers()) || [];
        const res = mapImportRows(rows, st.grade_levels || [], users.map(u => (u.email || '').toLowerCase()));
        if (res.error) { box.innerHTML = `<div style="background:#fdecea;color:#b02a37;padding:1rem;border-radius:8px;">${escapeHtml(res.error)}</div>`; return; }
        window.__importItems = res.items;
        const good = res.items.filter(i => !i.error), bad = res.items.length - good.length;
        box.innerHTML = `
            <div style="display:flex;gap:1rem;flex-wrap:wrap;margin:0.5rem 0 1rem;font-weight:600;">
                <span style="color:var(--primary-green);"><i class="fas fa-circle-check"></i> ${good.length} ready to import</span>
                <span style="color:${bad ? '#b02a37' : 'var(--gray)'};"><i class="fas fa-circle-xmark"></i> ${bad} with problems (skipped)</span>
            </div>
            <div class="admin-table-container" style="max-height: 360px; overflow: auto;"><table class="admin-table"><thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Grade</th><th>Check</th></tr></thead><tbody>
                ${res.items.map(i => `<tr style="${i.error ? 'background:#fff4f4;' : ''}"><td>${i.rowNum}</td><td>${escapeHtml(i.name)}</td><td>${escapeHtml(i.email)}</td><td>${escapeHtml(i.grade)}</td><td style="font-size:0.85rem;color:${i.error ? '#b02a37' : 'var(--primary-green)'};">${i.error ? escapeHtml(i.error) : 'OK'}</td></tr>`).join('')}
            </tbody></table></div>
            ${good.length ? `
            <label style="display:flex;align-items:center;gap:0.5rem;margin:1rem 0;font-size:0.9rem;"><input type="checkbox" id="import-send-reset"> Also email each learner a link to choose their own password</label>
            <button id="import-run-btn" class="btn btn-primary" style="padding:0.8rem 1.5rem;" onclick="runBulkImport()"><i class="fas fa-users"></i> Create ${good.length} learner account${good.length === 1 ? '' : 's'}</button>` : ''}`;
    } catch (e) {
        box.innerHTML = `<div style="background:#fdecea;color:#b02a37;padding:1rem;border-radius:8px;">${escapeHtml(e.message || 'Could not read that file.')}</div>`;
    }
};

window.runBulkImport = async function() {
    const items = (window.__importItems || []).filter(i => !i.error);
    if (!items.length) return;
    if (!confirm(`Create ${items.length} learner account(s) now?`)) return;
    const btn = document.getElementById('import-run-btn'), box = document.getElementById('import-preview');
    const sendReset = !!(document.getElementById('import-send-reset') || {}).checked;
    btn.disabled = true;
    const results = [];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Creating ${i + 1} of ${items.length}...`;
        const password = genPassword();
        let result = 'Created', ok = false;
        for (let attempt = 0; attempt < 2 && !ok; attempt++) {
            try {
                await dbService.createAccount({ role: 'student', name: it.name, email: it.email, password, grade: it.grade, guardianName: it.guardianName, guardianPhone: it.guardianPhone });
                ok = true;
            } catch (e) {
                if (e.code === 'auth/too-many-requests' && attempt === 0) { await sleep(6000); continue; }
                result = e.code === 'auth/email-already-in-use' ? 'Already has an account' : e.code === 'auth/invalid-email' ? 'Invalid email' : (e.code || e.message);
                break;
            }
        }
        if (ok && sendReset) { try { await auth.sendPasswordResetEmail(it.email); result = 'Created (setup email sent)'; } catch (e) {} }
        results.push({ ...it, password: ok ? password : '', result, ok });
        await sleep(250);
    }
    const created = results.filter(r => r.ok).length;
    const st = await dbService.getSiteSettings();
    downloadBlob('learner-login-details.xlsx', xlsxBuild([{
        name: 'Login details', title: (st.school_name || APP_CONFIG.SCHOOL_NAME) + ' - Learner login details', subtitle: 'PRIVATE - temporary passwords. Hand out securely, then delete this file.',
        footer: 'Confidential', headers: ['Learner', 'Grade', 'Email (username)', 'Temporary password', 'Result'],
        rows: results.map(r => [r.name, r.grade, r.email, r.password, r.result]), formats: { 3: 'text' }
    }]));
    box.innerHTML = `<div style="background:#eaf6ee;color:#1e6b3a;padding:1.25rem;border-radius:8px;"><strong>${created} of ${results.length} accounts created.</strong> A file with their temporary passwords was downloaded. Learners can change their password with "Forgot your password?" on the login page.${created < results.length ? '<br>Rows that failed are listed in the file with the reason.' : ''}</div>`;
    showToast(`${created} learner account(s) created.`, created ? "success" : "error");
    window.__importItems = [];
};

// ---------- Data export (formatted Excel files) ----------
window.exportCsvFlow = async function(kind) {
    try {
        showToast("Preparing your spreadsheet...", "info");
        const st = await dbService.getSiteSettings();
        const school = st.school_name || APP_CONFIG.SCHOOL_NAME;
        const cur = currentPeriodKey(st);
        const users = (await dbService.getAllUsers()) || [];
        const nameOf = id => { const u = users.find(x => x.username === id); return u ? u.name : id; };
        const stamp = new Date().toISOString().slice(0, 10);
        const nice = new Date().toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' });
        const make = (file, sheet) => downloadBlob(`${file}-${stamp}.xlsx`, xlsxBuild([{ subtitle: 'Generated ' + nice, footer: school, ...sheet }]));
        if (kind === 'students') {
            make('people', { name: 'People', title: school + ' - People', headers: ['Name', 'Email', 'Role', 'Grade', 'Status', 'Paid', 'Owing'],
                rows: users.map(u => [u.name, u.email, u.role, u.grade || '', u.status || '', Number(u.amountPaid) || 0, Number(u.amountOwed) || 0]), formats: { 5: 'money', 6: 'money' } });
        } else if (kind === 'marks') {
            const g = await dbService.getAllGrades();
            make('marks', { name: 'Marks', title: school + ' - Marks', headers: ['Term', 'Date', 'Learner', 'Grade', 'Subject', 'Assessment', 'Mark', 'Educator', 'Comment'],
                rows: g.map(x => [periodLabel(x.period || cur, st), x.date, nameOf(x.student), x.grade || ((users.find(u => u.username === x.student) || {}).grade) || '', x.subject, x.testName, Number(x.mark), x.publishedBy, x.feedback]), formats: { 6: 'percent' } });
        } else if (kind === 'invoices') {
            const inv = await dbService.getAllInvoices();
            make('invoices', { name: 'Invoices', title: school + ' - Invoices and Payments', headers: ['Invoice', 'Learner', 'Item', 'Amount', 'Due', 'Status'],
                rows: inv.map(i => [i.invoiceNo, i.studentName || nameOf(i.student), i.item, Number(i.amount) || 0, i.dueDate, i.status]), formats: { 3: 'money' } });
        } else if (kind === 'attendance') {
            const ab = await dbService.getAllAbsences();
            make('absences', { name: 'Absences', title: school + ' - Absences', headers: ['Term', 'Date', 'Learner', 'Reason', 'Recorded by'],
                rows: ab.map(a => [periodLabel(a.period || cur, st), a.date, nameOf(a.student), a.reason, a.markedByName || '']) });
        } else if (kind === 'results') {
            const scale = parseGradeScale(st.grade_scale);
            const gradeOfRec = g => g.grade || ((users.find(u => u.username === g.student) || {}).grade) || '';
            const expScope = await dbService.getTeacherScope();
            const grades = (await dbService.getAllGrades()).filter(g => periodMatches(g.period, cur, cur) && (expScope.all || expScope.grades.has(gradeOfRec(g))));
            const subjects = [...new Set(grades.map(g => g.subject))].sort();
            const by = {};
            grades.forEach(g => { const e = (by[g.student] = by[g.student] || { grade: gradeOfRec(g), subs: {} }); (e.subs[g.subject] = e.subs[g.subject] || []).push({ mark: Number(g.mark), type: g.type }); });
            const people = Object.entries(by).map(([uid, e]) => {
                const avgs = subjects.map(sub => e.subs[sub] ? Math.round(weightedSubjectAverage(e.subs[sub], assessmentTypesOf(st))) : null);
                const present = avgs.filter(v => v !== null);
                return { name: (users.find(u => u.username === uid) || {}).name || uid, grade: e.grade, avgs, overall: present.length ? Math.round(averageOf(present)) : null };
            });
            const order = st.grade_levels || [];
            const gIdx = g => order.indexOf(g) < 0 ? 99 : order.indexOf(g);
            people.sort((a, b) => gIdx(a.grade) - gIdx(b.grade) || String(a.grade).localeCompare(String(b.grade)) || (b.overall || 0) - (a.overall || 0));
            const posIn = {};
            const rowsOut = people.map(r => { posIn[r.grade] = (posIn[r.grade] || 0) + 1; return [r.grade, posIn[r.grade], r.name, ...r.avgs, r.overall, r.overall !== null ? gradeFor(r.overall, scale).symbol : '']; });
            make('class-results', { name: 'Class results', title: school + ' - Class Results (' + periodLabel(cur, st) + ')', headers: ['Grade', 'Position in grade', 'Learner', ...subjects, 'Overall', 'Symbol'],
                rows: rowsOut, formats: Object.fromEntries([...subjects.map((_, i) => [3 + i, 'percent']), [3 + subjects.length, 'percent']]) });
        }
        showToast("Spreadsheet downloaded.", "success");
    } catch (e) { showToast("Could not export: " + (e.message || e), "error"); }
};

window.recalculateBalancesFlow = async function() {
    if (!confirm("Recalculate every learner's balance from their invoices?\n\nAny balance you typed in by hand will be replaced by the invoice totals.")) return;
    showToast("Recalculating balances...", "info");
    try {
        const n = await dbService.recalculateBalances();
        showToast(`Balances updated for ${n} learner(s).`, "success");
        adminDashboardView('fees');
    } catch (e) { showToast("Could not recalculate: " + (e.code || e.message), "error"); }
};

// ---------- Spreadsheet engine (no outside libraries): write and read real .xlsx files ----------
const __crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = __crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zipStore(files) {
    const enc = new TextEncoder();
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [], central = [];
    let offset = 0;
    files.forEach(f => {
        const name = enc.encode(f.name), data = f.data, crc = crc32(data);
        const lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
        lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
        lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
        chunks.push(new Uint8Array(lh.buffer), name, data);
        const ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
        ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
        ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
        ch.setUint32(42, offset, true);
        central.push(new Uint8Array(ch.buffer), name);
        offset += 30 + name.length + data.length;
    });
    const cdSize = central.reduce((a, c) => a + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function xmlEsc(v) { return String(v).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }
function xlsxCol(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

// sheets: [{ name, title, subtitle, headers: [...], rows: [[...]], formats: { colIndex: 'money'|'percent'|'text' }, widths: [..] }]
function xlsxBuild(sheets) {
    const enc = new TextEncoder();
    const safeName = (n, i) => (String(n || 'Sheet' + (i + 1)).replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31)) || 'Sheet' + (i + 1);
    const names = sheets.map((s, i) => safeName(s.name, i));
    const navy = 'FF1B365D';
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0&quot;%&quot;"/></numFmts>
<fonts count="5">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="15"/><color rgb="${navy}"/><name val="Calibri"/></font>
<font><i/><sz val="10"/><color rgb="FF6B7785"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="${navy}"/><name val="Calibri"/></font>
</fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${navy}"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5FB"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFBFC9D9"/></left><right style="thin"><color rgb="FFBFC9D9"/></right><top style="thin"><color rgb="FFBFC9D9"/></top><bottom style="thin"><color rgb="FFBFC9D9"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="49" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
    const sheetXml = (sh, idx) => {
        const headers = sh.headers || [], rows = sh.rows || [], nCols = Math.max(headers.length, ...rows.map(r => r.length), 1);
        const fmts = sh.formats || {};
        const widths = [];
        for (let c = 0; c < nCols; c++) {
            if (sh.widths && sh.widths[c]) { widths.push(sh.widths[c]); continue; }
            let w = String(headers[c] == null ? '' : headers[c]).length + 2;
            rows.forEach(r => { const v = r[c]; const len = v == null ? 0 : String(typeof v === 'number' ? v.toFixed(2) : v).split('\n').reduce((m, l) => Math.max(m, l.length), 0); if (len + 2 > w) w = len + 2; });
            widths.push(Math.min(48, Math.max(11, w)));
        }
        const hasTitle = !!sh.title;
        const headerRow = hasTitle ? 4 : 1;
        let xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"${idx === 0 ? ' tabSelected="1"' : ''}><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>`;
        let r = 1;
        if (hasTitle) {
            xml += `<row r="1" ht="26" customHeight="1"><c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(sh.title)}</t></is></c></row>`;
            xml += `<row r="2"><c r="A2" s="2" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(sh.subtitle || '')}</t></is></c></row>`;
            xml += `<row r="3" ht="6" customHeight="1"/>`;
            r = 4;
        }
        xml += `<row r="${r}" ht="24" customHeight="1">${headers.map((h, c) => `<c r="${xlsxCol(c)}${r}" s="3" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(h)}</t></is></c>`).join('')}</row>`;
        rows.forEach((row, ri) => {
            r++;
            xml += `<row r="${r}">`;
            for (let c = 0; c < nCols; c++) {
                const v = row[c]; const ref = xlsxCol(c) + r; const f = fmts[c];
                if (v == null || v === '') { xml += `<c r="${ref}" s="${f === 'text' ? 4 : 9}"/>`; continue; }
                if (typeof v === 'number' && isFinite(v) && f !== 'text') {
                    xml += `<c r="${ref}" s="${f === 'money' ? 6 : f === 'percent' ? 7 : 5}"><v>${v}</v></c>`;
                } else {
                    xml += `<c r="${ref}" s="${f === 'text' ? 4 : 9}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
                }
            }
            xml += `</row>`;
        });
        const lastRow = Math.max(r, headerRow);
        xml += `</sheetData>`;
        if (rows.length) xml += `<autoFilter ref="A${headerRow}:${xlsxCol(nCols - 1)}${lastRow}"/>`;
        if (hasTitle && nCols > 1) xml += `<mergeCells count="2"><mergeCell ref="A1:${xlsxCol(Math.min(nCols - 1, 7))}1"/><mergeCell ref="A2:${xlsxCol(Math.min(nCols - 1, 7))}2"/></mergeCells>`;
        xml += `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${nCols > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L${xmlEsc(sh.footer || '')}&amp;R&amp;P / &amp;N</oddFooter></headerFooter></worksheet>`;
        return { xml, headerRow, lastRow, nCols };
    };
    const built = sheets.map(sheetXml);
    const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews>
<sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
<definedNames>${built.map((b, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xmlEsc(names[i])}'!$${b.headerRow}:$${b.headerRow}</definedName>` + (sheets[i].rows && sheets[i].rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlEsc(names[i])}'!$A$${b.headerRow}:$${xlsxCol(b.nCols - 1)}$${b.lastRow}</definedName>` : '')).join('')}</definedNames></workbook>`;
    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((n, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const files = [
        { name: '[Content_Types].xml', data: enc.encode(ct) }, { name: '_rels/.rels', data: enc.encode(rels) },
        { name: 'xl/workbook.xml', data: enc.encode(wb) }, { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
        { name: 'xl/styles.xml', data: enc.encode(styles) },
        ...built.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(b.xml) }))
    ];
    return zipStore(files);
}

function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ----- reading -----
async function __inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function unzipEntries(buffer) {
    const u8 = new Uint8Array(buffer), dv = new DataView(buffer);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('This is not a valid Excel (.xlsx) file.');
    const total = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder(), entries = {};
    for (let i = 0; i < total; i++) {
        if (dv.getUint32(p, true) !== 0x02014b50) break;
        const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
        const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
        entries[name] = { method, csize, lho };
        p += 46 + nlen + elen + clen;
    }
    const read = async (name) => {
        const e = entries[name]; if (!e) return null;
        const nlen = dv.getUint16(e.lho + 26, true), elen = dv.getUint16(e.lho + 28, true);
        const start = e.lho + 30 + nlen + elen;
        const raw = u8.subarray(start, start + e.csize);
        return dec.decode(e.method === 0 ? raw : await __inflateRaw(raw));
    };
    return { names: Object.keys(entries), read };
}
function xlsxColIndex(ref) { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }

// returns an array of rows (arrays of strings/numbers) from the FIRST sheet
async function xlsxRead(buffer) {
    const zip = await unzipEntries(buffer);
    const parse = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const wbXml = await zip.read('xl/workbook.xml');
    if (!wbXml) throw new Error('This is not a valid Excel (.xlsx) file.');
    const wb = parse(wbXml);
    const firstSheet = wb.getElementsByTagName('sheet')[0];
    const rid = firstSheet && (firstSheet.getAttribute('r:id') || firstSheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    let target = 'worksheets/sheet1.xml';
    const relsXml = await zip.read('xl/_rels/workbook.xml.rels');
    if (relsXml && rid) {
        [...parse(relsXml).getElementsByTagName('Relationship')].forEach(r => { if (r.getAttribute('Id') === rid) target = r.getAttribute('Target'); });
    }
    const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const shared = [];
    const ssXml = await zip.read('xl/sharedStrings.xml');
    if (ssXml) [...parse(ssXml).getElementsByTagName('si')].forEach(si => shared.push([...si.getElementsByTagName('t')].map(t => t.textContent).join('')));
    const shXml = await zip.read(path);
    if (!shXml) throw new Error('Could not find the first sheet in this file.');
    const rows = [];
    [...parse(shXml).getElementsByTagName('row')].forEach(row => {
        const arr = [];
        [...row.getElementsByTagName('c')].forEach(c => {
            const idx = xlsxColIndex(c.getAttribute('r') || 'A1'); const t = c.getAttribute('t');
            let v = '';
            if (t === 's') v = shared[parseInt((c.getElementsByTagName('v')[0] || {}).textContent, 10)] || '';
            else if (t === 'inlineStr') v = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
            else { const ve = c.getElementsByTagName('v')[0]; v = ve ? ve.textContent : ''; if (t !== 'str' && t !== 'b' && v !== '' && !isNaN(Number(v))) v = Number(v); }
            while (arr.length < idx) arr.push('');
            arr[idx] = v;
        });
        rows.push(arr);
    });
    return rows;
}

function parseCsv(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
        else if (ch === '"') q = true;
        else if (ch === delim) { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
        else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
}

async function readSpreadsheetFile(file) {
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.csv') || name.endsWith('.txt')) return parseCsv(await file.text());
    if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return xlsxRead(await file.arrayBuffer());
    throw new Error('Please upload an Excel (.xlsx) or CSV file.');
}

// ---------- Terms and academic years ----------
const DEFAULT_TERM_NAMES = ['Term 1', 'Term 2', 'Term 3'];

function termNamesOf(st) { return (st && Array.isArray(st.term_names) && st.term_names.length) ? st.term_names : DEFAULT_TERM_NAMES; }

// "2026-T2" style key for the term the school is in right now
function currentPeriodKey(st) {
    st = st || {};
    const names = termNamesOf(st), now = new Date();
    let y = parseInt(st.current_year, 10), t = parseInt(st.current_term, 10);
    if (!y) y = now.getFullYear();
    if (!t || t < 1 || t > names.length) t = Math.min(names.length, Math.floor(now.getMonth() / (12 / names.length)) + 1);
    return y + '-T' + t;
}

function periodLabel(key, st) {
    if (!key) return '';
    if (key === 'all') return 'All terms';
    if (/^\d{4}$/.test(key)) return 'Whole year ' + key;
    const m = /^(\d{4})-T(\d+)$/.exec(key);
    if (!m) return key;
    return (termNamesOf(st)[parseInt(m[2], 10) - 1] || ('Term ' + m[2])) + ' ' + m[1];
}

// Records saved before terms existed have no term: they count as the current term until the admin assigns them
function periodMatches(recPeriod, selected, current) {
    const rp = recPeriod || current;
    if (!selected || selected === 'all') return true;
    if (/^\d{4}$/.test(selected)) return rp.startsWith(selected + '-');
    return rp === selected;
}

function periodOptions(st, opts = {}) {
    const names = termNamesOf(st), cur = currentPeriodKey(st), cy = parseInt(cur.slice(0, 4), 10);
    const out = [];
    const add = (k, l) => { if (!out.some(o => o.key === k)) out.push({ key: k, label: l || periodLabel(k, st) }); };
    add(cur, periodLabel(cur, st) + ' (current)');
    for (let t = 1; t <= names.length; t++) add(cy + '-T' + t);
    if (opts.wholeYear) add(String(cy), 'Whole year ' + cy);
    for (let t = 1; t <= names.length; t++) add((cy - 1) + '-T' + t);
    if (opts.wholeYear) add(String(cy - 1), 'Whole year ' + (cy - 1));
    (opts.extra || []).forEach(k => { if (k && /^\d{4}-T\d+$/.test(k)) add(k); });
    if (opts.all) add('all', 'All terms');
    return out;
}

function periodSelectHtml(id, st, selected, opts) {
    return `<select id="${id}" class="form-control" style="font-family: var(--font-main);">${periodOptions(st, opts).map(o => `<option value="${escapeHtml(o.key)}" ${o.key === selected ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}</select>`;
}

// ---------- Weighted marks (e.g. Tests 40% + Exams 60%) ----------
const DEFAULT_ASSESSMENT_TYPES = [{ name: 'Assessment', weight: 100 }];

function assessmentTypesOf(st) {
    const t = st && Array.isArray(st.assessment_types) ? st.assessment_types.filter(x => x && x.name && Number(x.weight) > 0) : [];
    return t.length ? t : DEFAULT_ASSESSMENT_TYPES;
}

// marks: [{ mark, type }]. Each type is averaged, then the types are combined by weight.
// Types with no marks yet are left out and the weights re-balance. Untyped (older) marks count as the first type.
function weightedSubjectAverage(marks, types) {
    types = types || window.__assessTypes || DEFAULT_ASSESSMENT_TYPES;
    const first = types[0].name, groups = {};
    marks.forEach(m => { const t = types.some(x => x.name === m.type) ? m.type : first; (groups[t] = groups[t] || []).push(Number(m.mark)); });
    let sum = 0, wsum = 0;
    types.forEach(t => { if (groups[t.name]) { sum += averageOf(groups[t.name]) * Number(t.weight); wsum += Number(t.weight); } });
    return wsum ? sum / wsum : 0;
}

function typeBreakdown(marks, types) {
    types = types || window.__assessTypes || DEFAULT_ASSESSMENT_TYPES;
    const first = types[0].name, groups = {};
    marks.forEach(m => { const t = types.some(x => x.name === m.type) ? m.type : first; (groups[t] = groups[t] || []).push(Number(m.mark)); });
    return types.filter(t => groups[t.name]).map(t => ({ type: t.name, weight: Number(t.weight), avg: Math.round(averageOf(groups[t.name])), n: groups[t.name].length }));
}

// average of the subject averages, each subject weighted by assessment type
function weightedOverall(marks, types) {
    const by = {};
    marks.forEach(m => { (by[m.subject] = by[m.subject] || []).push(m); });
    const avgs = Object.values(by).map(list => weightedSubjectAverage(list, types));
    return avgs.length ? averageOf(avgs) : 0;
}

function isActiveStudent(u) { return u && u.role === 'student' && (u.status || 'approved') === 'approved'; }

// ---------- Gallery pictures: a small preview is shown in lists, the full photo loads when opened ----------
function makeThumbnail(dataUrl, maxSide = 640, q = 0.72) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Could not read that picture.'));
        img.onload = () => {
            const r = Math.min(1, maxSide / Math.max(img.width, img.height));
            const w = Math.round(img.width * r), h = Math.round(img.height * r);
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const x = c.getContext('2d');
            x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
            x.drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL('image/jpeg', q));
        };
        img.src = dataUrl;
    });
}

window.openGalleryPhoto = async function(id, title) {
    const item = (window.__galleryItems || []).find(g => g.id === id) || {};
    const preview = item.thumbUrl || item.imageUrl || '';
    openLightboxModal(preview, title || item.title || '');
    if (item.thumbUrl) {
        try {
            const full = await dbService.getGalleryFull(id);
            const el = document.querySelector('#lightbox-overlay img, .lightbox-img, #lightbox-img');
            if (full && el) el.src = full;
        } catch (e) { /* the preview stays */ }
    }
};

// Admin notification address comes from Admin > Settings (never hard-coded)
async function getAdminNotifyEmail() {
    try {
        const st = await dbService.getSiteSettings();
        return st.emailjs_recipient || st.email || '';
    } catch (e) { return ''; }
}

// Keep brand name/motto in sync with the cloud settings
// ====================================
// EDITABLE PAGE TEXT, IMAGES AND COLOURS (Admin > Site Look & Text)
// Every default below is the wording the site always had. An empty field in the editor means "use this".
// ====================================
const PAGE_TEXT = [
    { g: 'Home page', k: 'hero_btn1', l: 'Main button', d: 'Apply for Admission' },
    { g: 'Home page', k: 'hero_btn2', l: 'Second button', d: 'Discover Our Story' },
    { g: 'Home page', k: 'hero_btn3', l: 'Third button', d: 'Portal Login' },
    { g: 'Home page', k: 'tile1_title', l: 'Quick link 1 title', d: 'Admissions' },
    { g: 'Home page', k: 'tile1_text', l: 'Quick link 1 text', d: 'Apply online and track your application.' },
    { g: 'Home page', k: 'tile2_title', l: 'Quick link 2 title', d: 'Our Classes' },
    { g: 'Home page', k: 'tile2_text', l: 'Quick link 2 text', d: 'See subjects, teachers and schedules.' },
    { g: 'Home page', k: 'tile3_title', l: 'Quick link 3 title', d: 'Portal Login' },
    { g: 'Home page', k: 'tile3_text', l: 'Quick link 3 text', d: 'Students, parents and teachers sign in here.' },
    { g: 'Home page', k: 'tile4_title', l: 'Quick link 4 title', d: 'School News' },
    { g: 'Home page', k: 'tile4_text', l: 'Quick link 4 text', d: 'Notices, events and announcements.' },
    { g: 'Home page', k: 'why_heading', l: 'Heading above the three cards (empty = "Why Choose" + school name)', d: '' },
    { g: 'Bottom banner (every page)', k: 'cta_text', l: 'Banner sentence', d: 'Ready to take the next step? Join us and start learning with confidence.' },
    { g: 'Bottom banner (every page)', k: 'cta_btn', l: 'Banner button', d: 'Application Form' },
    { g: 'About page', k: 'about_mission', l: 'Mission heading', d: 'Our Mission' },
    { g: 'About page', k: 'about_vision', l: 'Vision heading', d: 'Our Vision' },
    { g: 'About page', k: 'about_values', l: 'Values heading', d: 'Core Values' },
    { g: 'About page', k: 'principal_title', l: 'Principal job title', d: 'Director & Principal' },
    { g: 'About page', k: 'principal_heading', l: 'Principal message heading', d: 'Welcome from the Principal' },
    { g: 'About page', k: 'educators_heading', l: 'Teachers heading', d: 'Meet Our Educator Team' },
    { g: 'About page', k: 'educators_intro', l: 'Teachers introduction', d: 'Qualified instructors passionate about academic mentorship and subject clarity.' },
    { g: 'About page', k: 'photos_heading', l: 'Photo section heading', d: 'School Photo Highlights' },
    { g: 'About page', k: 'photos_link', l: 'Photo gallery link', d: 'View Full Photo Gallery →' },
    { g: 'Gallery page', k: 'gallery_title', l: 'Page heading', d: 'School Photo Gallery' },
    { g: 'Gallery page', k: 'gallery_intro', l: 'Introduction', d: 'Explore our tutorial campus, science labs, classrooms, and student events.' },
    { g: 'News page', k: 'news_title', l: 'Page heading', d: 'School Announcements' },
    { g: 'Contact page', k: 'contact_title', l: 'Page heading', d: 'Contact & Inquiries' },
    { g: 'Contact page', k: 'contact_intro', l: 'Introduction', d: 'Get in touch with our admissions and administrative office. We reply directly via email and phone.' },
    { g: 'Admissions steps', k: 'step1_title', l: 'Step 1 title', d: 'Submit Application' },
    { g: 'Admissions steps', k: 'step1_text', l: 'Step 1 text', d: 'Fill out the online parent/learner form below with contact and academic details.' },
    { g: 'Admissions steps', k: 'step2_title', l: 'Step 2 title', d: 'Review & Verification' },
    { g: 'Admissions steps', k: 'step2_text', l: 'Step 2 text', d: 'Our academic board reviews the previous school report cards and subject choices.' },
    { g: 'Admissions steps', k: 'step3_title', l: 'Step 3 title', d: 'Diagnostic Session' },
    { g: 'Admissions steps', k: 'step3_text', l: 'Step 3 text', d: 'Learner attends a brief diagnostic assessment to pinpoint conceptual gaps.' },
    { g: 'Admissions steps', k: 'step4_title', l: 'Step 4 title', d: 'Enrolment & Portal Access' },
    { g: 'Admissions steps', k: 'step4_text', l: 'Step 4 text', d: 'Official student ID assigned, fee schedule issued, and portal dashboard activated.' }
];
const PAGE_TEXT_DEFAULTS = {};
PAGE_TEXT.forEach(x => { PAGE_TEXT_DEFAULTS[x.k] = x.d; });
const SOCIAL_LINKS = [
    { k: 'social_facebook', icon: 'fa-facebook-f', label: 'Facebook', ph: 'https://facebook.com/yourschool' },
    { k: 'social_whatsapp', icon: 'fa-whatsapp', label: 'WhatsApp', ph: 'Number with country code, e.g. 26659000000' },
    { k: 'social_instagram', icon: 'fa-instagram', label: 'Instagram', ph: 'https://instagram.com/yourschool' },
    { k: 'social_youtube', icon: 'fa-youtube', label: 'YouTube', ph: 'https://youtube.com/@yourschool' },
    { k: 'social_tiktok', icon: 'fa-tiktok', label: 'TikTok', ph: 'https://tiktok.com/@yourschool' }
];
// raw text (for textContent) and escaped text (for HTML templates)
function pageRaw(st, key, fallback) {
    const v = st && st.page_text && st.page_text[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    return fallback !== undefined ? fallback : (PAGE_TEXT_DEFAULTS[key] || '');
}
function pageTxt(st, key, fallback) { return escapeHtml(pageRaw(st, key, fallback)); }
function socialHref(key, v) {
    v = String(v || '').trim();
    if (!v) return '';
    if (key === 'social_whatsapp') { const d = v.replace(/\D/g, ''); return d ? 'https://wa.me/' + d : ''; }
    return /^https?:\/\//i.test(v) ? v : '';
}
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

// The logo / hero / principal pictures live in their own small documents (site_settings/img_logo ...)
// so the settings document stays tiny. Settings only remember a has_logo / has_hero / has_principal flag.
let __siteLogoUrl = '';
async function getSiteLogoUrl(st) {
    if (!st || !st.has_logo) return 'images/logo.jpg';
    if (__siteLogoUrl) return __siteLogoUrl;
    const d = await dbService.getSiteImage('logo');
    __siteLogoUrl = d || 'images/logo.jpg';
    return __siteLogoUrl;
}
function applySiteLogo(st) {
    getSiteLogoUrl(st).then(url => {
        const n = document.getElementById('nav-logo'), f = document.getElementById('footer-logo');
        if (n) n.src = url;
        if (f) f.src = url;
        const ic = document.querySelector('link[rel="icon"]');
        if (ic && st && st.has_logo) ic.href = url;
    }).catch(() => {});
}

function applyBrandFromSettings(st) {
    if (!st) return;
    window.__assessTypes = assessmentTypesOf(st);
    if (st.school_name) APP_CONFIG.SCHOOL_NAME = st.school_name;
    if (st.motto) APP_CONFIG.SCHOOL_MOTTO = st.motto;
    try {
        const navName = document.getElementById('nav-school-name');
        if (navName && st.school_name) navName.textContent = st.school_name;
        const navTag = document.getElementById('nav-tagline');
        if (navTag && st.tagline) navTag.textContent = st.tagline;
        if (st.school_name) document.title = st.school_name + (st.motto ? ' | ' + st.motto : '');
        const rs = document.documentElement.style;
        if (HEX_COLOUR.test(st.color_primary || '')) { rs.setProperty('--primary-blue', st.color_primary); rs.setProperty('--navy', st.color_primary); }
        else { rs.removeProperty('--primary-blue'); rs.removeProperty('--navy'); }
        if (HEX_COLOUR.test(st.color_accent || '')) { rs.setProperty('--primary-orange', st.color_accent); rs.setProperty('--accent', st.color_accent); }
        else { rs.removeProperty('--primary-orange'); rs.removeProperty('--accent'); }
        if (!st.has_logo) __siteLogoUrl = '';
        applySiteLogo(st);
    } catch (e) {}
}

// Universal Email Notification Dispatcher (EmailJS SDK + 1-Click Mailto Link)
async function sendEmailNotification({ toEmail, subject, bodyText, templateParams = {} }) {
    let settings = {};
    try {
        settings = (await dbService.getSiteSettings()) || {};
    } catch(e) {}

    const serviceId = settings.emailjs_service_id || APP_CONFIG.EMAILJS.serviceId;
    const templateId = settings.emailjs_template_id || APP_CONFIG.EMAILJS.templateId;
    const publicKey = settings.emailjs_public_key || APP_CONFIG.EMAILJS.publicKey;
    const recipient = toEmail || settings.email || settings.emailjs_recipient || APP_CONFIG.EMAILJS.recipientEmail;

    let emailJsSent = false;
    if (typeof emailjs !== 'undefined' && serviceId && templateId && publicKey && !publicKey.includes('PASTE_YOUR')) {
        try {
            emailjs.init(publicKey);
            await emailjs.send(serviceId, templateId, {
                to_email: recipient,
                subject: subject,
                message: bodyText,
                ...templateParams
            });
            emailJsSent = true;
            console.log("EmailJS notification successfully dispatched!");
        } catch (err) {
            console.warn("EmailJS dispatch failed, fallback to mailto link:", err);
        }
    }

    const mailtoUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
    return { emailJsSent, mailtoUrl, recipient };
}

// ====================================
// FIREBASE CONFIGURATION
// ====================================
const firebaseConfig = {
  apiKey: "AIzaSyA8EUFhcS7AO1IwbVkLmzTV197iXVTZLMI",
  authDomain: "lefa-lerotholi--portal.firebaseapp.com",
  projectId: "lefa-lerotholi--portal",
  storageBucket: "lefa-lerotholi--portal.firebasestorage.app",
  messagingSenderId: "498486520429",
  appId: "1:498486520429:web:c1e515b19f691812026d64",
  measurementId: "G-JDDEQFEC00"
};

// Detect active demo session before Firebase initialization to prevent network hangs on mock CRUD tasks
const forceDemoMode = safeStorage.getItem('lefa_force_demo') === 'true';
const activeSession = JSON.parse(safeStorage.getItem('lefa_active_session'));
const isDemoSession = forceDemoMode || (activeSession && !activeSession.uid);

let app, auth, db;
let isFirebaseConfigured = APP_CONFIG.ENABLE_DEMO_MODE ? (!forceDemoMode && firebaseConfig.apiKey !== "YOUR_API_KEY_HERE" && typeof firebase !== 'undefined' && !isDemoSession) : (typeof firebase !== 'undefined');

if (isFirebaseConfigured) {
    try {
        app = firebase.initializeApp(firebaseConfig);
        auth = firebase.auth();
        db = firebase.firestore();
        try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) {}
        console.log("Firebase initialized successfully in workspace portal!");
    } catch (error) {
        console.error("Firebase Init Error (Using Offline Mode):", error);
        isFirebaseConfigured = false;
    }
}

// Global User State
let currentUser = null;
let userRole = null; 

// ====================================
// LOCAL STORAGE MOCK DATABASE (OFFLINE FALLBACK)
// ====================================
const DEFAULT_DATABASE = {
    users: [],
    teachers: [],
    fee_structures: [],   // fees are created in Admin > Fees & Invoices (stored in the cloud)
    invoices_list: [],
    payments: [],
    attendance_records: [],
    announcements: [],
    assignments: [],
    grades: [],
    children: {},
    invoices: {},
    schedules: {
        student: {},
        teacher: {}
    },
    absences: [],
    site_settings: {
        school_name: APP_CONFIG.SCHOOL_NAME,
        motto: APP_CONFIG.SCHOOL_MOTTO,
        currency: "M",
        address: "",
        email: "",
        phone: "",
        about: "Marakabei Lerotholi Academy (popularly known as the **University of Life**) is a premier academic institution offering comprehensive, highly-structured tutoring support to students. Our goal is to empower learners to bridge concept gaps, pass final exams, and achieve their lifelong aspirations through conceptual tutoring in core STEM, commercial, and language disciplines.",
        mission: "To cultivate intellectual curiosity, academic rigor, and moral resilience in every learner through personalized conceptual instruction and dedicated mentorship.",
        vision: "To be Lesotho's premier academic center for primary and secondary tutoring, preparing students for university success and global leadership.",
        values: "Excellence, Integrity, Conceptual Mastery, Dedication, Inclusivity",
        principal_name: "",
        principal_message: "At Marakabei Lerotholi Academy, we believe that every student possesses unlimited potential when given the right guidance, clear concepts, and disciplined practice. Welcome to the University of Life.",
        subjects: ["Mathematics", "Physical Science", "Biology", "Chemistry", "English Language", "Accounting", "Economics", "Geography", "Development Studies (DS)", "Sesotho"],
        grade_levels: ["Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12"],
        admissions_open: true,
        admissions_intake: "",
        admissions_instructions: "Applications are open for all grades and tutorial sessions. Complete the online form below. A student reference number will be generated immediately.",
        mopay_proxy_url: "",
        emailjs_public_key: "",
        emailjs_service_id: "",
        emailjs_template_id: "",
        emailjs_recipient: "",
        classes_intro: "",
        subject_details: {},
        term_total_days: 50,         // school days in a term (used for the attendance %)
        trial_exams_enabled: true,   // MASTER switch for everything trial-exam related
        show_trial_banner: true,
        trial_banner_title: "TRIAL EXAMS IN PROGRESS",
        trial_banner_msg: "Mock/Trial examinations are currently underway for candidates.",
        trial_banner_date: ""
    },
    admissions: [],
    contact_submissions: [],
    messages: [],
    resources: [],
    forums: [],
    trial_exams: [],
    trial_exam_results: [],
    payment_methods: [],
    gallery: []
};

// Database Accessors
function getLocalDB() {
    let local = safeStorage.getItem('lefa_portal_db');
    let dbData = null;
    if (local) {
        try {
            dbData = JSON.parse(local);
        } catch (e) {
            dbData = null;
        }
    }
    
    // Auto-migrate: If DB is empty, corrupted, or missing core schema, populate defaults
    if (!dbData || !dbData.payment_methods || !dbData.gallery) {
        dbData = DEFAULT_DATABASE;
        safeStorage.setItem('lefa_portal_db', JSON.stringify(dbData));
        console.log("Local database migrated and repaired to latest schema!");
    } else {
        if (!dbData.payment_methods) dbData.payment_methods = DEFAULT_DATABASE.payment_methods;
        if (!dbData.gallery) dbData.gallery = DEFAULT_DATABASE.gallery;
        if (!dbData.fee_structures) dbData.fee_structures = DEFAULT_DATABASE.fee_structures;
        if (!dbData.trial_exams) dbData.trial_exams = DEFAULT_DATABASE.trial_exams;
        if (!dbData.trial_exam_results) dbData.trial_exam_results = DEFAULT_DATABASE.trial_exam_results;
        if (!dbData.invoices_list) dbData.invoices_list = [];
        if (!dbData.payments) dbData.payments = [];
        if (!dbData.teachers) dbData.teachers = [];
        if (!dbData.users) dbData.users = [];
        if (!dbData.admissions) dbData.admissions = [];
        if (!dbData.contact_submissions) dbData.contact_submissions = [];
        if (!dbData.site_settings) dbData.site_settings = DEFAULT_DATABASE.site_settings;
        else {
            for (const key in DEFAULT_DATABASE.site_settings) {
                if (dbData.site_settings[key] === undefined) {
                    dbData.site_settings[key] = DEFAULT_DATABASE.site_settings[key];
                }
            }
        }
        dbData.users.forEach(u => {
            if (!u.status) u.status = 'approved';
            if (u.amountPaid === undefined) u.amountPaid = 0;
            if (u.amountOwed === undefined) u.amountOwed = 0;
        });
        saveLocalDB(dbData);
    }
    return dbData;
}

function saveLocalDB(dbData) {
    safeStorage.setItem('lefa_portal_db', JSON.stringify(dbData));
}

// Session Accessors
function getLocalSession() {
    return JSON.parse(safeStorage.getItem('lefa_active_session'));
}

function setLocalSession(user) {
    if (window.__clearDataCache) window.__clearDataCache();
    safeStorage.setItem('lefa_active_session', JSON.stringify(user));
}

function clearLocalSession() {
    if (window.__clearDataCache) window.__clearDataCache();
    safeStorage.removeItem('lefa_active_session');
}

window.forgotPasswordFlow = async function() {
    const el = document.getElementById('emailInput') || document.getElementById('loginEmail') || document.querySelector('input[type="email"]');
    const email = el ? el.value.trim() : '';
    if (!email) { showToast("Type your email address in the box first, then press 'Forgot your password?'.", "error"); return; }
    try {
        await auth.sendPasswordResetEmail(email);
        showToast("If that email has an account, a reset link is on its way.", "success");
    } catch (e) {
        showToast("Could not send the reset email: " + (e.code || e.message), "error");
    }
};

window.resetLocalDBFlow = function() {
    safeStorage.clear();
    alert('Local database repaired and fresh seeds loaded! The page will now reload.');
    location.reload();
};

window.toggleForceDemoModeFlow = function() {
    const current = safeStorage.getItem('lefa_force_demo') === 'true';
    safeStorage.setItem('lefa_force_demo', !current);
    showToast("Switching portal authentication mode...", "info");
    setTimeout(() => {
        location.reload();
    }, 800);
};

// Helper to get initials for avatar bubble fallback
function getAvatarInitials(name) {
    if (!name) return "?";
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
}

// ====================================
// TOAST ALERTS SYSTEM
// ====================================
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let iconClass = 'fa-info-circle';
    if (type === 'success') iconClass = 'fa-check-circle';
    if (type === 'error') iconClass = 'fa-exclamation-circle';
    
    toast.innerHTML = `
        <i class="fas ${iconClass} toast-icon"></i>
        <div class="toast-content" style="font-weight: 600;">${message}</div>
    `;
    
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.classList.add('show');
    }, 50);
    
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.remove();
        }, 400);
    }, 3500);
}

// ====================================
// HYBRID DATABASE AND STATE ENGINE (Firestore / Local Storage)
// ====================================
const dbService = {
    // 1. Announcements Operations (Firestore: announcements)
    async getAnnouncements() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("announcements").get();
                const list = [];
                snapshot.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
                list.sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || '')));
                const cache = getLocalDB(); cache.announcements = list; saveLocalDB(cache);
                return list;
            } catch (e) {
                console.error("Firestore announcements fetch failed:", e);
            }
        }
        return getLocalDB().announcements || [];
    },

    async addAnnouncement(ann) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("announcements").add({
                    title: ann.title,
                    type: ann.type,
                    date: ann.date,
                    author: ann.author,
                    content: ann.content,
                    createdAt: new Date().toISOString()
                });
                return true;
            } catch (e) { dbService._cloudFail("publish the announcement", e); return false; }
        }
        const local = getLocalDB();
        if (!local.announcements) local.announcements = [];
        local.announcements.unshift({ id: 'ann-' + Date.now(), ...ann });
        saveLocalDB(local);
        return true;
    },

    async updateAnnouncement(id, changes) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("announcements").doc(id).update({ ...changes, editedAt: new Date().toISOString() });
                return true;
            } catch (e) { dbService._cloudFail("save the announcement", e); return false; }
        }
        const local = getLocalDB();
        const item = (local.announcements || []).find(a => a.id === id);
        if (item) { Object.assign(item, changes); saveLocalDB(local); }
        return true;
    },

    async deleteAnnouncement(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("announcements").doc(id).delete();
            } catch (e) { dbService._cloudFail("delete the announcement", e); return false; }
        }
        const local = getLocalDB();
        local.announcements = (local.announcements || []).filter(ann => ann.id !== id);
        saveLocalDB(local);
        return true;
    },

    // 2. Homework Assignments Operations (Firestore: assignments)
    async getAssignments(username) {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("assignments").where("student", "==", username).get();
                const list = [];
                snapshot.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore assignments fetch failed:", e); }
        }
        return getLocalDB().assignments.filter(a => a.student === username);
    },

    async getAllAssignments() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("assignments").get();
                const list = [];
                snapshot.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore assignments fetch failed:", e); }
        }
        return getLocalDB().assignments || [];
    },

    async submitAssignment(id, fileData, fileName = '', fileSize = 0, studentNotes = '') {
        const updateData = {
            status: 'submitted',
            submissionFile: fileData,
            fileName: fileName || 'homework_submission.pdf',
            fileSize: fileSize || (typeof fileData === 'string' ? fileData.length : 0),
            studentNotes: studentNotes || '',
            submittedAt: new Date().toISOString()
        };
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("assignments").doc(id).update(updateData);
                return true;
            } catch (e) { dbService._cloudFail("turn in your homework", e); return false; }
        }
        const local = getLocalDB();
        const asg = local.assignments.find(a => a.id === id);
        if (asg) { Object.assign(asg, updateData); saveLocalDB(local); }
        return true;
    },

    async getSubmittedAssignments() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("assignments").where("status", "==", "submitted").get();
                const list = [];
                snapshot.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
                return list;
            } catch (e) { console.error("Firestore submitted work fetch failed:", e); }
        }
        return getLocalDB().assignments.filter(a => a.status === 'submitted');
    },

    async gradeAssignment(id, grade, feedback) {
        if (isFirebaseConfigured && db) {
            try {
                const before = await db.collection("assignments").doc(id).get();
                await db.collection("assignments").doc(id).update({
                    status: 'graded', grade: grade, feedback: feedback, gradedAt: new Date().toISOString()
                });
                if (before.exists) dbService._notifyStudent(before.data().student, { type: 'homework', text: `Homework graded: ${before.data().title} - ${grade}`, tab: 'overview' });
                return true;
            } catch (e) { dbService._cloudFail("save the grade", e); return false; }
        }
        const local = getLocalDB();
        const asg = local.assignments.find(a => a.id === id);
        if (asg) { asg.status = 'graded'; asg.grade = grade; asg.feedback = feedback; saveLocalDB(local); }
        return true;
    },

    // asg may carry: attachment (data URL), attachmentName, attachmentSize, materialLink
    async addAssignment(asg) {
        const record = {
            student: asg.student,
            title: asg.title,
            subject: asg.subject,
            dueDate: asg.dueDate,
            status: 'pending',
            teacherId: (getLocalSession() || {}).uid || (getLocalSession() || {}).username || '',
            teacherName: (getLocalSession() || {}).name || '',
            grade: null,
            submissionFile: null,
            feedback: '',
            attachment: asg.attachment || null,
            attachmentName: asg.attachmentName || '',
            attachmentSize: asg.attachmentSize || 0,
            materialLink: asg.materialLink || '',
            createdAt: new Date().toISOString()
        };
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("assignments").add(record);
                dbService._notifyStudent(record.student, { type: 'homework', text: `New homework: ${record.title} (due ${record.dueDate})`, tab: 'overview' });
                return true;
            } catch (e) { dbService._cloudFail("send the homework", e); return false; }
        }
        const local = getLocalDB();
        local.assignments.push({ id: 'asg-' + Date.now(), ...record });
        saveLocalDB(local);
        return true;
    },

    async deleteAssignment(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("assignments").doc(id).delete();
            } catch (e) { dbService._cloudFail("recall the homework", e); return false; }
        }
        const local = getLocalDB();
        local.assignments = local.assignments.filter(a => a.id !== id);
        saveLocalDB(local);
        return true;
    },

    // 3. Dynamic Student Test Grades Operations
    async getStudentMarks(username) {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("grades").where("student", "==", username).get();
                if (!snapshot.empty) {
                    const marks = [];
                    snapshot.forEach(doc => {
                        marks.push({ id: doc.id, ...doc.data() });
                    });
                    return marks;
                }
            } catch (e) {
                console.error("Firestore student grades load failed:", e);
            }
        }
        return getLocalDB().grades.filter(g => g.student === username);
    },

    async getAllGrades() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("grades").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore grades load failed:", e); }
        }
        return getLocalDB().grades || [];
    },

    // ---------- In-app notifications (Firestore: notifications) ----------
    // recipients: array of user ids. n = { type, text, tab, tabs: { student: '...', parent: '...' } }
    async notify(recipients, n) {
        if (!(isFirebaseConfigured && db)) return;
        const sess = getLocalSession() || {};
        const ids = [...new Set((recipients || []).filter(Boolean))].filter(id => id !== (sess.uid || sess.username));
        for (const id of ids) {
            try {
                await db.collection("notifications").add({
                    user: id, from: sess.uid || sess.username || '', type: n.type || 'info',
                    text: String(n.text || '').slice(0, 280), tab: n.tab || 'overview', tabs: n.tabs || {},
                    read: false, createdAt: new Date().toISOString()
                });
            } catch (e) { console.warn("Could not send a notification:", e.code || e.message); }
        }
    },

    async _notifyStudent(studentUid, n) {
        if (!(isFirebaseConfigured && db)) return;
        let parents = [];
        try { const prof = await dbService.getUserProfile(studentUid); parents = (prof && prof.linkedParents) || []; } catch (e) {}
        await dbService.notify([studentUid, ...parents], n);
    },

    async _notifyAdmins(n) {
        if (!(isFirebaseConfigured && db)) return;
        try { const staff = await dbService.getStaffList(); await dbService.notify(staff.filter(x => x.role === 'admin').map(x => x.username), n); } catch (e) {}
    },

    async getNotifications(uid) {
        if (!(isFirebaseConfigured && db)) return [];
        try {
            const snap = await db.collection("notifications").where("user", "==", uid).get();
            const list = [];
            snap.forEach(d => list.push({ id: d.id, ...d.data() }));
            return dbService._sortNewest(list).slice(0, 25);
        } catch (e) { console.error("Firestore notifications load failed:", e); return []; }
    },

    async markNotificationsRead(ids) {
        if (!(isFirebaseConfigured && db)) return;
        for (const id of ids) { try { await db.collection("notifications").doc(id).update({ read: true }); } catch (e) {} }
    },

    // ---------- Automatic fee balances ----------
    async _adjustBalance(studentUid, owedDelta, paidDelta) {
        if (!(isFirebaseConfigured && db) || !studentUid) return;
        try {
            const ref = db.collection("users").doc(studentUid);
            await ref.update({
                amountOwed: firebase.firestore.FieldValue.increment(owedDelta),
                amountPaid: firebase.firestore.FieldValue.increment(paidDelta)
            });
            const snap = await ref.get();
            if (snap.exists && (snap.data().amountOwed || 0) < 0) await ref.update({ amountOwed: 0 });
        } catch (e) { console.warn("Could not update the balance automatically:", e.code || e.message); }
    },

    // Rebuild every learner's balance from the invoices (owed = unpaid invoices, paid = paid invoices)
    async recalculateBalances() {
        if (!(isFirebaseConfigured && db)) return 0;
        const invoices = await dbService.getAllInvoices();
        const users = ((await dbService.getAllUsers()) || []).filter(u => u.role === 'student');
        let n = 0;
        for (const u of users) {
            const mine = invoices.filter(i => i.student === u.username);
            const owed = mine.filter(i => i.status !== 'paid').reduce((a, i) => a + Number(i.amount || 0), 0);
            const paid = mine.filter(i => i.status === 'paid').reduce((a, i) => a + Number(i.amount || 0), 0);
            await db.collection("users").doc(u.username).update({ amountOwed: owed, amountPaid: paid });
            n++;
        }
        return n;
    },

    // ---- anonymous class statistics, so learners can see where they stand without seeing names ----
    _statKey(g) { return String([g.period || '', g.grade || '', g.subject || '', g.testName || '', g.date || ''].join('__')).replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 180); },

    async _writeStat(g) {
        if (!(isFirebaseConfigured && db)) return;
        try {
            await db.collection("test_stats").doc(dbService._statKey(g)).set(
                { subject: g.subject, testName: g.testName, date: g.date || '', period: g.period || '', grade: g.grade || '', type: g.type || '', marks: { [studentHash(g.student)]: Number(g.mark) } },
                { merge: true });
        } catch (e) { console.warn("Could not update class statistics:", e); }
    },

    async _removeStat(g) {
        if (!(isFirebaseConfigured && db)) return;
        try {
            await db.collection("test_stats").doc(dbService._statKey(g)).update({ ["marks." + studentHash(g.student)]: firebase.firestore.FieldValue.delete() });
        } catch (e) { console.warn("Could not update class statistics:", e); }
    },

    async getTestStats() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("test_stats").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return list;
            } catch (e) { console.error("Firestore class statistics load failed:", e); }
        }
        return [];
    },

    async rebuildTestStats() {
        if (!(isFirebaseConfigured && db)) return 0;
        const st = await dbService.getSiteSettings();
        const cur = currentPeriodKey(st);
        const grades = await dbService.getAllGrades();
        const users = (await dbService.getAllUsers()) || [];
        const gradeOf = id => ((users.find(u => u.username === id) || {}).grade) || '';
        const docs = {};
        grades.forEach(g => {
            const e = { ...g, period: g.period || cur, grade: g.grade || gradeOf(g.student) };
            const k = dbService._statKey(e);
            if (!docs[k]) docs[k] = { subject: e.subject, testName: e.testName, date: e.date || '', period: e.period, grade: e.grade, type: e.type || '', marks: {} };
            docs[k].marks[studentHash(e.student)] = Number(e.mark);
        });
        await dbService._deleteWhere("test_stats");
        for (const [k, v] of Object.entries(docs)) await db.collection("test_stats").doc(k).set(v);
        return Object.keys(docs).length;
    },

    async addStudentMark(markRecord) {
        const stNow = await dbService.getSiteSettings();
        let learnerGrade = markRecord.grade || '';
        if (!learnerGrade) { try { learnerGrade = ((await dbService.getUserProfile(markRecord.student)) || {}).grade || ''; } catch (e) {} }
        const sessM = getLocalSession() || {};
        const rec = {
            period: markRecord.period || currentPeriodKey(stNow),
            grade: learnerGrade,
            type: markRecord.type || assessmentTypesOf(stNow)[0].name,
            teacherId: sessM.uid || sessM.username || '',
            teacherName: sessM.name || '',
            student: markRecord.student,
            subject: markRecord.subject,
            testName: markRecord.testName,
            mark: parseInt(markRecord.mark),
            feedback: markRecord.feedback,
            date: markRecord.date,
            publishedBy: markRecord.publishedBy
        };
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("grades").add({ ...rec, createdAt: new Date().toISOString() });
                await dbService._writeStat(rec);
                dbService._notifyStudent(rec.student, { type: 'mark', text: `New mark: ${rec.subject} - ${rec.testName}: ${rec.mark}%`, tab: 'grades', tabs: { student: 'grades', parent: 'reports' } });
                return true;
            } catch (e) { dbService._cloudFail("publish the marks", e); return false; }
        }
        const local = getLocalDB();
        local.grades.push({ id: 'grd-' + Date.now(), ...rec });
        saveLocalDB(local);
        return true;
    },

    async deleteGradeMark(id) {
        if (isFirebaseConfigured && db) {
            try {
                const old = await db.collection("grades").doc(id).get();
                await db.collection("grades").doc(id).delete();
                if (old.exists) await dbService._removeStat(old.data());
            }
            catch (e) { dbService._cloudFail("delete the grade", e); return false; }
        }
        const local = getLocalDB();
        local.grades = local.grades.filter(g => g.id !== id);
        saveLocalDB(local);
        return true;
    },

    // 4. Site Content Settings (About Page & Contact Settings Editor)
    async getAboutContent() {
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("site_settings").doc("about").get();
                if (doc.exists) {
                    return doc.data().content;
                }
            } catch (e) {
                console.error("Firestore dynamic site content load failed:", e);
            }
        }
        return getLocalDB().site_settings.about;
    },

    async updateAboutContent(newContent, authorName) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("site_settings").doc("about").set({
                    content: newContent,
                    updatedAt: new Date().toISOString(),
                    updatedBy: authorName
                });
                return;
            } catch (e) {
                console.error("Firestore dynamic content write failed:", e);
            }
        }
        const local = getLocalDB();
        local.site_settings.about = newContent;
        saveLocalDB(local);
    },

    async getContactEmail() {
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("site_settings").doc("contact").get();
                if (doc.exists) {
                    return doc.data().email;
                }
            } catch (e) {
                console.error("Firestore dynamic contact email load failed:", e);
            }
        }
        return getLocalDB().site_settings.email || "";
    },

    async getContactPhone() {
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("site_settings").doc("contact").get();
                if (doc.exists) {
                    return doc.data().phone;
                }
            } catch (e) {
                console.error("Firestore dynamic contact phone load failed:", e);
            }
        }
        return getLocalDB().site_settings.phone || "";
    },

    async updateContactDetails(email, phone, authorName) {
        const local = getLocalDB();
        if (!local.site_settings) local.site_settings = {};
        local.site_settings.email = email;
        local.site_settings.phone = phone;
        saveLocalDB(local);

        if (isFirebaseConfigured && db) {
            try {
                await db.collection("site_settings").doc("contact").set({
                    email: email,
                    phone: phone,
                    updatedAt: new Date().toISOString(),
                    updatedBy: authorName
                });
            } catch (e) {
                console.error("Firestore dynamic contact details write failed:", e);
            }
        }
    },

    async updateStudentBalance(username, paidAmount, owedAmount) {
        const paid = parseFloat(paidAmount) || 0, owed = parseFloat(owedAmount) || 0;
        const local = getLocalDB();
        const user = (local.users || []).find(u => u.username === username);
        if (user) { user.amountPaid = paid; user.amountOwed = owed; saveLocalDB(local); }
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(username).update({ amountPaid: paid, amountOwed: owed });
            } catch (e) {
                console.error("Firestore user balance update error:", e);
                showToast("Cloud save FAILED: " + (e.code || e.message), "error");
                return false;
            }
        }
        return true;
    },

    // Admissions & Enrollment Applications API
    async getAdmissions() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("admissions").get();
                const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            } catch (e) {
                console.error("Firestore admissions fetch failed:", e);
            }
        }
        const local = getLocalDB();
        return (local.admissions || []).sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    },

    async submitAdmissionApplication(appData) {
        const id = appData.id || generateUniqueId('APP');
        const record = {
            id,
            refNumber: appData.refNumber || id,
            status: 'pending_review',
            createdAt: new Date().toISOString(),
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
            ...appData
        };

        if (isFirebaseConfigured && db) {
            try {
                await db.collection("admissions").doc(id).set(record);
                // a tiny public record so parents can follow progress with their reference number (no private details)
                const first = record.studentFirstName || String(record.studentName || '').split(' ')[0] || '';
                const last = record.studentLastName || '';
                await db.collection("admission_status").doc(record.refNumber).set({
                    refNumber: record.refNumber, status: 'pending_review',
                    studentName: (first + (last ? ' ' + last.charAt(0) + '.' : '')).trim(),
                    studentGrade: record.studentGrade || '', date: record.date, adminNotes: record.adminNotes || ''
                });
            } catch (e) {
                console.error("Firestore admissions submit error:", e);
                showToast("We could not send your application (" + (e.code || e.message) + "). Please try again.", "error");
                return null;
            }
        } else {
            const local = getLocalDB();
            if (!local.admissions) local.admissions = [];
            local.admissions.unshift(record);
            saveLocalDB(local);
        }
        return record;
    },

    // Each document is stored in pieces under admissions/{id}/documents (a record can hold about 1 MB)
    async uploadAdmissionDocuments(appId, docs) {
        if (!docs.length) return true;
        if (!(isFirebaseConfigured && db)) return true;
        try {
            const CHUNK = 700000;
            for (const d of docs) {
                const parts = Math.ceil(d.dataUrl.length / CHUNK);
                for (let i = 0; i < parts; i++) {
                    await db.collection("admissions").doc(appId).collection("documents").doc(d.key + '_' + String(i).padStart(2, '0')).set({
                        key: d.key, label: d.label, fileName: d.fileName, fileType: d.fileType || '', size: d.size,
                        part: i, parts, data: d.dataUrl.slice(i * CHUNK, (i + 1) * CHUNK)
                    });
                }
            }
            return true;
        } catch (e) { console.error("Admission documents upload failed:", e); return false; }
    },

    async getAdmissionDocument(appId, key) {
        if (isFirebaseConfigured && db) {
            const snap = await db.collection("admissions").doc(appId).collection("documents").where("key", "==", key).get();
            const parts = [];
            snap.forEach(d => parts.push(d.data()));
            if (!parts.length) throw new Error("Document not found.");
            parts.sort((a, b) => a.part - b.part);
            return { name: parts[0].fileName || key, dataUrl: parts.map(x => x.data).join('') };
        }
        throw new Error("Documents are only available online.");
    },

    async updateAdmissionStatus(appId, newStatus, adminNotes = '') {
        const local = getLocalDB();
        const app = (local.admissions || []).find(a => a.id === appId || a.refNumber === appId);
        if (app) {
            app.status = newStatus;
            if (adminNotes) app.adminNotes = adminNotes;
            app.updatedAt = new Date().toISOString();
            saveLocalDB(local);
        }
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("admissions").doc(appId).update({ status: newStatus, adminNotes: adminNotes, updatedAt: new Date().toISOString() });
                const snap = await db.collection("admissions").doc(appId).get();
                const ref = snap.exists && snap.data().refNumber ? snap.data().refNumber : appId;
                await db.collection("admission_status").doc(ref).set({ status: newStatus, adminNotes: adminNotes, updatedAt: new Date().toISOString() }, { merge: true });
            } catch (e) {
                dbService._cloudFail("update the application", e);
                return false;
            }
        }
        return true;
    },

    async getAdmissionByRef(ref) {
        if (!ref) return null;
        const query = ref.trim();
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("admission_status").doc(query).get();
                return doc.exists ? { id: doc.id, ...doc.data() } : null;
            } catch (e) { console.error("Admission status lookup failed:", e); return null; }
        }
        const q = query.toLowerCase();
        const all = await this.getAdmissions();
        return all.find(a => (a.refNumber && a.refNumber.toLowerCase() === q) || (a.id && a.id.toLowerCase() === q)) || null;
    },

    // Contact Submissions & General Inquiries
    async getContactSubmissions() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("contact_submissions").orderBy("createdAt", "desc").get();
                if (!snapshot.empty) {
                    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                }
            } catch (e) {
                console.error("Firestore contact submissions fetch failed:", e);
            }
        }
        const local = getLocalDB();
        return local.contact_submissions || [];
    },

    async submitContactMessage(msgData) {
        const id = generateUniqueId('INQ');
        const record = {
            id,
            status: 'unread',
            createdAt: new Date().toISOString(),
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
            ...msgData
        };
        const local = getLocalDB();
        if (!local.contact_submissions) local.contact_submissions = [];
        local.contact_submissions.unshift(record);
        saveLocalDB(local);

        if (isFirebaseConfigured && db) {
            try {
                await db.collection("contact_submissions").doc(id).set(record);
            } catch (e) {
                console.error("Firestore contact submission error:", e);
            }
        }
        return record;
    },

    // Settings are stored in Firestore (site_settings/config) so EVERY visitor sees what the admin saved.
    // localStorage is only a cache / offline fallback.
    _settingsFetchedAt: 0,

    async getSiteSettings(forceRefresh = false) {
        const local = getLocalDB();
        if (!local.site_settings) {
            local.site_settings = { ...DEFAULT_DATABASE.site_settings };
            saveLocalDB(local);
        }
        const fresh = (Date.now() - dbService._settingsFetchedAt) < 15000;
        if (isFirebaseConfigured && db && (forceRefresh || !fresh)) {
            try {
                const doc = await db.collection("site_settings").doc("config").get();
                if (doc.exists) {
                    local.site_settings = { ...DEFAULT_DATABASE.site_settings, ...local.site_settings, ...doc.data() };
                    saveLocalDB(local);
                }
                dbService._settingsFetchedAt = Date.now();
            } catch (e) {
                console.error("Firestore site_settings load failed (using cached copy):", e);
            }
        }
        applyBrandFromSettings(local.site_settings);
        return local.site_settings;
    },

    async updateSiteSettings(settingsObj) {
        const current = await dbService.getSiteSettings(true);
        const merged = { ...current, ...settingsObj };
        const local = getLocalDB();
        local.site_settings = merged;
        saveLocalDB(local);
        dbService._settingsFetchedAt = Date.now();
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("site_settings").doc("config").set(merged);
            } catch (e) {
                console.error("Firestore site_settings save error:", e);
                showToast("Cloud save FAILED (" + (e.code || e.message) + "). Only this device was updated - check you are logged in as admin.", "error");
                return false;
            }
        }
        return true;
    },

    // Site pictures (logo, hero, principal): one small document each, public to read, admin-only to write
    _imgCache: {},
    async getSiteImage(key) {
        if (dbService._imgCache[key]) return dbService._imgCache[key];
        let data = '';
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("site_settings").doc("img_" + key).get();
                if (doc.exists) data = doc.data().data || '';
            } catch (e) { console.error("Site image load failed:", e); }
        }
        if (!data) { const local = getLocalDB(); data = (local.site_images || {})[key] || ''; }
        if (data) dbService._imgCache[key] = data;
        return data;
    },
    async setSiteImage(key, dataUrl) {
        const local = getLocalDB();
        local.site_images = local.site_images || {};
        local.site_images[key] = dataUrl;
        try { saveLocalDB(local); } catch (e) {}
        if (isFirebaseConfigured && db) {
            try { await db.collection("site_settings").doc("img_" + key).set({ data: dataUrl }); }
            catch (e) {
                console.error("Site image save error:", e);
                showToast("Cloud save FAILED (" + (e.code || e.message) + "). Check you are logged in as admin.", "error");
                return false;
            }
        }
        dbService._imgCache[key] = dataUrl;
        if (key === 'logo') __siteLogoUrl = dataUrl;
        return true;
    },
    async clearSiteImage(key) {
        const local = getLocalDB();
        if (local.site_images) { delete local.site_images[key]; try { saveLocalDB(local); } catch (e) {} }
        if (isFirebaseConfigured && db) {
            try { await db.collection("site_settings").doc("img_" + key).delete(); } catch (e) { console.error(e); }
        }
        delete dbService._imgCache[key];
        if (key === 'logo') __siteLogoUrl = '';
        return true;
    },

    async clearTrialExamsData() {
        if (isFirebaseConfigured && db) {
            try {
                for (const col of ["trial_exams", "trial_exam_results"]) {
                    const snap = await db.collection(col).get();
                    let batch = db.batch(), n = 0;
                    for (const d of snap.docs) {
                        batch.delete(d.ref);
                        if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
                    }
                    await batch.commit();
                }
            } catch (e) {
                console.error("Firestore trial data purge failed:", e);
                showToast("Cloud purge failed: " + (e.code || e.message), "error");
            }
        }
        const local = getLocalDB();
        local.trial_exams = [];
        local.trial_exam_results = [];
        saveLocalDB(local);
        await dbService.updateSiteSettings({ show_trial_banner: false });
    },

    // 5. Classes and Schedules Operations
    async getTeacherClasses(teacherUid, teacherUsername) {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("classes").where("teacherId", "==", teacherUid).get();
                const classes = [];
                snapshot.forEach(doc => classes.push({ id: doc.id, ...doc.data() }));
                return sortClasses(classes);
            } catch (e) { console.error("Firestore classes load failed:", e); }
        }
        const local = getLocalDB();
        const list = local.schedules.teacher[teacherUsername] || [];
        return list.map((item, idx) => ({ id: 'cls-' + idx, subject: item.subject, grade: item.grade || item.room, time: item.time }));
    },

    // ---------- Focused queries (read only what a screen needs) ----------
    async getLearnersInGrades(grades) {
        const list = [...new Set((grades || []).filter(Boolean))];
        if (!list.length) return [];
        if (isFirebaseConfigured && db) {
            try {
                const out = [];
                for (let i = 0; i < list.length; i += 30) {
                    const snap = await db.collection("users").where("grade", "in", list.slice(i, i + 30)).get();
                    snap.forEach(d => { const x = d.data(); if (x.role === 'student') out.push({ username: d.id, ...x }); });
                }
                return out;
            } catch (e) { console.error("Learner lookup failed:", e); }
        }
        return ((await dbService.getAllUsers()) || []).filter(u => list.includes(u.grade));
    },

    async getMyGrades(uid) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("grades").where("teacherId", "==", uid).get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Own marks lookup failed:", e); }
        }
        const sess = getLocalSession() || {};
        return (getLocalDB().grades || []).filter(g => g.publishedBy === sess.name);
    },

    async getGradesForGrades(grades) {
        const list = [...new Set((grades || []).filter(Boolean))];
        if (!list.length) return [];
        if (isFirebaseConfigured && db) {
            try {
                const out = [];
                for (let i = 0; i < list.length; i += 30) {
                    const snap = await db.collection("grades").where("grade", "in", list.slice(i, i + 30)).get();
                    snap.forEach(d => out.push({ id: d.id, ...d.data() }));
                }
                if (out.length) return out;
                // marks saved before grades were recorded on them
                const all = await dbService.getAllGrades();
                const users = (await dbService.getAllUsers()) || [];
                return all.filter(g => list.includes(g.grade || ((users.find(u => u.username === g.student) || {}).grade)));
            } catch (e) { console.error("Marks lookup failed:", e); }
        }
        return (getLocalDB().grades || []).filter(g => list.includes(g.grade));
    },

    async getRecentGrades(limit = 300) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("grades").orderBy("createdAt", "desc").limit(limit).get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                if (list.length) return list;
            } catch (e) { console.error("Recent marks lookup failed:", e); }
            return (await dbService.getAllGrades()).slice(0, limit);
        }
        return (getLocalDB().grades || []).slice(0, limit);
    },

    // What a teacher is allowed to work with: the grades and subjects of the classes the admin gave them
    async getTeacherScope() {
        const sess = getLocalSession() || {};
        const uid = sess.uid || sess.username;
        if (sess.role !== 'teacher') return { all: true, uid, classes: [], grades: new Set(), pairs: [], subjects: [] };
        const classes = await dbService.getTeacherClasses(uid, sess.username);
        const grades = new Set(classes.map(c => c.grade).filter(Boolean));
        const pairs = [], seen = new Set();
        classes.forEach(c => { const k = c.grade + '|' + c.subject; if (c.grade && c.subject && !seen.has(k)) { seen.add(k); pairs.push({ grade: c.grade, subject: c.subject }); } });
        return { all: false, uid, classes, grades, pairs, subjects: [...new Set(classes.map(c => c.subject).filter(Boolean))] };
    },

    // Writes the teacher's grades/subjects onto their account so the database itself can enforce the limit
    async syncTeacherAssignments(teacherUid) {
        if (!(isFirebaseConfigured && db) || !teacherUid) return;
        try {
            const snap = await db.collection("classes").where("teacherId", "==", teacherUid).get();
            const grades = new Set(), pairs = new Set();
            snap.forEach(d => { const c = d.data(); if (c.grade) grades.add(c.grade); if (c.grade && c.subject) pairs.add(c.grade + '|' + c.subject); });
            await db.collection("users").doc(teacherUid).update({ teachGrades: [...grades], teachPairs: [...pairs] });
        } catch (e) { console.warn("Could not update the teacher's classes:", e.code || e.message); }
    },

    async syncAllTeacherAssignments() {
        if (!(isFirebaseConfigured && db)) return;
        try {
            const snap = await db.collection("classes").get();
            const ids = new Set();
            snap.forEach(d => { if (d.data().teacherId) ids.add(d.data().teacherId); });
            const users = (await dbService.getAllUsers()) || [];
            users.filter(u => u.role === 'teacher').forEach(u => ids.add(u.username));
            for (const id of ids) await dbService.syncTeacherAssignments(id);
        } catch (e) { console.warn(e); }
    },

    // Every class in the school (public: used for the timetable pages)
    async getAllClasses() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("classes").get();
                const classes = [];
                snapshot.forEach(doc => classes.push({ id: doc.id, ...doc.data() }));
                return sortClasses(classes);
            } catch (e) { console.error("Firestore classes load failed:", e); }
        }
        return [];
    },

    async addTeacherClass(teacherUid, teacherUsername, subject, grade, extra = {}) {
        const sess = getLocalSession() || {};
        const record = {
            teacherId: teacherUid, teacherName: extra.teacherName || sess.name || '',
            subject, grade,
            day: extra.day || '', startTime: extra.startTime || '', endTime: extra.endTime || '', room: extra.room || '',
            createdAt: new Date().toISOString()
        };
        if (isFirebaseConfigured && db) {
            try { await db.collection("classes").add(record); await dbService.syncTeacherAssignments(teacherUid); return true; }
            catch (e) { dbService._cloudFail("publish the class", e); return false; }
        }
        const local = getLocalDB();
        if (!local.schedules.teacher[teacherUsername]) local.schedules.teacher[teacherUsername] = [];
        local.schedules.teacher[teacherUsername].push({ time: classTimeLabel(record), subject, room: record.room, grade });
        saveLocalDB(local);
        return true;
    },

    async deleteTeacherClass(id) {
        if (isFirebaseConfigured && db) {
            try {
                const before = await db.collection("classes").doc(id).get();
                await db.collection("classes").doc(id).delete();
                if (before.exists) await dbService.syncTeacherAssignments(before.data().teacherId);
                return true;
            }
            catch (e) { dbService._cloudFail("remove the class", e); return false; }
        }
        return true;
    },

    // The signed-in person's own profile record
    async getUserProfile(uid) {
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("users").doc(uid).get();
                if (doc.exists) return { username: doc.id, ...doc.data() };
            } catch (e) { console.error("Firestore profile load failed:", e); }
        }
        return (getLocalDB().users || []).find(u => u.username === uid) || null;
    },

    // 6. User Management Operations (God Mode)
    async getAllUsers() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("users").get();
                if (!snapshot.empty) {
                    const usersList = [];
                    snapshot.forEach(doc => {
                        usersList.push({ username: doc.id, ...doc.data() });
                    });
                    return usersList;
                }
            } catch (e) {
                console.error("Firestore users load failed:", e);
            }
        }
        return getLocalDB().users;
    },

    async updateUserProfile(username, updateData) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(username).update(updateData);
                const sess = getLocalSession();
                if (sess && (sess.username === username || sess.uid === username)) {
                    const keep = { ...updateData }; delete keep.password;
                    setLocalSession({ ...sess, ...keep });
                }
                return true;
            } catch (e) {
                dbService._cloudFail("save the profile", e);
                return false;
            }
        }
        const local = getLocalDB();
        const userIdx = local.users.findIndex(u => u.username === username);
        if (userIdx !== -1) {
            local.users[userIdx] = { ...local.users[userIdx], ...updateData };
            saveLocalDB(local);
            
            // If updating current active user session
            const session = getLocalSession();
            if (session && (session.username === username || session.uid === username)) {
                setLocalSession({ ...session, ...updateData });
            }
        }
        return true;
    },

    async deleteUserProfile(username) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(username).delete();
                return true;
            } catch (e) {
                dbService._cloudFail("delete the account", e);
                return false;
            }
        }
        const local = getLocalDB();
        local.users = local.users.filter(u => u.username !== username);
        saveLocalDB(local);
    },

    // 7. Base64 Circular Profile Picture Upload
    async uploadProfilePicture(username, base64Data) {
        return dbService.updateUserProfile(username, { avatarData: base64Data });
    },

    // 8. Financial Invoices (Parent Portal)
    async getParentInvoices(parentUsername) {
        if (isFirebaseConfigured && db) {
            const kids = await dbService.getParentChildren(parentUsername);
            let all = [];
            for (const k of kids) all = all.concat(await dbService.getInvoices(k.username));
            return dbService._sortNewest(all);
        }
        return getLocalDB().invoices[parentUsername] || [];
    },

    // 9. Children (Parent Portal) - links are approved by the school (users/{student}.linkedParents)
    async getParentChildren(parentUsername) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("users").where("linkedParents", "array-contains", parentUsername).get();
                const list = [];
                snap.forEach(d => {
                    const x = d.data();
                    list.push({ username: d.id, name: x.name, grade: x.grade || '', email: x.email || '', amountPaid: x.amountPaid || 0, amountOwed: x.amountOwed || 0 });
                });
                return list;
            } catch (e) { console.error("Firestore linked children load failed:", e); }
        }
        return getLocalDB().children[parentUsername] || [];
    },

    async requestChildLink(parentUid, parentName, childEmail) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("link_requests").add({
                    parent: parentUid, parentName: parentName || '', childEmail: childEmail.trim().toLowerCase(),
                    status: 'pending', createdAt: new Date().toISOString()
                });
                dbService._notifyAdmins({ type: 'link', text: `${parentName || 'A parent'} asked to link a child`, tab: 'parent-links' });
                return true;
            } catch (e) { dbService._cloudFail("send the link request", e); return false; }
        }
        return false;
    },

    async getLinkRequests(parentUid) {
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("link_requests");
                const snap = parentUid ? await ref.where("parent", "==", parentUid).get() : await ref.get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore link requests load failed:", e); }
        }
        return [];
    },

    async setLinkRequestStatus(id, status) {
        if (isFirebaseConfigured && db) {
            try { await db.collection("link_requests").doc(id).update({ status }); return true; }
            catch (e) { dbService._cloudFail("update the request", e); return false; }
        }
        return false;
    },

    async linkParentToStudent(parentUid, studentUid) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(studentUid).update({ linkedParents: firebase.firestore.FieldValue.arrayUnion(parentUid) });
                return true;
            } catch (e) { dbService._cloudFail("link the parent", e); return false; }
        }
        return false;
    },

    async addParentChild(parentUsername, childUsername) {
        const local = getLocalDB();
        if (!local.children) local.children = {};
        if (!local.children[parentUsername]) local.children[parentUsername] = [];

        const users = local.users || [];
        const childUser = users.find(u => u.username && u.username.toLowerCase() === childUsername.toLowerCase());

        const childObj = {
            username: childUsername.toLowerCase(),
            name: childUser ? childUser.name : (childUsername.charAt(0).toUpperCase() + childUsername.slice(1)),
            grade: childUser ? (childUser.grade || childUser.title || '') : '',
            email: childUser ? childUser.email : ''
        };

        if (!local.children[parentUsername].some(c => c.username === childObj.username)) {
            local.children[parentUsername].push(childObj);
            saveLocalDB(local);
        }
        return local.children[parentUsername];
    },

    async unlinkParentChild(parentUsername, childUsername) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(childUsername).update({ linkedParents: firebase.firestore.FieldValue.arrayRemove(parentUsername) });
                return true;
            } catch (e) { dbService._cloudFail("unlink the parent", e); return false; }
        }
        const local = getLocalDB();
        if (!local.children || !local.children[parentUsername]) return [];
        local.children[parentUsername] = local.children[parentUsername].filter(c => c.username !== childUsername);
        saveLocalDB(local);
        return local.children[parentUsername];
    },

    // 10. Student Assessment Modifications
    async updateGradeMark(id, updateData) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("grades").doc(id).get();
                const old = snap.exists ? snap.data() : null;
                await db.collection("grades").doc(id).update(updateData);
                if (old) {
                    const nw = { ...old, ...updateData };
                    if (dbService._statKey(old) !== dbService._statKey(nw)) await dbService._removeStat(old);
                    await dbService._writeStat(nw);
                }
                return true;
            }
            catch (e) { dbService._cloudFail("save the grade", e); return false; }
        }
        const local = getLocalDB();
        const g = local.grades.find(x => x.id === id);
        if (g) { Object.assign(g, updateData); saveLocalDB(local); }
        return true;
    },

    // 11. Attendance & Absence Management (Firestore: attendance)
    async getStudentAbsences(username) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("attendance").where("student", "==", username).get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return list;
            } catch (e) { console.error("Firestore attendance load failed:", e); }
        }
        const local = getLocalDB();
        return (local.absences || []).filter(a => a.student === username);
    },

    async getAllAbsences() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("attendance").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return list;
            } catch (e) { console.error("Firestore attendance load failed:", e); }
        }
        return getLocalDB().absences || [];
    },

    async addStudentAbsence(absRecord) {
        if (isFirebaseConfigured && db) {
            try {
                const stAbs = await dbService.getSiteSettings();
                await db.collection("attendance").add({ ...absRecord, period: absRecord.period || currentPeriodKey(stAbs), markedByName: (getLocalSession() || {}).name || '', createdAt: new Date().toISOString() });
                dbService._notifyStudent(absRecord.student, { type: 'absence', text: `Marked absent on ${absRecord.date}${absRecord.reason ? ' (' + absRecord.reason + ')' : ''}`, tab: 'overview' });
                return true;
            } catch (e) { dbService._cloudFail("record the absence", e); return false; }
        }
        const local = getLocalDB();
        if (!local.absences) local.absences = [];
        local.absences.push({ id: 'abs-' + Date.now(), ...absRecord });
        saveLocalDB(local);
        return true;
    },

    async deleteStudentAbsence(id) {
        if (isFirebaseConfigured && db) {
            try { await db.collection("attendance").doc(id).delete(); }
            catch (e) { dbService._cloudFail("remove the absence", e); return false; }
        }
        const local = getLocalDB();
        local.absences = (local.absences || []).filter(a => a.id !== id);
        saveLocalDB(local);
        return true;
    },

    async clearStudentAbsences(username) {
        if (isFirebaseConfigured && db) {
            try { await dbService._deleteWhere("attendance", d => d.student === username); }
            catch (e) { dbService._cloudFail("reset attendance", e); return false; }
        }
        const local = getLocalDB();
        local.absences = (local.absences || []).filter(a => a.student !== username);
        saveLocalDB(local);
        return true;
    },

    // ---------- Daily register (teacher / admin only) ----------
    _regId(iso, grade) { return iso + '__' + String(grade || 'none').replace(/[^A-Za-z0-9]+/g, '_'); },

    async getRegister(iso, grade) {
        if (!(isFirebaseConfigured && db)) return null;
        try {
            const doc = await db.collection("attendance_registers").doc(dbService._regId(iso, grade)).get();
            return doc.exists ? doc.data() : null;
        } catch (e) { console.error("Register load failed:", e); return null; }
    },

    async getRecentRegisters() {
        if (!(isFirebaseConfigured && db)) return [];
        try {
            const snap = await db.collection("attendance_registers").get();
            const list = [];
            snap.forEach(d => list.push({ id: d.id, ...d.data() }));
            return list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 15);
        } catch (e) { console.error("Register history load failed:", e); return []; }
    },

    // entries: { uid: 'P' | 'A' | 'L' }. Absences are mirrored into the attendance records used by reports.
    async saveRegister({ iso, grade, entries, names, distanceM }) {
        if (!(isFirebaseConfigured && db)) { showToast("The daily register needs the online database.", "error"); return false; }
        const sess = getLocalSession() || {};
        const now = new Date().toISOString();
        const period = currentPeriodKey(await dbService.getSiteSettings());
        const nice = new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
        try {
            const ref = db.collection("attendance_registers").doc(dbService._regId(iso, grade));
            const prevSnap = await ref.get();
            const prev = prevSnap.exists ? prevSnap.data() : null;
            const before = prev ? (prev.entries || {}) : {};
            await ref.set({
                date: iso, grade, entries, names, period,
                markedBy: sess.uid || sess.username || '', markedByName: sess.name || '',
                markedAt: prev ? prev.markedAt : now, updatedAt: now,
                distanceM: typeof distanceM === 'number' ? Math.round(distanceM) : null,
                edits: prev ? (prev.edits || []).concat([{ by: sess.name || '', at: now }]) : []
            });
            for (const uid of Object.keys(entries)) {
                const absRef = db.collection("attendance").doc(iso + '_' + uid);
                if (entries[uid] === 'A') {
                    await absRef.set({ student: uid, date: nice, isoDate: iso, period, reason: 'Absent (daily register)', source: 'register',
                        markedBy: sess.uid || sess.username || '', markedByName: sess.name || '', createdAt: now });
                    if (before[uid] !== 'A') dbService._notifyStudent(uid, { type: 'absence', text: `Marked absent on ${nice}`, tab: 'overview' });
                } else if (before[uid] === 'A') {
                    try { await absRef.delete(); } catch (e) {}
                }
            }
            return true;
        } catch (e) { dbService._cloudFail("save the register", e); return false; }
    },

    // ---------- Academic calendar: terms, older records, year-end promotion ----------
    async setCurrentPeriod(year, term) {
        return dbService.updateSiteSettings({ current_year: year, current_term: term });
    },

    async startNextTerm() {
        const st = await dbService.getSiteSettings(true);
        const cur = currentPeriodKey(st), m = /^(\d{4})-T(\d+)$/.exec(cur);
        let y = parseInt(m[1], 10), t = parseInt(m[2], 10);
        if (t >= termNamesOf(st).length) { y += 1; t = 1; } else t += 1;
        const ok = await dbService.setCurrentPeriod(y, t);
        return ok ? y + '-T' + t : null;
    },

    async countUntagged() {
        if (!(isFirebaseConfigured && db)) return { marks: 0, absences: 0, registers: 0 };
        const [g, a, r] = await Promise.all([dbService.getAllGrades(), dbService.getAllAbsences(), dbService.getRecentRegisters ? db.collection("attendance_registers").get() : null]);
        let regs = 0; if (r) r.forEach(d => { if (!d.data().period) regs++; });
        const users = (await dbService.getAllUsers()) || [];
        const gradeOf = id => ((users.find(u => u.username === id) || {}).grade) || '';
        return { marks: g.filter(x => !x.period || (!x.grade && gradeOf(x.student))).length, absences: a.filter(x => !x.period).length, registers: regs };
    },

    async tagUntaggedRecords(periodKey) {
        if (!(isFirebaseConfigured && db)) return 0;
        const users = (await dbService.getAllUsers()) || [];
        const gradeOf = id => ((users.find(u => u.username === id) || {}).grade) || '';
        let n = 0;
        const grades = await db.collection("grades").get();
        for (const d of grades.docs) {
            const x = d.data(), patch = {};
            if (!x.period) patch.period = periodKey;
            if (!x.grade && gradeOf(x.student)) patch.grade = gradeOf(x.student);
            if (Object.keys(patch).length) { await d.ref.update(patch); n++; }
        }
        const att = await db.collection("attendance").get();
        for (const d of att.docs) { if (!d.data().period) { await d.ref.update({ period: periodKey }); n++; } }
        const regs = await db.collection("attendance_registers").get();
        for (const d of regs.docs) { if (!d.data().period) { await d.ref.update({ period: periodKey }); n++; } }
        await dbService.rebuildTestStats();
        return n;
    },

    // mapping: { "Grade 8": "Grade 9", "Grade 12": null (null = leaves school) }
    async promoteStudents(mapping) {
        if (!(isFirebaseConfigured && db)) return null;
        const batchId = 'promo-' + Date.now();
        const users = ((await dbService.getAllUsers()) || []).filter(isActiveStudent);
        let count = 0;
        for (const u of users) {
            if (!(u.grade in mapping)) continue;
            const to = mapping[u.grade];
            const patch = { previousGrade: u.grade, promotionBatch: batchId };
            if (to === null) patch.status = 'archived'; else patch.grade = to;
            await db.collection("users").doc(u.username).update(patch);
            count++;
        }
        const st = await dbService.getSiteSettings(true);
        await dbService.updateSiteSettings({ last_promotion: { id: batchId, at: new Date().toISOString(), count, period: currentPeriodKey(st) } });
        return count;
    },

    async undoPromotion() {
        if (!(isFirebaseConfigured && db)) return null;
        const st = await dbService.getSiteSettings(true);
        const last = st.last_promotion;
        if (!last) return 0;
        const users = (await dbService.getAllUsers()) || [];
        let count = 0;
        for (const u of users.filter(x => x.promotionBatch === last.id)) {
            await db.collection("users").doc(u.username).update({
                grade: u.previousGrade || u.grade || '', status: 'approved',
                previousGrade: firebase.firestore.FieldValue.delete(), promotionBatch: firebase.firestore.FieldValue.delete()
            });
            count++;
        }
        await dbService.updateSiteSettings({ last_promotion: null });
        return count;
    },

    async getTermDays() {
        const st = await dbService.getSiteSettings();
        return parseInt(st.term_total_days, 10) || 50;
    },

    // 12. Messages Operations (Firestore: messages)
    async getMessages(username) {
        if (isFirebaseConfigured && db) {
            try {
                const [sent, got] = await Promise.all([
                    db.collection("messages").where("sender", "==", username).get(),
                    db.collection("messages").where("recipient", "==", username).get()
                ]);
                const map = {};
                sent.forEach(d => { map[d.id] = { id: d.id, ...d.data() }; });
                got.forEach(d => { map[d.id] = { id: d.id, ...d.data() }; });
                return Object.values(map).sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
            } catch (e) { console.error("Firestore messages load failed:", e); }
        }
        const local = getLocalDB();
        if (!local.messages) local.messages = [];
        return local.messages.filter(m => m.sender === username || m.recipient === username);
    },

    async sendMessage(sender, recipient, content, meta = {}) {
        const record = {
            sender, recipient, content,
            senderName: meta.senderName || '',
            recipientName: meta.recipientName || '',
            timestamp: new Date().toISOString()
        };
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("messages").add(record);
                dbService.notify([recipient], { type: 'message', text: `New message from ${record.senderName || 'someone'}`, tab: 'messages' });
                return true;
            }
            catch (e) { dbService._cloudFail("send the message", e); return false; }
        }
        const local = getLocalDB();
        if (!local.messages) local.messages = [];
        local.messages.push({ id: 'msg-' + Date.now(), ...record });
        saveLocalDB(local);
        return true;
    },

    // Teachers and admins that students/parents may message (names only)
    async getStaffList() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("users").where("role", "in", ["teacher", "admin"]).get();
                const list = [];
                snap.forEach(d => { const x = d.data(); list.push({ username: d.id, name: x.name, role: x.role, title: x.title }); });
                return list;
            } catch (e) { console.error("Firestore staff list failed:", e); }
        }
        return (getLocalDB().users || []).filter(u => u.role === 'teacher' || u.role === 'admin');
    },

    // 13. Resource Library Operations (Firestore: resources, files stored in resources/{id}/chunks)
    async getResources() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("resources").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore resources load failed:", e); }
        }
        const local = getLocalDB();
        if (!local.resources) local.resources = [];
        return local.resources;
    },

    // file (optional) = result of readFileForUpload()
    async addResource(resource, file) {
        const base = { ...resource, createdAt: new Date().toISOString() };
        if (file) { base.fileName = file.name; base.fileSize = file.size; }
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("resources").doc();
                let count = 0;
                if (file) {
                    const CHUNK = 700000;
                    for (let i = 0; i * CHUNK < file.dataUrl.length; i++) {
                        await ref.collection("chunks").doc(String(i).padStart(3, '0')).set({ i, data: file.dataUrl.slice(i * CHUNK, (i + 1) * CHUNK) });
                        count++;
                    }
                }
                await ref.set({ ...base, chunks: count });
                return true;
            } catch (e) { dbService._cloudFail("publish the resource", e); return false; }
        }
        const local = getLocalDB();
        if (!local.resources) local.resources = [];
        local.resources.push({ id: 'res-' + Date.now(), ...base, fileData: file ? file.dataUrl : null });
        saveLocalDB(local);
        return true;
    },

    async getResourceFile(id) {
        if (isFirebaseConfigured && db) {
            const ref = db.collection("resources").doc(id);
            const doc = await ref.get();
            if (!doc.exists) throw new Error("Resource not found.");
            const snap = await ref.collection("chunks").orderBy("i").get();
            let data = '';
            snap.forEach(c => { data += c.data().data; });
            return { name: doc.data().fileName || 'resource', dataUrl: data };
        }
        const r = (getLocalDB().resources || []).find(x => x.id === id);
        if (!r || !r.fileData) throw new Error("File not found.");
        return { name: r.fileName || 'resource', dataUrl: r.fileData };
    },

    async deleteResource(id) {
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("resources").doc(id);
                const chunks = await ref.collection("chunks").get();
                for (const c of chunks.docs) await c.ref.delete();
                await ref.delete();
            } catch (e) { dbService._cloudFail("delete the resource", e); return false; }
        }
        const local = getLocalDB();
        local.resources = (local.resources || []).filter(r => r.id !== id);
        saveLocalDB(local);
        return true;
    },

    // ---------- Student-only notices (Firestore: student_notices) ----------
    async getStudentNotices() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("student_notices").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore student notices load failed:", e); }
        }
        return getLocalDB().student_notices || [];
    },

    async addStudentNotice(n) {
        const record = { ...n, createdAt: new Date().toISOString() };
        if (isFirebaseConfigured && db) {
            try { await db.collection("student_notices").add(record); return true; }
            catch (e) { dbService._cloudFail("publish the notice", e); return false; }
        }
        const local = getLocalDB();
        if (!local.student_notices) local.student_notices = [];
        local.student_notices.unshift({ id: 'sn-' + Date.now(), ...record });
        saveLocalDB(local);
        return true;
    },

    async deleteStudentNotice(id) {
        if (isFirebaseConfigured && db) {
            try { await db.collection("student_notices").doc(id).delete(); }
            catch (e) { dbService._cloudFail("delete the notice", e); return false; }
        }
        const local = getLocalDB();
        local.student_notices = (local.student_notices || []).filter(x => x.id !== id);
        saveLocalDB(local);
        return true;
    },

    // 14. Forums Operations (Firestore: forums, replies in forums/{id}/replies)
    async getForums() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("forums").get();
                const topics = [];
                snap.forEach(d => topics.push({ id: d.id, ...d.data(), replies: [] }));
                topics.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                const recent = topics.slice(0, 30);
                await Promise.all(recent.map(async t => {
                    const rs = await db.collection("forums").doc(t.id).collection("replies").get();
                    rs.forEach(r => t.replies.push({ id: r.id, ...r.data() }));
                    t.replies.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
                }));
                return recent;
            } catch (e) { console.error("Firestore forums load failed:", e); }
        }
        const local = getLocalDB();
        if (!local.forums) local.forums = [];
        return local.forums;
    },

    async addForumTopic(topic) {
        const record = { ...topic, createdAt: new Date().toISOString() };
        if (isFirebaseConfigured && db) {
            try { await db.collection("forums").add(record); return true; }
            catch (e) { dbService._cloudFail("post the topic", e); return false; }
        }
        const local = getLocalDB();
        if (!local.forums) local.forums = [];
        local.forums.push({ id: 'topic-' + Date.now(), ...record, replies: [] });
        saveLocalDB(local);
        return true;
    },

    async addForumReply(topicId, reply) {
        const record = { ...reply, createdAt: new Date().toISOString() };
        if (isFirebaseConfigured && db) {
            try { await db.collection("forums").doc(topicId).collection("replies").add(record); return true; }
            catch (e) { dbService._cloudFail("post the reply", e); return false; }
        }
        const local = getLocalDB();
        const topic = (local.forums || []).find(t => t.id === topicId);
        if (topic) { topic.replies.push(record); saveLocalDB(local); }
        return true;
    },

    async deleteForumTopic(id) {
        if (isFirebaseConfigured && db) {
            try {
                const rs = await db.collection("forums").doc(id).collection("replies").get();
                for (const r of rs.docs) await r.ref.delete();
                await db.collection("forums").doc(id).delete();
                return true;
            } catch (e) { dbService._cloudFail("delete the topic", e); return false; }
        }
        const local = getLocalDB();
        local.forums = (local.forums || []).filter(t => t.id !== id);
        saveLocalDB(local);
        return true;
    },

    async deleteForumReply(topicId, replyId) {
        if (isFirebaseConfigured && db) {
            try { await db.collection("forums").doc(topicId).collection("replies").doc(replyId).delete(); return true; }
            catch (e) { dbService._cloudFail("delete the reply", e); return false; }
        }
        return true;
    },

    // 15. Trial Exam Timetable Operations (Firestore: trial_exams, local cache fallback)
    async getTrialExams() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("trial_exams").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                list.sort((x, y) => String(x.date || '').localeCompare(String(y.date || '')));
                const local = getLocalDB();
                local.trial_exams = list;
                saveLocalDB(local);
                return list;
            } catch (e) {
                console.error("Firestore trial exams load failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.trial_exams) local.trial_exams = [];
        return local.trial_exams;
    },

    async addTrialExam(exam) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("trial_exams").add({ ...exam, createdAt: new Date().toISOString() });
                return true;
            } catch (e) {
                console.error("Firestore trial exam save failed:", e);
                showToast("Could not save to the cloud: " + (e.code || e.message), "error");
                return false;
            }
        }
        const local = getLocalDB();
        if (!local.trial_exams) local.trial_exams = [];
        local.trial_exams.push({ id: 'tex-' + Date.now(), ...exam });
        saveLocalDB(local);
        return true;
    },

    async deleteTrialExam(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("trial_exams").doc(id).delete();
            } catch (e) {
                console.error("Firestore trial exam delete failed:", e);
                showToast("Could not delete from the cloud: " + (e.code || e.message), "error");
                return false;
            }
        }
        const local = getLocalDB();
        local.trial_exams = (local.trial_exams || []).filter(e => e.id !== id);
        saveLocalDB(local);
        return true;
    },

    async updateTrialExamStatus(id, status) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("trial_exams").doc(id).update({ status });
            } catch (e) {
                console.error("Firestore trial exam status update failed:", e);
                showToast("Could not update the cloud: " + (e.code || e.message), "error");
                return false;
            }
        }
        const local = getLocalDB();
        const exam = (local.trial_exams || []).find(e => e.id === id);
        if (exam) { exam.status = status; saveLocalDB(local); }
        return true;
    },

    // 16. Trial Exam Results Operations (Firestore: trial_exam_results)
    async getTrialResults(username) {
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("trial_exam_results");
                const snap = username ? await ref.where("student", "==", username).get() : await ref.get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return list;
            } catch (e) {
                console.error("Firestore trial results load failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.trial_exam_results) local.trial_exam_results = [];
        if (username) return local.trial_exam_results.filter(r => r.student === username);
        return local.trial_exam_results;
    },

    async addTrialResult(result) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("trial_exam_results").add({ ...result, createdAt: new Date().toISOString() });
                return true;
            } catch (e) {
                console.error("Firestore trial result save failed:", e);
                showToast("Could not save to the cloud: " + (e.code || e.message), "error");
                return false;
            }
        }
        const local = getLocalDB();
        if (!local.trial_exam_results) local.trial_exam_results = [];
        local.trial_exam_results.push({ id: 'ter-' + Date.now(), ...result });
        saveLocalDB(local);
        return true;
    },

    async deleteTrialResult(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("trial_exam_results").doc(id).delete();
            } catch (e) {
                console.error("Firestore trial result delete failed:", e);
                showToast("Could not delete from the cloud: " + (e.code || e.message), "error");
                return false;
            }
        }
        const local = getLocalDB();
        local.trial_exam_results = (local.trial_exam_results || []).filter(r => r.id !== id);
        saveLocalDB(local);
        return true;
    },

    // 17. User Approval Operations
    async updateUserStatus(username, status) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("users").doc(username).update({ status });
            } catch (e) {
                console.error("Firestore user status update failed:", e);
            }
        }
        const local = getLocalDB();
        const user = local.users.find(u => u.username === username);
        if (user) {
            user.status = status;
            saveLocalDB(local);
        }
    },

    // 18. Teacher Management Operations
    async getTeachers() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("teachers").get();
                const teachers = [];
                snapshot.forEach(doc => teachers.push({ id: doc.id, ...doc.data() }));
                return teachers;
            } catch (e) {
                console.error("Firestore teachers fetch failed:", e);
            }
        }
        return getLocalDB().teachers || [];
    },

    // Creates the teacher's real sign-in (Firebase Auth) WITHOUT logging the admin out,
    // by using a second, temporary connection to the same project.
    async createTeacherAccount(t) {
        let secondary;
        try { secondary = firebase.app('secondary'); } catch (e) { secondary = firebase.initializeApp(firebaseConfig, 'secondary'); }
        const sAuth = secondary.auth();
        const cred = await sAuth.createUserWithEmailAndPassword(t.email, t.password);
        const uid = cred.user.uid;
        await secondary.firestore().collection("users").doc(uid).set({
            name: t.name, role: 'teacher', email: t.email, title: t.title || 'Teacher',
            status: 'pending_approval', avatarData: t.avatarData || null,
            dateRegistered: new Date().toISOString().split('T')[0], createdAt: new Date().toISOString()
        });
        await sAuth.signOut();
        await db.collection("users").doc(uid).update({ status: 'approved' });
        return uid;
    },

    // Creates a real sign-in for someone WITHOUT logging the admin out (uses a second temporary connection)
    async createAccount(a) {
        let secondary;
        try { secondary = firebase.app('secondary'); } catch (e) { secondary = firebase.initializeApp(firebaseConfig, 'secondary'); }
        const sAuth = secondary.auth();
        const cred = await sAuth.createUserWithEmailAndPassword(a.email, a.password);
        const uid = cred.user.uid;
        const doc = {
            name: a.name, role: a.role, email: a.email, status: 'pending_approval',
            dateRegistered: new Date().toISOString().split('T')[0], createdAt: new Date().toISOString()
        };
        ['grade', 'title', 'guardianName', 'guardianPhone'].forEach(k => { if (a[k]) doc[k] = a[k]; });
        await secondary.firestore().collection("users").doc(uid).set(doc);
        await sAuth.signOut();
        await db.collection("users").doc(uid).update({ status: 'approved' });
        return uid;
    },

    async addTeacher(teacherData) {
        if (isFirebaseConfigured && db) {
            try {
                const uid = await dbService.createTeacherAccount(teacherData);
                const card = { ...teacherData, uid, createdAt: new Date().toISOString() };
                delete card.password;      // passwords are NEVER saved in the database
                delete card.username;
                await db.collection("teachers").doc(uid).set(card);
                return true;
            } catch (e) {
                const msg = e.code === 'auth/email-already-in-use' ? 'That email already has an account.'
                          : e.code === 'auth/weak-password' ? 'Password must be at least 6 characters.'
                          : (e.code || e.message);
                showToast("Could not create the teacher: " + msg, "error");
                return false;
            }
        }
        const local = getLocalDB();
        if (!local.teachers) local.teachers = [];
        const id = 'tch-' + Date.now();
        local.teachers.push({ id, ...teacherData, password: undefined });
        local.users.push({
            username: teacherData.username || teacherData.email,
            password: teacherData.password,
            name: teacherData.name,
            role: 'teacher',
            title: teacherData.title || 'Teacher',
            email: teacherData.email,
            status: 'approved',
            dateRegistered: new Date().toISOString().split('T')[0],
            avatarData: teacherData.avatarData || null
        });
        saveLocalDB(local);
        return true;
    },

    async updateTeacherPhoto(id, uid, dataUrl) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("teachers").doc(id).update({ avatarData: dataUrl });
                if (uid) await db.collection("users").doc(uid).update({ avatarData: dataUrl });
                return true;
            } catch (e) { dbService._cloudFail("save the photo", e); return false; }
        }
        const local = getLocalDB();
        const t = (local.teachers || []).find(x => x.id === id);
        if (t) { t.avatarData = dataUrl; saveLocalDB(local); }
        return true;
    },

    async deleteTeacher(id, username) {
        if (isFirebaseConfigured && db) {
            try {
                const card = await db.collection("teachers").doc(id).get();
                const uid = card.exists ? card.data().uid : null;
                await db.collection("teachers").doc(id).delete();
                if (uid) await db.collection("users").doc(uid).delete();
            } catch (e) { dbService._cloudFail("remove the teacher", e); return false; }
        }
        const local = getLocalDB();
        if (local.teachers) local.teachers = local.teachers.filter(t => t.id !== id && t.username !== username);
        local.users = local.users.filter(u => u.username !== username);
        saveLocalDB(local);
        return true;
    },

    // 19. Invoice & Payment Gateway Operations
    // ---------- Fees, invoices & payments (Firestore, local cache only when offline) ----------
    _sortNewest(list) {
        return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    },
    _newInvoiceNo() {
        return 'INV-' + new Date().getFullYear() + '-' + Date.now().toString(36).toUpperCase().slice(-5) + Math.floor(10 + Math.random() * 90);
    },
    _cloudFail(what, e) {
        console.error("Firestore " + what + " failed:", e);
        const sess = getLocalSession() || {};
        if (e && e.code === 'permission-denied' && sess.role === 'teacher') {
            showToast("Not allowed: teachers can only work with learners in the classes the admin assigned to them. If this looks wrong, ask the admin to check your classes in Class Timetable.", "error");
            return;
        }
        showToast("Could not " + what + " in the cloud: " + (e.code || e.message), "error");
    },

    async getFeeStructures() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("fee_structures").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                const cache = getLocalDB(); cache.fee_structures = list; saveLocalDB(cache);
                return list;
            } catch (e) { console.error("Firestore fee structures load failed:", e); }
        }
        return getLocalDB().fee_structures || [];
    },

    async addFeeStructure(feeData) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("fee_structures").add({ ...feeData, createdAt: new Date().toISOString() });
                return true;
            } catch (e) { dbService._cloudFail("save the fee", e); return false; }
        }
        const local = getLocalDB();
        if (!local.fee_structures) local.fee_structures = [];
        local.fee_structures.push({ id: 'fee-' + Date.now(), ...feeData });
        saveLocalDB(local);
        return true;
    },

    async deleteFeeStructure(id) {
        if (isFirebaseConfigured && db) {
            try { await db.collection("fee_structures").doc(id).delete(); }
            catch (e) { dbService._cloudFail("delete the fee", e); return false; }
        }
        const local = getLocalDB();
        local.fee_structures = (local.fee_structures || []).filter(f => f.id !== id);
        saveLocalDB(local);
        return true;
    },

    async getAllInvoices() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("invoices").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore invoices load failed:", e); }
        }
        return getLocalDB().invoices_list || [];
    },

    async getInvoices(username) {
        if (!username) return dbService.getAllInvoices();
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("invoices").where("student", "==", username).get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore student invoices load failed:", e); }
        }
        return (getLocalDB().invoices_list || []).filter(i => i.student === username);
    },

    async _saveInvoice(rec) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("invoices").doc(rec.invoiceNo).set({ ...rec, createdAt: new Date().toISOString() });
                await dbService._adjustBalance(rec.student, Number(rec.amount) || 0, 0);
                dbService._notifyStudent(rec.student, { type: 'invoice', text: `New invoice: ${rec.item} - ${formatMoney(rec.amount)}`, tab: 'fees', tabs: { student: 'fees', parent: 'finances' } });
                return rec;
            } catch (e) { dbService._cloudFail("issue the invoice", e); return null; }
        }
        const local = getLocalDB();
        if (!local.invoices_list) local.invoices_list = [];
        local.invoices_list.unshift(rec);
        saveLocalDB(local);
        return rec;
    },

    async addInvoice(invoiceData) {
        return dbService._saveInvoice({ invoiceNo: dbService._newInvoiceNo(), ...invoiceData, status: 'unpaid' });
    },

    async updateStudentOwedBalance(studentUsername, amount, itemDescription, dueDate) {
        const users = await dbService.getAllUsers();
        const studentUser = (users || []).find(u => u.username === studentUsername);
        return dbService._saveInvoice({
            invoiceNo: dbService._newInvoiceNo(),
            student: studentUsername,
            studentName: studentUser ? studentUser.name : studentUsername,
            item: itemDescription || 'Adjusted Fee / Book Debt',
            amount: parseFloat(amount),
            dueDate: dueDate || new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
            status: 'unpaid'
        });
    },

    // Finance office records a confirmed payment. Only an admin can do this (see Firestore rules).
    async payInvoice(invoiceNo, paymentData) {
        const receiptNo = 'REC-' + new Date().getFullYear() + '-' + Date.now().toString(36).toUpperCase().slice(-5) + Math.floor(10 + Math.random() * 90);
        const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
        if (isFirebaseConfigured && db) {
            try {
                const invRef = db.collection("invoices").doc(invoiceNo);
                const snap = await invRef.get();
                if (!snap.exists) { showToast("Invoice " + invoiceNo + " was not found.", "error"); return null; }
                const inv = snap.data();
                if (inv.status === 'paid') { showToast("That invoice is already marked as paid.", "info"); return null; }
                const receiptRecord = {
                    receiptNo, invoiceNo,
                    student: inv.student,
                    amount: inv.amount,
                    method: paymentData.method,
                    date: dateStr,
                    ref: paymentData.ref || receiptNo,
                    createdAt: new Date().toISOString()
                };
                const batch = db.batch();
                batch.update(invRef, { status: 'paid', paidAt: new Date().toISOString() });
                batch.set(db.collection("payments").doc(receiptNo), receiptRecord);
                await batch.commit();
                await dbService._adjustBalance(inv.student, -(Number(inv.amount) || 0), Number(inv.amount) || 0);
                dbService._notifyStudent(inv.student, { type: 'payment', text: `Payment received for ${inv.item}. Thank you!`, tab: 'fees', tabs: { student: 'fees', parent: 'finances' } });
                // close any pending student payment submissions for this invoice
                try {
                    const claims = await db.collection("payment_claims").where("invoiceNo", "==", invoiceNo).get();
                    for (const c of claims.docs) { if (c.data().status === 'pending') await c.ref.update({ status: 'confirmed' }); }
                } catch (e) { console.warn("Could not close payment submissions:", e); }
                return receiptRecord;
            } catch (e) { dbService._cloudFail("record the payment", e); return null; }
        }
        const local = getLocalDB();
        if (!local.invoices_list) local.invoices_list = [];
        const inv = local.invoices_list.find(i => i.invoiceNo === invoiceNo);
        if (inv) inv.status = 'paid';
        if (!local.payments) local.payments = [];
        const receiptRecord = {
            receiptNo, invoiceNo,
            student: inv ? inv.student : paymentData.student,
            amount: inv ? inv.amount : paymentData.amount,
            method: paymentData.method,
            date: dateStr,
            ref: paymentData.ref || receiptNo
        };
        local.payments.unshift(receiptRecord);
        saveLocalDB(local);
        return receiptRecord;
    },

    // A student tells the school "I paid" - it stays PENDING until the finance office confirms.
    async submitPaymentClaim(invoice, method, studentUid) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("payment_claims").add({
                    invoiceNo: invoice.invoiceNo,
                    student: studentUid,
                    amount: invoice.amount,
                    method: method,
                    status: 'pending',
                    createdAt: new Date().toISOString()
                });
                dbService._notifyAdmins({ type: 'payment', text: `${(getLocalSession() || {}).name || 'A learner'} says they paid ${invoice.invoiceNo} - please verify`, tab: 'fees' });
                return { pending: true };
            } catch (e) { dbService._cloudFail("submit your payment", e); return null; }
        }
        return { pending: false, receipt: await dbService.payInvoice(invoice.invoiceNo, { method, ref: 'TXN-' + Date.now() }) };
    },

    async getPendingClaims() {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("payment_claims").where("status", "==", "pending").get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return list;
            } catch (e) { console.error("Firestore payment submissions load failed:", e); }
        }
        return [];
    },

    async _deleteWhere(collectionName, filterFn) {
        const snap = await db.collection(collectionName).get();
        let batch = db.batch(), n = 0, total = 0;
        for (const d of snap.docs) {
            if (filterFn && !filterFn(d.data())) continue;
            batch.delete(d.ref); total++;
            if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
        }
        await batch.commit();
        return total;
    },

    async clearFeeStructures() {
        if (isFirebaseConfigured && db) {
            try { await dbService._deleteWhere("fee_structures"); }
            catch (e) { dbService._cloudFail("clear the fees", e); return false; }
        }
        const local = getLocalDB(); local.fee_structures = []; saveLocalDB(local);
        return true;
    },

    // Removes only UNPAID invoices. Paid invoices and receipts are kept as records.
    async clearUnpaidInvoices() {
        if (isFirebaseConfigured && db) {
            try {
                const all = await dbService.getAllInvoices();
                const sums = {};
                all.filter(i => i.status !== 'paid').forEach(i => { sums[i.student] = (sums[i.student] || 0) + Number(i.amount || 0); });
                await dbService._deleteWhere("invoices", d => d.status !== 'paid');
                for (const [uid, amt] of Object.entries(sums)) await dbService._adjustBalance(uid, -amt, 0);
            } catch (e) { dbService._cloudFail("clear the invoices", e); return false; }
        }
        const local = getLocalDB();
        local.invoices_list = (local.invoices_list || []).filter(i => i.status === 'paid');
        saveLocalDB(local);
        return true;
    },

    async getPayments(username) {
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("payments");
                const snap = username ? await ref.where("student", "==", username).get() : await ref.get();
                const list = [];
                snap.forEach(d => list.push({ id: d.id, ...d.data() }));
                return dbService._sortNewest(list);
            } catch (e) { console.error("Firestore payments load failed:", e); }
        }
        const list = getLocalDB().payments || [];
        return username ? list.filter(p => p.student === username) : list;
    },

    async deleteInvoice(invoiceNo) {
        if (isFirebaseConfigured && db) {
            try {
                const snap = await db.collection("invoices").doc(invoiceNo).get();
                await db.collection("invoices").doc(invoiceNo).delete();
                if (snap.exists && snap.data().status !== 'paid') await dbService._adjustBalance(snap.data().student, -(Number(snap.data().amount) || 0), 0);
            }
            catch (e) { dbService._cloudFail("delete the invoice", e); return false; }
        }
        const local = getLocalDB();
        if (local.invoices_list) {
            local.invoices_list = local.invoices_list.filter(i => i.invoiceNo !== invoiceNo);
            saveLocalDB(local);
        }
        return true;
    },

    // The logged-in student's own balance figures (their user document)
    async getUserBalance(uid) {
        if (isFirebaseConfigured && db) {
            try {
                const doc = await db.collection("users").doc(uid).get();
                if (doc.exists) return { amountPaid: doc.data().amountPaid || 0, amountOwed: doc.data().amountOwed || 0 };
            } catch (e) { console.error("Firestore balance load failed:", e); }
        }
        const u = (getLocalDB().users || []).find(x => x.username === uid);
        return { amountPaid: u ? (u.amountPaid || 0) : 0, amountOwed: u ? (u.amountOwed || 0) : 0 };
    },

    // 20. Payment Methods Operations (Admin Managed)
    async getPaymentMethods() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("payment_methods").get();
                const methods = [];
                snapshot.forEach(doc => methods.push({ id: doc.id, ...doc.data() }));
                // The cloud list is the truth - even when empty. Refresh the local cache so
                // old demo/Nedbank entries stored in this browser can never reappear.
                const cache = getLocalDB();
                cache.payment_methods = methods;
                saveLocalDB(cache);
                return methods;
            } catch (e) {
                console.error("Firestore payment methods fetch failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.payment_methods || local.payment_methods.length === 0) {
            local.payment_methods = JSON.parse(JSON.stringify(DEFAULT_DATABASE.payment_methods || []));
            saveLocalDB(local);
        }
        return local.payment_methods;
    },

    async addPaymentMethod(methodData) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("payment_methods").add({ ...methodData, createdAt: new Date().toISOString() });
            } catch (e) {
                console.error("Firestore add payment method failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.payment_methods || local.payment_methods.length === 0) {
            local.payment_methods = JSON.parse(JSON.stringify(DEFAULT_DATABASE.payment_methods || []));
        }
        local.payment_methods.push({ id: 'pm-' + Date.now(), ...methodData });
        saveLocalDB(local);
    },

    async updatePaymentMethod(id, updateData) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("payment_methods").doc(id).update(updateData);
            } catch (e) {
                console.error("Firestore update payment method failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.payment_methods || local.payment_methods.length === 0) {
            local.payment_methods = JSON.parse(JSON.stringify(DEFAULT_DATABASE.payment_methods || []));
        }
        const idx = local.payment_methods.findIndex(pm => pm.id === id);
        if (idx !== -1) {
            local.payment_methods[idx] = { ...local.payment_methods[idx], ...updateData };
            saveLocalDB(local);
        }
    },

    async deletePaymentMethod(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("payment_methods").doc(id).delete();
            } catch (e) {
                console.error("Firestore delete payment method failed:", e);
            }
        }
        const local = getLocalDB();
        if (!local.payment_methods || local.payment_methods.length === 0) {
            local.payment_methods = JSON.parse(JSON.stringify(DEFAULT_DATABASE.payment_methods || []));
        }
        local.payment_methods = local.payment_methods.filter(pm => pm.id !== id);
        saveLocalDB(local);
    },

    // 21. School Photo Gallery Operations (Admin Managed)
    async getGallery() {
        if (isFirebaseConfigured && db) {
            try {
                const snapshot = await db.collection("gallery").get();
                const items = [];
                snapshot.forEach(doc => items.push({ id: doc.id, ...doc.data() }));
                items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                window.__galleryItems = items;
                return items;
            } catch (e) {
                console.error("Firestore gallery fetch failed:", e);
            }
        }
        window.__galleryItems = getLocalDB().gallery || [];
        return window.__galleryItems;
    },

    // itemData: { title, category, description, dateAdded, imageUrl (full), thumbUrl (small preview) }
    async addGalleryItem(itemData) {
        if (isFirebaseConfigured && db) {
            try {
                const ref = db.collection("gallery").doc();
                const { imageUrl, ...meta } = itemData;
                if (meta.thumbUrl && imageUrl) {
                    await db.collection("gallery_full").doc(ref.id).set({ imageUrl });
                    await ref.set({ ...meta, createdAt: new Date().toISOString() });
                } else {
                    await ref.set({ ...itemData, createdAt: new Date().toISOString() });
                }
                return true;
            } catch (e) { dbService._cloudFail("publish the photo", e); return false; }
        }
        const local = getLocalDB();
        if (!local.gallery) local.gallery = [];
        local.gallery.unshift({ id: 'gal-' + Date.now(), ...itemData });
        saveLocalDB(local);
        return true;
    },

    async getGalleryFull(id) {
        if (isFirebaseConfigured && db) {
            const doc = await db.collection("gallery_full").doc(id).get();
            return doc.exists ? doc.data().imageUrl : null;
        }
        return null;
    },

    async deleteGalleryItem(id) {
        if (isFirebaseConfigured && db) {
            try {
                await db.collection("gallery").doc(id).delete();
                try { await db.collection("gallery_full").doc(id).delete(); } catch (e) {}
            } catch (e) { dbService._cloudFail("delete the photo", e); return false; }
        }
        const local = getLocalDB();
        if (local.gallery) {
            local.gallery = local.gallery.filter(g => g.id !== id);
            saveLocalDB(local);
        }
        return true;
    },

    // One-time tidy-up of photos saved the old way (whole picture inside the list)
    async optimizeGalleryPhotos() {
        if (!(isFirebaseConfigured && db)) return 0;
        const snap = await db.collection("gallery").get();
        let n = 0;
        for (const d of snap.docs) {
            const x = d.data();
            if (!x.thumbUrl && x.imageUrl && x.imageUrl.startsWith('data:')) {
                const thumb = await makeThumbnail(x.imageUrl);
                await db.collection("gallery_full").doc(d.id).set({ imageUrl: x.imageUrl });
                await d.ref.update({ thumbUrl: thumb, imageUrl: firebase.firestore.FieldValue.delete() });
                n++;
            }
        }
        return n;
    }
};

// Short-lived memory of big lists, so opening several screens in a row does not download them again.
// Any change made through dbService clears it. This keeps the daily database reads (and data use) low.
(function addDataCache() {
    const TTL = 25000, cache = {};
    ['getAllUsers', 'getAllGrades', 'getAllAbsences', 'getAllInvoices', 'getStudentMarks', 'getStudentAbsences', 'getUserProfile',
     'getTestStats', 'getLearnersInGrades', 'getMyGrades', 'getGradesForGrades', 'getRecentGrades', 'getTeachers', 'getGallery',
     'getAllClasses', 'getTeacherClasses'].forEach(name => {
        if (typeof dbService[name] !== 'function') return;
        const orig = dbService[name].bind(dbService);
        dbService[name] = async function(...a) {
            const k = name + JSON.stringify(a);
            const hit = cache[k];
            if (hit && Date.now() - hit.t < TTL) return Array.isArray(hit.v) ? hit.v.slice() : hit.v;
            const v = await orig(...a);
            cache[k] = { v, t: Date.now() };
            return Array.isArray(v) ? v.slice() : v;
        };
    });
    Object.keys(dbService).forEach(name => {
        if (typeof dbService[name] !== 'function' || name.startsWith('_')) return;
        if (!/^(add|update|delete|save|set|clear|promote|undo|tag|submit|pay|link|unlink|request|start|recalc|rebuild|upload|create|send|mark|sync|optimize|notify)/.test(name)) return;
        const orig = dbService[name].bind(dbService);
        dbService[name] = async function(...a) {
            try { return await orig(...a); }
            finally { Object.keys(cache).forEach(k => delete cache[k]); }
        };
    });
    window.__clearDataCache = () => Object.keys(cache).forEach(k => delete cache[k]);
})();

// ====================================
// ROUTER IMPLEMENTATION
// ====================================
const routes = {
    '/': homeView,
    '/about': aboutView,
    '/admissions': admissionsView,
    '/classes': classesView,
    '/gallery': galleryView,
    '/news': newsView,
    '/contact': contactView,
    '/login': loginView,
    '/register': registerView,
    '/dashboard/admin': adminDashboardView,
    '/dashboard/teacher': teacherDashboardView,
    '/dashboard/student': studentDashboardView,
    '/dashboard/parent': parentDashboardView
};

const appContainer = document.getElementById('main-content');

// Helper to render view HTML dynamically
window.__hooks = window.__hooks || {};
function render(html) {
    appContainer.innerHTML = html;
    setTimeout(() => {
        appContainer.querySelectorAll('[data-hook]').forEach(el => {
            const fn = window.__hooks[el.dataset.hook];
            if (fn) { try { fn(el); } catch (e) { console.error('hook failed', e); } }
        });
    }, 0);
    appContainer.classList.remove('fade-in');
    void appContainer.offsetWidth; // trigger reflow
    appContainer.classList.add('fade-in');
}

// Authentication Guards for SPA routes
function requireAuth(allowedRole) {
    // In demo or firebase bypass mode, check local session first
    const session = getLocalSession();
    if (session) {
        if (session.role !== allowedRole) {
            showToast(`Access Denied! Redirecting to ${session.role} portal...`, 'error');
            window.location.hash = '#/dashboard/' + session.role;
            return null;
        }
        return session;
    }
    
    // Otherwise, check for active Firebase Auth session if configured
    if (isFirebaseConfigured && auth) {
        const user = auth.currentUser;
        if (!user && window.location.hash.startsWith('#/dashboard')) {
            showToast('Please login to access your portal!', 'error');
            window.location.hash = '#/login';
            return null;
        }
    }
    
    showToast('Session expired. Redirecting to login...', 'error');
    window.location.hash = '#/login';
    return null;
}

// ====================================
// VIEWS
// ====================================

async function homeView() {
    const settings = await dbService.getSiteSettings();
    const contactEmail = settings.email || await dbService.getContactEmail();
    const contactPhone = settings.phone || await dbService.getContactPhone();
    const schoolName = settings.school_name || APP_CONFIG.SCHOOL_NAME;
    const schoolMotto = settings.motto || APP_CONFIG.SCHOOL_MOTTO;

    const showBanner = settings.trial_exams_enabled !== false && settings.show_trial_banner !== false;
    const bannerTitle = settings.trial_banner_title || 'TRIAL EXAMS IN PROGRESS';
    const bannerMsg = settings.trial_banner_msg || 'Mock/Trial examinations are currently underway for candidates.';
    const targetDateStr = settings.trial_banner_date || '';

    const examTarget = targetDateStr ? new Date(targetDateStr) : null;
    const daysLeft = (examTarget && !isNaN(examTarget)) ? Math.max(0, Math.ceil((examTarget - new Date()) / 86400000)) : null;

    // Hero picture: the newest real photo from the school gallery, else the logo
    const galleryItems = await dbService.getGallery();
    const heroSiteImg = settings.has_hero ? await dbService.getSiteImage('hero') : '';
    const heroPhoto = heroSiteImg || (galleryItems || []).find(g => (g.thumbUrl || g.imageUrl) && g.imageUrl !== 'images/logo.jpg');
    const heroImg = heroSiteImg || (heroPhoto ? (heroPhoto.thumbUrl || heroPhoto.imageUrl) : await getSiteLogoUrl(settings));
    // Slideshow: the admin's home photo first, then the newest gallery photos (max 6 pictures)
    const heroSlides = [];
    if (heroSiteImg) heroSlides.push(heroSiteImg);
    (galleryItems || []).forEach(g => { const u = g.thumbUrl || g.imageUrl; if (u && g.imageUrl !== 'images/logo.jpg' && heroSlides.length < 6 && !heroSlides.includes(u)) heroSlides.push(u); });

    // Hero carousel: a welcome slide, then the newest notices (each with a school photo when there is one)
    let heroAnns = [];
    try { heroAnns = ((await dbService.getAnnouncements()) || []).filter(a => a && a.title).slice(0, 3); } catch (e) { heroAnns = []; }
    const heroClip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '...' : s; };
    const carSlides = [{
        kicker: schoolMotto, title: 'Welcome to ' + schoolName, h1: true, text: settings.hero_text || DEFAULT_HERO_TEXT,
        img: heroSlides.length ? heroSlides[0] : '',
        btns: [
            { href: '#/admissions', label: pageTxt(settings, 'hero_btn1'), primary: true },
            { href: '#/about', label: pageTxt(settings, 'hero_btn2') },
            { href: '#/login', label: pageTxt(settings, 'hero_btn3') }
        ]
    }];
    heroAnns.forEach((a, i) => carSlides.push({
        kicker: a.date || 'Notice', title: a.title, text: heroClip(a.content, 170),
        img: heroSlides.length > 1 ? heroSlides[(i + 1) % heroSlides.length] : '',
        btns: [{ href: '#/news', label: 'Read the notice', primary: true }, { href: '#/news', label: 'All news' }]
    }));
    const carLogo = heroPhoto ? '' : heroImg;

    render(`
        ${showBanner ? `
        <!-- Trial Exam Alert Banner -->
        <div id="home-trial-banner" style="background: linear-gradient(135deg, #c0392b, #e74c3c); color: white; padding: 1rem 1.5rem; text-align: center; position: relative; overflow: hidden;">
            <div style="position: absolute; top:0; left:0; width:100%; height:100%; background: repeating-linear-gradient(45deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 10px);">
            </div>
            <div style="position: relative; z-index:1; display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.75rem;">
                <span style="font-size: 1.4rem;"><i class="fas fa-triangle-exclamation"></i></span>
                <div style="max-width: 600px;">
                    <strong style="font-size: 1.05rem; letter-spacing: 0.5px;">${escapeHtml(bannerTitle)}</strong>
                    <p style="margin: 0.1rem 0 0; font-size: 0.85rem; opacity: 0.95;">${escapeHtml(bannerMsg)}</p>
                </div>
                <div style="background: rgba(0,0,0,0.25); padding: 0.4rem 1rem; border-radius: 50px; font-weight: 700; font-size: 0.95rem; white-space: nowrap;">
                    <i class="fas fa-calendar-days"></i> ${daysLeft === null ? 'See timetable' : daysLeft + ' days remaining'}
                </div>
                <button type="button" onclick="openPublicTimetableModal()" style="background: white; color: #c0392b; border: none; cursor: pointer; padding: 0.45rem 1.25rem; border-radius: 50px; font-weight: 700; font-size: 0.85rem; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.2);">View Timetable →</button>
            </div>
        </div>
        ` : ''}

        <section class="hero-car" id="hero-car" aria-roledescription="carousel" aria-label="School highlights">
            <div class="hero-car-track">
                ${carSlides.map((s, i) => `
                <article class="hero-car-slide${i === 0 ? ' is-on' : ''}" aria-hidden="${i === 0 ? 'false' : 'true'}">
                    <div class="hero-car-inner">
                        <div class="hero-car-text">
                            <span class="hero-car-kicker">${escapeHtml(s.kicker)}</span>
                            ${s.h1 ? `<h1 class="hero-car-title">${escapeHtml(s.title)}</h1>` : `<h2 class="hero-car-title">${escapeHtml(s.title)}</h2>`}
                            <p class="hero-car-lead">${escapeHtml(s.text)}</p>
                            <div class="hero-car-actions">${s.btns.map(bt => `<a href="${bt.href}" class="hc-btn${bt.primary ? ' primary' : ''}">${bt.label}</a>`).join('')}</div>
                        </div>
                        <div class="hero-car-media${s.img ? '' : ' is-logo'}">
                            ${s.img ? `<img src="${escapeHtml(s.img)}" alt="" ${i > 0 ? 'loading="lazy"' : ''}>` : `<img src="${escapeHtml(carLogo || heroImg)}" alt="${escapeHtml(schoolName)}">`}
                        </div>
                    </div>
                </article>`).join('')}
            </div>
            ${carSlides.length > 1 ? `
            <button type="button" class="hero-car-arrow prev" aria-label="Previous slide" data-car="prev">&#8249;</button>
            <button type="button" class="hero-car-arrow next" aria-label="Next slide" data-car="next">&#8250;</button>
            <div class="hero-car-dots">${carSlides.map((s, i) => `<button type="button" class="hero-car-dot${i === 0 ? ' is-on' : ''}" aria-label="Slide ${i + 1}" data-car="${i}"></button>`).join('')}</div>` : ''}
        </section>

        <div class="quick-tiles">
            <a href="#/admissions" class="quick-tile" style="--tile: var(--primary-orange);"><i class="fas fa-file-signature"></i><strong>${pageTxt(settings, 'tile1_title')}</strong><span>${pageTxt(settings, 'tile1_text')}</span></a>
            <a href="#/classes" class="quick-tile" style="--tile: var(--primary-green);"><i class="fas fa-chalkboard-user"></i><strong>${pageTxt(settings, 'tile2_title')}</strong><span>${pageTxt(settings, 'tile2_text')}</span></a>
            <a href="#/login" class="quick-tile" style="--tile: var(--primary-blue);"><i class="fas fa-right-to-bracket"></i><strong>${pageTxt(settings, 'tile3_title')}</strong><span>${pageTxt(settings, 'tile3_text')}</span></a>
            <a href="#/news" class="quick-tile" style="--tile: var(--primary-orange);"><i class="fas fa-newspaper"></i><strong>${pageTxt(settings, 'tile4_title')}</strong><span>${pageTxt(settings, 'tile4_text')}</span></a>
        </div>

        <section class="section">
            <h2 class="text-center" style="text-align: center; margin-bottom: 1rem;">${pageTxt(settings, 'why_heading', 'Why Choose ' + schoolName)}</h2>
            ${settings.why_intro ? `<p class="text-center" style="text-align: center; color: var(--gray); max-width: 650px; margin: 0 auto 3rem;">${escapeHtml(settings.why_intro)}</p>` : '<div style="height: 1.5rem;"></div>'}
            <div class="card-grid">
                ${(() => {
                    const wc = (Array.isArray(settings.why_cards) && settings.why_cards.length === 3) ? settings.why_cards : DEFAULT_WHY_CARDS;
                    const look = [
                        { icon: 'fa-bullhorn', color: 'var(--primary-orange)', link: '<a href="#/classes" style="display: inline-block; margin-top: 1rem; font-size: 0.85rem; font-weight: 700; color: var(--primary-orange);">Explore our classes →</a>' },
                        { icon: 'fa-user-check', color: 'var(--primary-green)', link: '<a href="#/login" style="display: inline-block; margin-top: 1rem; font-size: 0.85rem; font-weight: 700; color: var(--primary-green);">Portal login →</a>' },
                        { icon: 'fa-calendar-check', color: 'var(--primary-blue)', link: '<button type="button" onclick="openPublicTimetableModal()" style="display: inline-block; margin-top: 1rem; background: none; border: none; padding: 0; cursor: pointer; font-size: 0.85rem; font-weight: 700; color: var(--primary-blue);">View timetable →</button>' }
                    ];
                    return wc.map((c, i) => `
                <div class="card" style="border-top: 4px solid ${look[i].color};">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1rem;"><i class="fas ${look[i].icon}" style="color: ${look[i].color}; margin-right: 0.5rem;"></i> ${escapeHtml(c.title)}</h3>
                    <p style="color: var(--gray);">${escapeHtml(c.text)}</p>
                    ${look[i].link}
                </div>`).join('');
                })()}
            </div>
        </section>
    `);
}

// Public Timetable Modal Viewable Without Login
window.openPublicTimetableModal = async function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    const settings = await dbService.getSiteSettings();
    const trialExams = await dbService.getTrialExams();
    const weeklyClasses = await dbService.getAllClasses();

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 720px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-calendar-alt" style="color: var(--primary-blue);"></i> Official Academy Timetable & Schedules</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1.5rem;">${escapeHtml(settings.school_name || APP_CONFIG.SCHOOL_NAME)} • ${escapeHtml(settings.address || '')}</p>

            <div class="dashboard-tabs" style="margin-bottom: 1.5rem;">
                <div class="dashboard-tab active" id="tab-btn-trials" onclick="switchTimetableModalTab('trials')">Mock / Trial Examinations</div>
                <div class="dashboard-tab" id="tab-btn-weekly" onclick="switchTimetableModalTab('weekly')">Weekly Tutorial Classes</div>
            </div>

            <div id="timetable-modal-content">
                <div id="timetable-trials-view">
                    <h4 style="color: var(--primary-blue); margin-bottom: 0.75rem;"><i class="fas fa-file-alt" style="color: var(--primary-orange);"></i> Examination Sessions Roster</h4>
                    <div class="admin-table-container">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>Date</th>
                                    <th>Time</th>
                                    <th>Subject & Paper</th>
                                    <th>Grade Level</th>
                                    <th>Room</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${trialExams.length > 0 ? trialExams.map(ex => `
                                    <tr>
                                        <td><strong>${escapeHtml(ex.date)}</strong></td>
                                        <td>${escapeHtml(ex.time || '')}</td>
                                        <td><span class="badge badge-info">${escapeHtml(ex.subject)}</span></td>
                                        <td>${escapeHtml(ex.grade || 'All Grades')}</td>
                                        <td>${escapeHtml(ex.room || '')}</td>
                                    </tr>
                                `).join('') : `
                                    <tr><td colspan="5" style="text-align: center; color: var(--gray);">No trial examinations have been scheduled yet.</td></tr>
                                `}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div id="timetable-weekly-view" style="display: none;">
                    <h4 style="color: var(--primary-blue); margin-bottom: 0.75rem;"><i class="fas fa-chalkboard-teacher" style="color: var(--primary-green);"></i> Weekly Classes</h4>
                    <div class="admin-table-container">
                        <table class="admin-table">
                            <thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Grade</th><th>Room</th></tr></thead>
                            <tbody>
                                ${weeklyClasses.length ? weeklyClasses.map(c => `
                                    <tr>
                                        <td><strong>${escapeHtml(c.day || '')}</strong></td>
                                        <td>${escapeHtml(classTimeLabel(c))}</td>
                                        <td>${escapeHtml(c.subject)}</td>
                                        <td>${escapeHtml(c.grade || '')}</td>
                                        <td>${escapeHtml(c.room || '')}</td>
                                    </tr>`).join('') : '<tr><td colspan="5" style="text-align: center; color: var(--gray);">The weekly timetable has not been published yet.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 1.5rem; flex-wrap: wrap; gap: 1rem;">
                <span style="font-size: 0.85rem; color: var(--gray);"><i class="fas fa-info-circle"></i> Registered learners receive individual personalized schedules on their portal dashboard.</span>
                <button type="button" onclick="closeUserModal()" class="btn btn-secondary" style="padding: 0.5rem 1.5rem;">Close</button>
            </div>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.switchTimetableModalTab = function(tab) {
    const trialsView = document.getElementById('timetable-trials-view');
    const weeklyView = document.getElementById('timetable-weekly-view');
    const btnTrials = document.getElementById('tab-btn-trials');
    const btnWeekly = document.getElementById('tab-btn-weekly');

    if (tab === 'trials') {
        if (trialsView) trialsView.style.display = 'block';
        if (weeklyView) weeklyView.style.display = 'none';
        if (btnTrials) btnTrials.classList.add('active');
        if (btnWeekly) btnWeekly.classList.remove('active');
    } else {
        if (trialsView) trialsView.style.display = 'none';
        if (weeklyView) weeklyView.style.display = 'block';
        if (btnTrials) btnTrials.classList.remove('active');
        if (btnWeekly) btnWeekly.classList.add('active');
    }
};

async function aboutView() {
    const settings = await dbService.getSiteSettings();
    const schoolName = settings.school_name || APP_CONFIG.SCHOOL_NAME;
    const schoolMotto = settings.motto || APP_CONFIG.SCHOOL_MOTTO;
    const aboutText = settings.about || "";
    const mission = settings.mission || "To cultivate intellectual curiosity, academic rigor, and moral resilience in every learner through personalized conceptual instruction.";
    const vision = settings.vision || "To be Lesotho's premier academic center for primary and secondary tutoring, preparing students for university success and global leadership.";
    const values = settings.values || "Excellence, Integrity, Conceptual Mastery, Dedication, Inclusivity";
    const principalName = settings.principal_name || "The Principal";
    const principalMsg = settings.principal_message || "At Marakabei Lerotholi Academy, we believe that every student possesses unlimited potential when given the right guidance, clear concepts, and disciplined practice.";
    const teachers = await dbService.getTeachers();
    const gallery = await dbService.getGallery();
    const aboutLogoUrl = await getSiteLogoUrl(settings);
    const principalPhoto = settings.has_principal ? ((await dbService.getSiteImage('principal')) || aboutLogoUrl) : aboutLogoUrl;

    const formattedAbout = escapeHtml(aboutText)
        .replace(/&lt;strong&gt;(.*?)&lt;\/strong&gt;/g, '<strong>$1</strong>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n\n/g, '</p><p style="margin-top: 1rem;">');

    render(`
        <div class="about-watermark" style="--wm: url('${escapeHtml(aboutLogoUrl)}');">
        <section class="section" style="padding: 4rem 2rem; max-width: 1100px; margin: 0 auto;">
            <div style="text-align: center; margin-bottom: 3.5rem;">
                <h2 style="font-size: 2.3rem; color: var(--primary-blue); margin-bottom: 0.5rem;"><i class="fas fa-graduation-cap" style="color: var(--primary-orange);"></i> About ${escapeHtml(schoolName)}</h2>
                <p style="font-size: 1.15rem; color: var(--gray); font-style: italic;">"${escapeHtml(schoolMotto)}"</p>
            </div>

            <!-- Overview Section -->
            <div class="card" style="background: white; padding: 2.5rem; border-radius: 16px; box-shadow: var(--shadow); margin-bottom: 3rem; line-height: 1.8; font-size: 1.05rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.4rem; margin-bottom: 1rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-university" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Our Story & Purpose</h3>
                <div style="color: var(--dark-text);">
                    <p>${formattedAbout}</p>
                </div>
            </div>

            <!-- Mission, Vision & Values Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.75rem; margin-bottom: 4rem;">
                <div class="card" style="border-top: 4px solid var(--primary-blue); padding: 2rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.75rem;"><i class="fas fa-compass" style="color: var(--primary-blue); margin-right: 0.5rem;"></i> ${pageTxt(settings, 'about_mission')}</h3>
                    <p style="color: var(--dark-text); line-height: 1.6;">${escapeHtml(mission)}</p>
                </div>
                <div class="card" style="border-top: 4px solid var(--primary-orange); padding: 2rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.75rem;"><i class="fas fa-eye" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> ${pageTxt(settings, 'about_vision')}</h3>
                    <p style="color: var(--dark-text); line-height: 1.6;">${escapeHtml(vision)}</p>
                </div>
                <div class="card" style="border-top: 4px solid var(--primary-green); padding: 2rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.75rem;"><i class="fas fa-medal" style="color: var(--primary-green); margin-right: 0.5rem;"></i> ${pageTxt(settings, 'about_values')}</h3>
                    <p style="color: var(--dark-text); line-height: 1.6;">${escapeHtml(values)}</p>
                </div>
            </div>

            <!-- Leadership Note -->
            <div class="card" style="background: linear-gradient(135deg, rgba(27,54,93,0.04), rgba(242,101,34,0.04)); border: 1px solid var(--light-gray); padding: 2.5rem; border-radius: 16px; margin-bottom: 4rem; display: flex; gap: 2rem; align-items: center; flex-wrap: wrap;">
                <div style="flex-shrink: 0; text-align: center;">
                    <img src="${escapeHtml(principalPhoto)}" style="width: 100px; height: 100px; border-radius: 50%; object-fit: cover; border: 3px solid var(--primary-orange);" alt="Principal">
                    <h4 style="color: var(--primary-blue); margin-top: 0.5rem; font-size: 1.05rem;">${escapeHtml(principalName)}</h4>
                    <span style="font-size: 0.8rem; color: var(--gray); font-weight: 600;">${pageTxt(settings, 'principal_title')}</span>
                </div>
                <div style="flex: 1; min-width: 260px;">
                    <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin-bottom: 0.75rem;">${pageTxt(settings, 'principal_heading')}</h3>
                    <p style="font-style: italic; color: var(--dark-text); line-height: 1.7; margin-bottom: 1rem;">"${escapeHtml(principalMsg)}"</p>
                    <p style="font-size: 0.85rem; color: var(--gray);"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(settings.address || '')}</p>
                </div>
            </div>

            <!-- Educators Showcase -->
            <div style="margin-bottom: 4rem;">
                <h3 style="font-size: 1.8rem; color: var(--primary-blue); margin-bottom: 0.5rem; text-align: center;"><i class="fas fa-chalkboard-teacher" style="color: var(--primary-green);"></i> ${pageTxt(settings, 'educators_heading')}</h3>
                <p style="color: var(--gray); text-align: center; margin-bottom: 2rem;">${pageTxt(settings, 'educators_intro')}</p>
                <div id="public-teachers-showcase" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 2rem;">
                    ${teachers.length > 0 ? teachers.map(t => `
                        <div class="teacher-card">
                            <img src="${t.avatarData || 'images/logo.jpg'}" class="teacher-avatar-lg" alt="${escapeHtml(t.name)}">
                            <h4 style="color: var(--primary-blue); font-size: 1.15rem; margin-bottom: 0.25rem;">${escapeHtml(t.name)}</h4>
                            <span style="color: var(--primary-orange); font-weight: 700; font-size: 0.85rem; margin-bottom: 0.5rem;">${escapeHtml(t.title || 'Educator')}</span>
                            <p style="font-size: 0.85rem; color: var(--gray); margin-bottom: 0.75rem;">${escapeHtml(t.qualification || 'Certified Educator')}</p>
                            <div style="display: flex; gap: 0.4rem; flex-wrap: wrap; justify-content: center; margin-bottom: 0.75rem;">
                                ${(t.subjects || ['Tutoring']).map(sub => `<span class="badge badge-info" style="font-size: 0.75rem;">${escapeHtml(sub)}</span>`).join('')}
                            </div>
                            <p style="font-size: 0.85rem; color: var(--dark-text); line-height: 1.5; margin: 0;">${escapeHtml(t.bio || 'Dedicated to student conceptual mastery.')}</p>
                        </div>
                    `).join('') : `
                        <p style="color: var(--gray); grid-column: 1/-1; text-align: center;">Our educators directory is currently being updated by the administration.</p>
                    `}
                </div>
            </div>

            <!-- Campus Photo Highlights -->
            <div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2rem; flex-wrap: wrap; gap: 1rem;">
                    <h3 style="font-size: 1.8rem; color: var(--primary-blue); margin: 0;"><i class="fas fa-images" style="color: var(--primary-orange);"></i> ${pageTxt(settings, 'photos_heading')}</h3>
                    <a href="#/gallery" class="btn btn-secondary" style="font-size: 0.9rem;">${pageTxt(settings, 'photos_link')}</a>
                </div>
                <div class="gallery-grid">
                    ${gallery.slice(0, 3).map(g => `
                        <div class="gallery-card">
                            <div class="gallery-img-wrap" onclick="openGalleryPhoto('${escapeHtml(g.id)}')">
                                <img loading="lazy" src="${g.thumbUrl || g.imageUrl}" alt="${escapeHtml(g.title)}">
                            </div>
                            <div class="gallery-info">
                                <span class="gallery-tag">${escapeHtml(g.category || 'School')}</span>
                                <h4 style="color: var(--primary-blue); font-size: 1rem; margin-bottom: 0.25rem;">${escapeHtml(g.title)}</h4>
                                <p style="font-size: 0.85rem; color: var(--gray); margin: 0;">${escapeHtml(g.description || '')}</p>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        </section>
        </div>
    `);
}

async function admissionsView() {
    const settings = await dbService.getSiteSettings();
    const feeStructures = await dbService.getFeeStructures();
    const schoolName = settings.school_name || APP_CONFIG.SCHOOL_NAME;
    const currency = settings.currency || APP_CONFIG.DEFAULT_CURRENCY;
    const subjects = settings.subjects || ["Mathematics", "Physical Science", "Biology", "Chemistry", "English Language", "Accounting", "Economics", "Geography", "Development Studies (DS)", "Sesotho"];
    const gradeLevels = (settings.grade_levels && settings.grade_levels.length) ? settings.grade_levels : ["Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12"];
    const isOpen = settings.admissions_open !== false;
    const intakeTitle = settings.admissions_intake || 'Admissions';
    const instructions = settings.admissions_instructions || 'Applications are open for all grades and tutorial sessions. Complete the online form below. A student reference number will be generated immediately.';

    render(`
        <section class="section" style="padding: 4rem 2rem; max-width: 1100px; margin: 0 auto;">
            <!-- Header -->
            <div style="text-align: center; margin-bottom: 3rem;">
                <span class="badge ${isOpen ? 'badge-approved' : 'badge-declined'}" style="font-size: 0.85rem; padding: 0.4rem 1rem; margin-bottom: 0.75rem;">
                    ${isOpen ? '<i class="fas fa-circle-check"></i> Admissions & Enrollments Open' : '<i class="fas fa-circle-xmark"></i> Applications Closed'}
                </span>
                <h2 style="font-size: 2.3rem; color: var(--primary-blue); margin-bottom: 0.5rem;"><i class="fas fa-file-signature" style="color: var(--primary-orange);"></i> Admissions at ${escapeHtml(schoolName)}</h2>
                <p style="font-size: 1.1rem; color: var(--gray); max-width: 700px; margin: 0 auto;">${escapeHtml(intakeTitle)} ${settings.address ? '• ' + escapeHtml(settings.address) : ''}</p>
                <p style="color: var(--dark-text); max-width: 750px; margin: 0.75rem auto 0; font-size: 0.95rem; line-height: 1.6;">${escapeHtml(instructions)}</p>
            </div>

            <!-- 4-Step Process Timeline -->
            <div class="admissions-steps">
                <div class="step-card active">
                    <div class="step-number">1</div>
                    <h4>${pageTxt(settings, 'step1_title')}</h4>
                    <p>${pageTxt(settings, 'step1_text')}</p>
                </div>
                <div class="step-card">
                    <div class="step-number">2</div>
                    <h4>${pageTxt(settings, 'step2_title')}</h4>
                    <p>${pageTxt(settings, 'step2_text')}</p>
                </div>
                <div class="step-card">
                    <div class="step-number">3</div>
                    <h4>${pageTxt(settings, 'step3_title')}</h4>
                    <p>${pageTxt(settings, 'step3_text')}</p>
                </div>
                <div class="step-card">
                    <div class="step-number">4</div>
                    <h4>${pageTxt(settings, 'step4_title')}</h4>
                    <p>${pageTxt(settings, 'step4_text')}</p>
                </div>
            </div>

            <!-- Fee Schedule Overview -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 16px; box-shadow: var(--shadow); margin-bottom: 3.5rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-money-check-alt" style="color: var(--primary-green); margin-right: 0.5rem;"></i> Tuition & Fee Structure</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Official fee schedule for the current academic session (${currency} - Maloti/ZAR).</p>
                    </div>
                    <span class="badge badge-info" style="font-size: 0.8rem;">Standard Academy Rates</span>
                </div>
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Programme / Description</th>
                                <th>Applicable Grade</th>
                                <th>Billing Frequency</th>
                                <th>Tuition Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${feeStructures.map(f => `
                                <tr>
                                    <td>
                                        <strong style="color: var(--primary-blue);">${escapeHtml(f.title)}</strong>
                                        <div style="font-size: 0.8rem; color: var(--gray);">${escapeHtml(f.description || '')}</div>
                                    </td>
                                    <td><span class="badge badge-info">${escapeHtml(f.grade)}</span></td>
                                    <td>${escapeHtml(f.frequency)}</td>
                                    <td style="font-weight: 700; color: var(--primary-green); font-size: 1.05rem;">${formatMoney(f.amount, currency)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Interactive Application Form -->
            <div class="card" id="application-form-container" style="background: white; padding: 2.5rem; border-radius: 16px; box-shadow: var(--shadow); margin-bottom: 3.5rem;">
                <div style="border-bottom: 2px solid var(--light-gray); padding-bottom: 1rem; margin-bottom: 2rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.4rem; margin-bottom: 0.25rem;"><i class="fas fa-user-plus" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Online Learner Enrollment Application</h3>
                    <p style="color: var(--gray); font-size: 0.9rem;">Please provide complete and accurate information. The details will be logged immediately on the portal and sent to the school administration.</p>
                </div>

                <form onsubmit="submitAdmissionsApplicationFlow(event)">
                    <!-- Learner Section -->
                    <h4 style="color: var(--primary-blue); margin-bottom: 1rem; font-size: 1.1rem; border-left: 4px solid var(--primary-orange); padding-left: 0.5rem;">1. Learner Information</h4>
                    <div class="form-grid" style="margin-bottom: 1.25rem;">
                        <div class="form-group">
                            <label class="form-label">Student First Name *</label>
                            <input type="text" id="admStudentFirstName" class="form-control" placeholder="e.g. Thabo" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Student Last Name *</label>
                            <input type="text" id="admStudentLastName" class="form-control" placeholder="e.g. Molapo" required>
                        </div>
                    </div>

                    <div class="form-grid" style="margin-bottom: 1.25rem;">
                        <div class="form-group">
                            <label class="form-label">Date of Birth *</label>
                            <input type="date" id="admStudentDob" class="form-control" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Gender *</label>
                            <select id="admStudentGender" class="form-control">
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                                <option value="Other">Other</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Grade Level Applying For *</label>
                            <select id="admStudentGrade" class="form-control" required>
                                ${gradeLevels.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="form-group" style="margin-bottom: 1.5rem;">
                        <label class="form-label">Current / Previous School Attended *</label>
                        <input type="text" id="admPreviousSchool" class="form-control" placeholder="e.g. Maseru High School, Lesotho High, etc." required>
                    </div>

                    <div class="form-group" style="margin-bottom: 2rem;">
                        <label class="form-label">Target Tutorial Subjects of Focus (Select all that apply) *</label>
                        <div class="subject-chips-container" id="adm-subjects-checkboxes">
                            ${subjects.map((sub, i) => `
                                <label style="display: inline-flex; align-items: center; gap: 0.35rem; background: var(--light-bg); padding: 0.4rem 0.8rem; border-radius: 50px; font-size: 0.85rem; cursor: pointer; border: 1px solid var(--light-gray);">
                                    <input type="checkbox" name="admSubject" value="${escapeHtml(sub)}" ${i < 3 ? 'checked' : ''}>
                                    <span>${escapeHtml(sub)}</span>
                                </label>
                            `).join('')}
                        </div>
                    </div>

                    <!-- Guardian Section -->
                    <h4 style="color: var(--primary-blue); margin-bottom: 1rem; font-size: 1.1rem; border-left: 4px solid var(--primary-blue); padding-left: 0.5rem;">2. Parent / Guardian Details</h4>
                    <div class="form-grid" style="margin-bottom: 1.25rem;">
                        <div class="form-group">
                            <label class="form-label">Guardian Full Name *</label>
                            <input type="text" id="admGuardianName" class="form-control" placeholder="e.g. 'M’e Lerato Molapo" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Relationship to Learner *</label>
                            <select id="admGuardianRelationship" class="form-control">
                                <option value="Mother">Mother</option>
                                <option value="Father">Father</option>
                                <option value="Guardian">Legal Guardian</option>
                                <option value="Sponsor">Sponsor / Relative</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-grid" style="margin-bottom: 1.25rem;">
                        <div class="form-group">
                            <label class="form-label">Contact Phone Number * (Lesotho or International)</label>
                            <input type="tel" id="admGuardianPhone" class="form-control" placeholder="e.g. +266 5123 4567" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Contact Email Address *</label>
                            <input type="email" id="admGuardianEmail" class="form-control" placeholder="e.g. guardian@gmail.com" required>
                        </div>
                    </div>

                    <div class="form-grid" style="margin-bottom: 1.5rem;">
                        <div class="form-group">
                            <label class="form-label">Physical Residential Address / Town *</label>
                            <input type="text" id="admGuardianAddress" class="form-control" placeholder="e.g. Stadium Area, Maseru, Lesotho" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Emergency Contact (Name & Number)</label>
                            <input type="text" id="admEmergencyContact" class="form-control" placeholder="e.g. Uncle Ntate Khotso (+266 6200 0000)">
                        </div>
                    </div>

                    <!-- Intake Term and Special Notes -->
                    <h4 style="color: var(--primary-blue); margin-bottom: 1rem; font-size: 1.1rem; border-left: 4px solid var(--primary-green); padding-left: 0.5rem;">3. Academic Session & Additional Notes</h4>
                    <div class="form-grid" style="margin-bottom: 1.25rem;">
                        <div class="form-group">
                            <label class="form-label">Desired Intake Session *</label>
                            <select id="admSessionTerm" class="form-control">
                                ${((settings.intake_options && settings.intake_options.length) ? settings.intake_options : ['Immediate', ...termNamesOf(settings).map(n => n + ' intake')]).map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Learner Special Needs or Medical Notes</label>
                            <input type="text" id="admMedicalNotes" class="form-control" placeholder="e.g. None / Asthma / Spectacles">
                        </div>
                    </div>

                    <div class="form-group" style="margin-bottom: 2rem;">
                        <label class="form-label">Additional Academic Goals / Requests for the Principal</label>
                        <textarea id="admAcademicGoals" rows="3" class="form-control" placeholder="Tell us specific topics or exams the student needs assistance with..." style="resize: vertical;"></textarea>
                    </div>

                    <div class="form-group" style="margin-bottom: 2rem;">
                        <label class="form-label"><i class="fas fa-paperclip"></i> Supporting documents (optional)</label>
                        <p style="color: var(--gray); font-size: 0.82rem; margin: 0 0 0.75rem;">Upload a clear photo or PDF. Each file can be up to 1.5 MB (photos are shrunk automatically). You may also bring the originals on the first day.</p>
                        ${ADMISSION_DOC_TYPES.map(d => `
                        <div style="margin-bottom: 0.6rem;">
                            <label style="font-size: 0.85rem; font-weight: 600; color: var(--primary-blue);">${d.label}</label>
                            <input type="file" id="admDoc_${d.key}" accept=".pdf,.jpg,.jpeg,.png" class="form-control" style="padding: 0.45rem;">
                        </div>`).join('')}
                    </div>

                    <button type="submit" id="admSubmitBtn" class="btn btn-primary" style="width: 100%; padding: 1.1rem; font-size: 1.05rem; background: var(--primary-orange); display: flex; align-items: center; justify-content: center; gap: 0.75rem;">
                        <i class="fas fa-paper-plane"></i> Submit Application & Generate Reference
                    </button>
                </form>
            </div>

            <!-- Public Application Status Tracker -->
            <div class="status-tracker-box" id="tracker-section">
                <h3 style="color: var(--primary-blue); font-size: 1.35rem; margin-bottom: 0.5rem;"><i class="fas fa-search" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Track Existing Application Status</h3>
                <p style="color: var(--gray); font-size: 0.9rem; margin-bottom: 1.5rem;">Already applied? Type your generated Application Reference Number (e.g. <code>APP-XXXXX-XXXX</code>) or registered parent email address below to inspect your real-time review status.</p>
                <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1.5rem;">
                    <input type="text" id="admTrackerQueryInput" placeholder="Enter your reference number (e.g. APP-...)" class="form-control" style="flex: 1; min-width: 250px;">
                    <button type="button" onclick="checkAdmissionStatusFlow()" class="btn btn-primary" style="background: var(--primary-blue); padding: 0.75rem 1.75rem;">
                        <i class="fas fa-search"></i> Check Status
                    </button>
                </div>
                <div id="admTrackerResultContainer" style="display: none;"></div>
            </div>
        </section>
    `);
}

// Handler for Submitting the Admissions Application Form
const ADMISSION_DOC_TYPES = [
    { key: 'birth', label: 'Birth certificate or ID' },
    { key: 'report', label: 'Latest school report' },
    { key: 'photo', label: 'Passport-size photo' },
    { key: 'other', label: 'Other (e.g. transfer letter)' }
];

window.submitAdmissionsApplicationFlow = async function(e) {
    e.preventDefault();
    const btn = document.getElementById('admSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Processing & Generating Reference...`;

    try {
        const studentFirst = document.getElementById('admStudentFirstName').value.trim();
        const studentLast = document.getElementById('admStudentLastName').value.trim();
        const studentDob = document.getElementById('admStudentDob').value;
        const studentGender = document.getElementById('admStudentGender').value;
        const studentGrade = document.getElementById('admStudentGrade').value;
        const previousSchool = document.getElementById('admPreviousSchool').value.trim();

        const selectedSubjects = Array.from(document.querySelectorAll('input[name="admSubject"]:checked')).map(cb => cb.value);

        const guardianName = document.getElementById('admGuardianName').value.trim();
        const guardianRel = document.getElementById('admGuardianRelationship').value;
        const guardianPhone = document.getElementById('admGuardianPhone').value.trim();
        const guardianEmail = document.getElementById('admGuardianEmail').value.trim();
        const guardianAddress = document.getElementById('admGuardianAddress').value.trim();
        const emergencyContact = document.getElementById('admEmergencyContact').value.trim();

        const sessionTerm = document.getElementById('admSessionTerm').value;
        const medicalNotes = document.getElementById('admMedicalNotes').value.trim();
        const academicGoals = document.getElementById('admAcademicGoals').value.trim();

        const refNumber = generateUniqueId('APP');
        const studentFullName = `${studentFirst} ${studentLast}`;

        // read the uploaded documents first (photos are shrunk, big files are refused)
        const admDocs = [];
        for (const t of ADMISSION_DOC_TYPES) {
            const input = document.getElementById('admDoc_' + t.key);
            if (input && input.files && input.files[0]) {
                btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Preparing ${t.label}...`;
                let f;
                try { f = await readFileForUpload(input.files[0], 1.5 * 1024 * 1024); }
                catch (er) {
                    showToast(t.label + ': ' + (er.message || 'could not read this file.'), "error");
                    btn.disabled = false;
                    btn.innerHTML = `<i class="fas fa-paper-plane"></i> Submit Application & Generate Reference`;
                    return;
                }
                admDocs.push({ key: t.key, label: t.label, fileName: f.name, fileType: input.files[0].type, size: f.size, dataUrl: f.dataUrl });
            }
        }

        const applicationData = {
            refNumber,
            studentName: studentFullName,
            studentFirstName: studentFirst,
            studentLastName: studentLast,
            studentDob,
            studentGender,
            studentGrade,
            previousSchool,
            subjects: selectedSubjects,
            guardianName,
            guardianRelationship: guardianRel,
            guardianPhone,
            guardianEmail,
            guardianAddress,
            emergencyContact,
            sessionTerm,
            medicalNotes,
            academicGoals,
            adminNotes: 'Application received and queued for academic evaluation.',
            documents: admDocs.map(d => ({ key: d.key, label: d.label, fileName: d.fileName, size: d.size }))
        };

        // 1. Save directly into Firestore and local DB
        const savedApp = await dbService.submitAdmissionApplication(applicationData);
        if (!savedApp) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fas fa-paper-plane"></i> Submit Application & Generate Reference`;
            return;
        }
        if (admDocs.length) {
            btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Uploading documents...`;
            const upOk = await dbService.uploadAdmissionDocuments(savedApp.id, admDocs);
            if (!upOk) showToast("Your application was received, but the documents could not be uploaded. Please bring copies to the school.", "error");
        }

        // 2. Format detailed text for direct email dispatch & mailto fallback
        const emailSubject = `[Admissions Application] ${studentFullName} - ${studentGrade} (${refNumber})`;
        const emailBody = `NEW ADMISSIONS APPLICATION SUBMISSION\n` +
            `----------------------------------------\n` +
            `Application Ref: ${refNumber}\n` +
            `Date Submitted: ${new Date().toLocaleString()}\n\n` +
            `LEARNER DETAILS:\n` +
            `• Full Name: ${studentFullName}\n` +
            `• Date of Birth: ${studentDob} (${studentGender})\n` +
            `• Grade Level: ${studentGrade}\n` +
            `• Previous School: ${previousSchool}\n` +
            `• Target Subjects: ${selectedSubjects.join(', ')}\n\n` +
            `PARENT / GUARDIAN CONTACT:\n` +
            `• Full Name: ${guardianName} (${guardianRel})\n` +
            `• Phone: ${guardianPhone}\n` +
            `• Email: ${guardianEmail}\n` +
            `• Physical Address: ${guardianAddress}\n` +
            `• Emergency Contact: ${emergencyContact || 'None specified'}\n\n` +
            `ACADEMIC SESSION & NOTES:\n` +
            `• Intake Session: ${sessionTerm}\n` +
            `• Medical / Special Needs: ${medicalNotes || 'None'}\n` +
            `• Goals / Remarks: ${academicGoals || 'None'}\n` +
            `• Documents uploaded: ${admDocs.length ? admDocs.map(d => d.label).join(', ') : 'None'}\n\n` +
            `Submitted to ${APP_CONFIG.SCHOOL_NAME} Portal.`;

        // Attempt EmailJS dispatch
        const emailResult = await sendEmailNotification({
            toEmail: await getAdminNotifyEmail(),
            subject: emailSubject,
            bodyText: emailBody,
            templateParams: {
                student_name: studentFullName,
                guardian_name: guardianName,
                guardian_phone: guardianPhone,
                guardian_email: guardianEmail,
                grade: studentGrade,
                ref_number: refNumber
            }
        });

        // 3. Display Confirmation Modal with 1-Click Email Trigger & Copy options
        showAdmissionSuccessModal(applicationData, emailResult.mailtoUrl, emailResult.emailJsSent);
        showToast(`Application successfully registered! Ref: ${refNumber}`, 'success');

        // Reset form
        document.querySelector('#application-form-container form').reset();

    } catch (err) {
        console.error("Admissions submission error:", err);
        showToast("Error processing admission application. Please try again.", "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-paper-plane"></i> Submit Application & Generate Reference`;
    }
};

// Modal confirming application submission with 1-click email action
window.showAdmissionSuccessModal = function(app, mailtoUrl, emailJsDispatched) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 580px; text-align: center;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <div style="color: var(--primary-green); font-size: 3.5rem; margin-bottom: 0.5rem;">
                <i class="fas fa-check-circle"></i>
            </div>
            <h3 style="color: var(--primary-blue); font-size: 1.5rem; margin-bottom: 0.5rem;">Application Successfully Logged!</h3>
            <p style="color: var(--gray); font-size: 0.95rem; margin-bottom: 1.5rem;">Your learner profile is securely recorded on the portal database.</p>

            <div style="background: rgba(27, 54, 93, 0.05); border: 2px dashed var(--primary-blue); border-radius: 12px; padding: 1.25rem; margin-bottom: 1.5rem; text-align: left;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
                    <span style="font-size: 0.85rem; color: var(--gray); font-weight: 700; text-transform: uppercase;">Official Reference No:</span>
                    <strong style="font-family: monospace; font-size: 1.2rem; color: var(--primary-orange);">${escapeHtml(app.refNumber)}</strong>
                </div>
                <div style="font-size: 0.9rem; line-height: 1.6; color: var(--dark-text);">
                    <div><strong>Learner:</strong> ${escapeHtml(app.studentName)} (${escapeHtml(app.studentGrade)})</div>
                    <div><strong>Guardian:</strong> ${escapeHtml(app.guardianName)} (${escapeHtml(app.guardianPhone)})</div>
                    <div><strong>Session:</strong> ${escapeHtml(app.sessionTerm)}</div>
                    <div><strong>Status:</strong> <span class="badge badge-pending">Pending Board Review</span></div>
                </div>
            </div>

            <div style="display: flex; flex-direction: column; gap: 0.75rem; margin-bottom: 1.5rem;">
                <a href="${mailtoUrl}" target="_blank" class="btn btn-primary" style="background: var(--primary-blue); padding: 0.85rem; text-decoration: none; display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
                    <i class="fas fa-envelope-open-text"></i> Send Copy Directly via Email (1-Click Mailto)
                </a>
                <button type="button" onclick="navigator.clipboard.writeText('${escapeHtml(app.refNumber)}'); showToast('Reference number copied!', 'info');" class="btn btn-secondary" style="padding: 0.75rem;">
                    <i class="fas fa-copy"></i> Copy Reference Number (${escapeHtml(app.refNumber)})
                </button>
            </div>

            <p style="font-size: 0.85rem; color: var(--gray); line-height: 1.5;">
                ${emailJsDispatched ? '<i class="fas fa-circle-check"></i> An automated email notification was also dispatched to the administration.' : '<i class="fas fa-circle-info"></i> Click the button above to send a copy directly from your email app if needed.'}
                You can check your status anytime using the tracker at the bottom of this page.
            </p>

            <button type="button" onclick="closeUserModal()" class="btn btn-secondary" style="margin-top: 1rem; width: 100%;">Close Confirmation</button>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

// Check Application Status on Public Admissions Page
window.checkAdmissionStatusFlow = async function() {
    const input = document.getElementById('admTrackerQueryInput');
    const container = document.getElementById('admTrackerResultContainer');
    if (!input || !container) return;

    const query = input.value.trim();
    if (!query) {
        showToast("Please enter your Application Reference Number", "error");
        return;
    }

    container.style.display = 'block';
    container.innerHTML = `<div style="text-align: center; padding: 1.5rem; color: var(--gray);"><i class="fas fa-spinner fa-spin"></i> Searching admissions records...</div>`;

    const app = await dbService.getAdmissionByRef(query);
    if (!app) {
        container.innerHTML = `
            <div style="background: #fff3cd; color: #856404; padding: 1.25rem; border-radius: 8px; border-left: 4px solid #ffc107;">
                <i class="fas fa-exclamation-triangle"></i> No admission application found matching <strong>${escapeHtml(query)}</strong>. Please verify your reference number or email address.
            </div>
        `;
        return;
    }

    let statusBadge = '<span class="badge badge-pending">Pending Review</span>';
    if (app.status === 'approved') statusBadge = '<span class="badge badge-approved">Application Approved</span>';
    else if (app.status === 'assessment_scheduled') statusBadge = '<span class="badge badge-info">Assessment Scheduled</span>';
    else if (app.status === 'declined') statusBadge = '<span class="badge badge-declined">Application Declined</span>';

    container.innerHTML = `
        <div style="background: white; border: 1px solid var(--light-gray); border-left: 5px solid var(--primary-blue); padding: 1.5rem; border-radius: 8px; box-shadow: var(--shadow);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; flex-wrap: wrap; gap: 0.5rem;">
                <h4 style="color: var(--primary-blue); margin: 0; font-size: 1.15rem;">Application Reference: <code>${escapeHtml(app.refNumber || app.id)}</code></h4>
                ${statusBadge}
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.75rem; font-size: 0.9rem; color: var(--dark-text); margin-bottom: 1rem;">
                <div><strong>Learner:</strong> ${escapeHtml(app.studentName)}</div>
                <div><strong>Grade:</strong> ${escapeHtml(app.studentGrade)}</div>
                <div><strong>Date Applied:</strong> ${escapeHtml(app.date || new Date(app.createdAt).toLocaleDateString())}</div>
            </div>
            <div style="background: var(--light-bg); padding: 1rem; border-radius: 6px; font-size: 0.85rem; color: var(--dark-text);">
                <strong>Administration Remarks / Instructions:</strong>
                <p style="margin: 0.25rem 0 0; color: var(--gray);">${escapeHtml(app.adminNotes || 'Your application is currently under academic review. You will be contacted for next steps.')}</p>
            </div>
        </div>
    `;
};

async function galleryView() {
    const settings = await dbService.getSiteSettings();
    render(`
        <section class="section" style="padding: 4rem 2rem; max-width: 1200px; margin: 0 auto;">
            <h2 style="font-size: 2.25rem; color: var(--primary-blue); margin-bottom: 0.5rem; text-align: center;"><i class="fas fa-images" style="color: var(--primary-orange);"></i> ${pageTxt(settings, 'gallery_title')}</h2>
            <p style="color: var(--gray); text-align: center; margin-bottom: 3rem;">${pageTxt(settings, 'gallery_intro')}</p>
            
            <div id="full-gallery-grid" class="gallery-grid">
                <p style="color: var(--gray); grid-column: 1/-1; text-align: center;">Loading school gallery photos...</p>
            </div>
        </section>
    `);

    dbService.getGallery().then(gallery => {
        const container = document.getElementById('full-gallery-grid');
        if (!container) return;
        if (gallery.length === 0) {
            container.innerHTML = `<p style="color: var(--gray); grid-column: 1/-1; text-align: center;">No school pictures uploaded yet. Admin can upload pictures in the portal.</p>`;
            return;
        }
        container.innerHTML = gallery.map(g => `
            <div class="gallery-card">
                <div class="gallery-img-wrap" onclick="openGalleryPhoto('${escapeHtml(g.id)}')">
                    <img loading="lazy" src="${g.thumbUrl || g.imageUrl}" alt="${escapeHtml(g.title)}">
                </div>
                <div class="gallery-info">
                    <span class="gallery-tag">${escapeHtml(g.category || 'School')}</span>
                    <h4 style="color: var(--primary-blue); font-size: 1rem; margin-bottom: 0.25rem;">${escapeHtml(g.title)}</h4>
                    <p style="font-size: 0.85rem; color: var(--gray); margin: 0;">${escapeHtml(g.description || '')}</p>
                </div>
            </div>
        `).join('');
    });
}

window.openLightboxModal = function(imageUrl, title) {
    let modal = document.getElementById('lightbox-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'lightbox-modal';
        modal.className = 'lightbox-modal';
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <button class="lightbox-close" onclick="closeLightboxModal()">&times;</button>
        <img src="${imageUrl}" class="lightbox-img" alt="${escapeHtml(title)}">
        <div class="lightbox-caption">${escapeHtml(title)}</div>
    `;
    setTimeout(() => modal.classList.add('active'), 50);
};

window.closeLightboxModal = function() {
    const modal = document.getElementById('lightbox-modal');
    if (modal) modal.classList.remove('active');
};

async function classesView() {
    const settings = await dbService.getSiteSettings();
    const subjects = settings.subjects || ["Mathematics", "Physical Science", "Biology", "Chemistry", "English Language", "Accounting", "Economics", "Geography", "Development Studies (DS)", "Sesotho"];
    const feeStructures = await dbService.getFeeStructures();
    const currency = settings.currency || APP_CONFIG.DEFAULT_CURRENCY;

    render(`
        <section class="section" style="padding: 4rem 2rem; max-width: 1100px; margin: 0 auto;">
            <div style="text-align: center; margin-bottom: 3.5rem;">
                <h2 style="font-size: 2.25rem; color: var(--primary-blue); margin-bottom: 0.5rem;"><i class="fas fa-book-open" style="color: var(--primary-green);"></i> Our Curricula & Offerings</h2>
                <p style="color: var(--gray); max-width: 650px; margin: 0 auto;">${escapeHtml(settings.classes_intro || 'Explore the subjects we teach and the grade levels we support.')}</p>
            </div>

            <!-- Subject Disciplines Grid -->
            <div class="card-grid" style="margin-bottom: 4rem;">
                ${subjects.map(sub => {
                    const d = (settings.subject_details || {})[sub] || {};
                    return `
                    <div class="card" style="border-top: 4px solid var(--primary-blue);">
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.75rem;">
                            <h3 style="color: var(--primary-blue); font-size: 1.2rem; margin: 0;">${escapeHtml(sub)}</h3>
                            ${d.tag ? `<span class="badge badge-info" style="font-size: 0.75rem;">${escapeHtml(d.tag)}</span>` : ''}
                        </div>
                        ${d.description ? `<p style="color: var(--gray); font-size: 0.9rem; line-height: 1.5; margin-bottom: 1rem;">${escapeHtml(d.description)}</p>` : ''}
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <span style="font-size: 0.8rem; color: var(--primary-orange); font-weight: 700;">${escapeHtml(d.grades || '')}</span>
                            <a href="#/admissions" style="font-size: 0.85rem; color: var(--primary-blue); font-weight: 600;">Enroll →</a>
                        </div>
                    </div>`;
                }).join('')}
            </div>

            <!-- Fee Bands -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 16px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin-bottom: 1rem;"><i class="fas fa-tags" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Tuition Bands & Options</h3>
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Curriculum Level</th>
                                <th>Grade Range</th>
                                <th>Schedule</th>
                                <th>Tuition Rate</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${feeStructures.map(f => `
                                <tr>
                                    <td><strong>${escapeHtml(f.title)}</strong></td>
                                    <td><span class="badge badge-info">${escapeHtml(f.grade)}</span></td>
                                    <td>${escapeHtml(f.frequency)}</td>
                                    <td style="font-weight: 700; color: var(--primary-green); font-size: 1.05rem;">${formatMoney(f.amount, currency)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
                <div style="text-align: center; margin-top: 1.5rem;">
                    <a href="#/admissions" class="btn btn-primary" style="padding: 0.75rem 2rem;"><i class="fas fa-file-signature"></i> Apply for Any Class</a>
                </div>
            </div>
        </section>
    `);
}

async function newsView() {
    const settings = await dbService.getSiteSettings();
    render(`
        <section class="section" style="padding: 4rem 2rem; max-width: 900px; margin: 0 auto;">
            <h2 style="font-size: 2.25rem; color: var(--primary-blue); margin-bottom: 2rem;"><i class="fas fa-bullhorn" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> ${pageTxt(settings, 'news_title')}</h2>
            <div id="public-announcements-feed" style="display: flex; flex-direction: column; gap: 1.5rem;">
                <p style="color: var(--gray);">Loading active notices...</p>
            </div>
        </section>
    `);
    
    dbService.getAnnouncements().then(announcements => {
        const feed = document.getElementById('public-announcements-feed');
        if (!feed) return;
        if (announcements.length === 0) {
            feed.innerHTML = `<p style="color: var(--gray);">No current notices published.</p>`;
            return;
        }
        feed.innerHTML = announcements.map(ann => `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); border-left: 5px solid var(--primary-orange);">
                <div style="display: flex; justify-content: space-between; flex-wrap: wrap; margin-bottom: 1rem;">
                    <h3 style="color: var(--primary-blue); margin: 0; font-size: 1.25rem;">${escapeHtml(ann.title)}</h3>
                    <span style="color: var(--gray); font-size: 0.85rem; font-weight: 600;"><i class="fas fa-calendar-alt"></i> ${escapeHtml(ann.date)}</span>
                </div>
                <p style="color: var(--dark-text); line-height: 1.6;">${escapeHtml(ann.content)}</p>
                <div style="margin-top: 1rem; font-size: 0.8rem; color: var(--primary-blue); font-weight: 700;">Posted by: ${escapeHtml(ann.author)}</div>
            </div>
        `).join('');
    });
}

async function contactView() {
    const settings = await dbService.getSiteSettings();
    const contactEmail = settings.email || await dbService.getContactEmail();
    const contactPhone = settings.phone || await dbService.getContactPhone();
    const address = settings.address || "";

    render(`
        <section class="section" style="padding: 4rem 2rem; max-width: 800px; margin: 0 auto;">
            <h2 class="text-center" style="text-align: center; margin-bottom: 0.5rem; font-size: 2.2rem;">${pageTxt(settings, 'contact_title')}</h2>
            <p class="text-center" style="text-align: center; color: var(--gray); margin-bottom: 2.5rem;">${pageTxt(settings, 'contact_intro')}</p>

            <!-- Contact Info Cards -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2.5rem;">
                <div style="background: white; border-radius: 12px; padding: 1.25rem 1.5rem; box-shadow: var(--shadow); display: flex; align-items: center; gap: 1rem;">
                    <div style="width: 44px; height: 44px; border-radius: 50%; background: rgba(27,54,93,0.1); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i class="fas fa-envelope" style="color: var(--primary-blue);"></i>
                    </div>
                    <div>
                        <div style="font-size: 0.75rem; color: var(--gray); font-weight: 600; text-transform: uppercase;">Email Address</div>
                        <div style="font-size: 0.9rem; color: var(--dark-text); font-weight: 600;">${escapeHtml(contactEmail)}</div>
                    </div>
                </div>
                <div style="background: white; border-radius: 12px; padding: 1.25rem 1.5rem; box-shadow: var(--shadow); display: flex; align-items: center; gap: 1rem;">
                    <div style="width: 44px; height: 44px; border-radius: 50%; background: rgba(27,54,93,0.1); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i class="fas fa-phone" style="color: var(--primary-blue);"></i>
                    </div>
                    <div>
                        <div style="font-size: 0.75rem; color: var(--gray); font-weight: 600; text-transform: uppercase;">Direct Line</div>
                        <div style="font-size: 0.9rem; color: var(--dark-text); font-weight: 600;">${escapeHtml(contactPhone)}</div>
                    </div>
                </div>
                <div style="background: white; border-radius: 12px; padding: 1.25rem 1.5rem; box-shadow: var(--shadow); display: flex; align-items: center; gap: 1rem;">
                    <div style="width: 44px; height: 44px; border-radius: 50%; background: rgba(27,54,93,0.1); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i class="fas fa-map-marker-alt" style="color: var(--primary-blue);"></i>
                    </div>
                    <div>
                        <div style="font-size: 0.75rem; color: var(--gray); font-weight: 600; text-transform: uppercase;">Campus Location</div>
                        <div style="font-size: 0.9rem; color: var(--dark-text); font-weight: 600;">${escapeHtml(address)}</div>
                    </div>
                </div>
            </div>

            <form onsubmit="submitContactFormFlow(event)" style="display: flex; flex-direction: column; gap: 1.25rem; background: white; padding: 2.5rem; border-radius: 16px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.5rem;"><i class="fas fa-paper-plane" style="color: var(--primary-orange);"></i> Send a Direct Inquiry</h3>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Full Name *</label>
                        <input type="text" id="contactFullName" placeholder="e.g. Ntate Lerotholi" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Email Address *</label>
                        <input type="email" id="contactEmailInput" placeholder="e.g. parent@gmail.com" class="form-control" required>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Contact Phone Number</label>
                        <input type="tel" id="contactPhoneInput" placeholder="e.g. +266 5199 0000" class="form-control">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Subject / Topic *</label>
                        <input type="text" id="contactSubjectInput" placeholder="e.g. Grade 11 STEM Tutoring Inquiry" class="form-control" required>
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Your Message *</label>
                    <textarea id="contactMessageInput" rows="4" placeholder="How can we assist you today? Provide any student details or questions..." class="form-control" style="resize: vertical;" required></textarea>
                </div>
                <button type="submit" id="contactSubmitBtn" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem; padding: 0.9rem;">
                    <i class="fas fa-envelope"></i> Send Inquiry Message
                </button>
            </form>
        </section>
    `);
}

window.submitContactFormFlow = async function(e) {
    e.preventDefault();
    const btn = document.getElementById('contactSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Sending message...`;

    try {
        const name = document.getElementById('contactFullName').value.trim();
        const email = document.getElementById('contactEmailInput').value.trim();
        const phone = document.getElementById('contactPhoneInput').value.trim();
        const subject = document.getElementById('contactSubjectInput').value.trim();
        const message = document.getElementById('contactMessageInput').value.trim();

        const msgRecord = await dbService.submitContactMessage({
            name,
            email,
            phone,
            subject,
            message
        });

        // Universal Email notification attempt
        const emailText = `NEW INQUIRY FROM WEBSITE\n------------------------\nFrom: ${name}\nEmail: ${email}\nPhone: ${phone || 'N/A'}\nSubject: ${subject}\n\nMessage:\n${message}`;
        const emailRes = await sendEmailNotification({
            toEmail: await getAdminNotifyEmail(),
            subject: `[Website Inquiry] ${subject} - from ${name}`,
            bodyText: emailText,
            templateParams: {
                from_name: name,
                reply_to: email,
                message: message,
                subject: subject
            }
        });

        showToast("Thank you! Your inquiry has been sent to our administration.", "success");
        e.target.reset();

    } catch (err) {
        console.error("Contact message error:", err);
        showToast("Message could not be dispatched. Please reach out via phone.", "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fas fa-envelope"></i> Send Inquiry Message`;
    }
};

function loginView() {
    render(`
        <section class="section" style="max-width: 420px; margin: 4rem auto; padding: 0 1rem;">
            <div style="background: white; padding: 3rem 2.5rem; border-radius: 16px; box-shadow: var(--shadow); text-align: center;">
                <h2 style="margin-bottom: 1rem; color: var(--primary-blue); font-weight: 700;">Secure Login</h2>
                <p style="color: var(--gray); margin-bottom: 2rem; font-size: 0.95rem;">Enter credentials below to access your portal dashboard.</p>
                
                ${APP_CONFIG.SHOW_DEMO_BANNER && !isFirebaseConfigured ? `
                <div style="background: #fff3cd; color: #856404; padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1.5rem; font-size: 0.85rem; text-align: left; border-left: 4px solid #ffc107;">
                    <i class="fas fa-exclamation-triangle"></i> <strong>Demo Mode Active:</strong> Choose a test account or register a new student account:
                </div>
                ` : ''}

                <div style="display: flex; flex-direction: column; gap: 1.25rem; text-align: left;">
                    ${APP_CONFIG.SHOW_DEMO_BANNER && !isFirebaseConfigured ? `
                    <div class="form-group">
                        <label class="form-label" for="demoRoleSelect">Select Test Role</label>
                        <select id="demoRoleSelect" class="form-control" style="font-family: var(--font-main);">
                            <option value="student">Student (Alex)</option>
                            <option value="teacher">Teacher (Mr. Smith)</option>
                            <option value="parent">Parent (Sarah)</option>
                            <option value="admin">Admin</option>
                        </select>
                    </div>
                    ` : ''}
                    
                    <div class="form-group">
                        <label class="form-label">Email Address / Username</label>
                        <div style="position: relative;">
                            <input type="text" id="emailInput" placeholder="Enter your email or username" class="form-control" style="padding-left: 2.5rem;">
                            <i class="fas fa-envelope" style="position: absolute; left: 1rem; top: 1rem; color: var(--gray);"></i>
                        </div>
                    </div>
                    
                    <div class="form-group">
                        <label class="form-label">Password</label>
                        <div style="position: relative;">
                            <input type="password" id="passwordInput" placeholder="Enter password" class="form-control" style="padding-left: 2.5rem;">
                            <i class="fas fa-lock" style="position: absolute; left: 1rem; top: 1rem; color: var(--gray);"></i>
                        </div>
                    </div>
                    
                    <button class="btn btn-primary" id="loginBtn" style="width: 100%; margin-top: 1rem; padding: 1rem;">Verify & Enter Portal</button>
                    
                    <p style="margin-top: 1.5rem; font-size: 0.9rem; text-align: center; color: var(--gray);">
                        New user? <a href="#/register" style="color: var(--primary-blue); font-weight: 600; text-decoration: underline;">Register here</a>
                    </p>

                    ${isFirebaseConfigured ? `<p style="margin-top: 1rem; font-size: 0.85rem; text-align: center;"><a href="javascript:void(0)" onclick="forgotPasswordFlow()" style="color: var(--primary-blue); font-weight: 600;">Forgot your password?</a></p>` : `<p style="margin-top: 1rem; font-size: 0.8rem; text-align: center;"><a href="javascript:void(0)" onclick="resetLocalDBFlow();" style="color: var(--gray);">Reset local demo data</a></p>`}

                    ${APP_CONFIG.SHOW_DEMO_BANNER ? `
                    <div style="margin-top: 1.5rem; text-align: center; border-top: 1px solid var(--light-gray); padding-top: 1rem;">
                        <button onclick="toggleForceDemoModeFlow()" class="btn btn-secondary" style="padding: 0.5rem 1rem; font-size: 0.8rem; border-color: var(--primary-orange); color: var(--primary-orange); width: 100%;">
                            ${forceDemoMode ? "<i class='fas fa-plug'></i> Switch to Cloud Mode (Firebase)" : "<i class='fas fa-plug'></i> Switch to Offline Demo Mode"}
                        </button>
                    </div>
                    ` : ''}
                </div>
            </div>
        </section>
    `);

    document.getElementById('loginBtn').addEventListener('click', async () => {
        const usernameOrEmail = document.getElementById('emailInput').value.trim();
        const password = document.getElementById('passwordInput').value;

        if (!usernameOrEmail || !password) {
            showToast("Please supply both credentials!", "error");
            return;
        }

        const btn = document.getElementById('loginBtn');
        btn.innerText = "Authenticating...";
        btn.disabled = true;

        // Try local storage login first
        const localDb = getLocalDB();
        const matchedLocalUserByName = localDb.users.find(u => 
            u.username === usernameOrEmail.toLowerCase() ||
            u.email === usernameOrEmail.toLowerCase()
        );

        if (matchedLocalUserByName) {
            if (matchedLocalUserByName.password === password) {
                // Check student/user approval status
                if (matchedLocalUserByName.status === 'pending_approval') {
                    showToast("Registration Pending Approval! Your account is currently under review by the school administration.", "error");
                    btn.innerText = "Verify & Enter Portal";
                    btn.disabled = false;
                    return;
                }
                if (matchedLocalUserByName.status === 'declined') {
                    showToast("Account Registration Declined. Please contact the school administration office.", "error");
                    btn.innerText = "Verify & Enter Portal";
                    btn.disabled = false;
                    return;
                }

                setLocalSession(matchedLocalUserByName);
                showToast(`Welcome back, ${matchedLocalUserByName.name}!`, "success");
                setTimeout(() => {
                    window.location.hash = '#/dashboard/' + matchedLocalUserByName.role;
                }, 1200);
                return;
            } else {
                showToast("Incorrect password for account!", "error");
                btn.innerText = "Verify & Enter Portal";
                btn.disabled = false;
                return;
            }
        }

        // If local user is not found and Firebase is configured, attempt cloud login!
        if (isFirebaseConfigured && auth) {
            if (!usernameOrEmail.includes('@')) {
                showToast("Username not found locally, and cloud authentication requires a valid email address!", "error");
                btn.innerText = "Verify & Enter Portal";
                btn.disabled = false;
                return;
            }
            try {
                const userCredential = await auth.signInWithEmailAndPassword(usernameOrEmail, password);
                
                // Retrieve role profile document from Firestore
                const docSnap = await db.collection("users").doc(userCredential.user.uid).get();
                
                if (docSnap.exists) {
                    const data = docSnap.data();
                    if (data.status === 'pending_approval') {
                        showToast("Registration Pending Approval! Your cloud account is waiting for Principal approval.", "error");
                        btn.innerText = "Verify & Enter Portal";
                        btn.disabled = false;
                        return;
                    }
                    if (data.status === 'archived') {
                        showToast("This account has been archived (the learner has left the school).", "error");
                        btn.innerText = "Verify & Enter Portal";
                        btn.disabled = false;
                        try { await auth.signOut(); } catch (e) {}
                        return;
                    }
                    if (data.status === 'declined') {
                        showToast("Account Registration Declined.", "error");
                        btn.innerText = "Verify & Enter Portal";
                        btn.disabled = false;
                        return;
                    }

                    const sessionUser = {
                        uid: userCredential.user.uid,
                        name: data.name,
                        role: data.role,
                        email: data.email,
                        avatarData: data.avatarData || null,
                        title: data.role === 'admin' ? 'Administrator' : data.role === 'teacher' ? 'Educator' : 'Student'
                    };
                    setLocalSession(sessionUser);
                    showToast(`Welcome back, ${data.name}!`, "success");
                    setTimeout(() => {
                        window.location.hash = '#/dashboard/' + data.role;
                    }, 1200);
                } else {
                    showToast("User role map missing in database!", "error");
                    btn.innerText = "Verify & Enter Portal";
                    btn.disabled = false;
                }
            } catch (error) {
                showToast("Authentication Failed: " + error.message, "error");
                btn.innerText = "Verify & Enter Portal";
                btn.disabled = false;
            }
        } else {
            showToast("Invalid credentials. Please check your email and password.", "error");
            btn.innerText = "Verify & Enter Portal";
            btn.disabled = false;
        }
    });
}

async function registerView() {
    const regSettings = await dbService.getSiteSettings();
    const regGrades = (regSettings.grade_levels && regSettings.grade_levels.length) ? regSettings.grade_levels : ["Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12"];
    render(`
        <section class="section" style="max-width: 420px; margin: 4rem auto; padding: 0 1rem;">
            <div style="background: white; padding: 3rem 2.5rem; border-radius: 16px; box-shadow: var(--shadow); text-align: center;">
                <h2 style="margin-bottom: 1rem; color: var(--primary-blue); font-weight: 700;">Create Account</h2>
                <p style="color: var(--gray); margin-bottom: 2rem; font-size: 0.95rem;">Join ${escapeHtml(APP_CONFIG.SCHOOL_NAME)} today.</p>
                
                <div style="display: flex; flex-direction: column; gap: 1.25rem; text-align: left;">
                    <div class="form-group">
                        <label class="form-label">Full Name</label>
                        <input type="text" id="regName" placeholder="Full name" class="form-control">
                    </div>
                    
                    <div class="form-group">
                        <label class="form-label">Account Role</label>
                        <select id="regRole" class="form-control" style="font-family: var(--font-main);">
                            <option value="student">Student</option>
                            <option value="teacher">Teacher</option>
                            <option value="parent">Parent</option>
                            ${isFirebaseConfigured ? '' : '<option value="admin">Admin (Principal)</option>'}
                        </select>
                    </div>
                    <div class="form-group" id="regGradeGroup">
                        <label class="form-label">Grade / Class</label>
                        <select id="regGrade" class="form-control" style="font-family: var(--font-main);">
                            ${regGrades.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('')}
                        </select>
                    </div>
                    
                    <div class="form-group">
                        <label class="form-label">Email Address</label>
                        <input type="email" id="regEmail" placeholder="e.g. name@example.com" class="form-control">
                    </div>
                    
                    <div class="form-group">
                        <label class="form-label">Password (min 6 chars)</label>
                        <input type="password" id="regPassword" placeholder="Create password" class="form-control">
                    </div>
                    
                    <button class="btn btn-primary" id="registerBtn" style="width: 100%; margin-top: 1rem; padding: 1rem;">Submit Registration</button>
                    
                    <p style="margin-top: 1.5rem; font-size: 0.9rem; text-align: center; color: var(--gray);">
                        Already registered? <a href="#/login" style="color: var(--primary-blue); font-weight: 600; text-decoration: underline;">Login here</a>
                    </p>
                </div>
            </div>
        </section>
    `);

    const regRoleEl = document.getElementById('regRole');
    const toggleRegGrade = () => { document.getElementById('regGradeGroup').style.display = regRoleEl.value === 'student' ? '' : 'none'; };
    regRoleEl.addEventListener('change', toggleRegGrade);
    toggleRegGrade();

    document.getElementById('registerBtn').addEventListener('click', async () => {
        const name = document.getElementById('regName').value.trim();
        const role = document.getElementById('regRole').value;
        const grade = role === 'student' ? document.getElementById('regGrade').value : '';
        const email = document.getElementById('regEmail').value.trim();
        const password = document.getElementById('regPassword').value;

        if(!name || !email || !password) {
            showToast("Please fill in all profile fields!", "error");
            return;
        }

        if (password.length < 6) {
            showToast("Password must be at least 6 characters long!", "error");
            return;
        }

        if (!isFirebaseConfigured) {
            const local = getLocalDB();
            const username = name.split(' ')[0].toLowerCase() + Math.floor(Math.random() * 100);
            
            // New student/parent/teacher registrations set to pending_approval (unless admin)
            const initialStatus = role === 'admin' ? 'approved' : 'pending_approval';

            const newUser = {
                username: username,
                password: password,
                name: name,
                role: role,
                email: email,
                status: initialStatus,
                dateRegistered: new Date().toISOString().split('T')[0],
                avatarData: null,
                grade: grade,
                title: role === 'admin' ? 'Administrator' : role === 'teacher' ? 'Educator' : 'Student'
            };
            
            local.users.push(newUser);
            saveLocalDB(local);
            
            if (initialStatus === 'pending_approval') {
                showToast("Registration submitted! Your account is pending Admin approval.", "info");
                setTimeout(() => {
                    window.location.hash = '#/login';
                }, 1500);
            } else {
                setLocalSession(newUser);
                showToast("Admin account registered!", "success");
                setTimeout(() => {
                    window.location.hash = '#/dashboard/admin';
                }, 1200);
            }
            return;
        }

        // Real Firebase Auth signup
        try {
            const btn = document.getElementById('registerBtn');
            btn.innerText = "Registering Account...";
            btn.disabled = true;

            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            const user = userCredential.user;
            try { user.sendEmailVerification(); } catch (e) {}
            
            const initialStatus = role === 'admin' ? 'approved' : 'pending_approval';

            await db.collection("users").doc(user.uid).set({
                name: name,
                role: role,
                email: email,
                status: initialStatus,
                dateRegistered: new Date().toISOString().split('T')[0],
                createdAt: new Date().toISOString(),
                ...(grade ? { grade } : {})
            });

            if (initialStatus === 'pending_approval') {
                showToast("Cloud registration submitted! Account pending Admin approval.", "info");
                setTimeout(() => {
                    window.location.hash = '#/login';
                }, 1500);
            } else {
                const sessionUser = {
                    uid: user.uid,
                    name: name,
                    role: role,
                    email: email,
                    title: 'Administrator'
                };
                setLocalSession(sessionUser);
                showToast("Account created successfully!", "success");
                setTimeout(() => {
                    window.location.hash = '#/dashboard/' + role;
                }, 1200);
            }
        } catch (error) {
            showToast("Registration Error: " + error.message, "error");
            const btn = document.getElementById('registerBtn');
            btn.innerText = "Submit Registration";
            btn.disabled = false;
        }
    });
}

// ====================================
// DYNAMIC DASHBOARDS COMPONENT RENDERING
// ====================================

// Layout Helper for Dashboards
function renderDashboardLayout(title, menuItems, contentHtml, currentUserProfile) {
    const sidebarHtml = menuItems.map(item => `
        <li class="${item.active ? 'active' : ''}" onclick="${item.onClick || 'void(0)'}">
            <a href="javascript:void(0)" style="display: flex; align-items: center; gap: 10px;">
                <span style="display:inline-flex;width:1.5em;justify-content:center;flex-shrink:0;"><i class="fas ${item.icon}"></i></span> ${item.label}
            </a>
        </li>
    `).join('');

    const profileName = currentUserProfile ? currentUserProfile.name : 'User';
    const profileRole = currentUserProfile ? currentUserProfile.role.toUpperCase() : 'PORTAL';
    
    // Support dynamic profile image rendering: if avatarData is present, use it. Otherwise fallback to initials.
    const isImageAvatar = currentUserProfile && currentUserProfile.avatarData;
    const profileAvatarHtml = isImageAvatar 
        ? `<img src="${currentUserProfile.avatarData}" class="profile-avatar-sm" style="width: 44px; height: 44px;">`
        : `<div style="background: var(--primary-blue); color: white; font-weight: bold; width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: var(--shadow); font-size: 1.1rem;">
            ${getAvatarInitials(currentUserProfile.name)}
           </div>`;

    return `
        <div class="dashboard-layout">
            <aside class="sidebar">
                <div class="sidebar-brand" style="padding: 1.5rem; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 2rem;">
                    <h3 style="color: white; font-size: 1.25rem; margin: 0;"><i class="fas fa-graduation-cap" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>${escapeHtml(APP_CONFIG.SCHOOL_NAME)}</h3>
                </div>
                <ul class="sidebar-menu">
                    ${sidebarHtml}
                    <li style="margin-top: auto; padding-top: 4rem;">
                        <a href="javascript:void(0)" id="logoutBtn" style="color: var(--primary-orange); display: flex; align-items: center; gap: 10px;">
                            <span>←</span> Logout
                        </a>
                    </li>
                </ul>
            </aside>
            <main class="dashboard-content">
                <div class="dashboard-header" style="background: white; padding: 1.5rem; border-radius: 12px; box-shadow: var(--shadow); display: flex; justify-content: space-between; align-items: center; margin-bottom: 2rem;">
                    <div>
                        <h2 style="font-size: 1.5rem; color: var(--primary-blue); font-weight: 700; margin: 0;">${title}</h2>
                        <p style="color: var(--gray); font-size: 0.9rem; margin-top: 0.25rem; margin-bottom: 0;">${escapeHtml(APP_CONFIG.SCHOOL_MOTTO)}</p>
                    </div>
                    <div class="user-profile" style="display: flex; align-items: center; gap: 1rem;">
                        <div data-hook="notifBell" data-uid="${escapeHtml(currentUserProfile.uid || currentUserProfile.username || '')}" data-role="${escapeHtml(currentUserProfile.role || '')}"></div>
                        <div style="text-align: right;">
                            <span style="display: block; font-weight: 600; color: var(--primary-blue);">${profileName}</span>
                            <span style="font-size: 0.75rem; color: var(--gray); font-weight: 600;">${profileRole}</span>
                        </div>
                        <label title="Change profile picture" style="position: relative; cursor: pointer; display: inline-block;">
                            ${profileAvatarHtml}
                            <span style="position: absolute; right: -2px; bottom: -2px; background: var(--primary-orange); color: white; width: 20px; height: 20px; border-radius: 50%; font-size: 0.6rem; display: flex; align-items: center; justify-content: center; border: 2px solid white;"><i class="fas fa-camera"></i></span>
                            <input type="file" accept="image/*" style="display: none;" onchange="uploadAvatarFlow(event, '${escapeHtml(currentUserProfile.uid || currentUserProfile.username || '')}')">
                        </label>
                    </div>
                </div>
                <div class="dashboard-body">
                    ${contentHtml}
                </div>
            </main>
        </div>
    `;
}

// 1. STUDENT PORTAL
async function studentDashboardView(activeTab = 'overview') {
    const session = requireAuth('student');
    if (!session) return;

    // Read full student user details to get real-time profile picture
    const studentUser = await dbService.getUserProfile(session.uid || session.username);
    if (studentUser) {
        session.avatarData = studentUser.avatarData;
        setLocalSession(session); // keep session sync
    }

    const local = getLocalDB();
    const myGrade = studentUser && studentUser.grade ? String(studentUser.grade).trim().toLowerCase() : '';
    const allClasses = await dbService.getAllClasses();
    const myClasses = allClasses.filter(c => !myGrade || !c.grade || String(c.grade).trim().toLowerCase() === myGrade);
    const studentSchedules = myClasses.map(c => ({ subject: c.subject, day: c.day, time: classTimeLabel(c), room: c.room || '' }));
    let nextClassSubject = 'No classes scheduled';
    let nextClassTime = 'Ask your school to publish the timetable';
    const upcoming = nextClassFor(myClasses);
    if (upcoming) {
        nextClassSubject = upcoming.c.subject;
        nextClassTime = `${upcoming.today ? 'Today' : upcoming.c.day} ${classTimeLabel(upcoming.c)}${upcoming.c.room ? ' (' + upcoming.c.room + ')' : ''}`;
    } else if (studentSchedules.length > 0) {
        nextClassSubject = studentSchedules[0].subject;
        nextClassTime = `${studentSchedules[0].day || ''} ${studentSchedules[0].time}`.trim();
    }

    // Dynamic Average Mark Calculation
    const allMarks = await dbService.getStudentMarks(session.uid || session.username);
    const termSt0 = await dbService.getSiteSettings();
    const curPeriod = currentPeriodKey(termSt0);
    const grades = allMarks.filter(g => periodMatches(g.period, curPeriod, curPeriod));
    let totalMarks = 0;
    let averageMark = 0;
    let standing = 'Satisfactory';
    if (grades.length > 0) {
        averageMark = Math.round(weightedOverall(grades, assessmentTypesOf(termSt0)));
        if (averageMark >= 85) standing = 'Honours List';
        else if (averageMark >= 75) standing = 'Excellent Standing';
        else if (averageMark >= 50) standing = 'Satisfactory Progress';
        else standing = 'Needs Academic Attention';
    }

    const assignments = await dbService.getAssignments(session.uid || session.username);
    const pendingAssignments = assignments.filter(a => a.status === 'pending');

    // Attendance Calculation
    const studentAbsences = (await dbService.getStudentAbsences(session.uid || session.username)).filter(a => periodMatches(a.period, curPeriod, curPeriod));
    const termTotalDays = await dbService.getTermDays();
    const attendancePercent = Math.max(0, Math.round(((termTotalDays - studentAbsences.length) / termTotalDays) * 100));

    const siteSt = await dbService.getSiteSettings();
    const trialOn = siteSt.trial_exams_enabled !== false;
    if (!trialOn && activeTab === 'trial-exams') activeTab = 'overview';

    // Sidebar tab selection menu
    const menuItems = [
        { label: 'Overview', icon: 'fa-house', active: activeTab === 'overview', onClick: "studentDashboardView('overview')" },
        { label: 'Academic Grades', icon: 'fa-chart-line', active: activeTab === 'grades', onClick: "studentDashboardView('grades')" },
        { label: 'My Performance', icon: 'fa-chart-column', active: activeTab === 'performance', onClick: "studentDashboardView('performance')" },
        { label: 'My Report', icon: 'fa-file-lines', active: activeTab === 'report', onClick: "studentDashboardView('report')" },
        { label: 'Fees & Payments', icon: 'fa-credit-card', active: activeTab === 'fees', onClick: "studentDashboardView('fees')" },
        ...(trialOn ? [{ label: 'Trial Exams', icon: 'fa-file-pen', active: activeTab === 'trial-exams', onClick: "studentDashboardView('trial-exams')" }] : []),
        { label: 'Messages', icon: 'fa-comments', active: activeTab === 'messages', onClick: "studentDashboardView('messages')" },
        { label: 'Resource Library', icon: 'fa-book-open', active: activeTab === 'resources', onClick: "studentDashboardView('resources')" },
        { label: 'Forums', icon: 'fa-people-group', active: activeTab === 'forums', onClick: "studentDashboardView('forums')" }
    ];

    let bodyHtml = '';

    if (activeTab === 'performance') {
        bodyHtml = `<div data-hook="studentPerformance" data-uid="${escapeHtml(session.uid || session.username)}"><p style="color: var(--gray);">Loading your graph...</p></div>`;
    } else if (activeTab === 'report') {
        bodyHtml = `<div data-hook="studentReport" data-uid="${escapeHtml(session.uid || session.username)}" data-name="${escapeHtml(session.name || '')}"><p style="color: var(--gray);">Generating your report...</p></div>`;
    } else if (activeTab === 'admissions') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-file-signature" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Learner Admissions & Online Applications Queue</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Review applications submitted online by parents, approve enrolments, or dispatch follow-up notifications.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <select id="admin-admissions-filter-status" onchange="renderAdminAdmissionsTable(this.value, document.getElementById('admin-admissions-search').value)" class="form-control" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                            <option value="all">All Applications (${admissionsList.length})</option>
                            <option value="pending_review" selected>Pending Review (${pendingAdmissions.length})</option>
                            <option value="assessment_scheduled">Assessment Scheduled</option>
                            <option value="approved">Approved & Enrolled</option>
                            <option value="declined">Declined</option>
                        </select>
                        <input type="text" id="admin-admissions-search" oninput="renderAdminAdmissionsTable(document.getElementById('admin-admissions-filter-status').value, this.value)" placeholder="Search by name, ref, grade..." class="form-control" style="width: 220px; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                    </div>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Ref #</th>
                                <th>Date</th>
                                <th>Learner Name</th>
                                <th>Grade</th>
                                <th>Parent / Guardian</th>
                                <th>Phone & Email</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="admin-admissions-table-body">
                            <tr>
                                <td colspan="8" style="text-align: center; color: var(--gray);">Loading applications...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'inquiries') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-inbox" style="color: var(--primary-blue); margin-right: 0.5rem;"></i> Website Contact Inquiries & Feedback</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Messages and queries submitted through the public Contact page.</p>
                    </div>
                    <span class="badge badge-info">${contactMessages.length} Total Inquiries</span>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>From Name</th>
                                <th>Email</th>
                                <th>Phone</th>
                                <th>Subject</th>
                                <th>Message</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-inquiries-table-body">
                            <tr>
                                <td colspan="7" style="text-align: center; color: var(--gray);">Loading inquiries...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'overview') {
        bodyHtml = `
            <div class="widget-grid">
                <div class="widget" style="background: linear-gradient(135deg, var(--primary-blue), #2a5298); color: white; border: none;">
                    <div class="widget-icon" style="background: rgba(255,255,255,0.15); color: white;"><i class="fas fa-calendar-check"></i></div>
                    <div class="widget-info">
                        <h4 style="color: rgba(255,255,255,0.8);">Next Subject</h4>
                        <p style="color: white; font-size: 1.15rem; margin-top: 0.2rem;">${escapeHtml(nextClassSubject)}</p>
                        <span style="font-size: 0.8rem; opacity: 0.8;">${escapeHtml(nextClassTime)}</span>
                    </div>
                </div>
                
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-award"></i></div>
                    <div class="widget-info">
                        <h4>Academic Average</h4>
                        <p>${grades.length > 0 ? averageMark + '%' : 'N/A'}</p>
                    </div>
                </div>

                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-orange); background: rgba(242, 101, 34, 0.08);"><i class="fas fa-clipboard-list"></i></div>
                    <div class="widget-info">
                        <h4>Homework Pending</h4>
                        <p id="pending-count">${pendingAssignments.length}</p>
                    </div>
                </div>

                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27, 54, 93, 0.08);"><i class="fas fa-calendar-check"></i></div>
                    <div class="widget-info">
                        <h4>Term Attendance</h4>
                        <p>${attendancePercent}%</p>
                    </div>
                </div>
            </div>

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-calendar-alt" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>My Interactive Timetable</h3>
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 1rem;">
                    ${studentSchedules.length > 0 ? studentSchedules.map(s => `
                        <div class="dynamic-list-item" style="border-left-color: var(--primary-green); flex-direction: column; align-items: flex-start; gap: 0.5rem;">
                            <h4 style="color: var(--primary-blue); margin: 0; font-size: 1.1rem;">${escapeHtml(s.subject)}</h4>
                            <span style="font-size: 0.85rem; color: var(--gray);"><i class="far fa-clock"></i> ${escapeHtml((s.day ? s.day + ' ' : '') + s.time)}</span>
                            ${s.room ? `<span style="font-size: 0.85rem; color: var(--primary-orange); font-weight: 600;"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(s.room)}</span>` : ''}
                        </div>
                    `).join('') : '<p style="color: var(--gray);">No classes scheduled yet.</p>'}
                </div>
            </div>

            <div style="display: flex; gap: 2rem; flex-wrap: wrap; margin-bottom: 2rem;">
                <div style="flex: 1; min-width: 280px; text-align: center;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); display: flex; flex-direction: column; align-items: center; justify-content: center;">
                        <h3 style="color: var(--primary-blue); font-size: 1.1rem; margin-bottom: 1.5rem;"><i class="fas fa-user-circle"></i> Student Profile Picture</h3>
                        
                        <div class="avatar-upload-container" onclick="document.getElementById('avatarFileInput').click()">
                            <img src="${session.avatarData || 'images/logo.jpg'}" id="student-avatar-preview" class="profile-avatar-lg" style="object-fit: cover;">
                            <div class="avatar-upload-overlay">
                                <i class="fas fa-camera" style="font-size: 1.5rem; margin-bottom: 0.25rem;"></i>
                                <span>Upload Photo</span>
                            </div>
                        </div>
                        <input type="file" id="avatarFileInput" accept="image/*" style="display: none;" onchange="uploadAvatarFlow(event, '${session.uid || session.username}')">
                        <p style="color: var(--gray); font-size: 0.8rem; margin-top: 1rem;">Click above to select a local picture. Max 1MB.</p>
                    </div>
                </div>

                <div style="flex: 2; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); height: 100%;">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-bullhorn" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Active Notice Board</h3>
                        <div id="student-announcements-list" style="display: flex; flex-direction: column; gap: 1rem;">
                            <p style="color: var(--gray);">Fetching school announcements...</p>
                        </div>
                    </div>
                </div>
            </div>

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-file-invoice" style="color: var(--primary-green); margin-right: 0.5rem;"></i>My Homework Assignments Sheets</h3>
                <div id="student-assignments-feed" style="display: flex; flex-direction: column; gap: 1rem;">
                    <p style="color: var(--gray);">Loading homework listings...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'grades') {
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap; margin-bottom: 2rem;">
                <div style="flex: 1; min-width: 300px;">
                    <div class="metric-ring-container" style="text-align: center;">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1rem;">Term Progress Meter <small style="display:block;font-size:0.8rem;color:var(--gray);font-weight:500;">${escapeHtml(periodLabel(curPeriod, termSt0))}</small></h3>
                        <div style="font-size: 3rem; font-weight: 800; color: var(--primary-green);">${grades.length > 0 ? averageMark + '%' : 'N/A'}</div>
                        <p style="font-weight: 700; color: var(--primary-blue); margin-top: 0.5rem; text-transform: uppercase; font-size: 0.85rem; letter-spacing: 0.5px;">${standing}</p>
                        
                        <div class="progress-bar-container" style="margin-top: 1.5rem; width: 80%;">
                            <div class="progress-bar-fill" style="width: ${grades.length > 0 ? averageMark : 0}%;"></div>
                        </div>
                        <p style="color: var(--gray); font-size: 0.8rem; margin-top: 0.75rem;">Average of ${grades.length} assessment${grades.length === 1 ? '' : 's'} this term</p>
                    </div>
                </div>

                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-file-signature" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Published Assessments & Test Scores</h3>
                        
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Subject</th>
                                        <th>Assessment Title</th>
                                        <th>Score</th>
                                        <th>Educator Feedback</th>
                                    </tr>
                                </thead>
                                <tbody id="student-grades-table-body">
                                    <tr>
                                        <td colspan="5" style="text-align: center; color: var(--gray);">Loading grades spreadsheet...</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'fees') {
        const invoices = await dbService.getInvoices(session.uid || session.username);
        const payments = await dbService.getPayments(session.uid || session.username);
        const unpaidTotal = invoices.filter(i => i.status === 'unpaid').reduce((sum, i) => sum + (i.amount || 0), 0);

        const myBalance = await dbService.getUserBalance(session.uid || session.username);
        const amountPaid = myBalance.amountPaid;
        const amountOwed = myBalance.amountOwed;

        bodyHtml = `
            <div class="widget-grid" style="margin-bottom: 2rem;">
                <div class="widget">
                    <div class="widget-icon" style="color: ${unpaidTotal > 0 ? '#dc3545' : 'var(--primary-green)'}; background: ${unpaidTotal > 0 ? 'rgba(220, 53, 69, 0.08)' : 'rgba(26, 140, 61, 0.08)'};"><i class="fas fa-wallet"></i></div>
                    <div class="widget-info">
                        <h4>Outstanding Balance</h4>
                        <p style="color: ${unpaidTotal > 0 ? '#dc3545' : 'var(--primary-green)'};">${formatMoney(unpaidTotal)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-check-double"></i></div>
                    <div class="widget-info">
                        <h4>Amount Paid (Admin)</h4>
                        <p style="color: var(--primary-green);">${formatMoney(amountPaid)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: ${amountOwed > 0 ? '#dc3545' : 'var(--primary-green)'}; background: ${amountOwed > 0 ? 'rgba(220, 53, 69, 0.08)' : 'rgba(26, 140, 61, 0.08)'};"><i class="fas fa-exclamation-circle"></i></div>
                    <div class="widget-info">
                        <h4>Amount Owed (Admin)</h4>
                        <p style="color: ${amountOwed > 0 ? '#dc3545' : 'var(--primary-green)'};">${formatMoney(amountOwed)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27, 54, 93, 0.08);"><i class="fas fa-file-invoice"></i></div>
                    <div class="widget-info">
                        <h4>Total Invoices</h4>
                        <p>${invoices.length}</p>
                    </div>
                </div>
            </div>

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-credit-card" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>My Tuition Invoices & Paygate</h3>
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Invoice No</th>
                                <th>Item Description</th>
                                <th>Amount</th>
                                <th>Due Date</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${invoices.map(inv => `
                                <tr>
                                    <td style="font-family: monospace; font-weight: 700; color: var(--primary-blue);">${escapeHtml(inv.invoiceNo)}</td>
                                    <td>${escapeHtml(inv.item)}</td>
                                    <td style="font-weight: 700; color: var(--primary-blue);">${formatMoney(inv.amount)}</td>
                                    <td style="font-size: 0.85rem; color: var(--gray);">${escapeHtml(inv.dueDate)}</td>
                                    <td><span class="badge ${inv.status === 'paid' ? 'badge-paid' : 'badge-unpaid'}">${inv.status}</span></td>
                                    <td>
                                        ${inv.status === 'unpaid' ? `
                                            <button onclick="openPaymentModal('${escapeHtml(inv.invoiceNo)}', ${inv.amount}, '${escapeHtml(inv.item)}')" class="btn btn-primary" style="padding: 0.3rem 0.8rem; font-size: 0.75rem; background: var(--primary-green);"><i class="fas fa-lock"></i> Pay Now</button>
                                        ` : `
                                            <span style="color: var(--primary-green); font-weight: 700; font-size: 0.85rem;"><i class="fas fa-check-circle"></i> Paid</span>
                                        `}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'messages') {
        const teacherAdminList = (await dbService.getStaffList());
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); height: 100%;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-comments" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Direct Messages</h3>
                <div id="student-messages-list" data-hook="messageFeed" data-uid="${escapeHtml(session.uid || session.username)}" data-select="studentMessageRecipient" data-input="studentMessageInput" style="display: flex; flex-direction: column; gap: 1rem; max-height: 400px; overflow-y: auto; margin-bottom: 1.5rem; padding-right: 1rem;">
                    <p style="color: var(--gray);">Loading messages...</p>
                </div>
                <div style="display: flex; gap: 1rem; border-top: 1px solid var(--light-gray); padding-top: 1rem;">
                    <select id="studentMessageRecipient" class="form-control" style="width: auto; min-width: 200px;">
                        ${teacherAdminList.map(t => `<option value="${t.username}">${t.name} (${t.role.charAt(0).toUpperCase() + t.role.slice(1)})</option>`).join('')}
                    </select>
                    <input type="text" id="studentMessageInput" placeholder="Type your message..." class="form-control" style="flex: 1;">
                    <button class="btn btn-primary" onclick="sendMessageFromStudent('${session.uid || session.username}')">Send <i class="fas fa-paper-plane"></i></button>
                </div>
            </div>
        `;
    } else if (activeTab === 'resources') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-book-open" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Resource Library</h3>
                <div class="widget-grid" id="student-resources-list">
                    <p style="color: var(--gray);">Loading resources...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'forums') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-users" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Class Discussion Forums</h3>
                    <button class="btn btn-primary" style="padding: 0.5rem 1rem; font-size: 0.85rem;" onclick="promptCreateForumTopic('${session.uid || session.username}')">New Topic <i class="fas fa-plus"></i></button>
                </div>
                <div id="student-forums-list" data-hook="forumFeed" data-uid="${escapeHtml(session.uid || session.username)}" data-role="student" style="display: flex; flex-direction: column; gap: 1rem;">
                    <p style="color: var(--gray);">Loading discussions...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'trial-exams') {
        // Calculate days until October exams
        const examTargetDate = siteSt.trial_banner_date ? new Date(siteSt.trial_banner_date) : null;
        const daysLeft = (examTargetDate && !isNaN(examTargetDate)) ? Math.max(0, Math.ceil((examTargetDate - new Date()) / 86400000)) : null;
        const urgencyColor = daysLeft === null ? 'var(--primary-green)' : daysLeft < 30 ? '#c0392b' : daysLeft < 60 ? '#e67e22' : 'var(--primary-green)';

        bodyHtml = `
            <!-- October Countdown Widget -->
            <div style="background: linear-gradient(135deg, #2c3e50, #3498db); color: white; padding: 1.5rem 2rem; border-radius: 16px; margin-bottom: 2rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem;">
                <div>
                    <h3 style="color: white; margin: 0; font-size: 1.25rem;"><i class="fas fa-bullseye"></i> Final Exams Countdown</h3>
                    <p style="color: rgba(255,255,255,0.8); margin: 0.25rem 0 0; font-size: 0.9rem;">Your trial exams are your preparation — give it your best!</p>
                </div>
                <div style="text-align: center; background: rgba(0,0,0,0.2); padding: 1rem 2rem; border-radius: 12px;">
                    <span style="font-size: 3rem; font-weight: 900; display: block; line-height: 1;">${daysLeft === null ? '—' : daysLeft}</span>
                    <span style="font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px; opacity: 0.8;">Days Remaining</span>
                </div>
            </div>

            <div style="display: flex; gap: 2rem; flex-wrap: wrap; margin-bottom: 2rem;">
                <!-- Trial Timetable Card -->
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-calendar-alt" style="color: #c0392b; margin-right: 0.5rem;"></i>My Trial Exam Timetable</h3>
                        <div id="student-trial-timetable" style="display: flex; flex-direction: column; gap: 1rem;">
                            <p style="color: var(--gray);">Loading timetable...</p>
                        </div>
                    </div>
                </div>

                <!-- Trial Results Card -->
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-chart-bar" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>My Trial Results</h3>
                        <div id="student-trial-results" style="display: flex; flex-direction: column; gap: 1rem;">
                            <p style="color: var(--gray);">Loading results...</p>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Study Tips Banner -->
            <div style="background: linear-gradient(135deg, #f8f9fa, #e9ecef); border-left: 5px solid var(--primary-orange); padding: 1.5rem 2rem; border-radius: 12px;">
                <h4 style="color: var(--primary-blue); margin-bottom: 0.75rem;"><i class="fas fa-lightbulb" style="color: var(--primary-orange);"></i> Trial Exam Study Tips</h4>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem;">
                    <div style="background: white; padding: 1rem; border-radius: 8px;"><strong style="color: var(--primary-blue); display: block; margin-bottom: 0.25rem;"><i class="fas fa-book-open"></i> Revise Past Papers</strong><span style="font-size: 0.85rem; color: var(--gray);">Work through previous exam questions to identify patterns.</span></div>
                    <div style="background: white; padding: 1rem; border-radius: 8px;"><strong style="color: var(--primary-blue); display: block; margin-bottom: 0.25rem;"><i class="fas fa-clock"></i> Time Management</strong><span style="font-size: 0.85rem; color: var(--gray);">Practice answering questions within the allocated time limits.</span></div>
                    <div style="background: white; padding: 1rem; border-radius: 8px;"><strong style="color: var(--primary-blue); display: block; margin-bottom: 0.25rem;"><i class="fas fa-bed"></i> Rest Well</strong><span style="font-size: 0.85rem; color: var(--gray);">Get adequate sleep before every exam for peak performance.</span></div>
                    <div style="background: white; padding: 1rem; border-radius: 8px;"><strong style="color: var(--primary-blue); display: block; margin-bottom: 0.25rem;"><i class="fas fa-apple-whole"></i> Stay Healthy</strong><span style="font-size: 0.85rem; color: var(--gray);">Eat well and stay hydrated during the examination period.</span></div>
                </div>
            </div>
        `;
    }

    const scaffold = renderDashboardLayout('Student Portal', menuItems, bodyHtml, session);
    render(scaffold);

    bindLogoutBtn();

    // Context binders based on active tab
    if (activeTab === 'overview') {
        const announcementsList = document.getElementById('student-announcements-list');
        Promise.all([dbService.getAnnouncements(), dbService.getStudentNotices()]).then(([publicList, privateList]) => {
            if (!announcementsList) return;
            const announcements = [...privateList.map(n => ({ title: n.title, date: n.date, author: n.author, content: n.message, createdAt: n.createdAt, _students: true })), ...publicList]
                .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            if (announcements.length === 0) {
                announcementsList.innerHTML = `<p style="color: var(--gray);">No current notices published.</p>`;
                return;
            }
            announcementsList.innerHTML = announcements.slice(0, 5).map(ann => `
                <div style="border-left: 3px solid var(--primary-orange); padding-left: 1rem; margin-bottom: 0.5rem;">
                    <h4 style="color: var(--primary-blue); font-size: 1rem; margin-bottom: 0.1rem;">${escapeHtml(ann.title)}${ann._students ? ' <span class="badge badge-info" style="font-size: 0.65rem; vertical-align: middle;">Students only</span>' : ''}</h4>
                    <p style="color: var(--gray); font-size: 0.8rem; margin-bottom: 0.25rem;">${escapeHtml(ann.date)} | By: ${escapeHtml(ann.author)}</p>
                    <p style="font-size: 0.9rem; color: var(--dark-text);">${escapeHtml(ann.content)}</p>
                </div>
            `).join('');
        });

        renderStudentAssignmentsList(session.uid || session.username);
    } else if (activeTab === 'grades') {
        const tableBody = document.getElementById('student-grades-table-body');
        if (tableBody) {
            const drawMarks = (key) => {
                const list = allMarks.filter(g => periodMatches(g.period, key, curPeriod));
                if (list.length === 0) {
                    tableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No assessments recorded for this term.</td></tr>`;
                    return;
                }
                tableBody.innerHTML = list.map(g => `
                    <tr>
                        <td style="font-size: 0.85rem; white-space: nowrap;">${escapeHtml(g.date)}</td>
                        <td style="font-weight: 600; color: var(--primary-blue);">${escapeHtml(g.subject)}</td>
                        <td>${escapeHtml(g.testName)}${g.type && assessmentTypesOf(termSt0).length > 1 ? ` <small style="color: var(--gray);">(${escapeHtml(g.type)})</small>` : ''}</td>
                        <td style="font-weight: 700; color: ${g.mark >= 75 ? 'var(--primary-green)' : g.mark >= 50 ? 'var(--primary-blue)' : 'var(--primary-orange)'}">${escapeHtml(g.mark)}%</td>
                        <td style="font-size: 0.85rem; color: var(--gray); font-style: italic;">"${escapeHtml(g.feedback)}"</td>
                    </tr>`).join('');
            };
            const wrap = tableBody.closest('.admin-table-container');
            if (wrap && !document.getElementById('student-grades-period')) {
                wrap.insertAdjacentHTML('beforebegin', `<div style="margin-bottom: 1rem; max-width: 280px;">${periodSelectHtml('student-grades-period', termSt0, curPeriod, { all: true, wholeYear: true, extra: allMarks.map(g => g.period) })}</div>`);
                document.getElementById('student-grades-period').addEventListener('change', e => drawMarks(e.target.value));
            }
            drawMarks(curPeriod);
        }
    } else if (activeTab === 'messages') {
        // messages load themselves (see the messageFeed hook)
    } else if (activeTab === 'resources') {
        const listFeed = document.getElementById('student-resources-list');
        dbService.getResources().then(resources => {
            if (!listFeed) return;
            if (resources.length === 0) {
                listFeed.innerHTML = '<p style="color: var(--gray);">No resources found.</p>';
                return;
            }
            listFeed.innerHTML = resourceCardsHtml(resources, (session.uid || session.username), session.role);
        });
    } else if (activeTab === 'forums') {
        // forum loads itself (see the forumFeed hook)
    } else if (activeTab === 'trial-exams') {
        const timetableEl = document.getElementById('student-trial-timetable');
        const resultsEl = document.getElementById('student-trial-results');

        // Load exam timetable
        dbService.getTrialExams().then(exams => {
            if (!timetableEl) return;
            if (exams.length === 0) {
                timetableEl.innerHTML = '<p style="color: var(--gray);">No exam timetable published yet.</p>';
            } else {
                timetableEl.innerHTML = exams.map(exam => {
                    const statusColor = exam.status === 'completed' ? 'var(--primary-green)' : exam.status === 'in-progress' ? 'var(--primary-orange)' : '#c0392b';
                    const statusIcon = exam.status === 'completed' ? 'fa-check-circle' : exam.status === 'in-progress' ? 'fa-spinner fa-spin' : 'fa-clock';
                    return `
                    <div style="border: 1px solid var(--light-gray); border-left: 5px solid ${statusColor}; padding: 1rem 1.25rem; border-radius: 8px; background: var(--light-bg);">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 0.5rem;">
                            <div>
                                <h4 style="color: var(--primary-blue); margin: 0 0 0.25rem; font-size: 1rem;">${escapeHtml(exam.subject)}</h4>
                                <span style="font-size: 0.8rem; color: var(--gray);">Grade: ${escapeHtml(exam.grade)} | Examiner: ${escapeHtml(exam.examiner)}</span>
                            </div>
                            <span style="font-size: 0.75rem; font-weight: 700; color: ${statusColor}; text-transform: uppercase;"><i class="fas ${statusIcon}"></i> ${escapeHtml(exam.status)}</span>
                        </div>
                        <div style="display: flex; gap: 1.5rem; margin-top: 0.75rem; flex-wrap: wrap;">
                            <span style="font-size: 0.85rem; color: var(--dark-text);"><i class="fas fa-calendar" style="color: #c0392b; margin-right: 0.25rem;"></i><strong>${escapeHtml(exam.date)}</strong></span>
                            <span style="font-size: 0.85rem; color: var(--dark-text);"><i class="fas fa-clock" style="color: var(--primary-orange); margin-right: 0.25rem;"></i>${escapeHtml(exam.time)}</span>
                            <span style="font-size: 0.85rem; color: var(--dark-text);"><i class="fas fa-map-marker-alt" style="color: var(--primary-blue); margin-right: 0.25rem;"></i>${escapeHtml(exam.room)}</span>
                            <span style="font-size: 0.85rem; color: var(--dark-text);"><i class="fas fa-hourglass-half" style="color: var(--gray); margin-right: 0.25rem;"></i>${escapeHtml(exam.duration)}</span>
                        </div>
                    </div>`;
                }).join('');
            }
        });

        // Load trial results for this student
        dbService.getTrialResults(session.uid || session.username).then(results => {
            if (!resultsEl) return;
            if (results.length === 0) {
                resultsEl.innerHTML = '<p style="color: var(--gray);">No trial results published yet. Check back after each exam.</p>';
            } else {
                let totalPct = 0;
                results.forEach(r => totalPct += r.percentage);
                const avgPct = Math.round(totalPct / results.length);
                const avgColor = avgPct >= 75 ? 'var(--primary-green)' : avgPct >= 50 ? 'var(--primary-blue)' : '#c0392b';

                resultsEl.innerHTML = `
                    <div style="background: linear-gradient(135deg, ${avgColor}, ${avgColor}cc); color: white; padding: 1rem 1.5rem; border-radius: 10px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                        <div>
                            <h4 style="color: white; margin: 0;">Trial Average</h4>
                            <span style="font-size: 0.85rem; opacity: 0.9;">${results.length} exam(s) completed</span>
                        </div>
                        <span style="font-size: 2.5rem; font-weight: 900;">${avgPct}%</span>
                    </div>
                    ${results.map(r => `
                    <div style="border-left: 4px solid ${r.percentage >= 75 ? 'var(--primary-green)' : r.percentage >= 50 ? 'var(--primary-blue)' : '#c0392b'}; padding: 0.75rem 1rem; background: var(--light-bg); border-radius: 0 8px 8px 0; margin-bottom: 0.5rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                            <div>
                                <strong style="color: var(--primary-blue); font-size: 0.95rem; display: block;">${escapeHtml(r.subject)}</strong>
                                <span style="font-size: 0.8rem; color: var(--gray);">Published ${escapeHtml(r.date)} by ${escapeHtml(r.publishedBy)}</span>
                            </div>
                            <span style="font-size: 1.5rem; font-weight: 800; color: ${r.percentage >= 75 ? 'var(--primary-green)' : r.percentage >= 50 ? 'var(--primary-blue)' : '#c0392b'};">${r.percentage}%</span>
                        </div>
                        <p style="font-style: italic; color: var(--gray); font-size: 0.85rem; margin: 0.5rem 0 0;">"${escapeHtml(r.feedback)}"</p>
                    </div>`).join('')}
                `;
            }
        });
    }
}


window.sendMessageFromStudent = function(sender) { return sendRoleMessage(sender, 'studentMessageRecipient', 'studentMessageInput', () => studentDashboardView('messages')); };


async function renderStudentAssignmentsList(username) {
    const listFeed = document.getElementById('student-assignments-feed');
    if (!listFeed) return;

    const list = await dbService.getAssignments(username);
    window.__myAssignments = list;
    const pendingList = list.filter(a => a.status === 'pending');
    
    const countBadge = document.getElementById('pending-count');
    if (countBadge) countBadge.innerText = pendingList.length;

    if (list.length === 0) {
        listFeed.innerHTML = `<p style="color: var(--gray);">No assignments currently loaded.</p>`;
        return;
    }

    listFeed.innerHTML = list.map(asg => {
        let badgeClass = 'badge-pending';
        let actionButtonHtml = `<button class="btn btn-primary" onclick="submitHomeworkFlow('${asg.id}', '${username}')" style="padding: 0.4rem 1rem; font-size: 0.85rem;">Turn In</button>`;
        
        if (asg.status === 'submitted') {
            badgeClass = 'badge-submitted';
            actionButtonHtml = `<span style="font-size: 0.9rem; color: var(--gray); font-style: italic;"><i class="fas fa-check-circle" style="color: var(--primary-blue);"></i> Submitted</span>`;
        } else if (asg.status === 'graded') {
            badgeClass = 'badge-graded';
            actionButtonHtml = `
                <div style="text-align: right;">
                    <span style="font-weight: 700; color: var(--primary-green); font-size: 1.1rem; display: block;">${asg.grade}</span>
                    <span style="font-size: 0.75rem; color: var(--gray); display: block;">"${escapeHtml(asg.feedback)}"</span>
                </div>
            `;
        }

        return `
            <div class="dynamic-list-item" style="border-left: 4px solid var(--primary-blue);">
                <div>
                    <h4 style="color: var(--primary-blue); font-size: 1rem; margin-bottom: 0.25rem;">${escapeHtml(asg.title)}</h4>
                    <span style="font-size: 0.85rem; color: var(--gray); display: block; margin-bottom: 0.25rem;">Subject: ${escapeHtml(asg.subject)} | Due: ${escapeHtml(asg.dueDate)}</span>
                    ${asg.attachment && asg.attachment.startsWith('data:') ? `<a href="${asg.attachment}" download="${escapeHtml(asg.attachmentName || 'worksheet')}" class="file-attachment-badge" style="margin-right: 0.5rem;"><i class="fas fa-download"></i> ${escapeHtml(asg.attachmentName || 'Worksheet')} (${formatFileSize(asg.attachmentSize)})</a>` : ''}
                    ${asg.materialLink && /^https?:\/\//i.test(asg.materialLink) ? `<a href="${escapeHtml(asg.materialLink)}" target="_blank" rel="noopener" class="file-attachment-badge" style="margin-right: 0.5rem;"><i class="fas fa-link"></i> Open material</a>` : ''}
                    <span class="badge ${badgeClass}">${asg.status}</span>
                </div>
                <div>
                    ${actionButtonHtml}
                </div>
            </div>
        `;
    }).join('');
}

// Student upload profile avatar FileReader flow
window.uploadAvatarFlow = async function(event, username) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || !username) return;
    try {
        showToast("Updating profile picture...", "info");
        const dataUrl = await readAvatarImage(file);
        const ok = await dbService.uploadProfilePicture(username, dataUrl);
        if (!ok) return;
        const who = getLocalSession();
        if (isFirebaseConfigured && db && who && who.role === 'teacher') {
            db.collection('teachers').doc(username).update({ avatarData: dataUrl }).catch(() => {});
        }
        showToast("Profile picture updated!", "success");
        router();
    } catch (err) {
        showToast(err.message || "Could not update the picture.", "error");
    }
};

// Student turn-in assignment action flow with real file upload
window.submitHomeworkFlow = function(id, username) {
    openSubmitHomeworkModal(id, username);
};

window.openSubmitHomeworkModal = function(id, username) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    const asg = (window.__myAssignments || []).find(a => a.id === id) || { title: 'Homework Assignment', subject: 'Class' };

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 520px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-file-upload" style="color: var(--primary-orange);"></i> Submit Homework</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1.25rem;">
                Assignment: <strong>${escapeHtml(asg.title)}</strong> (${escapeHtml(asg.subject)})
            </p>

            <form id="submit-homework-modal-form" onsubmit="processHomeworkUploadFlow(event, '${id}', '${username}')">
                <div class="form-group" style="margin-bottom: 1.25rem;">
                    <label class="form-label">Select Document / Work File * (PDF, DOCX, TXT, or Image)</label>
                    <input type="file" id="homework-file-input" class="form-control" accept=".pdf,.docx,.doc,.txt,.png,.jpg,.jpeg" required style="padding: 0.5rem;">
                    <div id="file-size-indicator" style="font-size: 0.8rem; color: var(--gray); margin-top: 0.25rem;">Max file size: 700 KB (photos are shrunk automatically)</div>
                </div>

                <div class="form-group" style="margin-bottom: 1.5rem;">
                    <label class="form-label">Student Notes / Remarks for Educator (Optional)</label>
                    <textarea id="homework-notes-input" rows="3" class="form-control" placeholder="Add any comments or questions for your teacher..." style="resize: vertical;"></textarea>
                </div>

                <button type="submit" id="homework-upload-btn" class="btn btn-primary" style="width: 100%; padding: 0.85rem; background: var(--primary-green);">
                    <i class="fas fa-cloud-upload-alt"></i> Upload & Submit Assignment
                </button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.processHomeworkUploadFlow = async function(e, id, username) {
    e.preventDefault();
    const fileInput = document.getElementById('homework-file-input');
    const notesInput = document.getElementById('homework-notes-input');
    const btn = document.getElementById('homework-upload-btn');

    if (!fileInput.files || fileInput.files.length === 0) {
        showToast("Please select a file to submit!", "error");
        return;
    }

    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Reading & Attaching File...`;
    const resetBtn = () => { btn.disabled = false; btn.innerHTML = `<i class="fas fa-cloud-upload-alt"></i> Upload & Submit Assignment`; };

    try {
        // A database record is limited to about 1 MB, shared with the teacher's worksheet
        const asgRec = (window.__myAssignments || []).find(a => a.id === id);
        const usedChars = asgRec && asgRec.attachment ? asgRec.attachment.length : 0;
        const budgetBytes = Math.floor((1000000 - usedChars - 30000) * 0.75);
        if (budgetBytes < 60000) throw new Error("This worksheet is too large to attach a reply. Please ask your teacher for a smaller file.");
        const f = await readFileForUpload(fileInput.files[0], Math.min(MAX_UPLOAD_BYTES, budgetBytes));
        const notes = notesInput ? notesInput.value.trim() : '';
        const ok = await dbService.submitAssignment(id, f.dataUrl, f.name, f.size, notes);
        if (!ok) { resetBtn(); return; }
        showToast(`"${f.name}" turned in successfully!`, "success");
        closeUserModal();
        renderStudentAssignmentsList(username);
    } catch (err) {
        showToast(err.message || "Failed to submit homework file.", "error");
        resetBtn();
    }
};

// 2. TEACHER PORTAL
async function teacherDashboardView(activeTab = 'classes') {
    const session = requireAuth('teacher');
    if (!session) return;

    const teacherUid = session.uid || session.username;
    const classesList = await dbService.getTeacherClasses(teacherUid, session.username);
    const scope = await dbService.getTeacherScope();
    const studentsAll = (scope.all ? await dbService.getAllUsers() : await dbService.getLearnersInGrades([...scope.grades])).filter(isActiveStudent);
    const studentsList = studentsAll.filter(s => scope.grades.has(s.grade));
    const gradeOfStudent = id => ((studentsAll.find(s => s.username === id) || {}).grade) || '';
    const submittedList = (await dbService.getSubmittedAssignments())
        .filter(a => a.teacherId ? a.teacherId === teacherUid : scope.grades.has(gradeOfStudent(a.student)));

    const teacherSiteSt = await dbService.getSiteSettings();
    const teacherTrialOn = teacherSiteSt.trial_exams_enabled !== false;
    if (!teacherTrialOn && activeTab === 'trial-results') activeTab = 'classes';

    // Sidebar navigation items
    const menuItems = [
        { label: 'Classes & Roster', icon: 'fa-chalkboard-user', active: activeTab === 'classes', onClick: "teacherDashboardView('classes')" },
        { label: 'Gradebook (Marks)', icon: 'fa-pen-to-square', active: activeTab === 'gradebook', onClick: "teacherDashboardView('gradebook')" },
        { label: 'Reports', icon: 'fa-file-lines', active: activeTab === 'reports', onClick: "teacherDashboardView('reports')" },
        ...(teacherTrialOn ? [{ label: 'Trial Exam Results', icon: 'fa-file-pen', active: activeTab === 'trial-results', onClick: "teacherDashboardView('trial-results')" }] : []),
        { label: 'Daily Register', icon: 'fa-clipboard-user', active: activeTab === 'register', onClick: "teacherDashboardView('register')" },
        { label: 'Attendance Tracker', icon: 'fa-calendar-check', active: activeTab === 'attendance', onClick: "teacherDashboardView('attendance')" },
        { label: 'Send Homework', icon: 'fa-paper-plane', active: activeTab === 'send-homework', onClick: "teacherDashboardView('send-homework')" },
        { label: 'Grade Homework', icon: 'fa-clipboard-check', active: activeTab === 'grade-homework', onClick: "teacherDashboardView('grade-homework')" },
        { label: 'Messages', icon: 'fa-comments', active: activeTab === 'messages', onClick: "teacherDashboardView('messages')" },
        { label: 'Student Notices', icon: 'fa-bullhorn', active: activeTab === 'student-notices', onClick: "teacherDashboardView('student-notices')" },
        { label: 'Resource Library', icon: 'fa-book-open', active: activeTab === 'resources', onClick: "teacherDashboardView('resources')" },
        { label: 'Forums', icon: 'fa-people-group', active: activeTab === 'forums', onClick: "teacherDashboardView('forums')" }
    ];

    let bodyHtml = '';

    if (activeTab === 'student-notices') {
        bodyHtml = studentNoticesManagerHtml('teacher', session.uid || session.username);
    } else if (activeTab === 'register') {
        bodyHtml = '<div data-hook="dailyRegister" data-role="teacher"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'reports') {
        bodyHtml = '<div data-hook="staffReports"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'classes') {
        bodyHtml = `
            <div class="widget-grid">
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-school"></i></div>
                    <div class="widget-info">
                        <h4>My Active Classes</h4>
                        <p id="classes-count-badge">${classesList.length}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-orange); background: rgba(242, 101, 34, 0.08);"><i class="fas fa-file-medical"></i></div>
                    <div class="widget-info">
                        <h4>Submissions Pending</h4>
                        <p id="grading-count-badge">${submittedList.length}</p>
                    </div>
                </div>
            </div>

            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1rem;"><i class="fas fa-lock" style="color: var(--primary-green); margin-right: 0.5rem;"></i> Your classes</h3>
                        <p style="color: var(--gray); font-size: 0.92rem; line-height: 1.6; margin: 0;">The admin assigns your classes. You can grade, take the register for, and set homework for the learners in these classes only. If a class is missing, ask the admin to add it in <strong>Class Timetable</strong>.</p>
                    </div>
                </div>
                
                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); height: 100%;">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-clipboard-check" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>My Active Subject Schedules</h3>
                        <div id="teacherClassesList" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 1rem;">
                            <p style="color: var(--gray);">Loading class roster...</p>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'gradebook') {
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-edit" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Publish Assessment Scores</h3>
                        
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Class</label>
                                <select id="gradeClassSelect" class="form-control">
                                    ${scope.pairs.length ? scope.pairs.map(pr => `<option value="${escapeHtml(pr.grade + '|' + pr.subject)}">${escapeHtml(pr.grade)} - ${escapeHtml(pr.subject)}</option>`).join('') : '<option value="">No classes assigned</option>'}
                                </select>
                                <select id="gradeSubjectSelect" style="display: none;"></select>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Select Student</label>
                                <select id="gradeStudentSelect" class="form-control"></select>
                            </div>
                            
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Assessment type</label>
                                    <select id="gradeTypeSelect" class="form-control">
                                        ${assessmentTypesOf(teacherSiteSt).map(t => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}${assessmentTypesOf(teacherSiteSt).length > 1 ? ' (' + t.weight + '%)' : ''}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Score Percentage (%)</label>
                                    <input type="number" id="gradeScoreInput" placeholder="e.g. 85" min="0" max="100" class="form-control">
                                </div>
                            </div>
                            
                            <div class="form-group">
                                <label class="form-label">Test / Assessment Name</label>
                                <input type="text" id="gradeTestNameInput" placeholder="e.g. Algebra Midterm Quiz" class="form-control">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Term</label>
                                ${periodSelectHtml('gradePeriodSelect', teacherSiteSt, currentPeriodKey(teacherSiteSt))}
                            </div>
                            
                            <div class="form-group">
                                <label class="form-label">Educator Comments</label>
                                <textarea id="gradeCommentsInput" rows="3" placeholder="Provide constructive feedback for student and parents..." class="form-control" style="resize: none;"></textarea>
                            </div>
                            
                            <button class="btn btn-primary" id="publishMarksBtn" style="padding: 0.75rem; background: var(--primary-orange);">Publish Test Marks</button>
                        </div>
                    </div>
                </div>

                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-list-ol" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Published Class Marks Ledger</h3>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Student</th>
                                        <th>Subject</th>
                                        <th>Test Name</th>
                                        <th>Score</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody id="teacher-published-marks-table">
                                    <tr>
                                        <td colspan="6" style="text-align: center; color: var(--gray);">Loading grades ledger...</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'send-homework') {
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-cloud-upload-alt" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Issue New Homework Worksheet</h3>
                        
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Assign To Student</label>
                                <select id="homeworkStudentSelect" class="form-control">
                                    ${studentsList.map(s => `<option value="${escapeHtml(s.username)}">${escapeHtml(s.name)} (${escapeHtml(s.grade || s.title || 'Student')})</option>`).join('')}
                                </select>
                            </div>
                            
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Subject</label>
                                    <select id="homeworkSubjectSelect" class="form-control">
                                        ${scope.subjects.map(sub => `<option value="${escapeHtml(sub)}">${escapeHtml(sub)}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Due Date</label>
                                    <input type="date" id="homeworkDueDate" class="form-control">
                                </div>
                            </div>
                            
                            <div class="form-group">
                                <label class="form-label">Homework Title / Instructions</label>
                                <input type="text" id="homeworkTitleInput" placeholder="e.g. Linear Equations Exercise 4" class="form-control">
                            </div>
                            
                            <div class="form-group">
                                <label class="form-label">Attach Worksheet / Assignment File (optional)</label>
                                <input type="file" id="homeworkFileInput" class="form-control" accept=".pdf,.doc,.docx,.txt,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg" style="padding: 0.5rem;">
                                <div style="font-size: 0.8rem; color: var(--gray); margin-top: 0.25rem;">PDF, Word, PowerPoint, Excel or photo. Max 500 KB (photos are shrunk automatically).</div>
                            </div>

                            <div class="form-group">
                                <label class="form-label">Or paste a link (Google Drive, YouTube, etc.) (optional)</label>
                                <input type="url" id="homeworkLinkInput" placeholder="https://..." class="form-control">
                            </div>

                            <button class="btn btn-primary" id="sendHomeworkBtn" style="padding: 0.75rem;">Send Homework Worksheet</button>
                        </div>
                    </div>
                </div>

                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-tasks" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Active Issued Homework List</h3>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Student</th>
                                        <th>Subject</th>
                                        <th>Homework Title</th>
                                        <th>Due Date</th>
                                        <th>Status</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody id="teacher-issued-homework-table">
                                    <tr>
                                        <td colspan="6" style="text-align: center; color: var(--gray);">Loading homework list...</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'grade-homework') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-file-signature" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Student Homework Submissions Waiting For Grading</h3>
                <div id="grading-feed-container" style="display: flex; flex-direction: column; gap: 1rem;">
                    <p style="color: var(--gray);">Loading submissions list...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'attendance') {
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-calendar-times" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Record Student Absence</h3>
                        <p style="color: var(--gray); margin-bottom: 1.5rem; font-size: 0.9rem;">Select a student and record a class absence. This dynamically reduces their term attendance metric.</p>
                        
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Select Student</label>
                                <select id="attendanceStudentSelect" class="form-control">
                                    ${studentsList.map(s => `<option value="${escapeHtml(s.username)}">${escapeHtml(s.name)} (${escapeHtml(s.grade || s.title || 'Student')})</option>`).join('')}
                                </select>
                            </div>
                            
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Date of Absence</label>
                                    <input type="text" id="absenceDateInput" value="${new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })}" class="form-control">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Reason Category</label>
                                    <select id="absenceReasonSelect" class="form-control">
                                        <option value="Unexcused Absence">Unexcused Absence</option>
                                        <option value="Medical / Sick Leave">Medical / Sick Leave</option>
                                        <option value="Family Emergency">Family Emergency</option>
                                        <option value="Other / Athlete Release">Other / Athlete Release</option>
                                    </select>
                                </div>
                            </div>
                            
                            <button class="btn btn-primary" id="logAbsenceBtn" style="padding: 0.75rem; background: var(--primary-orange);"><i class="fas fa-plus"></i> Log Student Absence</button>
                        </div>
                    </div>
                </div>

                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-clipboard-list" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Student Term Attendance Roster</h3>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Student ID</th>
                                        <th>Full Name</th>
                                        <th>Attendance Metric</th>
                                        <th>Total Absences</th>
                                        <th>Action / History</th>
                                    </tr>
                                </thead>
                                <tbody id="teacher-attendance-table">
                                    <tr>
                                        <td colspan="5" style="text-align: center; color: var(--gray);">Loading roster metrics...</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'messages') {
        const parentsList = (await dbService.getAllUsers()).filter(u => u.role === 'parent');
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); height: 100%;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-comments" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Direct Messages (Students & Parents)</h3>
                <div id="teacher-messages-list" data-hook="messageFeed" data-uid="${escapeHtml(session.uid || session.username)}" data-select="teacherMessageRecipient" data-input="teacherMessageInput" style="display: flex; flex-direction: column; gap: 1rem; max-height: 400px; overflow-y: auto; margin-bottom: 1.5rem; padding-right: 1rem;">
                    <p style="color: var(--gray);">Loading messages...</p>
                </div>
                <div style="display: flex; gap: 1rem; border-top: 1px solid var(--light-gray); padding-top: 1rem; flex-wrap: wrap;">
                    <select id="teacherMessageRecipient" class="form-control" style="width: auto; min-width: 220px;">
                        <optgroup label="Students">
                            ${studentsList.map(s => `<option value="${s.username}">${s.name} (Student)</option>`).join('')}
                        </optgroup>
                        <optgroup label="Parents / Guardians">
                            ${parentsList.map(p => `<option value="${p.username}">${p.name} (Parent)</option>`).join('')}
                        </optgroup>
                    </select>
                    <input type="text" id="teacherMessageInput" placeholder="Type your message..." class="form-control" style="flex: 1; min-width: 200px;">
                    <button class="btn btn-primary" onclick="sendMessageFromTeacher('${session.uid || session.username}')">Send <i class="fas fa-paper-plane"></i></button>
                </div>
            </div>
        `;
    } else if (activeTab === 'resources') {
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-upload" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Upload Resource</h3>
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Resource Title</label>
                                <input type="text" id="resourceTitleInput" placeholder="e.g. Chapter 4 Notes" class="form-control">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Type</label>
                                <select id="resourceTypeSelect" class="form-control">
                                    <option value="document">Document (PDF/Word)</option>
                                    <option value="video">Video Link</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Resource Link</label>
                                <input type="text" id="resourceLinkInput" placeholder="e.g. https://..." class="form-control">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Or upload a file (optional)</label>
                                <input type="file" id="resourceFileInput" class="form-control" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg" style="padding: 0.5rem;">
                                <div style="font-size: 0.8rem; color: var(--gray); margin-top: 0.25rem;">PDF, Word, PowerPoint, Excel or photo. Max 3 MB (photos are shrunk automatically).</div>
                            </div>
                            <button class="btn btn-primary" style="background: var(--primary-green);" onclick="uploadResourceFromTeacher('${session.name}')">Publish Resource</button>
                        </div>
                    </div>
                </div>
                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); height: 100%;">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-book-open" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Resource Library</h3>
                        <div class="widget-grid" id="teacher-resources-list">
                            <p style="color: var(--gray);">Loading resources...</p>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'forums') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-users" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Class Discussion Forums</h3>
                </div>
                <div id="teacher-forums-list" data-hook="forumFeed" data-uid="${escapeHtml(session.uid || session.username)}" data-role="teacher" style="display: flex; flex-direction: column; gap: 1rem;">
                    <p style="color: var(--gray);">Loading discussions...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'trial-results') {
        bodyHtml = `
            <!-- Trial Exam Banner -->
            <div style="background: linear-gradient(135deg, #c0392b, #e74c3c); color: white; padding: 1rem 1.5rem; border-radius: 12px; margin-bottom: 2rem; display: flex; align-items: center; gap: 1rem;">
                <i class="fas fa-file-alt" style="font-size: 2rem; opacity: 0.85;"></i>
                <div>
                    <strong style="font-size: 1.05rem; display: block;">Trial / Mock Exam Results Publisher</strong>
                    <span style="font-size: 0.85rem; opacity: 0.9;">Publish trial examination marks for students writing the upcoming final exams.</span>
                </div>
            </div>

            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <!-- Publish Form -->
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-edit" style="color: #c0392b; margin-right: 0.5rem;"></i>Publish Trial Exam Mark</h3>
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Select Student</label>
                                <select id="trialStudentSelect" class="form-control">
                                    ${studentsList.map(s => `<option value="${escapeHtml(s.username)}">${escapeHtml(s.name)} (${escapeHtml(s.grade || s.title || 'Student')})</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Subject</label>
                                <select id="trialSubjectSelect" class="form-control">
                                    ${scope.subjects.map(sub => `<option value="${escapeHtml(sub)}">${escapeHtml(sub)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Mark Achieved</label>
                                    <input type="number" id="trialMarkInput" placeholder="e.g. 142" min="0" class="form-control">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Total Mark</label>
                                    <input type="number" id="trialTotalInput" placeholder="e.g. 200" min="1" class="form-control">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Feedback / Comments</label>
                                <textarea id="trialFeedbackInput" rows="3" placeholder="Provide constructive feedback..." class="form-control" style="resize: none;"></textarea>
                            </div>
                            <button class="btn btn-primary" id="publishTrialResultBtn" style="padding: 0.75rem; background: #c0392b;">Publish Trial Result</button>
                        </div>
                    </div>
                </div>

                <!-- Published Trial Results Table -->
                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-list-ol" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Published Trial Exam Results Ledger</h3>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Student</th>
                                        <th>Subject</th>
                                        <th>Mark</th>
                                        <th>%</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody id="teacher-trial-results-table">
                                    <tr><td colspan="6" style="text-align: center; color: var(--gray);">Loading results...</td></tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }


    if (!scope.classes.length && ['gradebook', 'attendance', 'send-homework', 'grade-homework', 'reports', 'trial-results'].includes(activeTab)) {
        bodyHtml = `<div style="background: #fff4e0; border-left: 5px solid #e67e22; padding: 1rem 1.25rem; border-radius: 8px; margin-bottom: 1.5rem; color: #7a4a00;"><strong>No classes assigned yet.</strong> Teachers work with the learners in their own classes. Ask the admin to add your classes in <em>Class Timetable</em>.</div>` + bodyHtml;
    }
    const scaffold = renderDashboardLayout('Teacher Portal', menuItems, bodyHtml, session);
    render(scaffold);

    bindLogoutBtn();

    // Tab binder logic
    if (activeTab === 'classes') {
        renderTeacherClassesList(teacherUid, session.username);
        
        // Bind class publishing trigger
        const _addSubj = document.getElementById('addSubjectBtn');
    if (_addSubj) _addSubj.addEventListener('click', async () => {
            const subject = document.getElementById('newSubjectName').value.trim();
            const grade = document.getElementById('newSubjectGrade').value.trim();
            const classExtra = {
                day: document.getElementById('newClassDay').value,
                startTime: document.getElementById('newClassStart').value,
                endTime: document.getElementById('newClassEnd').value,
                room: document.getElementById('newClassRoom').value.trim()
            };

            if (!subject || !grade) {
                showToast("Please choose a subject and a grade level!", "error");
                return;
            }
            if (!classExtra.startTime) {
                showToast("Please set the time this class starts.", "error");
                return;
            }

            try {
                const btn = document.getElementById('addSubjectBtn');
                btn.innerText = "Publishing...";
                btn.disabled = true;

                const classOk = await dbService.addTeacherClass(teacherUid, session.username, subject, grade, classExtra);
                btn.innerText = "Publish Subject";
                btn.disabled = false;
                if (!classOk) return;
                showToast("Class published to the timetable!", "success");
                document.getElementById('newClassRoom').value = '';

                renderTeacherClassesList(teacherUid, session.username);
            } catch (e) {
                showToast("Roster failed to publish: " + e.message, "error");
                document.getElementById('addSubjectBtn').disabled = false;
            }
        });
    } else if (activeTab === 'gradebook') {
        renderTeacherPublishedMarks(session.name);

        // Bind Marks publishing form trigger
        const gradeClassSel = document.getElementById('gradeClassSelect');
        const fillFromClass = () => {
            const parts = (gradeClassSel.value || '|').split('|');
            document.getElementById('gradeStudentSelect').innerHTML = studentsList.filter(x => x.grade === parts[0]).sort((x, y) => String(x.name).localeCompare(String(y.name)))
                .map(x => `<option value="${escapeHtml(x.username)}">${escapeHtml(x.name)}</option>`).join('') || '<option value="">No learners in this grade yet</option>';
            document.getElementById('gradeSubjectSelect').innerHTML = `<option value="${escapeHtml(parts[1] || '')}">${escapeHtml(parts[1] || '')}</option>`;
        };
        gradeClassSel.addEventListener('change', fillFromClass);
        fillFromClass();

        document.getElementById('publishMarksBtn').addEventListener('click', async () => {
            const student = document.getElementById('gradeStudentSelect').value;
            const subject = document.getElementById('gradeSubjectSelect').value;
            const mark = document.getElementById('gradeScoreInput').value.trim();
            const testName = document.getElementById('gradeTestNameInput').value.trim();
            const feedback = document.getElementById('gradeCommentsInput').value.trim();

            if (!mark || !testName) {
                showToast("Please fill in all assessment score fields!", "error");
                return;
            }

            const parsedMark = parseInt(mark);
            if (isNaN(parsedMark) || parsedMark < 0 || parsedMark > 100) {
                showToast("Score percentage must be between 0 and 100!", "error");
                return;
            }

            const today = new Date();
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const formattedDate = `${months[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}`;

            showToast("Publishing marks to student profile...", "info");
            const published = await dbService.addStudentMark({
                student,
                subject,
                testName,
                mark: parsedMark,
                feedback: feedback || 'Satisfactory result.',
                date: formattedDate,
                period: (document.getElementById('gradePeriodSelect') || {}).value,
                type: (document.getElementById('gradeTypeSelect') || {}).value,
                publishedBy: session.name
            });
            if (!published) return;
            showToast("Marks published. The learner's report and graph are updated automatically.", "success");

            // Reset fields
            document.getElementById('gradeScoreInput').value = '';
            document.getElementById('gradeTestNameInput').value = '';
            document.getElementById('gradeCommentsInput').value = '';
            
            // Reload grid
            renderTeacherPublishedMarks(session.name);
        });
    } else if (activeTab === 'send-homework') {
        renderTeacherHomeworkList();

        // Bind Send Homework form trigger
        const hwStudentSel = document.getElementById('homeworkStudentSelect');
        const fillHwSubjects = () => {
            const stu = studentsList.find(x => x.username === hwStudentSel.value);
            const subs = stu ? scope.pairs.filter(pr => pr.grade === stu.grade).map(pr => pr.subject) : scope.subjects;
            document.getElementById('homeworkSubjectSelect').innerHTML = [...new Set(subs)].map(sub => `<option value="${escapeHtml(sub)}">${escapeHtml(sub)}</option>`).join('');
        };
        hwStudentSel.addEventListener('change', fillHwSubjects);
        fillHwSubjects();

        document.getElementById('sendHomeworkBtn').addEventListener('click', async () => {
            const sendBtn = document.getElementById('sendHomeworkBtn');
            const student = document.getElementById('homeworkStudentSelect').value;
            const subject = document.getElementById('homeworkSubjectSelect').value;
            const dueRaw = document.getElementById('homeworkDueDate').value;
            const title = document.getElementById('homeworkTitleInput').value.trim();
            const link = document.getElementById('homeworkLinkInput').value.trim();
            const fileEl = document.getElementById('homeworkFileInput');

            if (!student) { showToast("Please choose a student first.", "error"); return; }
            if (!dueRaw || !title) {
                showToast("Please enter both due date and homework title!", "error");
                return;
            }
            if (link && !/^https?:\/\//i.test(link)) {
                showToast("The link must start with http:// or https://", "error");
                return;
            }
            const due = new Date(dueRaw + 'T00:00:00');
            const dueDate = due.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

            sendBtn.disabled = true;
            try {
                let attach = null;
                if (fileEl.files && fileEl.files[0]) {
                    showToast("Preparing attachment...", "info");
                    attach = await readFileForUpload(fileEl.files[0], 500 * 1024);
                }
                showToast("Dispatching homework assignment to student...", "info");
                const ok = await dbService.addAssignment({
                    student, subject, dueDate, title,
                    attachment: attach ? attach.dataUrl : null,
                    attachmentName: attach ? attach.name : '',
                    attachmentSize: attach ? attach.size : 0,
                    materialLink: link
                });
                if (ok) {
                    showToast("Homework sent to student successfully!", "success");
                    document.getElementById('homeworkDueDate').value = '';
                    document.getElementById('homeworkTitleInput').value = '';
                    document.getElementById('homeworkLinkInput').value = '';
                    fileEl.value = '';
                    renderTeacherHomeworkList();
                }
            } catch (err) {
                showToast(err.message || "Could not attach the file.", "error");
            }
            sendBtn.disabled = false;
        });
    } else if (activeTab === 'grade-homework') {
        renderTeacherGradingFeed();
    } else if (activeTab === 'attendance') {
        renderTeacherAttendanceRoster();

        // Bind Absence logger form trigger
        document.getElementById('logAbsenceBtn').addEventListener('click', async () => {
            const student = document.getElementById('attendanceStudentSelect').value;
            const date = document.getElementById('absenceDateInput').value.trim();
            const reason = document.getElementById('absenceReasonSelect').value;

            if (!date) {
                showToast("Please enter the date of absence!", "error");
                return;
            }

            showToast("Recording student absence...", "info");
            const logged = await dbService.addStudentAbsence({
                student,
                date,
                reason
            });
            if (!logged) return;
            showToast("Absence logged successfully!", "success");

            // Reload roster
            renderTeacherAttendanceRoster();
        });
    } else if (activeTab === 'messages') {
        // messages load themselves (see the messageFeed hook)
    } else if (activeTab === 'resources') {
        const listFeed = document.getElementById('teacher-resources-list');
        dbService.getResources().then(resources => {
            if (!listFeed) return;
            if (resources.length === 0) {
                listFeed.innerHTML = '<p style="color: var(--gray);">No resources found.</p>';
                return;
            }
            listFeed.innerHTML = resourceCardsHtml(resources, (session.uid || session.username), session.role);
        });
    } else if (activeTab === 'forums') {
        // forum loads itself (see the forumFeed hook)
    } else if (activeTab === 'trial-results') {
        renderTeacherTrialResultsTable();

        document.getElementById('publishTrialResultBtn').addEventListener('click', async () => {
            const student = document.getElementById('trialStudentSelect').value;
            const subject = document.getElementById('trialSubjectSelect').value;
            const mark = parseInt(document.getElementById('trialMarkInput').value.trim());
            const total = parseInt(document.getElementById('trialTotalInput').value.trim());
            const feedback = document.getElementById('trialFeedbackInput').value.trim();

            if (isNaN(mark) || isNaN(total) || total <= 0) {
                showToast('Please enter valid mark and total mark values!', 'error');
                return;
            }
            if (mark > total) {
                showToast('Mark achieved cannot exceed total mark!', 'error');
                return;
            }

            const percentage = Math.round((mark / total) * 100);
            const today = new Date();
            const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const formattedDate = `${months[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}`;

            showToast('Publishing trial exam result...', 'info');
            await dbService.addTrialResult({
                student, subject, mark, total, percentage,
                feedback: feedback || 'Well done. Keep preparing.',
                publishedBy: session.name,
                date: formattedDate
            });
            showToast('Trial result published successfully!', 'success');
            document.getElementById('trialMarkInput').value = '';
            document.getElementById('trialTotalInput').value = '';
            document.getElementById('trialFeedbackInput').value = '';
            renderTeacherTrialResultsTable();
        });
    }
}

async function renderTeacherTrialResultsTable() {
    const table = document.getElementById('teacher-trial-results-table');
    if (!table) return;
    const results = await dbService.getTrialResults(null);
    if (results.length === 0) {
        table.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray);">No trial results published yet.</td></tr>`;
        return;
    }
    table.innerHTML = results.map(r => {
        const color = r.percentage >= 75 ? 'var(--primary-green)' : r.percentage >= 50 ? 'var(--primary-blue)' : '#c0392b';
        const totalMark = r.total ? r.total : (r.mark && r.percentage ? Math.round(r.mark * 100 / r.percentage) : '?');
        return `
            <tr>
                <td style="font-size: 0.8rem;">${escapeHtml(r.date)}</td>
                <td style="font-weight: 700; text-transform: uppercase;">${escapeHtml(r.student)}</td>
                <td>${escapeHtml(r.subject)}</td>
                <td style="font-size: 0.85rem; color: var(--gray);">${r.mark}/${totalMark}</td>
                <td style="font-weight: 800; color: ${color};">${r.percentage}%</td>
                <td>
                    <button onclick="deleteTrialResultFlow('${r.id}')" style="background:none; border:none; color:#c0392b; cursor:pointer;" title="Delete"><i class="fas fa-trash-alt"></i></button>
                </td>
            </tr>`;
    }).join('');
}

window.deleteTrialResultFlow = async function(id) {
    if (confirm('Delete this published trial exam result?')) {
        showToast('Removing trial result...', 'info');
        await dbService.deleteTrialResult(id);
        showToast('Trial result deleted!', 'success');
        renderTeacherTrialResultsTable();
    }
};

window.sendMessageFromTeacher = function(sender) { return sendRoleMessage(sender, 'teacherMessageRecipient', 'teacherMessageInput', () => teacherDashboardView('messages')); };

window.uploadResourceFromTeacher = async function(authorName) {
    const title = document.getElementById('resourceTitleInput').value.trim();
    const type = document.getElementById('resourceTypeSelect').value;
    const linkInput = document.getElementById('resourceLinkInput');
    const link = linkInput ? linkInput.value.trim() : '';
    const fileEl = document.getElementById('resourceFileInput');

    if (!title) { showToast("Please enter resource title!", "error"); return; }
    if (link && !/^https?:\/\//i.test(link)) { showToast("The link must start with http:// or https://", "error"); return; }
    const hasFile = fileEl && fileEl.files && fileEl.files[0];
    if (!link && !hasFile) { showToast("Add a link or choose a file to upload.", "error"); return; }

    try {
        let file = null;
        if (hasFile) { showToast("Preparing file...", "info"); file = await readFileForUpload(fileEl.files[0], 3 * 1024 * 1024); }
        showToast("Publishing resource...", "info");
        const sess = getLocalSession() || {};
        const ok = await dbService.addResource({
            title, type, link: link || '',
            author: authorName,
            authorId: sess.uid || sess.username || '',
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
        }, file);
        if (!ok) return;
        showToast("Resource published successfully!", "success");
        teacherDashboardView('resources');
    } catch (err) {
        showToast(err.message || "Could not publish the resource.", "error");
    }
};

async function renderTeacherClassesList(teacherUid, teacherUsername) {
    const roster = document.getElementById('teacherClassesList');
    if (!roster) return;

    const classes = await dbService.getTeacherClasses(teacherUid, teacherUsername);
    document.getElementById('classes-count-badge').innerText = classes.length;

    if (classes.length === 0) {
        roster.innerHTML = `<p style="color: var(--gray); grid-column: span 2;">No classes assigned.</p>`;
        return;
    }

    roster.innerHTML = classes.map(c => `
        <div class="card" style="background: var(--light-bg); border-left: 4px solid var(--primary-green); padding: 1rem; border-radius: 8px; position: relative;">
            <h4 style="color: var(--primary-blue); font-size: 0.95rem; margin-bottom: 0.25rem; padding-right: 1.5rem;">${escapeHtml(c.subject)}</h4>
            <p style="font-weight: 700; font-size: 0.85rem; color: var(--gray); margin-bottom: 0.5rem;">${escapeHtml(c.grade || '')}${c.room ? ' | ' + escapeHtml(c.room) : ''}</p>
            <span style="font-size: 0.75rem; color: var(--primary-orange); font-weight: 600;"><i class="fas fa-clock"></i> ${escapeHtml((c.day ? c.day + ' ' : '') + classTimeLabel(c))}</span>
        </div>
    `).join('');
}

async function renderTeacherPublishedMarks(educatorName) {
    const table = document.getElementById('teacher-published-marks-table');
    if (!table) return;

    const sessM = getLocalSession() || {};
    const mScope = await dbService.getTeacherScope();
    const list = await dbService.getMyGrades(sessM.uid || sessM.username);
    const users = (mScope.all ? await dbService.getAllUsers() : await dbService.getLearnersInGrades([...mScope.grades])) || [];
    const nameOf = id => { const u = users.find(x => x.username === id); return u ? u.name : id; };
    window.__gradesCache = list;
    window.__subjectsCache = (await dbService.getSiteSettings()).subjects || [];

    if (list.length === 0) {
        table.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray);">You have not published any grades yet.</td></tr>`;
        return;
    }

    table.innerHTML = list.map(g => `
        <tr>
            <td style="font-size: 0.85rem;">${escapeHtml(g.date)}</td>
            <td style="font-weight: 600;">${escapeHtml(nameOf(g.student))}</td>
            <td>${escapeHtml(g.subject)}</td>
            <td>${escapeHtml(g.testName)}${g.type ? ` <small style="color: var(--gray);">(${escapeHtml(g.type)})</small>` : ''}</td>
            <td style="font-weight: 700; color: var(--primary-green);">${escapeHtml(g.mark)}%</td>
            <td>
                <button onclick="editGradeMarkFlow('${escapeHtml(g.id)}', '${escapeHtml(educatorName)}')" style="background:none; border:none; color:var(--primary-blue); cursor:pointer; margin-right: 0.5rem;"><i class="fas fa-edit"></i></button>
                <button onclick="deleteGradeMarkFlow('${escapeHtml(g.id)}', '${escapeHtml(educatorName)}')" style="background:none; border:none; color:var(--primary-orange); cursor:pointer;"><i class="fas fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

function refreshGradesView(who) {
    if (who === '__admin__') adminDashboardView('moderate-grades');
    else renderTeacherPublishedMarks(who);
}

window.removeTeacherClassFlow = async function(id) {
    if (!confirm("Remove this class from the timetable?")) return;
    const ok = await dbService.deleteTeacherClass(id);
    if (!ok) return;
    showToast("Class removed.", "success");
    router();
};

window.deleteGradeMarkFlow = async function(id, educatorName) {
    if (!confirm("Are you sure you want to delete this recorded test grade?")) return;
    showToast("Deleting grade record...", "info");
    const ok = await dbService.deleteGradeMark(id);
    if (!ok) return;
    showToast("Grade record deleted successfully!", "success");
    refreshGradesView(educatorName);
};

window.editGradeMarkFlow = async function(id, educatorName) {
    const termSt = await dbService.getSiteSettings();
    const grade = (window.__gradesCache || []).find(g => g.id === id);
    if (!grade) { showToast("Could not load that grade. Reload and try again.", "error"); return; }
    const subjects = [...new Set([...(window.__subjectsCache || []), grade.subject])];

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-edit" style="color: var(--primary-orange);"></i> Edit Assessment Grade</h3>
            <form onsubmit="submitEditGradeFormFlow(event, '${escapeHtml(id)}', '${escapeHtml(educatorName)}')">
                <div class="form-group">
                    <label class="form-label">Test / Assessment Name</label>
                    <input type="text" id="edit-grade-testname" class="form-control" value="${escapeHtml(grade.testName)}" required>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Subject</label>
                        <select id="edit-grade-subject" class="form-control" required style="font-family: var(--font-main);">
                            ${subjects.map(sub => `<option value="${escapeHtml(sub)}" ${grade.subject === sub ? 'selected' : ''}>${escapeHtml(sub)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Score Percentage (%)</label>
                        <input type="number" id="edit-grade-score" class="form-control" value="${escapeHtml(grade.mark)}" min="0" max="100" required>
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Term</label>
                    ${periodSelectHtml('edit-grade-period', termSt, grade.period || currentPeriodKey(termSt), { extra: [grade.period] })}
                </div>
                <div class="form-group">
                    <label class="form-label">Assessment type</label>
                    <select id="edit-grade-type" class="form-control" style="font-family: var(--font-main);">
                        ${assessmentTypesOf(termSt).map(t => `<option value="${escapeHtml(t.name)}" ${(grade.type || assessmentTypesOf(termSt)[0].name) === t.name ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Educator Comments</label>
                    <textarea id="edit-grade-comments" rows="3" class="form-control" style="resize: none;">${escapeHtml(grade.feedback || '')}</textarea>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Save Changes</button>
            </form>
        </div>
    `;
    setTimeout(() => { overlay.classList.add('active'); }, 50);
};

window.submitEditGradeFormFlow = async function(event, id, educatorName) {
    event.preventDefault();
    const score = parseInt(document.getElementById('edit-grade-score').value);
    if (isNaN(score) || score < 0 || score > 100) { showToast("Score must be between 0 and 100.", "error"); return; }
    showToast("Saving grade modifications...", "info");
    const ok = await dbService.updateGradeMark(id, {
        testName: document.getElementById('edit-grade-testname').value.trim(),
        subject: document.getElementById('edit-grade-subject').value,
        mark: score,
        period: document.getElementById('edit-grade-period').value,
        type: document.getElementById('edit-grade-type').value,
        feedback: document.getElementById('edit-grade-comments').value.trim()
    });
    if (!ok) return;
    showToast("Grade updated successfully!", "success");
    closeUserModal();
    refreshGradesView(educatorName);
};

async function renderTeacherHomeworkList() {
    const table = document.getElementById('teacher-issued-homework-table');
    if (!table) return;

    // Load homework across all students to display
    const list = await dbService.getAllAssignments();

    if (list.length === 0) {
        table.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray);">No homework worksheets currently sent.</td></tr>`;
        return;
    }

    table.innerHTML = list.map(asg => {
        let badgeClass = 'badge-pending';
        if (asg.status === 'submitted') badgeClass = 'badge-submitted';
        if (asg.status === 'graded') badgeClass = 'badge-graded';

        return `
            <tr>
                <td style="font-weight: 600; text-transform: uppercase;">${escapeHtml(asg.student)}</td>
                <td>${escapeHtml(asg.subject)}</td>
                <td>${escapeHtml(asg.title)}${asg.attachment ? ' <i class="fas fa-paperclip" title="File attached" style="color: var(--gray);"></i>' : ''}${asg.materialLink ? ' <i class="fas fa-link" title="Link attached" style="color: var(--gray);"></i>' : ''}</td>
                <td style="font-size: 0.85rem;">${escapeHtml(asg.dueDate)}</td>
                <td><span class="badge ${badgeClass}">${asg.status}</span></td>
                <td>
                    <button onclick="deleteHomeworkFlow('${asg.id}')" style="background:none; border:none; color:var(--primary-orange); cursor:pointer;"><i class="fas fa-trash-alt"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

window.deleteHomeworkFlow = async function(id) {
    if (confirm("Are you sure you want to recall/delete this issued homework assignment?")) {
        showToast("Recalling assignment...", "info");
        const gone = await dbService.deleteAssignment(id);
        if (!gone) return;
        showToast("Assignment recalled successfully!", "success");
        renderTeacherHomeworkList();
    }
};

async function renderTeacherGradingFeed() {
    const feed = document.getElementById('grading-feed-container');
    if (!feed) return;

    const gScope = await dbService.getTeacherScope();
    const gUsers = (await dbService.getAllUsers()) || [];
    const gGradeOf = id => ((gUsers.find(u => u.username === id) || {}).grade) || '';
    const list = (await dbService.getSubmittedAssignments()).filter(a => gScope.all || (a.teacherId ? a.teacherId === gScope.uid : gScope.grades.has(gGradeOf(a.student))));
    const countBadge = document.getElementById('grading-count-badge');
    if (countBadge) countBadge.innerText = list.length;

    if (list.length === 0) {
        feed.innerHTML = `<p style="color: var(--gray); text-align: center; padding: 2rem; border: 2px dashed var(--light-gray); border-radius: 8px;">No assignments pending grading at this time.</p>`;
        return;
    }

    feed.innerHTML = list.map(asg => `
        <div class="dynamic-list-item" style="border-left: 4px solid var(--primary-orange); padding: 1.25rem;">
            <div>
                <h4 style="color: var(--primary-blue); font-size: 1.05rem; margin-bottom: 0.25rem;">${escapeHtml(asg.title)}</h4>
                <span style="font-size: 0.85rem; color: var(--gray); display: block; margin-bottom: 0.4rem;">
                    Learner: <strong>${escapeHtml(asg.student.toUpperCase())}</strong> | Subject: <strong>${escapeHtml(asg.subject)}</strong>
                </span>
                ${asg.submissionFile && asg.submissionFile.startsWith('data:') ? `
                    <a href="${asg.submissionFile}" download="${escapeHtml(asg.fileName || 'homework_submission')}" class="file-attachment-badge">
                        <i class="fas fa-download"></i> Download ${escapeHtml(asg.fileName || 'Worksheet')} (${formatFileSize(asg.fileSize)})
                    </a>
                ` : `
                    <span class="file-attachment-badge"><i class="fas fa-file-alt"></i> ${escapeHtml(asg.fileName || asg.submissionFile || 'Worksheet Document')}</span>
                `}
                ${asg.studentNotes ? `
                    <div style="font-size: 0.82rem; color: var(--dark-text); margin-top: 0.4rem; background: var(--light-bg); padding: 0.35rem 0.65rem; border-radius: 4px; display: inline-block;">
                        <i class="fas fa-comment-alt" style="color: var(--primary-orange); margin-right: 0.25rem;"></i> Learner Note: "${escapeHtml(asg.studentNotes)}"
                    </div>
                ` : ''}
            </div>
            <div>
                <button class="btn btn-primary" onclick="gradeHomeworkFlow('${asg.id}')" style="padding: 0.45rem 1.25rem; font-size: 0.85rem; background: var(--primary-orange);">Grade Work</button>
            </div>
        </div>
    `).join('');
}

window.gradeHomeworkFlow = async function(id) {
    const grade = prompt("Enter Grade for Submission:\nChoose letter grades (e.g. A+, B-, C, F):", "A");
    if (!grade || !grade.trim()) return;

    const feedback = prompt("Enter brief feedback comments for the student / parents:", "Excellent structural formatting!");
    if (feedback === null) return;

    showToast("Publishing grade results...", "info");
    const graded = await dbService.gradeAssignment(id, grade.trim().toUpperCase(), feedback.trim() || "Good work.");
    if (!graded) return;
    showToast("Grade finalized and saved successfully!", "success");
    
    renderTeacherGradingFeed();
};

async function renderTeacherAttendanceRoster() {
    const table = document.getElementById('teacher-attendance-table');
    if (!table) return;

    const rosterSt = await dbService.getSiteSettings();
    const rosterCur = currentPeriodKey(rosterSt);
    const rosterScope = await dbService.getTeacherScope();
    const studentsList = ((rosterScope.all ? await dbService.getAllUsers() : await dbService.getLearnersInGrades([...rosterScope.grades])) || []).filter(isActiveStudent).filter(u => rosterScope.all || rosterScope.grades.has(u.grade));
    const absences = (await dbService.getAllAbsences()).filter(a => periodMatches(a.period, rosterCur, rosterCur));
    const termTotalDays = await dbService.getTermDays();

    if (studentsList.length === 0) {
        table.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No students registered in database.</td></tr>`;
        return;
    }

    table.innerHTML = studentsList.map(s => {
        const studentAbsences = absences.filter(a => a.student === s.username);
        const absCount = studentAbsences.length;
        const attendancePercent = Math.max(0, Math.round(((termTotalDays - absCount) / termTotalDays) * 100));

        let badgeClass = 'badge-graded'; // Green
        if (attendancePercent < 90) badgeClass = 'badge-submitted'; // Yellow
        if (attendancePercent < 75) badgeClass = 'badge-pending'; // Red

        return `
            <tr>
                <td style="font-weight: 700; text-transform: uppercase;">${s.username}</td>
                <td>
                    <span style="font-weight: 600; color: var(--primary-blue);">${s.name}</span>
                </td>
                <td>
                    <span class="badge ${badgeClass}" style="font-size: 0.85rem; font-weight: 700;">${attendancePercent}%</span>
                </td>
                <td style="font-weight: 700; color: ${absCount > 0 ? 'var(--primary-orange)' : 'var(--gray)'};">
                    ${absCount} ${absCount === 1 ? 'Class' : 'Classes'}
                </td>
                <td>
                    <button onclick="logQuickAbsence('${s.username}')" class="btn btn-primary" style="padding:0.25rem 0.6rem; font-size:0.75rem; background: var(--primary-orange); margin-right: 0.5rem;" title="Mark Absent Today"><i class="fas fa-user-times"></i> Absent Today</button>
                    <button onclick="viewAbsencesFlow('${s.username}', '${s.name}')" class="btn btn-secondary" style="padding:0.25rem 0.6rem; font-size:0.75rem; margin-right: 0.5rem;" title="View History"><i class="fas fa-history"></i> Log History</button>
                    ${absCount > 0 ? `<button onclick="clearAbsencesFlow('${s.username}')" class="btn btn-primary" style="padding:0.25rem 0.6rem; font-size:0.75rem; background: var(--primary-green);" title="Reset Absences"><i class="fas fa-check-double"></i> Reset</button>` : ''}
                </td>
            </tr>
        `;
    }).join('');
}

window.logQuickAbsence = async function(username) {
    showToast("Recording absence for today...", "info");
    const date = new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
    await dbService.addStudentAbsence({
        student: username,
        date: date,
        reason: 'Unexcused Absence (Quick Log)'
    });
    showToast("Absence logged successfully!", "success");
    renderTeacherAttendanceRoster();
};

window.viewAbsencesFlow = async function(username, fullName) {
    const studentAbsences = await dbService.getStudentAbsences(username);

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    let historyHtml = '';
    if (studentAbsences.length === 0) {
        historyHtml = `<p style="text-align: center; color: var(--gray); padding: 1rem 0;">Perfect attendance record! No absences recorded.</p>`;
    } else {
        historyHtml = `
            <div style="display: flex; flex-direction: column; gap: 0.75rem; max-height: 250px; overflow-y: auto; padding-right: 0.5rem; margin-top: 1rem;">
                ${studentAbsences.map(abs => `
                    <div style="background: var(--light-bg); border-left: 3px solid var(--primary-orange); padding: 0.75rem 1rem; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <span style="font-weight: 700; color: var(--primary-blue); font-size: 0.9rem; display: block;">${abs.date}</span>
                            <span style="font-size: 0.8rem; color: var(--gray);">${abs.reason}</span>
                        </div>
                        <button onclick="deleteSingleAbsenceFlow('${abs.id}', '${username}', '${fullName}')" style="background: none; border: none; color: var(--primary-orange); cursor: pointer;"><i class="fas fa-trash-alt"></i></button>
                    </div>
                `).join('')}
            </div>
        `;
    }

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-calendar-alt" style="color: var(--primary-blue);"></i> Absence History Log</h3>
            <p style="font-size: 0.9rem; color: var(--gray);">Detailed records for student: <strong>${fullName}</strong></p>
            ${historyHtml}
        </div>
    `;

    setTimeout(() => {
        overlay.classList.add('active');
    }, 50);
};

window.deleteSingleAbsenceFlow = async function(id, username, fullName) {
    if (confirm("Delete this single logged absence record?")) {
        showToast("Removing absence record...", "info");
        await dbService.deleteStudentAbsence(id);
        showToast("Absence record deleted!", "success");
        viewAbsencesFlow(username, fullName);
        renderTeacherAttendanceRoster();
    }
};

window.clearAbsencesFlow = async function(username) {
    if (confirm(`Reset all logged absences and restore perfect attendance (100%) for student '${username.toUpperCase()}'?`)) {
        showToast("Restoring attendance metrics...", "info");
        const cleared = await dbService.clearStudentAbsences(username);
        if (!cleared) return;
        showToast("Student attendance restored successfully!", "success");
        renderTeacherAttendanceRoster();
    }
};


// 3. PARENT PORTAL
async function parentDashboardView(activeTab = 'overview') {
    const session = requireAuth('parent');
    if (!session) return;

    const children = await dbService.getParentChildren(session.uid || session.username);
    const invoices = await dbService.getParentInvoices(session.uid || session.username);

    // Sidebar navigation items
    const menuItems = [
        { label: 'Guardian Overview', icon: 'fa-house', active: activeTab === 'overview', onClick: "parentDashboardView('overview')" },
        { label: `Linked Children (${children.length})`, icon: 'fa-user-group', active: activeTab === 'children', onClick: "parentDashboardView('children')" },
        { label: 'Finances Ledger', icon: 'fa-wallet', active: activeTab === 'finances', onClick: "parentDashboardView('finances')" },
        { label: 'Child Reports', icon: 'fa-file-lines', active: activeTab === 'reports', onClick: "parentDashboardView('reports')" },
        { label: 'Direct Messages', icon: 'fa-comments', active: activeTab === 'messages', onClick: "parentDashboardView('messages')" }
    ];

    let bodyHtml = '';

    if (activeTab === 'reports') {
        bodyHtml = `<div data-hook="parentReports" data-uid="${escapeHtml(session.uid || session.username)}"><p style="color: var(--gray);">Loading...</p></div>`;
    } else if (activeTab === 'admissions') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-file-signature" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Learner Admissions & Online Applications Queue</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Review applications submitted online by parents, approve enrolments, or dispatch follow-up notifications.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <select id="admin-admissions-filter-status" onchange="renderAdminAdmissionsTable(this.value, document.getElementById('admin-admissions-search').value)" class="form-control" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                            <option value="all">All Applications (${admissionsList.length})</option>
                            <option value="pending_review" selected>Pending Review (${pendingAdmissions.length})</option>
                            <option value="assessment_scheduled">Assessment Scheduled</option>
                            <option value="approved">Approved & Enrolled</option>
                            <option value="declined">Declined</option>
                        </select>
                        <input type="text" id="admin-admissions-search" oninput="renderAdminAdmissionsTable(document.getElementById('admin-admissions-filter-status').value, this.value)" placeholder="Search by name, ref, grade..." class="form-control" style="width: 220px; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                    </div>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Ref #</th>
                                <th>Date</th>
                                <th>Learner Name</th>
                                <th>Grade</th>
                                <th>Parent / Guardian</th>
                                <th>Phone & Email</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="admin-admissions-table-body">
                            <tr>
                                <td colspan="8" style="text-align: center; color: var(--gray);">Loading applications...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'inquiries') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-inbox" style="color: var(--primary-blue); margin-right: 0.5rem;"></i> Website Contact Inquiries & Feedback</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Messages and queries submitted through the public Contact page.</p>
                    </div>
                    <span class="badge badge-info">${contactMessages.length} Total Inquiries</span>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>From Name</th>
                                <th>Email</th>
                                <th>Phone</th>
                                <th>Subject</th>
                                <th>Message</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-inquiries-table-body">
                            <tr>
                                <td colspan="7" style="text-align: center; color: var(--gray);">Loading inquiries...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'overview') {
        bodyHtml = `
            <div style="background: white; padding: 1.25rem 1.5rem; border-radius: 12px; box-shadow: var(--shadow); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; margin-bottom: 2rem;">
                <div style="display: flex; align-items: center; gap: 1rem; flex-wrap: wrap;">
                    <label style="font-weight: 700; color: var(--primary-blue); font-size: 1.05rem;"><i class="fas fa-child"></i> Active Child:</label>
                    ${children.length > 0 ? `
                    <select id="child-select" class="form-control" style="width: auto; min-width: 220px; font-family: var(--font-main);">
                        ${children.map((c) => `<option value="${escapeHtml(c.username)}">${escapeHtml(c.name)} (${escapeHtml(c.grade || 'Student')})</option>`).join('')}
                    </select>
                    ` : `<span style="color: var(--gray); font-size: 0.9rem;">No children linked yet.</span>`}
                </div>
                <div>
                    <button onclick="openAddChildModal()" class="btn btn-primary" style="padding: 0.45rem 1.1rem; font-size: 0.85rem; background: var(--primary-blue);"><i class="fas fa-plus"></i> + Link Child Account</button>
                </div>
            </div>

            <div class="widget-grid">
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-calendar-check"></i></div>
                    <div class="widget-info">
                        <h4>Term Attendance</h4>
                        <p id="parent-attendance-value">--</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27, 54, 93, 0.08);"><i class="fas fa-award"></i></div>
                    <div class="widget-info">
                        <h4>Overall Average Score</h4>
                        <p id="parent-grade-value">--</p>
                    </div>
                </div>
            </div>

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-file-signature" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Child's Published Test Marks Sheets</h3>
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Subject</th>
                                <th>Test Name</th>
                                <th>Score Percentage</th>
                                <th>Educator Feedback</th>
                            </tr>
                        </thead>
                        <tbody id="parent-child-grades-table">
                            <tr>
                                <td colspan="5" style="text-align: center; color: var(--gray);">Loading grades...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-chart-line" style="color: #c0392b; margin-right: 0.5rem;"></i>Child's Trial Exam Results</h3>
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Subject</th>
                                <th>Score Achieved</th>
                                <th>Percentage (%)</th>
                                <th>Educator Feedback</th>
                            </tr>
                        </thead>
                        <tbody id="parent-child-trial-exams-table">
                            <tr>
                                <td colspan="5" style="text-align: center; color: var(--gray);">Loading trial exam results...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'children') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-child" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Linked Children Accounts</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Link your children's student accounts to monitor test scores, attendance, and exam progress.</p>
                    </div>
                    <button onclick="openAddChildModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-plus"></i> Link New Child Account</button>
                </div>

                <div data-hook="parentLinkRequests" data-uid="${escapeHtml(session.uid || session.username)}"></div>
                ${children.length === 0 ? `
                    <div style="text-align: center; padding: 3rem 1rem; color: var(--gray);">
                        <i class="fas fa-user-friends" style="font-size: 3rem; margin-bottom: 1rem; color: var(--light-gray);"></i>
                        <p style="font-size: 1.1rem; margin-bottom: 1rem;">No child accounts linked to your guardian profile yet.</p>
                        <button onclick="openAddChildModal()" class="btn btn-primary" style="padding: 0.6rem 1.5rem;"><i class="fas fa-link"></i> Click Here to Link Child Account</button>
                    </div>
                ` : `
                    <div class="admin-table-container">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>Child Name</th>
                                    <th>Username / ID</th>
                                    <th>Grade Level</th>
                                    <th>Email Contact</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${children.map(c => `
                                    <tr>
                                        <td style="font-weight: 700; color: var(--primary-blue);">${c.name}</td>
                                        <td style="font-family: monospace; font-weight: 600;">${c.username}</td>
                                        <td><span class="badge badge-info">${c.grade}</span></td>
                                        <td style="font-size: 0.85rem; color: var(--gray);">${c.email}</td>
                                        <td>
                                            ${isFirebaseConfigured ? '<span style="font-size: 0.75rem; color: var(--gray);">Contact the school to unlink</span>' : `<button onclick="unlinkChildFlow('${c.username}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #dc3545;">Unlink</button>`}
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    } else if (activeTab === 'finances') {
        const childBalances = children.map(c => ({ name: c.name, username: c.username, paid: c.amountPaid || 0, owed: c.amountOwed || 0 }));
        bodyHtml = `
            <!-- Child Balance Summary Widgets -->
            ${childBalances.length > 0 ? `<div class="widget-grid" style="margin-bottom: 1.5rem;">
                ${childBalances.map(cb => `
                    <div class="widget" style="flex-direction: column; align-items: flex-start; padding: 1.25rem; gap: 0.5rem;">
                        <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">
                            <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27,54,93,0.08); width:36px; height:36px; font-size:1rem;"><i class="fas fa-child"></i></div>
                            <strong style="color: var(--primary-blue);">${cb.name}</strong>
                        </div>
                        <div style="display:flex; gap:1.5rem; flex-wrap:wrap; width:100%;">
                            <div><span style="font-size:0.75rem; color:var(--gray); text-transform:uppercase; letter-spacing:0.05em;">Paid</span><br><strong style="color:var(--primary-green); font-size:1.1rem;">${formatMoney(cb.paid)}</strong></div>
                            <div><span style="font-size:0.75rem; color:var(--gray); text-transform:uppercase; letter-spacing:0.05em;">Owed</span><br><strong style="color:${cb.owed > 0 ? '#dc3545' : 'var(--primary-green)'}; font-size:1.1rem;">${formatMoney(cb.owed)}</strong></div>
                        </div>
                        ${cb.owed > 0 ? `<p style="font-size: 0.8rem; color: var(--gray); margin: 0;">Please settle this balance by bank deposit or at the school office, and quote your child's name.</p>` : `<span style="color:var(--primary-green); font-size:0.85rem; font-weight:600;"><i class="fas fa-check-circle"></i> Fees Settled</span>`}
                    </div>
                `).join('')}
            </div>` : ''}

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-file-invoice-dollar" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Academic Billing Ledger & Invoices</h3>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Invoice No</th>
                                <th>Billed Item</th>
                                <th>Due Date</th>
                                <th>Amount Billed</th>
                                <th>Payment Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${invoices.length === 0 ? `<tr><td colspan="6" style="text-align:center; color:var(--gray); padding:1.5rem;">No invoices issued for your child yet.</td></tr>` : invoices.map(inv => `
                                <tr>
                                    <td style="font-family: monospace; font-weight: 700;">${escapeHtml(inv.invoiceNo)}</td>
                                    <td>${escapeHtml(inv.item)}</td>
                                    <td>${escapeHtml(inv.dueDate)}</td>
                                    <td style="font-weight: 700; color: var(--primary-blue);">${formatMoney(inv.amount)}</td>
                                    <td>
                                        <span class="badge ${inv.status === 'paid' ? 'badge-paid' : 'badge-unpaid'}">${inv.status}</span>
                                    </td>
                                    <td>
                                        ${inv.status === 'unpaid' || inv.status === 'pending' ? `<button class="btn btn-primary" onclick="openPaymentModal('${escapeHtml(inv.invoiceNo)}', ${inv.amount}, '${escapeHtml(inv.item)}')" style="padding:0.3rem 0.8rem; font-size:0.75rem; background: var(--primary-green);"><i class="fas fa-lock"></i> Pay Now</button>` : `<span style="color:var(--primary-green); font-weight:600;"><i class="fas fa-check-circle"></i> Paid</span>`}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'messages') {
        const teachers = (await dbService.getStaffList());
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-comments" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Direct Messages (Teachers & Admin)</h3>

                <div id="parent-messages-list" data-hook="messageFeed" data-uid="${escapeHtml(session.uid || session.username)}" data-select="parentMessageRecipient" data-input="parentMessageInput" style="display: flex; flex-direction: column; gap: 1rem; max-height: 420px; overflow-y: auto; margin-bottom: 1.5rem; padding-right: 0.5rem;">
                    <p style="color: var(--gray);">Loading messages...</p>
                </div>

                <div style="display: flex; gap: 1rem; border-top: 1px solid var(--light-gray); padding-top: 1rem; flex-wrap: wrap;">
                    <select id="parentMessageRecipient" class="form-control" style="width: auto; min-width: 200px;">
                        ${teachers.map(t => `<option value="${t.username}">${t.name} (${t.role.charAt(0).toUpperCase() + t.role.slice(1)})</option>`).join('')}
                    </select>
                    <input type="text" id="parentMessageInput" placeholder="Type your message to the educator..." class="form-control" style="flex: 1; min-width: 200px;">
                    <button class="btn btn-primary" onclick="sendMessageFromParent('${session.uid || session.username}')">Send <i class="fas fa-paper-plane"></i></button>
                </div>
            </div>
        `;
    }

    const scaffold = renderDashboardLayout('Parent Portal', menuItems, bodyHtml, session);
    render(scaffold);

    bindLogoutBtn();

    if (activeTab === 'overview') {
        const select = document.getElementById('child-select');
        if (select && children.length > 0) {
            select.addEventListener('change', (e) => {
                renderParentChildMetrics(e.target.value, children);
            });
            renderParentChildMetrics(children[0].username, children);
        } else if (children.length === 0) {
            document.getElementById('parent-attendance-value').innerText = 'N/A';
            document.getElementById('parent-grade-value').innerText = 'N/A';
            const tableBody = document.getElementById('parent-child-grades-table');
            if (tableBody) tableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No children linked yet. Click "+ Link Child Account" above to add your child.</td></tr>`;
            const trialTableBody = document.getElementById('parent-child-trial-exams-table');
            if (trialTableBody) trialTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No children linked yet.</td></tr>`;
        }
    }
}

window.__hooks.parentLinkRequests = async function(el) {
    if (!(isFirebaseConfigured && db)) return;
    const reqs = (await dbService.getLinkRequests(el.dataset.uid)).filter(r => r.status === 'pending');
    if (!reqs.length) return;
    el.innerHTML = `<div style="background: rgba(230,126,34,0.1); border-left: 4px solid #e67e22; padding: 0.85rem 1rem; border-radius: 8px; margin-bottom: 1.25rem; font-size: 0.9rem;">
        <strong>Waiting for the school to confirm:</strong> ${reqs.map(r => escapeHtml(r.childEmail)).join(', ')}</div>`;
};

window.openAddChildModal = async function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) { overlay = document.createElement('div'); overlay.id = 'user-modal-overlay'; overlay.className = 'modal-overlay'; document.body.appendChild(overlay); }
    overlay.onclick = function(e) { if (e.target === overlay) closeUserModal(); };
    const cloud = isFirebaseConfigured && db;
    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 500px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-shield-alt" style="color: var(--primary-blue);"></i> ${cloud ? 'Request a Child Link' : 'Verified Child Account Link'}</h3>
            ${cloud ? `
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1.25rem;">To protect student privacy, the school confirms every link. Enter the email address your child used to register their student account. You will see their results once the school approves.</p>
            <form onsubmit="submitAddChildForm(event)">
                <div class="form-group" style="margin-bottom: 1.25rem;">
                    <label class="form-label">Child's student account email *</label>
                    <input type="email" id="parent-link-student-username" placeholder="child@example.com" class="form-control" required>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 0.85rem; background: var(--primary-blue);"><i class="fas fa-paper-plane"></i> Send Link Request</button>
            </form>` : `
            <form onsubmit="submitAddChildForm(event)">
                <div class="form-group" style="margin-bottom: 1rem;">
                    <label class="form-label">Student Username *</label>
                    <input type="text" id="parent-link-student-username" class="form-control" required>
                </div>
                <div class="form-group" style="margin-bottom: 1.25rem;">
                    <label class="form-label">Student full name (confirmation) *</label>
                    <input type="text" id="parent-link-verification-code" class="form-control" required>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 0.85rem; background: var(--primary-blue);"><i class="fas fa-link"></i> Verify & Link Learner</button>
            </form>`}
        </div>`;
    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitAddChildForm = async function(event) {
    event.preventDefault();
    const session = getLocalSession();
    if (!session || session.role !== 'parent') return;
    const entered = document.getElementById('parent-link-student-username').value.trim().toLowerCase();
    if (!entered) return;

    if (isFirebaseConfigured && db) {
        const ok = await dbService.requestChildLink(session.uid || session.username, session.name, entered);
        if (!ok) return;
        showToast("Request sent! The school will confirm the link shortly.", "success");
        closeUserModal();
        parentDashboardView('children');
        return;
    }
    const verif = (document.getElementById('parent-link-verification-code') || {}).value || '';
    const local = getLocalDB();
    const matched = (local.users || []).find(u => u.role === 'student' && ((u.username || '').toLowerCase() === entered || (u.email || '').toLowerCase() === entered));
    if (!matched || !verif || (matched.name || '').trim().toLowerCase() !== verif.trim().toLowerCase()) {
        showToast("No matching student found. Check the username and full name.", "error");
        return;
    }
    await dbService.addParentChild(session.username, matched.username);
    showToast(`Learner '${matched.name}' linked successfully!`, "success");
    closeUserModal();
    parentDashboardView('overview');
};

window.unlinkChildFlow = async function(childUsername) {
    const session = getLocalSession();
    if (!session || session.role !== 'parent') return;
    if (confirm(`Unlink this child from your parent profile?`)) {
        const ok = await dbService.unlinkParentChild(session.uid || session.username, childUsername);
        if (ok === false) return;
        showToast("Child account unlinked.", "info");
        parentDashboardView('children');
    }
};

async function renderParentChildMetrics(childUsername, childrenList) {
    const child = childrenList.find(c => c.username === childUsername);
    if (!child) return;

    const pTermSt = await dbService.getSiteSettings();
    const pCur = currentPeriodKey(pTermSt);
    const absenceCount = (await dbService.getStudentAbsences(childUsername)).filter(a => periodMatches(a.period, pCur, pCur)).length;
    const parentTermDays = await dbService.getTermDays();
    const computedAttendance = Math.max(0, Math.round(((parentTermDays - absenceCount) / parentTermDays) * 100)) + '%';
    document.getElementById('parent-attendance-value').innerText = computedAttendance;

    // Dynamically calculate and render child marks table and child overall average mark
    const childMarks = (await dbService.getStudentMarks(childUsername)).filter(m => periodMatches(m.period, pCur, pCur));
    const tableBody = document.getElementById('parent-child-grades-table');
    const averageIndicator = document.getElementById('parent-grade-value');

    if (childMarks.length === 0) {
        averageIndicator.innerText = 'N/A';
        if (tableBody) tableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No marks recorded for this child.</td></tr>`;
    } else {
        const average = Math.round(weightedOverall(childMarks, assessmentTypesOf(pTermSt)));
        averageIndicator.innerText = average + '%';

        if (tableBody) {
            tableBody.innerHTML = childMarks.map(m => `
                <tr>
                    <td style="font-size: 0.85rem;">${m.date}</td>
                    <td style="font-weight: 600; color: var(--primary-blue);">${m.subject}</td>
                    <td>${m.testName}</td>
                    <td style="font-weight: 700; color: var(--primary-green);">${m.mark}%</td>
                    <td style="font-size: 0.85rem; color: var(--gray); font-style: italic;">"${m.feedback}"</td>
                </tr>
            `).join('');
        }
    }

    // Fetch and populate Trial Exam results
    const childTrialResults = await dbService.getTrialResults(childUsername);
    const trialTableBody = document.getElementById('parent-child-trial-exams-table');
    if (trialTableBody) {
        if (childTrialResults.length === 0) {
            trialTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--gray);">No trial exam results published for this child yet.</td></tr>`;
        } else {
            trialTableBody.innerHTML = childTrialResults.map(r => {
                const color = r.percentage >= 75 ? 'var(--primary-green)' : r.percentage >= 50 ? 'var(--primary-blue)' : '#c0392b';
                const totalMark = r.total ? r.total : (r.mark && r.percentage ? Math.round(r.mark * 100 / r.percentage) : '?');
                return `
                    <tr>
                        <td style="font-size: 0.85rem;">${escapeHtml(r.date)}</td>
                        <td style="font-weight: 600; color: var(--primary-blue);">${escapeHtml(r.subject)}</td>
                        <td style="font-size: 0.85rem; color: var(--gray);">${r.mark}/${totalMark}</td>
                        <td style="font-weight: 700; color: ${color};">${r.percentage}%</td>
                        <td style="font-size: 0.85rem; color: var(--gray); font-style: italic;">"${escapeHtml(r.feedback)}"</td>
                    </tr>
                `;
            }).join('');
        }
    }
}


// 4. ADMIN PORTAL
async function adminDashboardView(activeTab = 'overview') {
    const session = requireAuth('admin');
    if (!session) return;

    const announcements = await dbService.getAnnouncements();
    const usersList = await dbService.getAllUsers();
    const pendingUsers = usersList.filter(u => u.status === 'pending_approval');
    const teachersList = await dbService.getTeachers();
    const invoicesList = await dbService.getAllInvoices();

    const totalBilled = invoicesList.reduce((sum, inv) => sum + (inv.amount || 0), 0);
    const totalCollected = invoicesList.filter(inv => inv.status === 'paid').reduce((sum, inv) => sum + (inv.amount || 0), 0);
    const totalOutstanding = totalBilled - totalCollected;

    const admissionsList = await dbService.getAdmissions();
    const pendingAdmissions = admissionsList.filter(a => a.status === 'pending_review');
    const contactMessages = await dbService.getContactSubmissions();
    const unreadMessages = contactMessages.filter(m => m.status === 'unread');

    const menuItems = [
        { label: 'Control Panel', icon: 'fa-gauge-high', active: activeTab === 'overview', onClick: "adminDashboardView('overview')" },
        { label: `Admissions & Intake ${pendingAdmissions.length > 0 ? `(${pendingAdmissions.length})` : ''}`, icon: 'fa-file-pen', active: activeTab === 'admissions', onClick: "adminDashboardView('admissions')" },
        { label: `Inquiries & Messages ${unreadMessages.length > 0 ? `(${unreadMessages.length})` : ''}`, icon: 'fa-envelope', active: activeTab === 'inquiries', onClick: "adminDashboardView('inquiries')" },
        { label: `Student Approvals ${pendingUsers.length > 0 ? `(${pendingUsers.length})` : ''}`, icon: 'fa-user-check', active: activeTab === 'approvals', onClick: "adminDashboardView('approvals')" },
        { label: 'Parent Links', icon: 'fa-link', active: activeTab === 'parent-links', onClick: "adminDashboardView('parent-links')" },
        { label: 'Teacher Manager', icon: 'fa-chalkboard-user', active: activeTab === 'teachers', onClick: "adminDashboardView('teachers')" },
        { label: 'Academic Calendar', icon: 'fa-graduation-cap', active: activeTab === 'calendar', onClick: "adminDashboardView('calendar')" },
        { label: 'Class Timetable', icon: 'fa-calendar-days', active: activeTab === 'timetable', onClick: "adminDashboardView('timetable')" },
        { label: 'Daily Register', icon: 'fa-clipboard-user', active: activeTab === 'register', onClick: "adminDashboardView('register')" },
        { label: 'Payment Methods', icon: 'fa-building-columns', active: activeTab === 'payment-methods', onClick: "adminDashboardView('payment-methods')" },
        { label: 'Fees & Invoices', icon: 'fa-file-invoice-dollar', active: activeTab === 'fees', onClick: "adminDashboardView('fees')" },
        { label: 'School Gallery', icon: 'fa-images', active: activeTab === 'gallery', onClick: "adminDashboardView('gallery')" },
        { label: 'Trial Exam Manager', icon: 'fa-file-pen', active: activeTab === 'trial-exams', onClick: "adminDashboardView('trial-exams')" },
        { label: 'Dynamic Site Editor', icon: 'fa-pen-to-square', active: activeTab === 'editor', onClick: "adminDashboardView('editor')" },
        { label: 'Site Look & Text', icon: 'fa-palette', active: activeTab === 'look', onClick: "adminDashboardView('look')" },
        { label: 'God Mode Accounts', icon: 'fa-users-gear', active: activeTab === 'accounts', onClick: "adminDashboardView('accounts')" },
        { label: 'Bulk Import', icon: 'fa-file-import', active: activeTab === 'import', onClick: "adminDashboardView('import')" },
        { label: 'Data Export', icon: 'fa-file-export', active: activeTab === 'export', onClick: "adminDashboardView('export')" },
        { label: 'Grades & Marks', icon: 'fa-scale-balanced', active: activeTab === 'moderate-grades', onClick: "adminDashboardView('moderate-grades')" },
        { label: 'Reports', icon: 'fa-file-lines', active: activeTab === 'reports', onClick: "adminDashboardView('reports')" },
        { label: 'Student Notices', icon: 'fa-bullhorn', active: activeTab === 'student-notices', onClick: "adminDashboardView('student-notices')" }
    ];

    let bodyHtml = '';

    if (activeTab === 'look') {
        bodyHtml = '<div data-hook="adminLook"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'student-notices') {
        bodyHtml = studentNoticesManagerHtml('admin', session.uid || session.username);
    } else if (activeTab === 'reports') {
        bodyHtml = '<div data-hook="staffReports"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'import') {
        bodyHtml = '<div data-hook="adminImport"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'export') {
        bodyHtml = `<div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); max-width: 640px;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.5rem;"><i class="fas fa-file-export" style="color: var(--primary-orange);"></i> Download Your Data</h3>
            <p style="color: var(--gray); font-size: 0.9rem; margin-bottom: 1.5rem;">Neatly formatted Excel files (they also open in Google Sheets) with column widths set, a frozen heading row and print-ready pages. Keep them safe: they contain learners' personal information.</p>
            <div style="display: grid; gap: 0.75rem;">
                <button class="btn btn-primary" style="padding: 0.8rem;" onclick="exportCsvFlow('students')"><i class="fas fa-users"></i> All people (learners, parents, teachers)</button>
                <button class="btn btn-primary" style="padding: 0.8rem;" onclick="exportCsvFlow('marks')"><i class="fas fa-chart-line"></i> All marks</button>
                <button class="btn btn-primary" style="padding: 0.8rem;" onclick="exportCsvFlow('results')"><i class="fas fa-ranking-star"></i> Class results (one row per learner, with positions)</button>
                <button class="btn btn-primary" style="padding: 0.8rem;" onclick="exportCsvFlow('invoices')"><i class="fas fa-file-invoice-dollar"></i> Invoices and payments</button>
                <button class="btn btn-primary" style="padding: 0.8rem;" onclick="exportCsvFlow('attendance')"><i class="fas fa-calendar-check"></i> Absences</button>
            </div>
        </div>`;
    } else if (activeTab === 'parent-links') {
        bodyHtml = '<div data-hook="adminParentLinks"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'calendar') {
        bodyHtml = '<div data-hook="adminCalendar"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'register') {
        bodyHtml = '<div data-hook="dailyRegister" data-role="admin"><p style="color: var(--gray);">Loading...</p></div>';
    } else if (activeTab === 'timetable') {
        bodyHtml = '<div data-hook="adminTimetable"><p style="color: var(--gray);">Loading timetable...</p></div>';
    } else if (activeTab === 'admissions') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-file-signature" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Learner Admissions & Online Applications Queue</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Review applications submitted online by parents, approve enrolments, or dispatch follow-up notifications.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <select id="admin-admissions-filter-status" onchange="renderAdminAdmissionsTable(this.value, document.getElementById('admin-admissions-search').value)" class="form-control" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                            <option value="all">All Applications (${admissionsList.length})</option>
                            <option value="pending_review" selected>Pending Review (${pendingAdmissions.length})</option>
                            <option value="assessment_scheduled">Assessment Scheduled</option>
                            <option value="approved">Approved & Enrolled</option>
                            <option value="declined">Declined</option>
                        </select>
                        <input type="text" id="admin-admissions-search" oninput="renderAdminAdmissionsTable(document.getElementById('admin-admissions-filter-status').value, this.value)" placeholder="Search by name, ref, grade..." class="form-control" style="width: 220px; padding: 0.4rem 0.8rem; font-size: 0.85rem;">
                    </div>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Ref #</th>
                                <th>Date</th>
                                <th>Learner Name</th>
                                <th>Grade</th>
                                <th>Parent / Guardian</th>
                                <th>Phone & Email</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="admin-admissions-table-body">
                            <tr>
                                <td colspan="8" style="text-align: center; color: var(--gray);">Loading applications...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'inquiries') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.75rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.3rem; margin: 0;"><i class="fas fa-inbox" style="color: var(--primary-blue); margin-right: 0.5rem;"></i> Website Contact Inquiries & Feedback</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Messages and queries submitted through the public Contact page.</p>
                    </div>
                    <span class="badge badge-info">${contactMessages.length} Total Inquiries</span>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>From Name</th>
                                <th>Email</th>
                                <th>Phone</th>
                                <th>Subject</th>
                                <th>Message</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-inquiries-table-body">
                            <tr>
                                <td colspan="7" style="text-align: center; color: var(--gray);">Loading inquiries...</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'overview') {
        bodyHtml = `
            <div class="widget-grid">
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-orange); background: rgba(242, 101, 34, 0.08);"><i class="fas fa-user-graduate"></i></div>
                    <div class="widget-info">
                        <h4>Total User Profiles</h4>
                        <p id="admin-student-count">${usersList.length}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: #dc3545; background: rgba(220, 53, 69, 0.08);"><i class="fas fa-user-clock"></i></div>
                    <div class="widget-info">
                        <h4>Pending Approvals</h4>
                        <p style="color: #dc3545;">${pendingUsers.length}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-wallet"></i></div>
                    <div class="widget-info">
                        <h4>Fees Collected</h4>
                        <p style="color: var(--primary-green);">${formatMoney(totalCollected)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27, 54, 93, 0.08);"><i class="fas fa-chalkboard-teacher"></i></div>
                    <div class="widget-info">
                        <h4>Active Teachers</h4>
                        <p>${teachersList.length}</p>
                    </div>
                </div>
            </div>

            ${pendingUsers.length > 0 ? `
            <div style="background: #fff3cd; color: #856404; padding: 1rem 1.5rem; border-radius: 12px; margin-bottom: 2rem; border-left: 5px solid #ffc107; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem;">
                <div>
                    <strong style="font-size: 1.05rem;"><i class="fas fa-exclamation-circle"></i> Student Approval Queue Warning:</strong>
                    <span style="display: block; font-size: 0.9rem;">There are <strong>${pendingUsers.length} student/user registration(s)</strong> awaiting your approval before they can log in.</span>
                </div>
                <button onclick="adminDashboardView('approvals')" class="btn btn-primary" style="padding: 0.5rem 1.25rem; background: #856404; border: none; font-size: 0.85rem;">Review Approvals</button>
            </div>
            ` : ''}

            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;">
                    <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-bullhorn" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Global Announcements Notice Board</h3>
                    <button id="new-announcement-btn" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-plus"></i> New Notice</button>
                </div>
                
                <div id="admin-announcements-list" style="display: flex; flex-direction: column; gap: 1.5rem; margin-top: 1rem;">
                    <p style="color: var(--gray);">Loading database notifications...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'approvals') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-user-check" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Student & User Registration Approvals</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Review new registrations. Approved users can log into their dashboards instantly.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem;">
                        <button onclick="renderAdminStudentApprovalsTable('pending_approval')" class="btn btn-secondary" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">Pending (${pendingUsers.length})</button>
                        <button onclick="renderAdminStudentApprovalsTable('all')" class="btn btn-secondary" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">All Users (${usersList.length})</button>
                    </div>
                </div>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Date Reg.</th>
                                <th>Full Name</th>
                                <th>Username / Email</th>
                                <th>Role</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-approvals-table-body">
                            <tr><td colspan="6" style="text-align: center; color: var(--gray);">Loading user approval queue...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'teachers') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-chalkboard-teacher" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Educator & Teacher Roster Manager</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Add new teachers, upload teacher pictures, assign subjects, and manage contact details.</p>
                    </div>
                    <button onclick="openAddTeacherModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-plus"></i> Add New Teacher</button>
                </div>
                
                <div id="admin-teachers-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.5rem;">
                    <p style="color: var(--gray);">Loading teacher records...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'payment-methods') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-university" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Payment Methods & Bank Accounts Manager</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Admin can add, edit or remove additional banking options for student payments.</p>
                    </div>
                    <button onclick="openAddPaymentMethodModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-plus"></i> Add Payment Method</button>
                </div>
                
                <div id="admin-payment-methods-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.5rem;">
                    <p style="color: var(--gray);">Loading payment methods...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'gallery') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-camera" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>School Pictures & Campus Gallery Manager</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Upload and manage photos of the school campus, laboratories, events, and classrooms.</p>
                    </div>
                    <button onclick="openUploadGalleryModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-upload"></i> Upload School Photo</button>
                </div>
                
                <div id="admin-gallery-grid" class="gallery-grid">
                    <p style="color: var(--gray); grid-column: 1/-1;">Loading school pictures...</p>
                </div>
            </div>
        `;
    } else if (activeTab === 'fees') {
        bodyHtml = `
            <div class="widget-grid" style="margin-bottom: 1.5rem;">
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-blue); background: rgba(27, 54, 93, 0.08);"><i class="fas fa-file-invoice"></i></div>
                    <div class="widget-info">
                        <h4>Total Billed</h4>
                        <p>${formatMoney(totalBilled)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: var(--primary-green); background: rgba(26, 140, 61, 0.08);"><i class="fas fa-check-circle"></i></div>
                    <div class="widget-info">
                        <h4>Total Paid</h4>
                        <p style="color: var(--primary-green);">${formatMoney(totalCollected)}</p>
                    </div>
                </div>
                <div class="widget">
                    <div class="widget-icon" style="color: #dc3545; background: rgba(220, 53, 69, 0.08);"><i class="fas fa-exclamation-circle"></i></div>
                    <div class="widget-info">
                        <h4>Outstanding Balance</h4>
                        <p style="color: #dc3545;">${formatMoney(totalOutstanding)}</p>
                    </div>
                </div>
            </div>

            <!-- Student Paid & Owed Balances Manager -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-user-tag" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Student Paid & Owed Balances Manager</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Admin can update the paid amount and amount owed for any student account.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <button onclick="recalculateBalancesFlow()" class="btn btn-secondary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-calculator"></i> Recalculate from invoices</button>
                        <button onclick="openUpdateStudentBalanceModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem; background: var(--primary-blue);"><i class="fas fa-edit"></i> Update Student Balance</button>
                    </div>
                </div>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Student Name</th>
                                <th>Username ID</th>
                                <th>Grade Level</th>
                                <th>Amount Paid</th>
                                <th>Amount Owed</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-student-balances-table-body">
                            <tr><td colspan="7" style="text-align: center; color: var(--gray);">Loading student financial balances...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Official Fee Structures -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-cogs" style="color: var(--primary-orange); margin-right: 0.5rem;"></i>Official School Fee Structures</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">Configure standard tuition fees, registration costs, and laboratory charges per grade tier.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <button onclick="clearFeeStructuresFlow()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem; background: #dc3545;"><i class="fas fa-trash"></i> Clear All Fees</button>
                        <button onclick="openAddFeeStructureModal()" class="btn btn-secondary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-plus"></i> Add Fee Structure</button>
                    </div>
                </div>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Fee Title</th>
                                <th>Target Grade</th>
                                <th>Amount</th>
                                <th>Frequency</th>
                                <th>Description</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-fee-structures-table-body">
                            <tr><td colspan="6" style="text-align: center; color: var(--gray);">Loading fee structures...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Tuition Invoices Ledger -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem; flex-wrap: wrap; gap: 1rem;">
                    <div>
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0;"><i class="fas fa-file-invoice-dollar" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Issued Tuition Invoices Ledger</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-top: 0.25rem;">List of all individual billing invoices generated for students.</p>
                    </div>
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        <button onclick="clearUnpaidInvoicesFlow()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem; background: #dc3545;"><i class="fas fa-trash"></i> Clear Unpaid Invoices</button>
                        <button onclick="openIssueInvoiceModal()" class="btn btn-primary" style="padding: 0.5rem 1.25rem; font-size: 0.85rem;"><i class="fas fa-file-signature"></i> Issue New Invoice</button>
                    </div>
                </div>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Invoice No</th>
                                <th>Student</th>
                                <th>Item Description</th>
                                <th>Amount</th>
                                <th>Due Date</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="admin-invoices-table-body">
                            <tr><td colspan="7" style="text-align: center; color: var(--gray);">Loading invoices ledger...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'editor') {
        const curSettings = getLocalDB().site_settings || {};
        bodyHtml = `
            <!-- Global School Identity & Currency -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.25rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-school" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> School Identity, Currency & Contact Settings</h3>
                
                <div style="display: flex; flex-direction: column; gap: 1.25rem;">
                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">School / Centre Name</label>
                            <input type="text" id="settingsSchoolName" class="form-control" value="${escapeHtml(curSettings.school_name || APP_CONFIG.SCHOOL_NAME)}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">School Motto / Tagline</label>
                            <input type="text" id="settingsSchoolMotto" class="form-control" value="${escapeHtml(curSettings.motto || APP_CONFIG.SCHOOL_MOTTO)}">
                        </div>
                    </div>

                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">Default Currency Symbol</label>
                            <select id="settingsCurrency" class="form-control">
                                <option value="M" ${(curSettings.currency || 'M') === 'M' ? 'selected' : ''}>M - Lesotho Maloti (LSL)</option>
                                <option value="R" ${(curSettings.currency || 'M') === 'R' ? 'selected' : ''}>R - South African Rand (ZAR)</option>
                                <option value="$" ${(curSettings.currency || 'M') === '$' ? 'selected' : ''}>$ - US Dollar (USD)</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Physical Campus Address</label>
                            <input type="text" id="settingsAddress" class="form-control" value="${escapeHtml(curSettings.address || '')}">
                        </div>
                    </div>

                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">Official Contact Email</label>
                            <input type="email" id="settingsContactEmail" class="form-control" value="${escapeHtml(curSettings.email || '')}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Official Contact Phone Number (+266)</label>
                            <input type="text" id="settingsContactPhone" class="form-control" value="${escapeHtml(curSettings.phone || '')}">
                        </div>
                    </div>

                    <div class="form-group">
                        <label class="form-label">Public About Us Section Content</label>
                        <textarea id="aboutEditorTextarea" rows="5" class="form-control" style="font-family: var(--font-main); line-height:1.6; resize: vertical;">${escapeHtml(curSettings.about || '')}</textarea>
                    </div>

                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">School Mission</label>
                            <textarea id="settingsMission" rows="2" class="form-control" style="resize: vertical;">${escapeHtml(curSettings.mission || '')}</textarea>
                        </div>
                        <div class="form-group">
                            <label class="form-label">School Vision</label>
                            <textarea id="settingsVision" rows="2" class="form-control" style="resize: vertical;">${escapeHtml(curSettings.vision || '')}</textarea>
                        </div>
                    </div>

                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">Core Values (Comma Separated)</label>
                            <input type="text" id="settingsValues" class="form-control" value="${escapeHtml(curSettings.values || 'Excellence, Integrity, Conceptual Mastery, Dedication, Inclusivity')}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Principal / Director Full Name</label>
                            <input type="text" id="settingsPrincipalName" class="form-control" value="${escapeHtml(curSettings.principal_name || '')}">
                        </div>
                    </div>

                    <div class="form-group">
                        <label class="form-label">Principal Welcome Note to Visitors & Students</label>
                        <textarea id="settingsPrincipalMsg" rows="3" class="form-control" style="resize: vertical;">${escapeHtml(curSettings.principal_message || '')}</textarea>
                    </div>
                </div>
            </div>

            <!-- Subject Disciplines Manager -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.25rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-book" style="color: var(--primary-green); margin-right: 0.5rem;"></i> Active Academic Subjects</h3>
                <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1rem;">These subjects appear on the public Classes page and in the Admissions application form. Click the pencil on a subject to write its own description, grade range and label.</p>
                <div class="form-group" style="margin-bottom: 1.25rem;">
                    <label class="form-label">Classes page introduction</label>
                    <textarea id="settingsClassesIntro" rows="2" class="form-control" style="resize: vertical;" placeholder="One or two sentences shown at the top of the Classes page">${escapeHtml(curSettings.classes_intro || '')}</textarea>
                </div>
                <div class="subject-chips-container" id="admin-subjects-chips-list" style="margin-bottom: 1.25rem;">
                    ${(curSettings.subjects || []).map((sub, idx) => `
                        <span class="subject-chip selected" style="display: inline-flex; align-items: center; gap: 0.6rem; padding: 0.4rem 0.8rem;">
                            ${escapeHtml(sub)}
                            <i class="fas fa-pen" title="Edit details" onclick="editSubjectDetailsFlow(${idx})" style="cursor: pointer; opacity: 0.9;"></i>
                            <i class="fas fa-times" title="Remove" onclick="removeCustomSubjectFlow(${idx})" style="cursor: pointer; opacity: 0.8;"></i>
                        </span>
                    `).join('')}
                </div>
                <div style="display: flex; gap: 0.75rem; max-width: 450px;">
                    <input type="text" id="adminNewSubjectInput" placeholder="Add subject name (e.g. History, French)" class="form-control">
                    <button type="button" onclick="addCustomSubjectFlow()" class="btn btn-secondary" style="white-space: nowrap;"><i class="fas fa-plus"></i> Add Subject</button>
                </div>
            </div>

            <!-- Payment Gateway & EmailJS Configuration -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 2rem;">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.25rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-plug" style="color: var(--primary-blue); margin-right: 0.5rem;"></i> External Integrations (MoPay & EmailJS)</h3>
                <div class="form-grid" style="margin-bottom: 1.25rem;">
                    <div class="form-group">
                        <label class="form-label">MoPay Proxy Backend URL (Vercel Server)</label>
                        <input type="url" id="settingsMopayUrl" class="form-control" placeholder="https://your-mopay-server.vercel.app" value="${escapeHtml(curSettings.mopay_proxy_url || '')}">
                        <small style="color: var(--gray); font-size: 0.75rem;">Backend proxy created for MoPay card & mobile money verification.</small>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Admissions Recipient Email</label>
                        <input type="email" id="settingsEmailjsRecipient" class="form-control" placeholder="you@example.com" value="${escapeHtml(curSettings.emailjs_recipient || '')}">
                    </div>
                </div>

                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">EmailJS Public Key</label>
                        <input type="text" id="settingsEmailjsKey" class="form-control" placeholder="e.g. user_xxxx" value="${escapeHtml(curSettings.emailjs_public_key || '')}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">EmailJS Service ID</label>
                        <input type="text" id="settingsEmailjsService" class="form-control" placeholder="e.g. service_xxxx" value="${escapeHtml(curSettings.emailjs_service_id || '')}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">EmailJS Template ID</label>
                        <input type="text" id="settingsEmailjsTemplate" class="form-control" placeholder="e.g. template_xxxx" value="${escapeHtml(curSettings.emailjs_template_id || '')}">
                    </div>
                </div>
            </div>

            <!-- Home Page Trial Exam Banner Controls -->
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-bullhorn" style="color: #c0392b; margin-right: 0.5rem;"></i> Home Page Trial Exam Banner Controls</h3>

                <div style="display: flex; flex-direction: column; gap: 1.25rem;">
                    <div class="form-group" style="display: flex; align-items: center; gap: 0.75rem;">
                        <input type="checkbox" id="settingsShowTrialBanner" ${curSettings.show_trial_banner !== false ? 'checked' : ''} style="width: 20px; height: 20px; cursor: pointer;">
                        <label for="settingsShowTrialBanner" style="font-weight: 700; color: var(--primary-blue); cursor: pointer;">Show Trial Exam Alert Banner on Home Page</label>
                    </div>
                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label">Banner Header Title</label>
                            <input type="text" id="settingsTrialTitle" value="${escapeHtml(curSettings.trial_banner_title || 'TRIAL EXAMS IN PROGRESS')}" class="form-control">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Exam Target Date</label>
                            <input type="date" id="settingsTrialDate" value="${escapeHtml(curSettings.trial_banner_date || '')}" class="form-control">
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Banner Message Text</label>
                        <input type="text" id="settingsTrialMsg" value="${escapeHtml(curSettings.trial_banner_msg || 'Mock/Trial examinations are currently underway for candidates.')}" class="form-control">
                    </div>

                    <h4 style="color: var(--primary-blue); margin: 1.5rem 0 0.75rem; border-top: 2px solid var(--light-gray); padding-top: 1rem;"><i class="fas fa-door-open" style="color: var(--primary-green);"></i> Admissions</h4>
                    <label style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 1rem; cursor: pointer; font-weight: 600;">
                        <input type="checkbox" id="settingsAdmOpen" ${curSettings.admissions_open !== false ? 'checked' : ''} style="width: 20px; height: 20px;"> Applications are open
                    </label>
                    <div class="form-group">
                        <label class="form-label">Intake title (shown on the Admissions page)</label>
                        <input type="text" id="settingsIntake" class="form-control" value="${escapeHtml(curSettings.admissions_intake || '')}" placeholder="e.g. 2027 Academic Intake">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Intake choices on the application form (separate with commas)</label>
                        <input type="text" id="settingsIntakeOptions" class="form-control" value="${escapeHtml((curSettings.intake_options || []).join(', '))}" placeholder="e.g. Term 1 intake, Term 2 intake">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Grade levels offered (separate with commas)</label>
                        <input type="text" id="settingsGradeLevels" class="form-control" value="${escapeHtml((curSettings.grade_levels || []).join(', '))}">
                    </div>

                    <div class="form-group">
                        <label class="form-label">Report grade scale (one band per line: minimum % - symbol - remark)</label>
                        <textarea id="settingsGradeScale" rows="6" class="form-control" style="resize: vertical; font-family: monospace;">${escapeHtml(curSettings.grade_scale || DEFAULT_GRADE_SCALE_TEXT)}</textarea>
                    </div>
                    <h4 style="color: var(--primary-blue); margin: 1.5rem 0 0.75rem; border-top: 2px solid var(--light-gray); padding-top: 1rem;"><i class="fas fa-location-dot" style="color: var(--primary-green);"></i> Daily Register Safety</h4>
                    <p style="color: var(--gray); font-size: 0.85rem; margin: 0 0 0.75rem;">When switched on, teachers can only submit the register while their phone is on school grounds. (It is a strong deterrent, not a guarantee.) The admin is exempt.</p>
                    <label style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.75rem; cursor: pointer; font-weight: 600;">
                        <input type="checkbox" id="settingsGeofence" ${curSettings.register_geofence ? 'checked' : ''} style="width: 20px; height: 20px;"> Require teachers to be at school to submit the register
                    </label>
                    <div class="form-grid">
                        <div class="form-group"><label class="form-label">School latitude</label><input type="text" id="settingsSchoolLat" class="form-control" value="${escapeHtml(String(curSettings.school_lat || ''))}" placeholder="e.g. -29.310000"></div>
                        <div class="form-group"><label class="form-label">School longitude</label><input type="text" id="settingsSchoolLng" class="form-control" value="${escapeHtml(String(curSettings.school_lng || ''))}" placeholder="e.g. 27.480000"></div>
                    </div>
                    <div class="form-grid">
                        <div class="form-group"><label class="form-label">Allowed distance (metres)</label><input type="number" id="settingsRadius" min="50" max="5000" class="form-control" value="${escapeHtml(String(curSettings.register_radius_m || 300))}"></div>
                        <div class="form-group" style="display: flex; align-items: flex-end;"><button type="button" class="btn btn-secondary" style="padding: 0.7rem 1rem;" onclick="useMyLocationFlow()"><i class="fas fa-crosshairs"></i> Use my current location</button></div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">School days in a term (used for attendance %)</label>
                        <input type="number" id="settingsTermDays" min="1" max="200" class="form-control" value="${escapeHtml(String(curSettings.term_total_days || 50))}">
                    </div>

                    <h4 style="color: var(--primary-blue); margin: 1.5rem 0 0.75rem; border-top: 2px solid var(--light-gray); padding-top: 1rem;"><i class="fas fa-house" style="color: var(--primary-orange);"></i> Home Page Text</h4>
                    <div class="form-group">
                        <label class="form-label">Welcome paragraph (under the big heading)</label>
                        <textarea id="settingsHeroText" rows="2" class="form-control" style="resize: vertical;">${escapeHtml(curSettings.hero_text || DEFAULT_HERO_TEXT)}</textarea>
                    </div>
                    <div class="form-group">
                        <label class="form-label">"Why choose us" introduction (optional)</label>
                        <textarea id="settingsWhyIntro" rows="2" class="form-control" style="resize: vertical;">${escapeHtml(curSettings.why_intro || '')}</textarea>
                    </div>
                    ${[0, 1, 2].map(i => {
                        const wc = (Array.isArray(curSettings.why_cards) && curSettings.why_cards.length === 3) ? curSettings.why_cards : DEFAULT_WHY_CARDS;
                        return `<div class="form-grid" style="margin-bottom: 0.5rem;">
                            <div class="form-group"><label class="form-label">Card ${i + 1} title</label><input type="text" id="settingsWhy${i}Title" class="form-control" value="${escapeHtml(wc[i].title)}"></div>
                            <div class="form-group"><label class="form-label">Card ${i + 1} text</label><input type="text" id="settingsWhy${i}Text" class="form-control" value="${escapeHtml(wc[i].text)}"></div>
                        </div>`;
                    }).join('')}

                    <div style="display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1rem;">
                        <button type="button" class="btn btn-primary" id="saveAboutEditorBtn" style="padding:0.85rem 2rem; background: var(--primary-green); font-size: 1rem;"><i class="fas fa-save"></i> Save All Site Settings Globally</button>
                        <button type="button" class="btn btn-primary" onclick="clearTrialBannerFlow()" style="padding:0.85rem 1.75rem; background: #dc3545;"><i class="fas fa-eye-slash"></i> Clear / Hide Home Page Banner</button>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'accounts') {
        bodyHtml = `
            <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-user-cog" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>God Mode User Accounts Controller</h3>
                
                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <th>Photo</th>
                                <th>Full Name</th>
                                <th>System Role / Email</th>
                                <th>Sign-in</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${usersList.map(u => `
                                <tr>
                                    <td>
                                        <img src="${u.avatarData || 'images/logo.jpg'}" class="profile-avatar-sm" style="width: 38px; height: 38px; object-fit: cover;">
                                    </td>
                                    <td>
                                        <span style="font-weight: 700; color: var(--primary-blue);">${u.name}</span>
                                    </td>
                                    <td>
                                        <span class="badge ${u.role === 'admin' ? 'badge-graded' : u.role === 'teacher' ? 'badge-submitted' : 'badge-pending'}">${u.role}</span>
                                        <div style="font-size:0.75rem; color:var(--gray); margin-top:0.15rem;">${u.email}</div>
                                    </td>
                                    <td style="font-size: 0.8rem; color: var(--gray);">${u.password ? 'Local demo account' : 'Secured by Firebase'}</td>
                                    <td>
                                        <span class="badge ${u.status === 'approved' ? 'badge-approved' : u.status === 'declined' ? 'badge-declined' : 'badge-pending'}">${u.status || 'approved'}</span>
                                    </td>
                                    <td>
                                        <button onclick="editUserModalFlow('${u.username}')" class="btn btn-secondary" style="padding:0.25rem 0.75rem; font-size:0.75rem;"><i class="fas fa-user-edit"></i> Edit</button>
                                        <button onclick="deleteUserFlow('${u.username}')" class="btn btn-primary" style="padding:0.25rem 0.75rem; font-size:0.75rem; background:var(--primary-orange);"><i class="fas fa-user-times"></i> Delete</button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    } else if (activeTab === 'moderate-grades') {
        const adminSt = await dbService.getSiteSettings();
        const gradeStudents = usersList.filter(isActiveStudent);
        const nameOf = id => { const u = usersList.find(x => x.username === id); return u ? u.name : id; };
        const gradesList = await dbService.getRecentGrades(300);
        window.__gradesCache = gradesList;
        window.__subjectsCache = adminSt.subjects || [];
        bodyHtml = `
            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-pen-to-square" style="color: var(--primary-orange); margin-right: 0.5rem;"></i> Grade a Student</h3>
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Select Student</label>
                                <select id="gradeStudentSelect" class="form-control">
                                    ${gradeStudents.length ? gradeStudents.map(u => `<option value="${escapeHtml(u.username)}">${escapeHtml(u.name)}</option>`).join('') : '<option value="">No students registered yet</option>'}
                                </select>
                            </div>
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Subject</label>
                                    <select id="gradeSubjectSelect" class="form-control">
                                        ${(adminSt.subjects || []).map(sub => `<option value="${escapeHtml(sub)}">${escapeHtml(sub)}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Score Percentage (%)</label>
                                    <input type="number" id="gradeScoreInput" placeholder="e.g. 85" min="0" max="100" class="form-control">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Test / Assessment Name</label>
                                <input type="text" id="gradeTestNameInput" placeholder="e.g. Algebra Midterm Quiz" class="form-control">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Term</label>
                                ${periodSelectHtml('gradePeriodSelect', adminSt, currentPeriodKey(adminSt))}
                            </div>
                            <div class="form-group">
                                <label class="form-label">Assessment type</label>
                                <select id="gradeTypeSelect" class="form-control">${assessmentTypesOf(adminSt).map(t => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}${assessmentTypesOf(adminSt).length > 1 ? ' (' + t.weight + '%)' : ''}</option>`).join('')}</select>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Comments</label>
                                <textarea id="gradeCommentsInput" rows="3" placeholder="Feedback for the student and parents..." class="form-control" style="resize: none;"></textarea>
                            </div>
                            <button class="btn btn-primary" style="padding: 0.75rem; background: var(--primary-orange);" onclick="publishMarksFlow('${escapeHtml(session.name)}')">Publish Marks</button>
                        </div>
                    </div>
                </div>
                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 0.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-scale-balanced" style="color: var(--primary-green); margin-right: 0.5rem;"></i> All Published Marks</h3>
                        <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 0.75rem;">Edit or recall any mark published by any educator (newest 300 shown; the Data Export tab has them all). Reports and student graphs update automatically.</p>
                        <button class="btn btn-secondary" style="padding: 0.35rem 0.9rem; font-size: 0.8rem; margin-bottom: 1rem;" onclick="rebuildStatsFlow()"><i class="fas fa-rotate"></i> Rebuild class statistics</button>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead><tr><th>Term</th><th>Date</th><th>Student</th><th>Subject</th><th>Assessment</th><th>Score</th><th>Educator</th><th>Action</th></tr></thead>
                                <tbody>
                                    ${gradesList.length ? gradesList.map(g => `
                                        <tr>
                                            <td style="font-size:0.8rem; white-space: nowrap;">${escapeHtml(periodLabel(g.period || currentPeriodKey(adminSt), adminSt))}</td>
                                            <td style="font-size:0.85rem;">${escapeHtml(g.date)}</td>
                                            <td style="font-weight:600;">${escapeHtml(nameOf(g.student))}</td>
                                            <td>${escapeHtml(g.subject)}</td>
                                            <td>${escapeHtml(g.testName)}${g.type ? ` <small style="color: var(--gray);">(${escapeHtml(g.type)})</small>` : ''}</td>
                                            <td style="font-weight:700; color:var(--primary-green);">${escapeHtml(g.mark)}%</td>
                                            <td style="font-size:0.85rem; color:var(--gray);">${escapeHtml(g.publishedBy)}</td>
                                            <td>
                                                <button onclick="editGradeMarkFlow('${escapeHtml(g.id)}', '__admin__')" style="background:none; border:none; color:var(--primary-blue); cursor:pointer; margin-right: 0.5rem;"><i class="fas fa-edit"></i></button>
                                                <button onclick="deleteAdminGradeMarkFlow('${escapeHtml(g.id)}')" style="background:none; border:none; color:var(--primary-orange); cursor:pointer;"><i class="fas fa-trash"></i></button>
                                            </td>
                                        </tr>`).join('') : '<tr><td colspan="8" style="text-align:center; color: var(--gray);">No marks published yet.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } else if (activeTab === 'trial-exams') {
        const trialSt = await dbService.getSiteSettings(true);
        const trialIsOn = trialSt.trial_exams_enabled !== false;
        bodyHtml = `
            <div class="card" style="background: white; padding: 1.25rem 1.5rem; border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 1.5rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; border-left: 6px solid ${trialIsOn ? 'var(--primary-green)' : '#c0392b'};">
                <div>
                    <strong style="font-size: 1.1rem; color: var(--primary-blue);">Trial Exams: ${trialIsOn ? 'ON' : 'OFF'}</strong>
                    <p style="margin: 0.25rem 0 0; font-size: 0.85rem; color: var(--gray);">Master switch. When OFF, the home-page banner and the Trial Exams tabs for students and teachers are hidden for everyone. Your data is kept.</p>
                </div>
                <label style="display: flex; align-items: center; gap: 0.6rem; cursor: pointer; font-weight: 700; color: var(--primary-blue);">
                    <input type="checkbox" id="trialMasterSwitch" ${trialIsOn ? 'checked' : ''} onchange="toggleTrialExamsFlow(this.checked)" style="width: 24px; height: 24px; cursor: pointer;">
                    ${trialIsOn ? 'Turn OFF' : 'Turn ON'}
                </label>
            </div>
            <div style="background: linear-gradient(135deg, #1b365d, #3498db); color: white; padding: 1rem 1.5rem; border-radius: 12px; margin-bottom: 2rem; display: flex; align-items: center; gap: 1rem;">
                <i class="fas fa-calendar-alt" style="font-size: 2rem; opacity: 0.9;"></i>
                <div>
                    <strong style="font-size: 1.05rem; display: block;">Trial Examination Timetable Publisher</strong>
                    <span style="font-size: 0.85rem; opacity: 0.9;">Manage matric mock timetables, schedule rooms, and assign examiners for exam preparations.</span>
                </div>
            </div>

            <div style="display: flex; gap: 2rem; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 320px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-plus-circle" style="color: var(--primary-green); margin-right: 0.5rem;"></i>Publish Exam Schedule</h3>
                        <div style="display: flex; flex-direction: column; gap: 1rem;">
                            <div class="form-group">
                                <label class="form-label">Subject</label>
                                <select id="adminTrialSubject" class="form-control">
                                    ${(trialSt.subjects || []).map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Grade</label>
                                <select id="adminTrialGrade" class="form-control">
                                    ${(trialSt.grade_levels || []).map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Exam Date</label>
                                    <input type="date" id="adminTrialDate" class="form-control">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Time Window</label>
                                    <input type="text" id="adminTrialTime" placeholder="e.g. 08:00 - 11:00" class="form-control">
                                </div>
                            </div>
                            <div class="form-grid">
                                <div class="form-group">
                                    <label class="form-label">Venue / Room</label>
                                    <input type="text" id="adminTrialRoom" placeholder="e.g. Hall A" class="form-control">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Duration</label>
                                    <input type="text" id="adminTrialDuration" placeholder="e.g. 3 Hours" class="form-control">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Examiner / Invigilator</label>
                                <input type="text" id="adminTrialExaminer" placeholder="Examiner's full name" class="form-control">
                            </div>
                            <button class="btn btn-primary" id="publishTrialExamBtn" style="padding: 0.75rem; background: var(--primary-blue);">Publish Timetable Entry</button>
                        </div>
                    </div>
                </div>

                <div style="flex: 2; min-width: 350px;">
                    <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow);">
                        <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--light-gray); padding-bottom: 0.5rem;"><i class="fas fa-list" style="color: var(--primary-blue); margin-right: 0.5rem;"></i>Published Timetable Ledger</h3>
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr>
                                        <th>Date & Time</th>
                                        <th>Subject (Grade)</th>
                                        <th>Venue</th>
                                        <th>Staff</th>
                                        <th>Status</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody id="admin-trial-exams-table-body">
                                    <tr><td colspan="6" style="text-align: center; color: var(--gray);">Loading exam timetable...</td></tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    const scaffold = renderDashboardLayout('Admin Portal', menuItems, bodyHtml, session);
    render(scaffold);

    bindLogoutBtn();

    if (activeTab === 'admissions') {
        renderAdminAdmissionsTable('pending_review', '');
    } else if (activeTab === 'inquiries') {
        renderAdminInquiriesTable();
    } else if (activeTab === 'overview') {
        renderAdminAnnouncementsList();
        document.getElementById('new-announcement-btn').addEventListener('click', () => {
            openAnnouncementModal();
        });
    } else if (activeTab === 'approvals') {
        renderAdminStudentApprovalsTable('pending_approval');
    } else if (activeTab === 'teachers') {
        renderAdminTeachersList();
    } else if (activeTab === 'payment-methods') {
        renderAdminPaymentMethodsGrid();
    } else if (activeTab === 'gallery') {
        renderAdminGalleryGrid();
    } else if (activeTab === 'fees') {
        renderAdminInvoicesTable();
    } else if (activeTab === 'editor') {
        const editorTextarea = document.getElementById('aboutEditorTextarea');
        const contactEmailInput = document.getElementById('settingsContactEmail');
        const contactPhoneInput = document.getElementById('settingsContactPhone');
        const showBannerChk = document.getElementById('settingsShowTrialBanner');
        const trialTitleInput = document.getElementById('settingsTrialTitle');
        const trialDateInput = document.getElementById('settingsTrialDate');
        const trialMsgInput = document.getElementById('settingsTrialMsg');
        const saveBtn = document.getElementById('saveAboutEditorBtn');

        dbService.getAboutContent().then(content => {
            if (editorTextarea) editorTextarea.value = content;
        });
        dbService.getContactEmail().then(email => {
            if (contactEmailInput) contactEmailInput.value = email;
        });
        dbService.getContactPhone().then(phone => {
            if (contactPhoneInput) contactPhoneInput.value = phone;
        });
        dbService.getSiteSettings().then(st => {
            if (showBannerChk) showBannerChk.checked = st.show_trial_banner !== false;
            if (trialTitleInput) trialTitleInput.value = st.trial_banner_title || 'TRIAL EXAMS IN PROGRESS';
            if (trialDateInput) trialDateInput.value = st.trial_banner_date || '';
            if (trialMsgInput) trialMsgInput.value = st.trial_banner_msg || 'Mock/Trial examinations are currently underway for October candidates.';
        });

        saveBtn.addEventListener('click', async () => {
            saveBtn.innerText = "Saving settings...";
            saveBtn.disabled = true;

            const updatedContent = editorTextarea ? editorTextarea.value.trim() : '';
            const updatedEmail = document.getElementById('settingsContactEmail')?.value.trim() || '';
            const updatedPhone = document.getElementById('settingsContactPhone')?.value.trim() || '';
            const schoolName = document.getElementById('settingsSchoolName')?.value.trim() || APP_CONFIG.SCHOOL_NAME;
            const schoolMotto = document.getElementById('settingsSchoolMotto')?.value.trim() || APP_CONFIG.SCHOOL_MOTTO;
            const currency = document.getElementById('settingsCurrency')?.value || 'M';
            const address = document.getElementById('settingsAddress')?.value.trim() || '';
            const mission = document.getElementById('settingsMission')?.value.trim() || '';
            const vision = document.getElementById('settingsVision')?.value.trim() || '';
            const values = document.getElementById('settingsValues')?.value.trim() || '';
            const principalName = document.getElementById('settingsPrincipalName')?.value.trim() || '';
            const principalMsg = document.getElementById('settingsPrincipalMsg')?.value.trim() || '';
            const mopayUrl = document.getElementById('settingsMopayUrl')?.value.trim() || '';
            const emailjsRecipient = document.getElementById('settingsEmailjsRecipient')?.value.trim() || '';
            const emailjsKey = document.getElementById('settingsEmailjsKey')?.value.trim() || '';
            const emailjsService = document.getElementById('settingsEmailjsService')?.value.trim() || '';
            const emailjsTemplate = document.getElementById('settingsEmailjsTemplate')?.value.trim() || '';

            const bannerChk = document.getElementById('settingsShowTrialBanner');
            const trialTitle = document.getElementById('settingsTrialTitle')?.value.trim() || 'TRIAL EXAMS IN PROGRESS';
            const trialDate = document.getElementById('settingsTrialDate')?.value || '';
            const trialMsg = document.getElementById('settingsTrialMsg')?.value.trim() || 'Mock/Trial examinations are currently underway for candidates.';

            const fullSettings = {
                about: updatedContent,
                email: updatedEmail,
                phone: updatedPhone,
                school_name: schoolName,
                motto: schoolMotto,
                currency: currency,
                address: address,
                mission: mission,
                vision: vision,
                values: values,
                principal_name: principalName,
                principal_message: principalMsg,
                mopay_proxy_url: mopayUrl,
                emailjs_recipient: emailjsRecipient,
                emailjs_public_key: emailjsKey,
                emailjs_service_id: emailjsService,
                emailjs_template_id: emailjsTemplate,
                show_trial_banner: bannerChk ? bannerChk.checked : true,
                trial_banner_title: trialTitle,
                trial_banner_date: trialDate,
                trial_banner_msg: trialMsg,
                classes_intro: document.getElementById('settingsClassesIntro')?.value.trim() || '',
                grade_scale: document.getElementById('settingsGradeScale')?.value.trim() || DEFAULT_GRADE_SCALE_TEXT,
                register_geofence: (() => {
                    const on = !!(document.getElementById('settingsGeofence') || {}).checked;
                    const la = parseFloat(document.getElementById('settingsSchoolLat')?.value), lo = parseFloat(document.getElementById('settingsSchoolLng')?.value);
                    return on && isFinite(la) && isFinite(lo);
                })(),
                school_lat: document.getElementById('settingsSchoolLat')?.value.trim() || '',
                school_lng: document.getElementById('settingsSchoolLng')?.value.trim() || '',
                register_radius_m: Math.max(50, parseInt(document.getElementById('settingsRadius')?.value, 10) || 300),
                term_total_days: Math.max(1, parseInt(document.getElementById('settingsTermDays')?.value, 10) || 50),
                admissions_open: document.getElementById('settingsAdmOpen') ? document.getElementById('settingsAdmOpen').checked : true,
                admissions_intake: document.getElementById('settingsIntake')?.value.trim() || '',
                intake_options: (document.getElementById('settingsIntakeOptions')?.value || '').split(',').map(x => x.trim()).filter(Boolean),
                grade_levels: (() => {
                    const gl = (document.getElementById('settingsGradeLevels')?.value || '').split(',').map(x => x.trim()).filter(x => x);
                    return gl.length ? gl : DEFAULT_DATABASE.site_settings.grade_levels;
                })(),
                hero_text: document.getElementById('settingsHeroText')?.value.trim() || '',
                why_intro: document.getElementById('settingsWhyIntro')?.value.trim() || '',
                why_cards: [0, 1, 2].map(i => ({
                    title: document.getElementById('settingsWhy' + i + 'Title')?.value.trim() || DEFAULT_WHY_CARDS[i].title,
                    text: document.getElementById('settingsWhy' + i + 'Text')?.value.trim() || DEFAULT_WHY_CARDS[i].text
                }))
            };

            await dbService.updateSiteSettings(fullSettings);
            await dbService.updateAboutContent(updatedContent, session.name);
            await dbService.updateContactDetails(updatedEmail, updatedPhone, session.name);

            showToast("Global website identity, content, and integration settings saved!", "success");
            saveBtn.innerHTML = `<i class="fas fa-check"></i> Settings Saved!`;
            setTimeout(() => {
                saveBtn.disabled = false;
                saveBtn.innerHTML = `<i class="fas fa-save"></i> Save All Site Settings Globally`;
            }, 1500);
        });
    } else if (activeTab === 'fees') {
        renderAdminInvoicesTable();
        renderAdminFeeStructuresTable();
        renderAdminStudentBalancesTable();
    } else if (activeTab === 'trial-exams') {
        renderAdminTrialExamsTable();

        document.getElementById('publishTrialExamBtn').addEventListener('click', async () => {
            const subject = document.getElementById('adminTrialSubject').value;
            const grade = document.getElementById('adminTrialGrade').value;
            const dateVal = document.getElementById('adminTrialDate').value;
            const time = document.getElementById('adminTrialTime').value.trim();
            const room = document.getElementById('adminTrialRoom').value.trim();
            const duration = document.getElementById('adminTrialDuration').value.trim();
            const examiner = document.getElementById('adminTrialExaminer').value.trim();

            if (!dateVal || !time || !room || !duration || !examiner) {
                showToast('Please fill out all timetable fields!', 'error');
                return;
            }

            const dateObj = new Date(dateVal);
            const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const formattedDate = `${months[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;

            showToast('Publishing trial exam schedule...', 'info');
            await dbService.addTrialExam({
                subject, grade, date: formattedDate, time, room, duration, examiner, status: 'upcoming'
            });
            showToast('Exam published on timetable!', 'success');

            document.getElementById('adminTrialDate').value = '';
            document.getElementById('adminTrialTime').value = '';
            document.getElementById('adminTrialRoom').value = '';
            document.getElementById('adminTrialDuration').value = '';
            document.getElementById('adminTrialExaminer').value = '';

            renderAdminTrialExamsTable();
        });
    }
}

async function renderAdminTrialExamsTable() {
    const tbody = document.getElementById('admin-trial-exams-table-body');
    if (!tbody) return;

    const exams = await dbService.getTrialExams();
    if (exams.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray);">No trial exams scheduled yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = exams.map(exam => {
        const statusColor = exam.status === 'completed' ? 'var(--primary-green)' : exam.status === 'in-progress' ? 'var(--primary-orange)' : '#c0392b';
        return `
            <tr>
                <td style="font-size: 0.8rem;">
                    <strong>${escapeHtml(exam.date)}</strong><br>
                    <span style="color: var(--gray);">${escapeHtml(exam.time)}</span>
                </td>
                <td>
                    <span style="font-weight: 700; color: var(--primary-blue);">${escapeHtml(exam.subject)}</span><br>
                    <span style="font-size: 0.75rem; color: var(--gray);">${escapeHtml(exam.grade)} (${escapeHtml(exam.duration)})</span>
                </td>
                <td style="font-weight: 600; color: var(--dark-text);">${escapeHtml(exam.room)}</td>
                <td style="font-size: 0.8rem; color: var(--gray);">${escapeHtml(exam.examiner)}</td>
                <td>
                    <select onchange="changeTrialExamStatusFlow('${exam.id}', this.value)" style="font-size: 0.75rem; padding: 0.2rem; border-radius: 4px; border: 1px solid var(--light-gray); font-family: var(--font-main); font-weight: 600; color: ${statusColor};">
                        <option value="upcoming" ${exam.status === 'upcoming' ? 'selected' : ''}>Upcoming</option>
                        <option value="in-progress" ${exam.status === 'in-progress' ? 'selected' : ''}>In-Progress</option>
                        <option value="completed" ${exam.status === 'completed' ? 'selected' : ''}>Completed</option>
                    </select>
                </td>
                <td>
                    <button onclick="deleteTrialExamFlow('${exam.id}')" style="background: none; border: none; color: #c0392b; cursor: pointer; font-size: 0.9rem;" title="Delete exam"><i class="fas fa-trash-alt"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

window.changeTrialExamStatusFlow = async function(id, status) {
    showToast('Updating exam status...', 'info');
    await dbService.updateTrialExamStatus(id, status);
    showToast('Exam status updated!', 'success');
    renderAdminTrialExamsTable();
};

window.deleteTrialExamFlow = async function(id) {
    if (confirm('Permanently remove this trial exam from the timetable?')) {
        showToast('Deleting exam schedule...', 'info');
        await dbService.deleteTrialExam(id);
        showToast('Exam deleted successfully!', 'success');
        renderAdminTrialExamsTable();
    }
};

window.toggleTrialExamsFlow = async function(on) {
    showToast(on ? 'Turning trial exams ON...' : 'Turning trial exams OFF...', 'info');
    const ok = await dbService.updateSiteSettings({ trial_exams_enabled: !!on, show_trial_banner: !!on });
    if (ok !== false) showToast(on ? 'Trial exams are now ON for everyone.' : 'Trial exams are now OFF for everyone.', 'success');
    adminDashboardView('trial-exams');
};

window.clearTrialBannerFlow = async function() {
    if (confirm("Clear and hide the Trial Exam Banner from the public home page?")) {
        showToast("Clearing Trial Exam Banner...", "info");
        await dbService.updateSiteSettings({ show_trial_banner: false });
        showToast("Trial Exam Banner cleared from home page!", "success");
        adminDashboardView('editor');
    }
};

window.purgeTrialExamsFlow = async function() {
    if (confirm("Are you sure you want to purge and clear all trial exam timetables and results? This action cannot be undone.")) {
        showToast("Purging trial exam records...", "info");
        await dbService.clearTrialExamsData();
        showToast("All trial exam data and home page banners have been cleared!", "success");
        adminDashboardView('editor');
    }
};

async function renderAdminAnnouncementsList() {
    const listFeed = document.getElementById('admin-announcements-list');
    if (!listFeed) return;

    const announcements = await dbService.getAnnouncements();
    window.__annCache = announcements;
    const countBadge = document.getElementById('admin-notices-count');
    if (countBadge) countBadge.innerText = announcements.length;

    if (announcements.length === 0) {
        listFeed.innerHTML = `<p style="color: var(--gray);">No current announcements published.</p>`;
        return;
    }

    listFeed.innerHTML = announcements.map(ann => {
        let borderCol = 'var(--primary-orange)';
        if (ann.type === 'event') borderCol = 'var(--primary-green)';
        if (ann.type === 'info') borderCol = 'var(--primary-blue)';

        return `
            <div style="border-left: 3px solid ${borderCol}; padding-left: 1.5rem; position: relative; margin-bottom: 0.5rem;">
                <h4 style="color: var(--primary-blue); font-size: 1.1rem; margin-bottom: 0.25rem;">${escapeHtml(ann.title)}</h4>
                <p style="color: var(--gray); font-size: 0.8rem; margin-bottom: 0.5rem;"><i class="fas fa-calendar-day"></i> Published on ${escapeHtml(ann.date)} | Category: <span style="text-transform: capitalize; font-weight: 700;">${escapeHtml(ann.type)}</span></p>
                <p style="font-size: 0.95rem; line-height: 1.5; color: var(--dark-text);">${escapeHtml(ann.content)}</p>
                <button onclick="editNoticeFlow('${ann.id}')" style="position: absolute; right: 2.2rem; top: 0; background: none; border: none; color: var(--primary-blue); cursor: pointer; font-size: 1rem;" title="Edit notice"><i class="fas fa-pen"></i></button>
                <button onclick="deleteNoticeFlow('${ann.id}')" style="position: absolute; right: 0; top: 0; background: none; border: none; color: var(--primary-orange); cursor: pointer; font-size: 1rem;" title="Delete notice"><i class="fas fa-trash-alt"></i></button>
            </div>
        `;
    }).join('');
}

window.editNoticeFlow = function(id) {
    openAnnouncementModal(id);
};

window.deleteNoticeFlow = async function(id) {
    if (confirm("Are you sure you want to permanently delete this announcement?")) {
        showToast("Removing notice from database...", "info");
        const removed = await dbService.deleteAnnouncement(id);
        if (!removed) return;
        showToast("Notice deleted successfully!", "success");
        renderAdminAnnouncementsList();
    }
};

// Admin Edit User modal popup dialog
window.editUserModalFlow = async function(username) {
    const allUsers = (await dbService.getAllUsers()) || [];
    const user = allUsers.find(u => u.username === username);
    if (!user) { showToast("Could not find that account. Reload the page and try again.", "error"); return; }

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    const cloud = isFirebaseConfigured && db;
    const editSettings = await dbService.getSiteSettings();
    const editGrades = [...new Set([...(editSettings.grade_levels || []), ...(user.grade ? [user.grade] : [])])];
    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-user-cog" style="color: var(--primary-blue);"></i> Edit User Account</h3>
            <form onsubmit="submitEditUserFormFlow(event, '${escapeHtml(username)}')">
                <div class="form-group">
                    <label class="form-label">Full Name</label>
                    <input type="text" id="edit-user-name" class="form-control" value="${escapeHtml(user.name || '')}" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Account Role</label>
                    <select id="edit-user-role" class="form-control" style="font-family: var(--font-main);" required>
                        <option value="student" ${user.role === 'student' ? 'selected' : ''}>Student</option>
                        <option value="teacher" ${user.role === 'teacher' ? 'selected' : ''}>Teacher</option>
                        <option value="parent" ${user.role === 'parent' ? 'selected' : ''}>Parent</option>
                        <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Grade / Class (students)</label>
                    <select id="edit-user-grade" class="form-control" style="font-family: var(--font-main);">
                        <option value="">Not set</option>
                        ${editGrades.map(g => `<option value="${escapeHtml(g)}" ${user.grade === g ? 'selected' : ''}>${escapeHtml(g)}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Email Address</label>
                    <input type="email" id="edit-user-email" class="form-control" value="${escapeHtml(user.email || '')}" ${cloud ? 'readonly' : 'required'}>
                    ${cloud ? '<div style="font-size: 0.75rem; color: var(--gray); margin-top: 0.25rem;">The sign-in email cannot be changed here.</div>' : ''}
                </div>
                ${cloud ? `
                <div class="form-group">
                    <label class="form-label">Password</label>
                    <button type="button" class="btn btn-secondary" style="width: 100%; padding: 0.6rem;" onclick="sendUserPasswordResetFlow('${escapeHtml(user.email || '')}')"><i class="fas fa-envelope"></i> Send password reset email</button>
                </div>` : `
                <div class="form-group">
                    <label class="form-label">Password / Credentials</label>
                    <input type="text" id="edit-user-password" class="form-control" value="${escapeHtml(user.password || '')}">
                </div>`}
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Save Profile Settings</button>
            </form>
        </div>
    `;

    setTimeout(() => {
        overlay.classList.add('active');
    }, 50);
};

window.sendUserPasswordResetFlow = async function(email) {
    if (!email) { showToast("This account has no email address.", "error"); return; }
    try {
        await auth.sendPasswordResetEmail(email);
        showToast("Password reset email sent to " + email, "success");
    } catch (e) {
        showToast("Could not send the reset email: " + (e.code || e.message), "error");
    }
};

window.closeUserModal = function() {
    const overlay = document.getElementById('user-modal-overlay');
    if (overlay) overlay.classList.remove('active');
};

window.submitEditUserFormFlow = async function(event, username) {
    event.preventDefault();
    const changes = {
        name: document.getElementById('edit-user-name').value.trim(),
        role: document.getElementById('edit-user-role').value,
        grade: document.getElementById('edit-user-grade') ? document.getElementById('edit-user-grade').value : ''
    };
    const pwEl = document.getElementById('edit-user-password');
    const emailEl = document.getElementById('edit-user-email');
    if (pwEl) {            // offline demo accounts only - never written to the cloud
        changes.password = pwEl.value.trim();
        changes.email = emailEl.value.trim();
    }

    showToast("Updating user profile...", "info");
    const ok = await dbService.updateUserProfile(username, changes);
    if (!ok) return;
    showToast("Profile settings updated successfully!", "success");
    closeUserModal();
    adminDashboardView('accounts');
};

window.deleteUserFlow = async function(username) {
    if (confirm(`Are you sure you want to delete user account '${username.toUpperCase()}' globally?`)) {
        showToast("Deleting user account...", "info");
        const removedUser = await dbService.deleteUserProfile(username);
        if (removedUser === false) return;
        showToast("User account deleted successfully!", "success");
        adminDashboardView('accounts');
    }
};

window.publishMarksFlow = async function(publisherName) {
    const student = document.getElementById('gradeStudentSelect').value;
    const subject = document.getElementById('gradeSubjectSelect').value;
    const mark = parseInt(document.getElementById('gradeScoreInput').value.trim());
    const testName = document.getElementById('gradeTestNameInput').value.trim();
    const feedback = document.getElementById('gradeCommentsInput').value.trim();
    if (!student) { showToast("Choose a student first.", "error"); return; }
    if (!testName || isNaN(mark)) { showToast("Please fill in the assessment name and score!", "error"); return; }
    if (mark < 0 || mark > 100) { showToast("Score percentage must be between 0 and 100!", "error"); return; }
    showToast("Publishing marks to student profile...", "info");
    const ok = await dbService.addStudentMark({
        student, subject, testName, mark,
        feedback: feedback || 'Satisfactory result.',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
        publishedBy: publisherName,
        period: (document.getElementById('gradePeriodSelect') || {}).value,
        type: (document.getElementById('gradeTypeSelect') || {}).value
    });
    if (!ok) return;
    showToast("Marks published. The learner's report and graph are updated automatically.", "success");
    adminDashboardView('moderate-grades');
};

window.deleteAdminGradeMarkFlow = async function(id) {
    if (confirm("Are you sure you want to recall/delete this student mark record globally?")) {
        showToast("Deleting assessment mark...", "info");
        const gone = await dbService.deleteGradeMark(id);
        if (!gone) return;
        showToast("Mark record moderate deleted successfully!", "success");
        adminDashboardView('moderate-grades');
    }
};

// Admin Notice publishing Modal
function openAnnouncementModal(editId) {
    let overlay = document.getElementById('ann-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'ann-modal-overlay';
        overlay.className = 'modal-overlay';
        
        overlay.innerHTML = `
            <div class="modal-card">
                <button class="modal-close" onclick="closeAnnouncementModal()"><i class="fas fa-times"></i></button>
                <h3 class="modal-title"><i class="fas fa-bullhorn" style="color: var(--primary-orange);"></i> <span id="ann-modal-title">Publish School Announcement</span></h3>
                <form id="new-ann-form" onsubmit="submitAnnouncementFormFlow(event)">
                    <div class="form-group">
                        <label class="form-label">Notice Title</label>
                        <input type="text" id="ann-title" class="form-control" placeholder="e.g. Science Fair Postponed" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Category</label>
                        <select id="ann-type" class="form-control" style="font-family: var(--font-main);" required>
                            <option value="exam">Academic & Exams</option>
                            <option value="event">Events & Meetings</option>
                            <option value="info">General Info</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Message Content</label>
                        <textarea id="ann-content" class="form-control" style="height: 120px; resize: none;" placeholder="Provide details of the announcement here..." required></textarea>
                    </div>
                    <button type="submit" id="ann-submit-btn" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Publish Notice Board</button>
                </form>
            </div>
        `;
        document.body.appendChild(overlay);
    }
    
    window.__editingAnnId = editId || null;
    const existing = editId ? (window.__annCache || []).find(a => a.id === editId) : null;
    document.getElementById('ann-title').value = existing ? (existing.title || '') : '';
    document.getElementById('ann-type').value = existing ? (existing.type || 'info') : 'exam';
    document.getElementById('ann-content').value = existing ? (existing.content || '') : '';
    document.getElementById('ann-modal-title').textContent = existing ? 'Edit School Announcement' : 'Publish School Announcement';
    document.getElementById('ann-submit-btn').textContent = existing ? 'Save Changes' : 'Publish Notice Board';

    setTimeout(() => {
        overlay.classList.add('active');
    }, 50);
}

window.closeAnnouncementModal = function() {
    const overlay = document.getElementById('ann-modal-overlay');
    if (overlay) {
        overlay.classList.remove('active');
    }
};

window.submitAnnouncementFormFlow = async function(event) {
    event.preventDefault();
    const titleEl = document.getElementById('ann-title');
    const typeEl = document.getElementById('ann-type');
    const contentEl = document.getElementById('ann-content');
    
    if (!titleEl || !typeEl || !contentEl) return;
    
    const today = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const formattedDate = `${months[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}`;
    
    const newNotice = {
        title: titleEl.value.trim(),
        type: typeEl.value,
        date: formattedDate,
        author: 'School Administration',
        content: contentEl.value.trim()
    };
    
    let saved;
    if (window.__editingAnnId) {
        showToast("Saving changes...", "info");
        saved = await dbService.updateAnnouncement(window.__editingAnnId, { title: newNotice.title, type: newNotice.type, content: newNotice.content });
        if (saved) showToast("Announcement updated!", "success");
    } else {
        showToast("Publishing announcement to feed...", "info");
        saved = await dbService.addAnnouncement(newNotice);
        if (saved) showToast("School announcement posted globally!", "success");
    }
    if (!saved) return;
    window.__editingAnnId = null;
    
    closeAnnouncementModal();
    
    titleEl.value = '';
    contentEl.value = '';
    renderAdminAnnouncementsList();
};


// ====================================
// ADMIN DASHBOARD HELPER CONTROLLERS

// Admissions & Applications Table Controller
async function renderAdminAdmissionsTable(filterStatus = 'pending_review', searchQuery = '') {
    const tableBody = document.getElementById('admin-admissions-table-body');
    if (!tableBody) return;

    let list = await dbService.getAdmissions();
    if (filterStatus && filterStatus !== 'all') {
        list = list.filter(a => a.status === filterStatus);
    }
    if (searchQuery && searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        list = list.filter(a => 
            (a.studentName && a.studentName.toLowerCase().includes(q)) ||
            (a.refNumber && a.refNumber.toLowerCase().includes(q)) ||
            (a.guardianName && a.guardianName.toLowerCase().includes(q)) ||
            (a.studentGrade && a.studentGrade.toLowerCase().includes(q))
        );
    }

    if (list.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--gray); padding: 2rem;">No applications found matching the selected filter.</td></tr>`;
        return;
    }

    tableBody.innerHTML = list.map(app => {
        let statusBadge = '<span class="badge badge-pending">Pending Review</span>';
        if (app.status === 'approved') statusBadge = '<span class="badge badge-approved">Approved</span>';
        else if (app.status === 'assessment_scheduled') statusBadge = '<span class="badge badge-info">Assessment</span>';
        else if (app.status === 'declined') statusBadge = '<span class="badge badge-declined">Declined</span>';

        return `
            <tr>
                <td><code style="font-weight: 700; color: var(--primary-orange);">${escapeHtml(app.refNumber || app.id)}</code></td>
                <td style="font-size: 0.85rem; color: var(--gray);">${escapeHtml(app.date || new Date(app.createdAt).toLocaleDateString())}</td>
                <td>
                    <strong style="color: var(--primary-blue);">${escapeHtml(app.studentName)}</strong>
                    <div style="font-size: 0.75rem; color: var(--gray);">Prev: ${escapeHtml(app.previousSchool || 'N/A')}${(app.documents && app.documents.length) ? ` <span class="badge badge-info" title="Documents uploaded" style="margin-left: 0.25rem;"><i class="fas fa-paperclip"></i> ${app.documents.length}</span>` : ''}</div>
                </td>
                <td><span class="badge badge-info">${escapeHtml(app.studentGrade)}</span></td>
                <td>
                    <strong>${escapeHtml(app.guardianName)}</strong>
                    <div style="font-size: 0.75rem; color: var(--gray);">${escapeHtml(app.guardianRelationship || 'Guardian')}</div>
                </td>
                <td style="font-size: 0.85rem;">
                    <div><i class="fas fa-phone" style="color: var(--gray); font-size: 0.75rem;"></i> ${escapeHtml(app.guardianPhone)}</div>
                    <div><i class="fas fa-envelope" style="color: var(--gray); font-size: 0.75rem;"></i> ${escapeHtml(app.guardianEmail)}</div>
                </td>
                <td>${statusBadge}</td>
                <td>
                    <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
                        <button type="button" onclick="viewAdmissionDetailModal('${app.id}')" class="btn btn-secondary" style="padding: 0.3rem 0.6rem; font-size: 0.75rem;" title="View Complete Application Details">
                            <i class="fas fa-eye"></i> Details
                        </button>
                        <button type="button" onclick="changeAdmissionStatusModal('${app.id}')" class="btn btn-primary" style="padding: 0.3rem 0.6rem; font-size: 0.75rem; background: var(--primary-blue);" title="Change Status / Next Steps">
                            <i class="fas fa-edit"></i> Status
                        </button>
                        ${app.status !== 'approved' ? `
                            <button type="button" onclick="convertAdmissionToStudentFlow('${app.id}')" class="btn btn-primary" style="padding: 0.3rem 0.6rem; font-size: 0.75rem; background: var(--primary-green);" title="Approve & Generate Student Portal User">
                                <i class="fas fa-user-check"></i> Enroll
                            </button>
                        ` : ''}
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

window.downloadAdmissionDocument = async function(appId, key) {
    try {
        showToast("Preparing the document...", "info");
        const f = await dbService.getAdmissionDocument(appId, key);
        const blob = await (await fetch(f.dataUrl)).blob();
        downloadBlob(f.name, blob);
    } catch (e) { showToast("Could not download: " + (e.message || e), "error"); }
};

window.viewAdmissionDetailModal = async function(appId) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    const admissions = await dbService.getAdmissions();
    const app = admissions.find(a => a.id === appId);
    if (!app) return;

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 650px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-file-alt" style="color: var(--primary-orange);"></i> Application Dossier: ${escapeHtml(app.refNumber)}</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1.25rem;">Submitted on: <strong>${escapeHtml(app.date || new Date(app.createdAt).toLocaleString())}</strong></p>

            <div style="display: flex; flex-direction: column; gap: 1rem; max-height: 60vh; overflow-y: auto; padding-right: 0.5rem;">
                <div style="background: rgba(27,54,93,0.04); padding: 1rem; border-radius: 8px;">
                    <h4 style="color: var(--primary-blue); font-size: 0.95rem; margin-bottom: 0.5rem; text-transform: uppercase;">Learner Details</h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.5rem; font-size: 0.9rem;">
                        <div><strong>Full Name:</strong> ${escapeHtml(app.studentName)}</div>
                        <div><strong>DOB & Gender:</strong> ${escapeHtml(app.studentDob)} (${escapeHtml(app.studentGender)})</div>
                        <div><strong>Grade Applying:</strong> <span class="badge badge-info">${escapeHtml(app.studentGrade)}</span></div>
                        <div><strong>Previous School:</strong> ${escapeHtml(app.previousSchool)}</div>
                    </div>
                    <div style="margin-top: 0.5rem; font-size: 0.85rem;">
                        <strong>Target Focus Subjects:</strong> ${(app.subjects || []).map(s => `<span class="badge badge-info" style="margin-left: 0.25rem;">${escapeHtml(s)}</span>`).join('')}
                    </div>
                </div>

                <div style="background: rgba(242,101,34,0.04); padding: 1rem; border-radius: 8px;">
                    <h4 style="color: var(--primary-blue); font-size: 0.95rem; margin-bottom: 0.5rem; text-transform: uppercase;">Parent / Guardian Information</h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.5rem; font-size: 0.9rem;">
                        <div><strong>Full Name:</strong> ${escapeHtml(app.guardianName)} (${escapeHtml(app.guardianRelationship)})</div>
                        <div><strong>Phone:</strong> ${escapeHtml(app.guardianPhone)}</div>
                        <div><strong>Email:</strong> ${escapeHtml(app.guardianEmail)}</div>
                        <div><strong>Physical Address:</strong> ${escapeHtml(app.guardianAddress)}</div>
                        <div><strong>Emergency Contact:</strong> ${escapeHtml(app.emergencyContact || 'None')}</div>
                    </div>
                </div>

                <div style="background: var(--light-bg); padding: 1rem; border-radius: 8px; font-size: 0.9rem;">
                    <h4 style="color: var(--primary-blue); font-size: 0.95rem; margin-bottom: 0.5rem; text-transform: uppercase;">Academic Session & Special Notes</h4>
                    <div><strong>Desired Intake:</strong> ${escapeHtml(app.sessionTerm || 'Standard Session')}</div>
                    <div><strong>Special Medical / Learning Notes:</strong> ${escapeHtml(app.medicalNotes || 'None specified')}</div>
                    <div><strong>Academic Remarks / Goals:</strong> ${escapeHtml(app.academicGoals || 'None specified')}</div>
                </div>

                ${(app.documents && app.documents.length) ? `
                <div style="background: white; border: 1px solid var(--light-gray); padding: 1rem; border-radius: 8px; font-size: 0.9rem;">
                    <h4 style="color: var(--primary-blue); font-size: 0.95rem; margin: 0 0 0.5rem; text-transform: uppercase;">Uploaded Documents</h4>
                    ${app.documents.map(d => `<div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.4rem 0; border-bottom: 1px solid var(--light-gray);">
                        <span><i class="fas fa-paperclip" style="color: var(--gray);"></i> ${escapeHtml(d.label)} <small style="color: var(--gray);">(${escapeHtml(d.fileName)}, ${formatFileSize(d.size)})</small></span>
                        <button type="button" class="btn btn-secondary" style="padding: 0.25rem 0.7rem; font-size: 0.75rem;" onclick="downloadAdmissionDocument('${escapeHtml(app.id)}', '${escapeHtml(d.key)}')"><i class="fas fa-download"></i> Download</button>
                    </div>`).join('')}
                </div>` : ''}

                <div style="background: white; border: 1px solid var(--light-gray); padding: 1rem; border-radius: 8px; font-size: 0.9rem;">
                    <strong>Administration Evaluation Notes:</strong>
                    <p style="margin: 0.25rem 0 0; color: var(--gray);">${escapeHtml(app.adminNotes || 'Under academic review.')}</p>
                </div>
            </div>

            <div style="display: flex; gap: 0.75rem; margin-top: 1.5rem; flex-wrap: wrap;">
                <button type="button" onclick="replyAdmissionEmailModal('${app.id}')" class="btn btn-primary" style="background: var(--primary-blue); flex: 1;">
                    <i class="fas fa-reply"></i> Email Parent
                </button>
                <button type="button" onclick="changeAdmissionStatusModal('${app.id}')" class="btn btn-primary" style="background: var(--primary-orange); flex: 1;">
                    <i class="fas fa-edit"></i> Update Status
                </button>
                <button type="button" onclick="closeUserModal()" class="btn btn-secondary">Close</button>
            </div>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.changeAdmissionStatusModal = async function(appId) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) return;

    const admissions = await dbService.getAdmissions();
    const app = admissions.find(a => a.id === appId);
    if (!app) return;

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 500px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-tasks" style="color: var(--primary-blue);"></i> Update Application Status</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1.25rem;">
                Learner: <strong>${escapeHtml(app.studentName)}</strong> (${escapeHtml(app.refNumber)})
            </p>

            <form onsubmit="submitChangeAdmissionStatus(event, '${app.id}')">
                <div class="form-group" style="margin-bottom: 1rem;">
                    <label class="form-label">Review Status *</label>
                    <select id="modal-adm-status-select" class="form-control">
                        <option value="pending_review" ${app.status === 'pending_review' ? 'selected' : ''}>Pending Review</option>
                        <option value="assessment_scheduled" ${app.status === 'assessment_scheduled' ? 'selected' : ''}>Diagnostic Assessment Scheduled</option>
                        <option value="approved" ${app.status === 'approved' ? 'selected' : ''}>Approved & Enrolment Offer Sent</option>
                        <option value="declined" ${app.status === 'declined' ? 'selected' : ''}>Declined / Capacity Reached</option>
                    </select>
                </div>

                <div class="form-group" style="margin-bottom: 1.25rem;">
                    <label class="form-label">Evaluation Remarks / Next Step Instructions</label>
                    <textarea id="modal-adm-notes-textarea" rows="3" class="form-control" placeholder="Visible to the parent on the online tracker...">${escapeHtml(app.adminNotes || '')}</textarea>
                </div>

                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 0.85rem; background: var(--primary-green);">
                    <i class="fas fa-save"></i> Save Status Update
                </button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitChangeAdmissionStatus = async function(e, appId) {
    e.preventDefault();
    const statusSelect = document.getElementById('modal-adm-status-select');
    const notesTextarea = document.getElementById('modal-adm-notes-textarea');
    if (!statusSelect) return;

    const newStatus = statusSelect.value;
    const newNotes = notesTextarea ? notesTextarea.value.trim() : '';

    await dbService.updateAdmissionStatus(appId, newStatus, newNotes);
    showToast("Application status successfully updated!", "success");
    closeUserModal();
    renderAdminAdmissionsTable(document.getElementById('admin-admissions-filter-status')?.value || 'all', '');
};

// 1-Click Convert Admission to Registered Student Account
window.convertAdmissionToStudentFlow = async function(appId) {
    const admissions = await dbService.getAdmissions();
    const app = admissions.find(a => a.id === appId);
    if (!app) return;

    if (!confirm(`Approve the application for ${app.studentName} and email the guardian how to create the student's portal account?`)) return;

    const registerUrl = location.href.split('#')[0] + '#/register';
    await dbService.updateAdmissionStatus(appId, 'approved', `Approved. Guardian invited to register the student at ${registerUrl}`);

    const subject = `[${APP_CONFIG.SCHOOL_NAME}] Admission approved for ${app.studentName}`;
    const body = `Dear ${app.guardianName || 'Guardian'},\n\nWe are pleased to confirm that the application for ${app.studentName} has been approved.\n\nPlease create the student's portal account here:\n${registerUrl}\n\nChoose "Student" when registering. Our office will activate the account shortly after.\n\nKind regards,\n${APP_CONFIG.SCHOOL_NAME}`;
    const emailRes = await sendEmailNotification({ toEmail: app.guardianEmail, subject, bodyText: body });
    if (emailRes && emailRes.mailtoUrl) window.open(emailRes.mailtoUrl, '_blank');
    showToast("Application approved. Send the email to invite the guardian to register the student.", "success");
    renderAdminAdmissionsTable('all', '');
};

// Reply to parent via EmailJS or 1-Click Mailto Link
window.replyAdmissionEmailModal = async function(appId) {
    const admissions = await dbService.getAdmissions();
    const app = admissions.find(a => a.id === appId);
    if (!app) return;

    const subject = `[${APP_CONFIG.SCHOOL_NAME}] Update on Admission Application (${app.refNumber})`;
    const body = `Dear ${app.guardianName},\n\nThank you for applying to ${APP_CONFIG.SCHOOL_NAME} for ${app.studentName}.\n\nCurrent Status: ${app.status.toUpperCase()}\nRemarks: ${app.adminNotes || 'We are pleased to proceed with your application.'}\n\nPlease contact us at +266 51997114 with any questions.\n\nWarm regards,\nPrincipal Sekhobe Lerotholi\n${APP_CONFIG.SCHOOL_NAME}`;

    const emailRes = await sendEmailNotification({
        toEmail: app.guardianEmail,
        subject: subject,
        bodyText: body
    });

    window.open(emailRes.mailtoUrl, '_blank');
    showToast("Opened email client with pre-filled response to guardian!", "info");
};

// Inquiries Feed Controller
async function renderAdminInquiriesTable() {
    const tableBody = document.getElementById('admin-inquiries-table-body');
    if (!tableBody) return;

    const list = await dbService.getContactSubmissions();
    if (list.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--gray); padding: 2rem;">No website contact submissions yet.</td></tr>`;
        return;
    }

    tableBody.innerHTML = list.map(inq => `
        <tr>
            <td style="font-size: 0.85rem; color: var(--gray);">${escapeHtml(inq.date || new Date(inq.createdAt).toLocaleDateString())}</td>
            <td><strong>${escapeHtml(inq.name)}</strong></td>
            <td><a href="mailto:${escapeHtml(inq.email)}" style="color: var(--primary-blue);">${escapeHtml(inq.email)}</a></td>
            <td>${escapeHtml(inq.phone || 'N/A')}</td>
            <td><span class="badge badge-info">${escapeHtml(inq.subject)}</span></td>
            <td style="max-width: 300px; font-size: 0.85rem; line-height: 1.4;">${escapeHtml(inq.message)}</td>
            <td>
                <button type="button" onclick="replyContactInquiryModal('${inq.id}')" class="btn btn-primary" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; background: var(--primary-blue);">
                    <i class="fas fa-reply"></i> Reply
                </button>
            </td>
        </tr>
    `).join('');
}

window.replyContactInquiryModal = async function(inqId) {
    const inquiries = await dbService.getContactSubmissions();
    const inq = inquiries.find(i => i.id === inqId);
    if (!inq) return;

    const subject = `Re: [Inquiry] ${inq.subject}`;
    const body = `Dear ${inq.name},\n\nThank you for reaching out to ${APP_CONFIG.SCHOOL_NAME} regarding "${inq.subject}".\n\nIn response to your query:\n\n\n---\nWarm regards,\nOffice of the Principal\n${APP_CONFIG.SCHOOL_NAME} (${APP_CONFIG.SCHOOL_MOTTO})\nMaseru, Lesotho\nPhone: +266 51997114`;

    const emailRes = await sendEmailNotification({
        toEmail: inq.email,
        subject: subject,
        bodyText: body
    });

    window.open(emailRes.mailtoUrl, '_blank');
    showToast("Opened email client with prefilled reply!", "info");
};

// Dynamic Subject Management
window.addCustomSubjectFlow = async function() {
    const input = document.getElementById('adminNewSubjectInput');
    if (!input || !input.value.trim()) return;
    const newSub = input.value.trim();
    const st = await dbService.getSiteSettings(true);
    const subjects = [...(st.subjects || [])];
    if (subjects.includes(newSub)) { showToast("Subject already exists in list!", "error"); return; }
    subjects.push(newSub);
    const ok = await dbService.updateSiteSettings({ subjects });
    if (!ok) return;
    showToast(`Subject "${newSub}" added! Click its pencil to add details.`, "success");
    adminDashboardView('editor');
};

window.removeCustomSubjectFlow = async function(idx) {
    const st = await dbService.getSiteSettings(true);
    const subjects = [...(st.subjects || [])];
    const name = subjects[idx];
    if (name === undefined) return;
    if (!confirm(`Remove "${name}" from the curriculum list?`)) return;
    subjects.splice(idx, 1);
    const details = { ...(st.subject_details || {}) };
    delete details[name];
    const ok = await dbService.updateSiteSettings({ subjects, subject_details: details });
    if (!ok) return;
    showToast(`Subject "${name}" removed.`, "info");
    adminDashboardView('editor');
};

window.editSubjectDetailsFlow = async function(idx) {
    const st = await dbService.getSiteSettings(true);
    const name = (st.subjects || [])[idx];
    if (name === undefined) return;
    const d = (st.subject_details || {})[name] || {};

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-book" style="color: var(--primary-green);"></i> Edit Subject Details</h3>
            <form onsubmit="saveSubjectDetailsFlow(event, ${idx})">
                <div class="form-group">
                    <label class="form-label">Subject name</label>
                    <input type="text" id="subj-name" class="form-control" value="${escapeHtml(name)}" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Description (shown on the Classes page)</label>
                    <textarea id="subj-desc" rows="4" class="form-control" style="resize: vertical;" placeholder="What students learn in this subject">${escapeHtml(d.description || '')}</textarea>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Grades</label>
                        <input type="text" id="subj-grades" class="form-control" value="${escapeHtml(d.grades || '')}" placeholder="e.g. Grades 8 - 12">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Label (optional)</label>
                        <input type="text" id="subj-tag" class="form-control" value="${escapeHtml(d.tag || '')}" placeholder="e.g. Core subject">
                    </div>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Save Subject</button>
            </form>
        </div>
    `;
    setTimeout(() => { overlay.classList.add('active'); }, 50);
};

window.saveSubjectDetailsFlow = async function(event, idx) {
    event.preventDefault();
    const st = await dbService.getSiteSettings(true);
    const subjects = [...(st.subjects || [])];
    const oldName = subjects[idx];
    const newName = document.getElementById('subj-name').value.trim();
    if (!newName) return;
    if (newName !== oldName && subjects.includes(newName)) { showToast("Another subject already has that name.", "error"); return; }
    const details = { ...(st.subject_details || {}) };
    delete details[oldName];
    details[newName] = {
        description: document.getElementById('subj-desc').value.trim(),
        grades: document.getElementById('subj-grades').value.trim(),
        tag: document.getElementById('subj-tag').value.trim()
    };
    subjects[idx] = newName;
    const ok = await dbService.updateSiteSettings({ subjects, subject_details: details });
    if (!ok) return;
    showToast("Subject saved!", "success");
    closeUserModal();
    adminDashboardView('editor');
};

// ====================================

async function renderAdminStudentApprovalsTable(filterStatus = 'pending_approval') {
    const tbody = document.getElementById('admin-approvals-table-body');
    if (!tbody) return;

    const allUsers = await dbService.getAllUsers();
    let users = allUsers;
    if (filterStatus === 'pending_approval') {
        users = allUsers.filter(u => u.status === 'pending_approval');
    } else if (filterStatus !== 'all') {
        users = allUsers.filter(u => u.status === filterStatus);
    }

    if (users.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray); padding: 1.5rem;">No user accounts found matching status filter '${filterStatus}'.</td></tr>`;
        return;
    }

    tbody.innerHTML = users.map(u => {
        const badgeClass = u.status === 'approved' ? 'badge-approved' : u.status === 'declined' ? 'badge-declined' : 'badge-pending';
        const displayStatus = u.status || 'pending_approval';

        return `
            <tr>
                <td style="font-size: 0.85rem; color: var(--gray);">${u.dateRegistered || 'Recent'}</td>
                <td><strong style="color: var(--primary-blue);">${escapeHtml(u.name)}</strong></td>
                <td><span style="font-family: monospace;">${u.username}</span><br><span style="font-size: 0.75rem; color: var(--gray);">${u.email}</span></td>
                <td><span class="badge badge-info" style="text-transform: uppercase;">${escapeHtml(u.role)}</span>${u.grade ? `<br><span style="font-size: 0.75rem; color: var(--gray);">${escapeHtml(u.grade)}</span>` : ''}</td>
                <td><span class="badge ${badgeClass}">${displayStatus}</span></td>
                <td>
                    ${displayStatus === 'pending_approval' || displayStatus === 'declined' ? `
                        <button onclick="approveStudentFlow('${u.username}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: var(--primary-green); margin-right: 0.4rem;" title="Approve Student"><i class="fas fa-check"></i> Approve</button>
                    ` : ''}
                    ${displayStatus === 'pending_approval' || displayStatus === 'approved' ? `
                        <button onclick="declineStudentFlow('${u.username}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #dc3545; margin-right: 0.4rem;" title="Decline Student"><i class="fas fa-times"></i> Decline</button>
                    ` : ''}
                    <button onclick="editUserModalFlow('${u.username}')" class="btn btn-secondary" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;"><i class="fas fa-edit"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

window.approveStudentFlow = async function(username) {
    showToast(`Approving account '${username.toUpperCase()}'...`, "info");
    await dbService.updateUserStatus(username, 'approved');
    showToast(`Account '${username}' has been approved! They can now log into the portal.`, "success");
    adminDashboardView('approvals');
};

window.declineStudentFlow = async function(username) {
    if (confirm(`Decline account registration for user '${username.toUpperCase()}'?`)) {
        showToast(`Updating account status...`, "info");
        await dbService.updateUserStatus(username, 'declined');
        showToast(`Account '${username}' has been declined.`, "error");
        adminDashboardView('approvals');
    }
};

async function renderAdminTeachersList() {
    const grid = document.getElementById('admin-teachers-grid');
    if (!grid) return;

    const teachers = await dbService.getTeachers();

    // Older records may still hold a password in this public list - remove it
    if (isFirebaseConfigured && db) {
        teachers.filter(t => t.password !== undefined).forEach(t => {
            db.collection("teachers").doc(t.id).update({ password: firebase.firestore.FieldValue.delete() }).catch(() => {});
        });
    }

    if (teachers.length === 0) {
        grid.innerHTML = `<p style="color: var(--gray); grid-column: span 2;">No teacher accounts registered yet.</p>`;
        return;
    }

    grid.innerHTML = teachers.map(t => `
        <div class="card" style="background: var(--light-bg); border-left: 4px solid var(--primary-blue); padding: 1.5rem; border-radius: 12px; position: relative;">
            <div style="display: flex; gap: 1rem; align-items: center; margin-bottom: 1rem;">
                ${t.avatarData
                    ? `<img src="${escapeHtml(t.avatarData)}" alt="" style="width: 56px; height: 56px; border-radius: 50%; object-fit: cover; border: 2px solid var(--primary-orange);">`
                    : `<div style="width: 56px; height: 56px; border-radius: 50%; background: rgba(27, 54, 93, 0.1); color: var(--primary-blue); display: flex; align-items: center; justify-content: center; font-weight: 700;">${escapeHtml(getAvatarInitials(t.name))}</div>`}
                <div>
                    <h4 style="color: var(--primary-blue); margin: 0; font-size: 1.05rem;">${escapeHtml(t.name)}</h4>
                    <span style="font-size: 0.8rem; color: var(--gray);">${escapeHtml(t.title || 'Teacher')}</span>
                </div>
            </div>
            <p style="font-size: 0.85rem; color: var(--dark-text); margin-bottom: 0.5rem;"><i class="fas fa-envelope" style="color: var(--gray);"></i> ${escapeHtml(t.email)}</p>
            <p style="font-size: 0.85rem; color: var(--dark-text); margin-bottom: 0.75rem;"><i class="fas fa-phone" style="color: var(--gray);"></i> ${escapeHtml(t.phone || 'N/A')}</p>
            <div style="margin-top: 0.5rem; display: flex; gap: 0.5rem; flex-wrap: wrap;">
                ${(t.subjects || []).map(sub => `<span class="badge badge-info" style="font-size: 0.7rem;">${escapeHtml(sub)}</span>`).join('')}
            </div>
            <div style="margin-top: 1rem; border-top: 1px solid var(--light-gray); padding-top: 0.75rem; display: flex; justify-content: flex-end; gap: 0.5rem; flex-wrap: wrap;">
                <label class="btn btn-secondary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; cursor: pointer; margin: 0;"><i class="fas fa-camera"></i> Photo
                    <input type="file" accept="image/*" style="display: none;" onchange="changeTeacherPhotoFlow(event, '${escapeHtml(t.id)}', '${escapeHtml(t.uid || '')}')">
                </label>
                <button onclick="deleteTeacherFlow('${escapeHtml(t.id)}', '${escapeHtml(t.username || '')}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #dc3545;"><i class="fas fa-trash"></i> Remove</button>
            </div>
        </div>
    `).join('');
}

window.openAddTeacherModal = async function() {
    const subjList = (await dbService.getSiteSettings()).subjects || [];
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.onclick = function(e) {
        if (e.target === overlay) closeUserModal();
    };

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-user-plus" style="color: var(--primary-blue);"></i> Register New Educator / Teacher</h3>
            <form onsubmit="submitAddTeacherForm(event)">
                <div style="text-align: center; margin-bottom: 1.25rem;">
                    <div class="avatar-upload-container" style="margin: 0 auto; width: 80px; height: 80px;" onclick="document.getElementById('tch-photo-file').click()">
                        <img src="images/logo.jpg" id="tch-photo-preview" class="profile-avatar-lg" style="width: 80px; height: 80px; object-fit: cover; border-radius: 50%;">
                        <div class="avatar-upload-overlay" style="border-radius: 50%;">
                            <i class="fas fa-camera"></i>
                        </div>
                    </div>
                    <input type="file" id="tch-photo-file" accept="image/*" style="display:none;" onchange="previewTeacherPhoto(event)">
                    <span style="font-size: 0.75rem; color: var(--gray);">Click circle above to upload teacher photo</span>
                </div>

                <div class="form-group">
                    <label class="form-label">Full Name</label>
                    <input type="text" id="tch-name" placeholder="e.g. Mrs. A. Mokoena" class="form-control" required>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Username (offline mode only)</label>
                        <input type="text" id="tch-username" placeholder="optional" class="form-control">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Starting Password</label>
                        <input type="text" id="tch-password" placeholder="At least 6 characters" minlength="6" class="form-control" required>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Email</label>
                        <input type="email" id="tch-email" placeholder="teacher@example.com" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Phone Number</label>
                        <input type="text" id="tch-phone" placeholder="e.g. +266 5xxx xxxx" class="form-control" required>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Title / Role</label>
                        <input type="text" id="tch-title" placeholder="e.g. Senior English Educator" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Qualification</label>
                        <input type="text" id="tch-qualification" placeholder="e.g. B.Ed Languages" class="form-control" required>
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Subjects Taught (select or type comma separated)</label>
                    <input type="text" id="tch-subjects" placeholder="Mathematics, Physical Science" class="form-control" required>
                    <div class="subject-chips-container">
                        ${subjList.map(sub => `<span class="subject-chip" onclick="toggleSubjectChip(this.dataset.s)" data-s="${escapeHtml(sub)}">${escapeHtml(sub)}</span>`).join('')}
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Bio / Profile Summary</label>
                    <textarea id="tch-bio" rows="2" placeholder="Brief biography and tutoring philosophy..." class="form-control" style="resize:none;"></textarea>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem; padding: 0.8rem; background: var(--primary-blue);">Add Teacher Profile</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.toggleSubjectChip = function(sub) {
    const input = document.getElementById('tch-subjects');
    if (!input) return;
    let current = input.value.split(',').map(s => s.trim()).filter(Boolean);
    if (current.includes(sub)) {
        current = current.filter(s => s !== sub);
    } else {
        current.push(sub);
    }
    input.value = current.join(', ');
};

window.previewTeacherPhoto = async function(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
        const dataUrl = await readAvatarImage(file);
        window.tempTeacherPhoto = dataUrl;
        const preview = document.getElementById('tch-photo-preview');
        if (preview) preview.src = dataUrl;
    } catch (e) { showToast(e.message, "error"); }
};

window.submitAddTeacherForm = async function(event) {
    event.preventDefault();
    const name = document.getElementById('tch-name').value.trim();
    const email = document.getElementById('tch-email').value.trim();
    const username = (document.getElementById('tch-username').value.trim() || email).toLowerCase();
    const password = document.getElementById('tch-password').value.trim();
    const phone = document.getElementById('tch-phone').value.trim();
    const title = document.getElementById('tch-title').value.trim();
    const qualification = document.getElementById('tch-qualification').value.trim();
    const subjectsRaw = document.getElementById('tch-subjects').value.trim();
    const bio = document.getElementById('tch-bio').value.trim();
    const avatarData = window.tempTeacherPhoto || null;

    if (password.length < 6) { showToast("The starting password must be at least 6 characters.", "error"); return; }
    const subjects = subjectsRaw.split(',').map(x => x.trim()).filter(x => x);

    showToast("Creating the teacher's account...", "info");
    const ok = await dbService.addTeacher({ username, password, name, email, phone, title, qualification, subjects, bio, avatarData, status: 'Active' });
    if (!ok) return;
    window.tempTeacherPhoto = null;
    showToast("Teacher added! They can now sign in with their email and the starting password.", "success");
    closeUserModal();
    adminDashboardView('teachers');
};

window.changeTeacherPhotoFlow = async function(event, id, uid) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
        showToast("Saving photo...", "info");
        const dataUrl = await readAvatarImage(file);
        const ok = await dbService.updateTeacherPhoto(id, uid, dataUrl);
        if (!ok) return;
        showToast("Teacher photo updated!", "success");
        adminDashboardView('teachers');
    } catch (e) { showToast(e.message || "Could not save the photo.", "error"); }
};

window.deleteTeacherFlow = async function(id, username) {
    if (confirm(`Remove this teacher from the academy roster? Their sign-in access is removed too.`)) {
        showToast("Removing teacher account...", "info");
        const removed = await dbService.deleteTeacher(id, username);
        if (removed === false) return;
        showToast("Teacher removed!", "success");
        adminDashboardView('teachers');
    }
};

// Payment Methods Admin Grid
async function renderAdminPaymentMethodsGrid() {
    const grid = document.getElementById('admin-payment-methods-grid');
    if (!grid) return;

    const methods = await dbService.getPaymentMethods();

    if (methods.length === 0) {
        grid.innerHTML = `<p style="color: var(--gray); grid-column: span 2;">No payment methods configured.</p>`;
        return;
    }

    grid.innerHTML = methods.map(pm => `
        <div class="card" style="background: var(--light-bg); border-left: 4px solid ${pm.isDefault ? 'var(--primary-orange)' : 'var(--primary-blue)'}; padding: 1.5rem; border-radius: 12px; position: relative;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.75rem;">
                <h4 style="color: var(--primary-blue); margin: 0; font-size: 1.1rem;"><i class="fas fa-university" style="color: var(--primary-green); margin-right: 0.4rem;"></i>${pm.name}</h4>
                ${pm.isDefault ? `<span class="badge badge-paid" style="font-size: 0.7rem;">Default Method</span>` : `<span class="badge badge-info" style="font-size: 0.7rem;">Active</span>`}
            </div>
            <div style="font-size: 0.85rem; color: var(--dark-text); display: flex; flex-direction: column; gap: 0.25rem;">
                <div><strong>Bank Name:</strong> ${pm.bankName || 'N/A'}</div>
                <div><strong>Account Holder:</strong> ${pm.accountName || APP_CONFIG.SCHOOL_NAME}</div>
                <div><strong>Account No:</strong> ${pm.accountNumber || 'N/A'}</div>
                <div><strong>Branch Code:</strong> ${pm.branchCode || 'N/A'} (${pm.accountType || 'Cheque'})</div>
                <div><strong>Reference:</strong> ${pm.refFormat || 'Student ID'}</div>
            </div>
            <div style="margin-top: 1rem; border-top: 1px solid var(--light-gray); padding-top: 0.75rem; display: flex; justify-content: flex-end; gap: 0.5rem;">
                ${!pm.isDefault ? `
                    <button onclick="deletePaymentMethodFlow('${pm.id}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #dc3545;"><i class="fas fa-trash-alt"></i> Remove</button>
                ` : `<span style="font-size: 0.75rem; color: var(--gray); font-style: italic;">System Default</span>`}
            </div>
        </div>
    `).join('');
}

window.openAddPaymentMethodModal = function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.onclick = function(e) {
        if (e.target === overlay) closeUserModal();
    };

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-university" style="color: var(--primary-green);"></i> Add Payment Method / Bank Details</h3>
            <form onsubmit="submitAddPaymentMethodForm(event)">
                <div class="form-group">
                    <label class="form-label">Payment Method Name</label>
                    <input type="text" id="pm-title" placeholder="e.g. Capitec Pay / FNB Direct / Cash" class="form-control" required>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Bank Name</label>
                        <input type="text" id="pm-bankname" placeholder="e.g. Capitec / FNB / Standard Bank" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Account Type</label>
                        <input type="text" id="pm-type" placeholder="Cheque / Savings" class="form-control" required>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Account Holder Name</label>
                        <input type="text" id="pm-accname" placeholder="Account holder name" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Account Number</label>
                        <input type="text" id="pm-accno" placeholder="e.g. 1029384756" class="form-control" required>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Branch Code</label>
                        <input type="text" id="pm-branch" placeholder="e.g. 470010" class="form-control">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Reference Format</label>
                        <input type="text" id="pm-ref" placeholder="Student ID / Invoice #" class="form-control">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Instructions for Students</label>
                    <textarea id="pm-instructions" rows="2" placeholder="e.g. Deposit funds via EFT and submit reference number..." class="form-control" style="resize:none;"></textarea>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem; padding: 0.8rem; background: var(--primary-green);">Save Payment Method</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitAddPaymentMethodForm = async function(event) {
    event.preventDefault();
    const name = document.getElementById('pm-title').value.trim();
    const bankName = document.getElementById('pm-bankname').value.trim();
    const accountType = document.getElementById('pm-type').value.trim();
    const accountName = document.getElementById('pm-accname').value.trim();
    const accountNumber = document.getElementById('pm-accno').value.trim();
    const branchCode = document.getElementById('pm-branch').value.trim();
    const refFormat = document.getElementById('pm-ref').value.trim();
    const instructions = document.getElementById('pm-instructions').value.trim();

    showToast("Saving new payment method...", "info");
    await dbService.addPaymentMethod({
        name,
        bankName,
        accountType,
        accountName,
        accountNumber,
        branchCode,
        refFormat: refFormat || 'Student ID',
        instructions: instructions || 'Deposit to account and submit transaction reference.',
        status: 'Active'
    });
    showToast("Payment method added successfully!", "success");
    closeUserModal();
    adminDashboardView('payment-methods');
};

window.deletePaymentMethodFlow = async function(id) {
    if (confirm("Permanently remove this payment method from student gateway options?")) {
        showToast("Deleting payment method...", "info");
        await dbService.deletePaymentMethod(id);
        showToast("Payment method deleted!", "success");
        adminDashboardView('payment-methods');
    }
};

// School Gallery Admin Grid
async function renderAdminGalleryGrid() {
    const grid = document.getElementById('admin-gallery-grid');
    if (!grid) return;

    let gallery = await dbService.getGallery();

    // photos saved the old way make every page heavy: tidy them once, quietly
    const legacyPhotos = gallery.filter(g => !g.thumbUrl && g.imageUrl && g.imageUrl.startsWith('data:'));
    if (legacyPhotos.length && !window.__optimizingGallery && isFirebaseConfigured && db) {
        window.__optimizingGallery = true;
        showToast(`Making ${legacyPhotos.length} older photo(s) load faster...`, "info");
        try {
            await dbService.optimizeGalleryPhotos();
            window.__clearDataCache && window.__clearDataCache();
            gallery = await dbService.getGallery();
            showToast("Photos optimised.", "success");
        } catch (e) { console.error("Photo tidy-up failed:", e); }
        window.__optimizingGallery = false;
    }

    if (gallery.length === 0) {
        grid.innerHTML = `<p style="color: var(--gray); grid-column: 1/-1;">No school pictures uploaded yet.</p>`;
        return;
    }

    grid.innerHTML = gallery.map(g => `
        <div class="gallery-card">
            <div class="gallery-img-wrap" onclick="openGalleryPhoto('${escapeHtml(g.id)}')">
                <img loading="lazy" src="${g.thumbUrl || g.imageUrl}" alt="${g.title}">
            </div>
            <div class="gallery-info">
                <span class="gallery-tag">${g.category || 'Campus'}</span>
                <h4 style="color: var(--primary-blue); font-size: 1rem; margin-bottom: 0.25rem;">${g.title}</h4>
                <p style="font-size: 0.85rem; color: var(--gray); margin-bottom: 0.75rem;">${g.description || ''}</p>
                <div style="display: flex; justify-content: flex-end; border-top: 1px solid var(--light-gray); padding-top: 0.5rem;">
                    <button onclick="deleteGalleryItemFlow('${g.id}')" style="background: none; border: none; color: #dc3545; cursor: pointer; font-size: 0.85rem;"><i class="fas fa-trash-alt"></i> Remove</button>
                </div>
            </div>
        </div>
    `).join('');
}

window.openUploadGalleryModal = function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-camera" style="color: var(--primary-orange);"></i> Upload School Picture</h3>
            <form onsubmit="submitUploadGalleryForm(event)">
                <div style="text-align: center; margin-bottom: 1.25rem;">
                    <div style="width: 100%; height: 160px; border: 2px dashed var(--light-gray); border-radius: 8px; display: flex; align-items: center; justify-content: center; overflow: hidden; cursor: pointer; background: var(--light-bg);" onclick="document.getElementById('gal-photo-file').click()">
                        <img src="images/logo.jpg" id="gal-photo-preview" style="width: 100%; height: 100%; object-fit: cover;">
                    </div>
                    <input type="file" id="gal-photo-file" accept="image/*" style="display:none;" onchange="previewGalleryPhoto(event)">
                    <span style="font-size: 0.75rem; color: var(--gray); margin-top: 0.5rem; display: block;">Click box above to select local photo file (Max 2MB)</span>
                </div>

                <div class="form-group">
                    <label class="form-label">Picture Title / Caption</label>
                    <input type="text" id="gal-title" placeholder="e.g. Science Laboratory Session" class="form-control" required>
                </div>
                <div class="form-group">
                    <label class="form-label">Category Tag</label>
                    <select id="gal-category" class="form-control" style="font-family: var(--font-main);">
                        <option value="Campus">Campus & Buildings</option>
                        <option value="Classrooms">Classrooms & Study Halls</option>
                        <option value="Laboratories">Science Labs</option>
                        <option value="Events">School Events</option>
                        <option value="Sports">Sports & Extra-Curricular</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Description</label>
                    <textarea id="gal-description" rows="2" placeholder="Brief description of the photo..." class="form-control" style="resize:none;"></textarea>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem; padding: 0.8rem; background: var(--primary-orange);">Publish Picture to Gallery</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.previewGalleryPhoto = async function(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
        const f = await readFileForUpload(file, 700 * 1024);
        window.tempGalleryPhoto = f.dataUrl;
        window.tempGalleryThumb = await makeThumbnail(f.dataUrl);
        const preview = document.getElementById('gal-photo-preview');
        if (preview) preview.src = f.dataUrl;
    } catch (e) { showToast(e.message || "Could not use that picture.", "error"); }
};

window.submitUploadGalleryForm = async function(event) {
    event.preventDefault();
    const title = document.getElementById('gal-title').value.trim();
    const category = document.getElementById('gal-category').value;
    const description = document.getElementById('gal-description').value.trim();
    const imageUrl = window.tempGalleryPhoto || 'images/logo.jpg';
    const thumbUrl = window.tempGalleryThumb || '';
    window.tempGalleryPhoto = null;
    window.tempGalleryThumb = null;

    showToast("Publishing photo to gallery...", "info");
    const galOk = await dbService.addGalleryItem({
        title,
        category,
        description,
        imageUrl,
        ...(thumbUrl ? { thumbUrl } : {}),
        dateAdded: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
    });
    if (!galOk) return;
    showToast("School picture published to gallery!", "success");
    closeUserModal();
    adminDashboardView('gallery');
};

window.deleteGalleryItemFlow = async function(id) {
    if (confirm("Permanently remove this photo from the school gallery?")) {
        showToast("Deleting photo...", "info");
        const galGone = await dbService.deleteGalleryItem(id);
        if (!galGone) return;
        showToast("Photo deleted!", "success");
        adminDashboardView('gallery');
    }
};

async function renderAdminInvoicesTable() {
    const tbody = document.getElementById('admin-invoices-table-body');
    if (!tbody) return;

    const invoices = await dbService.getAllInvoices();
    const pendingClaims = await dbService.getPendingClaims();
    const claimFor = no => pendingClaims.find(c => c.invoiceNo === no);

    if (invoices.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--gray); padding: 1.5rem;">No invoices issued yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = invoices.map(inv => {
        const badgeClass = inv.status === 'paid' ? 'badge-paid' : 'badge-unpaid';
        return `
            <tr>
                <td style="font-family: monospace; font-weight: 700; color: var(--primary-blue);">${escapeHtml(inv.invoiceNo)}</td>
                <td><strong style="text-transform: uppercase;">${escapeHtml(inv.studentName || inv.student)}</strong></td>
                <td>${escapeHtml(inv.item)}</td>
                <td style="font-weight: 700; color: var(--primary-blue);">${formatMoney(inv.amount)}</td>
                <td style="font-size: 0.85rem; color: var(--gray);">${escapeHtml(inv.dueDate)}</td>
                <td><span class="badge ${badgeClass}">${escapeHtml(inv.status)}</span>${claimFor(inv.invoiceNo) ? `<div style="font-size:0.7rem;color:#e67e22;font-weight:700;margin-top:0.25rem;">Student says paid (${escapeHtml(claimFor(inv.invoiceNo).method)}) - verify, then mark paid</div>` : ''}</td>
                <td>
                    ${inv.status === 'unpaid' ? `
                        <button onclick="markInvoicePaidFlow('${escapeHtml(inv.invoiceNo)}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: var(--primary-green);" title="Record Cash/Bank Deposit"><i class="fas fa-check-double"></i> Mark Paid</button>
                    ` : `
                        <span style="color: var(--primary-green); font-size: 0.85rem; font-weight: 700;"><i class="fas fa-receipt"></i> Paid</span>
                    `}
                </td>
            </tr>
        `;
    }).join('');
}

window.markInvoicePaidFlow = async function(invoiceNo) {
    if (confirm(`Record manual cash or bank payment for Invoice #${invoiceNo}?`)) {
        showToast("Processing manual payment...", "info");
        const paidReceipt = await dbService.payInvoice(invoiceNo, { method: 'Cash / Manual Bank Deposit', ref: 'MANUAL-' + Date.now() });
        if (!paidReceipt) return;
        showToast(`Invoice #${invoiceNo} marked as PAID!`, "success");
        adminDashboardView('fees');
    }
};

async function renderAdminFeeStructuresTable() {
    const tbody = document.getElementById('admin-fee-structures-table-body');
    if (!tbody) return;

    const structures = await dbService.getFeeStructures();

    if (structures.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--gray); padding: 1rem;">No fee structures added yet. Click "+ Add Fee Structure" above.</td></tr>`;
        return;
    }

    tbody.innerHTML = structures.map(fee => `
        <tr>
            <td style="font-weight: 700; color: var(--primary-blue);">${fee.title}</td>
            <td><span class="badge badge-info">${fee.grade}</span></td>
            <td style="font-weight: 700; color: var(--primary-green);">${formatMoney(fee.amount)}</td>
            <td><span class="badge badge-warning">${fee.frequency}</span></td>
            <td style="font-size: 0.85rem; color: var(--gray);">${fee.description || 'N/A'}</td>
            <td>
                <button onclick="deleteFeeStructureFlow('${fee.id}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #dc3545;"><i class="fas fa-trash"></i> Remove</button>
            </td>
        </tr>
    `).join('');
}

async function renderAdminStudentBalancesTable() {
    const tbody = document.getElementById('admin-student-balances-table-body');
    if (!tbody) return;

    const students = (await dbService.getAllUsers()).filter(isActiveStudent);

    if (students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--gray); padding: 1rem;">No student accounts registered.</td></tr>`;
        return;
    }

    tbody.innerHTML = students.map(s => {
        const paid = s.amountPaid || 0;
        const owed = s.amountOwed || 0;
        const statusBadge = owed === 0 ? '<span class="badge badge-paid">Paid in Full</span>' : '<span class="badge badge-unpaid">Outstanding Balance</span>';
        return `
            <tr>
                <td style="font-weight: 700; color: var(--primary-blue);">${s.name}</td>
                <td style="font-family: monospace; font-weight: 600;">${s.username}</td>
                <td><span class="badge badge-info">${s.title || 'Student'}</span></td>
                <td style="font-weight: 700; color: var(--primary-green);">${formatMoney(paid)}</td>
                <td style="font-weight: 700; color: ${owed > 0 ? '#dc3545' : 'var(--primary-green)'};">${formatMoney(owed)}</td>
                <td>${statusBadge}</td>
                <td>
                    <button onclick="openUpdateStudentBalanceModal('${s.username}')" class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: var(--primary-blue);"><i class="fas fa-edit"></i> Edit Paid & Owed</button>
                </td>
            </tr>
        `;
    }).join('');
}

window.openAddFeeStructureModal = function() {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-coins" style="color: var(--primary-orange);"></i> Add New Fee Structure</h3>
            <form onsubmit="submitAddFeeStructureForm(event)">
                <div class="form-group">
                    <label class="form-label">Fee Title</label>
                    <input type="text" id="fee-title" placeholder="e.g. Grade 11 & 12 Term Tuition" class="form-control" required>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Target Grade Level</label>
                        <select id="fee-grade" class="form-control" required>
                            <option value="All Grades">All Grades</option>
                            <option value="Grade 8 - 10">Grade 8 - 10</option>
                            <option value="Grade 11 - 12">Grade 11 - 12</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Amount</label>
                        <input type="number" id="fee-amount" placeholder="2400" min="0" class="form-control" required>
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Billing Frequency</label>
                    <select id="fee-frequency" class="form-control" required>
                        ${termNamesOf((getLocalDB() || {}).site_settings).map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}
                        <option value="Per Term">Per Term (every term)</option>
                        <option value="Annual">Annual</option>
                        <option value="Monthly">Monthly</option>
                        <option value="One-Off Registration">One-Off Registration</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Fee Description</label>
                    <textarea id="fee-desc" rows="3" placeholder="Brief details about what this fee covers..." class="form-control" style="resize: none;"></textarea>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem; background: var(--primary-orange);">Save Fee Structure</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitAddFeeStructureForm = async function(event) {
    event.preventDefault();
    const title = document.getElementById('fee-title').value.trim();
    const grade = document.getElementById('fee-grade').value;
    const amount = parseFloat(document.getElementById('fee-amount').value);
    const frequency = document.getElementById('fee-frequency').value;
    const description = document.getElementById('fee-desc').value.trim();

    showToast("Publishing fee structure...", "info");
    const feeSaved = await dbService.addFeeStructure({
        title,
        grade,
        amount,
        frequency,
        description
    });
    if (!feeSaved) return;
    showToast("Fee structure added successfully!", "success");
    closeUserModal();
    adminDashboardView('fees');
};

window.clearFeeStructuresFlow = async function() {
    if (!confirm("Remove ALL fee structures so you can add new ones?\n\nInvoices and payments are NOT affected.")) return;
    showToast("Clearing fee structures...", "info");
    const ok = await dbService.clearFeeStructures();
    if (ok) showToast("All fee structures cleared. You can add your new fees now.", "success");
    adminDashboardView('fees');
};

window.clearUnpaidInvoicesFlow = async function() {
    if (!confirm("Delete ALL UNPAID invoices?\n\nPaid invoices and receipts are kept. This cannot be undone.")) return;
    showToast("Clearing unpaid invoices...", "info");
    const ok = await dbService.clearUnpaidInvoices();
    if (ok) showToast("Unpaid invoices cleared.", "success");
    adminDashboardView('fees');
};

window.deleteFeeStructureFlow = async function(id) {
    if (confirm("Are you sure you want to delete this fee structure?")) {
        await dbService.deleteFeeStructure(id);
        showToast("Fee structure removed.", "info");
        adminDashboardView('fees');
    }
};

window.openUpdateStudentBalanceModal = async function(username) {
    const students = (await dbService.getAllUsers() || []).filter(isActiveStudent);
    const studentObj = students.find(u => u.username === username) || students[0];

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    const currentPaid = studentObj ? (studentObj.amountPaid || 0) : 0;
    const currentOwed = studentObj ? (studentObj.amountOwed || 0) : 0;

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-edit" style="color: var(--primary-blue);"></i> Update Student Paid & Owed Amounts</h3>
            <form onsubmit="submitUpdateStudentBalanceForm(event)">
                <div class="form-group">
                    <label class="form-label">Student Account</label>
                    <select id="bal-student" class="form-control" style="font-family: var(--font-main);" required onchange="onStudentBalanceSelectChange(this.value)">
                        ${students.map(s => `<option value="${s.username}" ${studentObj && s.username === studentObj.username ? 'selected' : ''}>${s.name} (${s.title || 'Student'})</option>`).join('')}
                    </select>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Amount Paid (R)</label>
                        <input type="number" id="bal-paid" value="${currentPaid}" min="0" step="10" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Amount Owed (R)</label>
                        <input type="number" id="bal-owed" value="${currentOwed}" min="0" step="10" class="form-control" required>
                    </div>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Update Student Account Balance</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.onStudentBalanceSelectChange = async function(username) {
    const studentObj = ((await dbService.getAllUsers()) || []).find(u => u.username === username);
    if (studentObj) {
        document.getElementById('bal-paid').value = studentObj.amountPaid || 0;
        document.getElementById('bal-owed').value = studentObj.amountOwed || 0;
    }
};

window.submitUpdateStudentBalanceForm = async function(event) {
    event.preventDefault();
    const studentUsername = document.getElementById('bal-student').value;
    const paidAmount = document.getElementById('bal-paid').value;
    const owedAmount = document.getElementById('bal-owed').value;

    showToast("Updating student balance...", "info");
    await dbService.updateStudentBalance(studentUsername, paidAmount, owedAmount);
    showToast("Student financial balance updated successfully!", "success");
    closeUserModal();
    adminDashboardView('fees');
};

window.sendMessageFromParent = function(sender) { return sendRoleMessage(sender, 'parentMessageRecipient', 'parentMessageInput', () => parentDashboardView('messages')); };

window.openIssueInvoiceModal = async function() {
    const students = ((await dbService.getAllUsers()) || []).filter(isActiveStudent);

    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-file-invoice-dollar" style="color: var(--primary-orange);"></i> Issue New Tuition Invoice</h3>
            <form onsubmit="submitIssueInvoiceForm(event)">
                <div class="form-group">
                    <label class="form-label">Select Student</label>
                    <select id="inv-student" class="form-control" style="font-family: var(--font-main);" required>
                        ${students.map(s => `<option value="${s.username}">${s.name} (${s.title || 'Student'})</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Item / Billed Description</label>
                    <input type="text" id="inv-item" placeholder="e.g. Term 3 Academy Tuition" class="form-control" required>
                </div>
                <div class="form-grid">
                    <div class="form-group">
                        <label class="form-label">Amount</label>
                        <input type="number" id="inv-amount" placeholder="2400" min="10" class="form-control" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Payment Due Date</label>
                        <input type="date" id="inv-duedate" class="form-control" required>
                    </div>
                </div>
                <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.8rem;">Issue Invoice to Student Profile</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.submitIssueInvoiceForm = async function(event) {
    event.preventDefault();
    const studentUsername = document.getElementById('inv-student').value;
    const item = document.getElementById('inv-item').value.trim();
    const amount = parseInt(document.getElementById('inv-amount').value);
    const dueDateVal = document.getElementById('inv-duedate').value;

    const studentObj = ((await dbService.getAllUsers()) || []).find(u => u.username === studentUsername);

    const dateObj = new Date(dueDateVal);
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const formattedDueDate = `${months[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;

    showToast("Generating student tuition invoice...", "info");
    const savedInvoice = await dbService.addInvoice({
        student: studentUsername,
        studentName: studentObj ? studentObj.name : studentUsername,
        item: item,
        amount: amount,
        dueDate: formattedDueDate
    });
    if (!savedInvoice) return;
    showToast("Invoice issued successfully!", "success");
    closeUserModal();
    adminDashboardView('fees');
};

// Interactive Student / Parent Payment Gateway Modal
window.openPaymentModal = function(invoiceNo, amount, itemTitle) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 540px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <h3 class="modal-title"><i class="fas fa-shield-alt" style="color: var(--primary-green);"></i> Secure Fee Payment Gateway</h3>
            <p style="color: var(--gray); font-size: 0.85rem; margin-bottom: 1rem;">Invoice: <strong>${invoiceNo}</strong> | Item: <strong>${itemTitle}</strong></p>
            <div style="background: rgba(26, 140, 61, 0.08); padding: 0.75rem 1rem; border-radius: 8px; font-weight: 700; color: var(--primary-green); font-size: 1.25rem; margin-bottom: 1.5rem; text-align: center;">
                Total Due: ${formatMoney(amount)}
            </div>

            <label class="form-label" style="font-weight: 700;">Select Payment Method:</label>
            <div class="payment-methods-grid">
                <div class="payment-method-card selected" id="pm-card" onclick="selectPaymentMethod('card')">
                    <i class="fas fa-credit-card"></i>
                    <h5>Card Payment</h5>
                </div>
                <div class="payment-method-card" id="pm-eft" onclick="selectPaymentMethod('eft')">
                    <i class="fas fa-university"></i>
                    <h5>Instant EFT / Ozow</h5>
                </div>
                <div class="payment-method-card" id="pm-bank" onclick="selectPaymentMethod('bank')">
                    <i class="fas fa-file-invoice"></i>
                    <h5>Direct Deposit</h5>
                </div>
                <div class="payment-method-card" id="pm-cash" onclick="selectPaymentMethod('cash')">
                    <i class="fas fa-money-bill-wave"></i>
                    <h5>Cash at Campus</h5>
                </div>
            </div>

            <form onsubmit="submitPaymentGatewayFlow(event, '${invoiceNo}')">
                <div id="payment-details-container">
                    <div style="display: flex; flex-direction: column; gap: 0.75rem;">
                        <div class="form-group">
                            <label class="form-label">Cardholder Name</label>
                            <input type="text" placeholder="Full name" class="form-control" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Card Number</label>
                            <input type="text" placeholder="4532 •••• •••• 8912" maxlength="19" class="form-control" required>
                        </div>
                        <div class="form-grid">
                            <div class="form-group">
                                <label class="form-label">Expiry (MM/YY)</label>
                                <input type="text" placeholder="08/28" maxlength="5" class="form-control" required>
                            </div>
                            <div class="form-group">
                                <label class="form-label">CVV Security Code</label>
                                <input type="password" placeholder="321" maxlength="4" class="form-control" required>
                            </div>
                        </div>
                    </div>
                </div>
                <input type="hidden" id="selectedPaymentMethod" value="Credit / Debit Card">
                <button type="submit" id="payGatewaySubmitBtn" class="btn btn-primary" style="width: 100%; margin-top: 1.5rem; padding: 0.85rem; background: var(--primary-green);">Authorize Payment (${formatMoney(amount)})</button>
            </form>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

window.selectPaymentMethod = async function(method) {
    document.querySelectorAll('.payment-method-card').forEach(c => c.classList.remove('selected'));
    const container = document.getElementById('payment-details-container');
    const methodInput = document.getElementById('selectedPaymentMethod');

    const paymentMethods = await dbService.getPaymentMethods();

    if (method === 'card') {
        document.getElementById('pm-card').classList.add('selected');
        methodInput.value = 'Credit / Debit Card';
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 0.75rem;">
                <div class="form-group"><label class="form-label">Cardholder Name</label><input type="text" placeholder="Full name" class="form-control" required></div>
                <div class="form-group"><label class="form-label">Card Number</label><input type="text" placeholder="4532 •••• •••• 8912" class="form-control" required></div>
                <div class="form-grid">
                    <div class="form-group"><label class="form-label">Expiry (MM/YY)</label><input type="text" placeholder="08/28" class="form-control" required></div>
                    <div class="form-group"><label class="form-label">CVV</label><input type="password" placeholder="321" class="form-control" required></div>
                </div>
            </div>
        `;
    } else if (method === 'eft') {
        document.getElementById('pm-eft').classList.add('selected');
        methodInput.value = 'Instant Bank EFT';
        container.innerHTML = `
            <div style="background: var(--light-bg); padding: 1rem; border-radius: 8px;">
                <p style="font-size: 0.85rem; color: var(--gray); margin-bottom: 0.75rem;">Select your banking institution for instant EFT authorization:</p>
                <select class="form-control" style="font-family: var(--font-main);">
                    ${paymentMethods.map(pm => `<option value="${pm.bankName}">${pm.name} (${pm.bankName})</option>`).join('')}
                </select>
            </div>
        `;
    } else if (method === 'bank') {
        document.getElementById('pm-bank').classList.add('selected');
        methodInput.value = 'Direct Bank Deposit';
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 0.75rem;">
                <p style="font-size: 0.85rem; color: var(--gray); margin: 0;">Official Academy Bank Account Options:</p>
                ${paymentMethods.map(pm => `
                    <div style="background: #f8f9fa; border-left: 4px solid var(--primary-blue); padding: 0.85rem; border-radius: 6px; font-size: 0.85rem;">
                        <strong style="color: var(--primary-blue); display: block; margin-bottom: 0.25rem;">${pm.name}</strong>
                        <div>Account Holder: <strong>${pm.accountName || APP_CONFIG.SCHOOL_NAME}</strong></div>
                        <div>Bank: <strong>${pm.bankName}</strong> | Account No: <strong>${pm.accountNumber}</strong></div>
                        <div>Branch Code: <strong>${pm.branchCode || '-'}</strong> (${pm.accountType || 'Cheque'})</div>
                        <div style="color: var(--primary-orange); font-weight: 700; margin-top: 0.25rem;">Ref: ${pm.refFormat || 'Student ID'}</div>
                    </div>
                `).join('')}
            </div>
        `;
    } else if (method === 'cash') {
        document.getElementById('pm-cash').classList.add('selected');
        methodInput.value = 'Cash at Campus Bursar';
        container.innerHTML = `
            <div style="background: #fff3cd; color: #856404; padding: 1rem; border-radius: 8px; font-size: 0.85rem; border-left: 4px solid #ffc107;">
                <i class="fas fa-info-circle"></i> Present your Invoice number at the campus finance desk to obtain your official cash receipt.
            </div>
        `;
    }
};

window.submitPaymentGatewayFlow = async function(event, invoiceNo) {
    event.preventDefault();
    const btn = document.getElementById('payGatewaySubmitBtn');
    const method = document.getElementById('selectedPaymentMethod').value;

    if (isFirebaseConfigured && method === 'Credit / Debit Card') {
        showToast("Online card payment is not switched on yet. Please pay by bank deposit or cash, then submit here.", "error");
        return;
    }

    btn.innerText = "Submitting...";
    btn.disabled = true;
    const session = getLocalSession() || {};
    const uid = session.uid || session.username;
    const myInvoices = session.role === 'parent' ? await dbService.getParentInvoices(uid) : await dbService.getInvoices(uid);
    const invoice = myInvoices.find(i => i.invoiceNo === invoiceNo);
    if (!invoice) {
        showToast("Invoice not found.", "error");
        btn.innerText = "Submit"; btn.disabled = false;
        return;
    }

    const result = await dbService.submitPaymentClaim(invoice, method, invoice.student || uid);
    if (!result) { btn.innerText = "Submit"; btn.disabled = false; return; }

    closeUserModal();
    if (result.pending) {
        showToast("Payment submitted. The finance office will confirm it and your invoice will then show as PAID.", "success");
    } else {
        showToast("Payment Processed Successfully!", "success");
        if (result.receipt) showReceiptModal(result.receipt);
    }
    router();
};

window.showReceiptModal = function(receipt) {
    let overlay = document.getElementById('user-modal-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'user-modal-overlay';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
    }

    overlay.innerHTML = `
        <div class="modal-card" style="max-width: 480px;">
            <button class="modal-close" onclick="closeUserModal()"><i class="fas fa-times"></i></button>
            <div style="text-align: center; color: var(--primary-green); margin-bottom: 0.5rem;">
                <i class="fas fa-check-circle" style="font-size: 3rem;"></i>
                <h3 style="color: var(--primary-blue); font-weight: 700; margin-top: 0.5rem;">Payment Receipt</h3>
            </div>

            <div class="receipt-box">
                <div class="receipt-header">
                    <strong style="font-size: 1.1rem;">LEFA LEROTHOLI TUTORIALS</strong><br>
                    <span style="font-size: 0.8rem;">${escapeHtml(APP_CONFIG.SCHOOL_MOTTO)} - Official Bursar Receipt</span>
                </div>
                <p><strong>Receipt No:</strong> ${receipt.receiptNo}</p>
                <p><strong>Invoice Ref:</strong> ${receipt.invoiceNo}</p>
                <p><strong>Student:</strong> ${receipt.student.toUpperCase()}</p>
                <p><strong>Payment Method:</strong> ${receipt.method}</p>
                <p><strong>Transaction Ref:</strong> ${receipt.ref}</p>
                <p><strong>Date Paid:</strong> ${receipt.date}</p>
                <div style="border-top: 1px dashed #aaa; margin-top: 0.75rem; padding-top: 0.75rem; text-align: right; font-size: 1.1rem; font-weight: 800; color: var(--primary-blue);">
                    Amount Received: ${formatMoney(receipt.amount)}
                </div>
            </div>

            <div style="margin-top: 1.5rem; display: flex; gap: 1rem;">
                <button onclick="window.print()" class="btn btn-secondary" style="flex: 1;"><i class="fas fa-print"></i> Print Receipt</button>
                <button onclick="closeUserModal()" class="btn btn-primary" style="flex: 1; background: var(--primary-blue);">Done</button>
            </div>
        </div>
    `;

    setTimeout(() => overlay.classList.add('active'), 50);
};

// ====================================
// CENTRAL CONTROLLERS & SHARED INITIALIZERS
// ====================================

function bindLogoutBtn() {
    const btn = document.getElementById('logoutBtn');
    if (btn) {
        btn.addEventListener('click', () => {
            showToast("Signing out of secure portal...", "info");
            clearLocalSession();
            
            if (isFirebaseConfigured && auth) {
                auth.signOut().then(() => {
                    window.location.hash = '#/login';
                });
            } else {
                setTimeout(() => {
                    window.location.hash = '#/login';
                }, 800);
            }
        });
    }
}

function setContactLine(id, text, withLink) {
    const el = document.getElementById(id);
    if (!el) return;
    const v = el.querySelector('.v');
    if (text) {
        if (v) v.textContent = text;
        el.hidden = false;
    } else {
        el.hidden = true;
    }
}

function applySiteSettingsToFooter() {
    const yearEl = document.getElementById('footer-year');
    if (yearEl) yearEl.innerText = new Date().getFullYear();

    dbService.getSiteSettings().then(async settings => {
        applyBrandFromSettings(settings);
        const email = settings.email || await dbService.getContactEmail();
        const phone = settings.phone || await dbService.getContactPhone();

        const nameEl = document.getElementById('footer-school-name');
        const taglineEl = document.getElementById('footer-tagline');
        const copyNameEl = document.getElementById('footer-copy-name');
        if (nameEl && settings.school_name) nameEl.innerText = settings.school_name;
        if (taglineEl && settings.tagline) taglineEl.innerText = settings.tagline;
        if (copyNameEl && settings.school_name) copyNameEl.innerText = settings.school_name;

        setContactLine('footer-contact-address', settings.address);
        setContactLine('footer-contact-phone', phone);
        setContactLine('footer-contact-email', email);
        setContactLine('topbar-phone', phone);
        setContactLine('topbar-email', email);

        const ctaH = document.querySelector('#cta-band h2'), ctaB = document.querySelector('#cta-band .cta-btn');
        if (ctaH) ctaH.textContent = pageRaw(settings, 'cta_text');
        if (ctaB) { const ic = ctaB.querySelector('i'); ctaB.textContent = pageRaw(settings, 'cta_btn') + ' '; if (ic) ctaB.appendChild(ic); }

        const soc = document.getElementById('footer-socials');
        if (soc) {
            soc.textContent = '';
            SOCIAL_LINKS.forEach(sl => {
                const href = socialHref(sl.k, settings[sl.k]);
                if (!href) return;
                const a = document.createElement('a');
                a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.setAttribute('aria-label', sl.label); a.title = sl.label;
                a.innerHTML = '<i class="fa-brands ' + sl.icon + '"></i>';
                soc.appendChild(a);
            });
            soc.hidden = !soc.children.length;
        }
    });
}

// Scrolling "Notices" bar under the menu, fed by the announcements the admin publishes
async function renderNoticeTicker() {
    const bar = document.getElementById('notice-bar');
    const track = document.getElementById('notice-marquee');
    if (!bar || !track) return;
    let list = [];
    try { list = await dbService.getAnnouncements(); } catch (e) { list = []; }
    list = (list || []).filter(a => a && a.title).slice(0, 8);
    if (list.length === 0) { bar.hidden = true; return; }
    const group = list.map(a => `<a class="notice-item" href="#/news">${escapeHtml(a.title)}</a><span class="notice-sep"><i class="fas fa-circle" style="font-size:0.4rem;vertical-align:middle;"></i></span>`).join('');
    const half = group.repeat(3);
    track.innerHTML = half + half;
    track.style.setProperty('--notice-dur', Math.max(30, list.length * 12) + 's');
    bar.hidden = false;
}


// ====================================
// ADMIN: SITE LOOK & TEXT (colours, pictures, social links, page headings and button labels)
// ====================================
function readSiteImage(file, maxSide, maxBytes, keepPng) {
    return new Promise((resolve, reject) => {
        if (!file || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) return reject(new Error('Please choose a JPG or PNG picture.'));
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read that picture.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('That picture could not be opened.'));
            img.onload = () => {
                const r = Math.min(1, maxSide / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * r)), h = Math.max(1, Math.round(img.height * r));
                const c = document.createElement('canvas'); c.width = w; c.height = h;
                const ctx = c.getContext('2d');
                const png = keepPng && /png/i.test(file.type);
                if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
                ctx.drawImage(img, 0, 0, w, h);
                let out, q = 0.82;
                if (png) { out = c.toDataURL('image/png'); if (out.length * 0.75 > maxBytes) out = c.toDataURL('image/jpeg', 0.85); }
                else { out = c.toDataURL('image/jpeg', q); while (out.length * 0.75 > maxBytes && q > 0.35) { q -= 0.08; out = c.toDataURL('image/jpeg', q); } }
                if (out.length * 0.75 > maxBytes) return reject(new Error('That picture is still too large after shrinking. Please choose a smaller one.'));
                resolve(out);
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

window.__hooks.adminLook = async function (el) {
    const st = await dbService.getSiteSettings(true);
    const imgs = {};
    for (const k of ['logo', 'hero', 'principal']) imgs[k] = st['has_' + k] ? await dbService.getSiteImage(k) : '';
    const DEF_P = '#1b365d', DEF_A = '#f26522';
    const groups = [...new Set(PAGE_TEXT.map(x => x.g))];
    const imgSlots = [
        { k: 'logo', title: 'School logo', note: 'Shown in the menu, footer and browser tab. A square PNG or JPG works best.', side: 400, bytes: 150 * 1024, png: true, fit: 'contain' },
        { k: 'hero', title: 'Home page main photo', note: 'The large picture behind the home page heading. Leave empty to use your newest gallery photo.', side: 1800, bytes: 520 * 1024, png: false, fit: 'cover' },
        { k: 'principal', title: 'Principal photo', note: 'Shown beside the principal\'s message on the About page. Leave empty to use the logo.', side: 600, bytes: 150 * 1024, png: false, fit: 'cover' }
    ];
    const lbl = 'font-size: 0.8rem; font-weight: 700; color: var(--gray);';
    el.innerHTML = `
        <div class="card" style="background: white; padding: 2rem; border-radius: 12px; box-shadow: var(--shadow); max-width: 980px;">
            <h3 style="color: var(--primary-blue); font-size: 1.25rem; margin: 0 0 0.35rem;"><i class="fas fa-palette" style="color: var(--primary-orange);"></i> Site Look &amp; Text</h3>
            <p style="color: var(--gray); font-size: 0.9rem; margin: 0 0 1.5rem;">Change colours, pictures, social links and the wording of headings and buttons. Anything you leave empty keeps its normal wording. Changes appear for visitors within about 15 seconds of saving.</p>

            <h4 style="color: var(--primary-blue); margin: 0 0 0.75rem;">Pictures</h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 1rem; margin-bottom: 1.75rem;">
                ${imgSlots.map(s => `
                <div style="border: 1px solid var(--light-gray); border-radius: 10px; padding: 1rem;">
                    <strong style="color: var(--primary-blue);">${s.title}</strong>
                    <p style="color: var(--gray); font-size: 0.8rem; margin: 0.25rem 0 0.75rem;">${s.note}</p>
                    <div id="lookPrev_${s.k}" style="height: 120px; border-radius: 8px; background: var(--light-gray) center / ${s.fit} no-repeat; ${imgs[s.k] ? `background-image: url('${imgs[s.k]}');` : ''} display: flex; align-items: center; justify-content: center; color: var(--gray); font-size: 0.8rem;">${imgs[s.k] ? '' : 'Using the default'}</div>
                    <div style="display: flex; gap: 0.5rem; margin-top: 0.75rem; flex-wrap: wrap;">
                        <label class="btn btn-secondary" style="padding: 0.45rem 0.9rem; font-size: 0.8rem; cursor: pointer; margin: 0;"><i class="fas fa-upload"></i> Upload<input type="file" accept="image/png,image/jpeg,image/webp" data-lookimg="${s.k}" style="display: none;"></label>
                        <button type="button" class="btn btn-secondary" data-lookclear="${s.k}" style="padding: 0.45rem 0.9rem; font-size: 0.8rem;"><i class="fas fa-trash"></i> Remove</button>
                    </div>
                </div>`).join('')}
            </div>

            <h4 style="color: var(--primary-blue); margin: 0 0 0.75rem;">Colours</h4>
            <div style="display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: flex-end; margin-bottom: 1.75rem;">
                <div><div style="${lbl}">Main colour (menu, headings, footer)</div><input type="color" id="lookColorPrimary" value="${HEX_COLOUR.test(st.color_primary || '') ? st.color_primary : DEF_P}" style="width: 90px; height: 42px; padding: 2px; cursor: pointer;"></div>
                <div><div style="${lbl}">Accent colour (buttons, highlights)</div><input type="color" id="lookColorAccent" value="${HEX_COLOUR.test(st.color_accent || '') ? st.color_accent : DEF_A}" style="width: 90px; height: 42px; padding: 2px; cursor: pointer;"></div>
                <button type="button" class="btn btn-secondary" id="lookColorReset" style="padding: 0.6rem 1rem; font-size: 0.85rem;"><i class="fas fa-rotate-left"></i> Use original colours</button>
            </div>

            <h4 style="color: var(--primary-blue); margin: 0 0 0.75rem;">Social links (shown in the footer when filled in)</h4>
            <div class="form-grid" style="margin-bottom: 1.75rem;">
                ${SOCIAL_LINKS.map(sl => `<div class="form-group"><label class="form-label"><i class="fa-brands ${sl.icon}"></i> ${sl.label}</label><input type="text" class="form-control" data-looksocial="${sl.k}" value="${escapeHtml(st[sl.k] || '')}" placeholder="${escapeHtml(sl.ph)}"></div>`).join('')}
            </div>

            ${groups.map(g => `
                <h4 style="color: var(--primary-blue); margin: 1.5rem 0 0.75rem; border-top: 2px solid var(--light-gray); padding-top: 1rem;">${escapeHtml(g)}</h4>
                <div class="form-grid">
                    ${PAGE_TEXT.filter(x => x.g === g).map(x => {
                        const long = x.d.length > 70;
                        const val = (st.page_text && st.page_text[x.k]) || '';
                        return `<div class="form-group" ${long ? 'style="grid-column: 1 / -1;"' : ''}><label class="form-label">${escapeHtml(x.l)}</label>${long
                            ? `<textarea rows="2" class="form-control" data-lookpt="${x.k}" placeholder="${escapeHtml(x.d)}" style="resize: vertical;">${escapeHtml(val)}</textarea>`
                            : `<input type="text" class="form-control" data-lookpt="${x.k}" value="${escapeHtml(val)}" placeholder="${escapeHtml(x.d)}">`}</div>`;
                    }).join('')}
                </div>`).join('')}

            <div style="display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1.5rem;">
                <button type="button" class="btn btn-primary" id="lookSaveBtn" style="padding: 0.85rem 2rem; background: var(--primary-green);"><i class="fas fa-save"></i> Save Look &amp; Text</button>
                <button type="button" class="btn btn-secondary" id="lookResetTextBtn" style="padding: 0.85rem 1.5rem;"><i class="fas fa-rotate-left"></i> Clear all text changes</button>
            </div>
        </div>`;

    const cp = el.querySelector('#lookColorPrimary'), ca = el.querySelector('#lookColorAccent');
    const live = () => {
        const rs = document.documentElement.style;
        rs.setProperty('--primary-blue', cp.value); rs.setProperty('--navy', cp.value);
        rs.setProperty('--primary-orange', ca.value); rs.setProperty('--accent', ca.value);
    };
    cp.addEventListener('input', live); ca.addEventListener('input', live);
    el.querySelector('#lookColorReset').addEventListener('click', () => { cp.value = DEF_P; ca.value = DEF_A; live(); });

    const setPrev = (k, url) => {
        const p = el.querySelector('#lookPrev_' + k); if (!p) return;
        p.style.backgroundImage = url ? "url('" + url + "')" : 'none';
        p.textContent = url ? '' : 'Using the default';
    };
    el.querySelectorAll('[data-lookimg]').forEach(inp => inp.addEventListener('change', async () => {
        const k = inp.dataset.lookimg, slot = imgSlots.find(s => s.k === k), f = inp.files && inp.files[0];
        if (!f) return;
        try {
            showToast('Processing picture...', 'info');
            const data = await readSiteImage(f, slot.side, slot.bytes, slot.png);
            if (!(await dbService.setSiteImage(k, data))) return;
            await dbService.updateSiteSettings({ ['has_' + k]: true });
            setPrev(k, data);
            showToast(slot.title + ' updated.', 'success');
            if (k === 'logo') applySiteLogo({ has_logo: true });
        } catch (e) { showToast(e.message || 'Could not use that picture.', 'error'); }
        inp.value = '';
    }));
    el.querySelectorAll('[data-lookclear]').forEach(btn => btn.addEventListener('click', async () => {
        const k = btn.dataset.lookclear;
        await dbService.clearSiteImage(k);
        await dbService.updateSiteSettings({ ['has_' + k]: false });
        setPrev(k, '');
        showToast('Picture removed. The default is used again.', 'success');
        if (k === 'logo') { const n = document.getElementById('nav-logo'), f = document.getElementById('footer-logo'); if (n) n.src = 'images/logo.jpg'; if (f) f.src = 'images/logo.jpg'; }
    }));
    el.querySelector('#lookResetTextBtn').addEventListener('click', () => {
        el.querySelectorAll('[data-lookpt]').forEach(i => { i.value = ''; });
        showToast('Fields cleared. Press Save to apply.', 'info');
    });
    el.querySelector('#lookSaveBtn').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const page_text = {};
        el.querySelectorAll('[data-lookpt]').forEach(i => {
            const v = i.value.trim();
            if (v && v !== PAGE_TEXT_DEFAULTS[i.dataset.lookpt]) page_text[i.dataset.lookpt] = v;
        });
        const patch = {
            page_text,
            color_primary: cp.value.toLowerCase() === DEF_P ? '' : cp.value,
            color_accent: ca.value.toLowerCase() === DEF_A ? '' : ca.value
        };
        let bad = '';
        el.querySelectorAll('[data-looksocial]').forEach(i => {
            const k = i.dataset.looksocial !== undefined ? i.dataset.looksocial : i.dataset.lookSocial;
            const v = i.value.trim();
            if (v && !socialHref(k, v)) bad = (SOCIAL_LINKS.find(s => s.k === k) || {}).label || k;
            patch[k] = v;
        });
        if (bad) return showToast(bad + ': please enter a full web address starting with https:// (WhatsApp: digits only).', 'error');
        btn.disabled = true;
        const ok = await dbService.updateSiteSettings(patch);
        btn.disabled = false;
        if (ok) { showToast('Saved. Visitors will see the changes shortly.', 'success'); applySiteSettingsToFooter(); }
    });
};

// Home page carousel: arrows, dots, swipe, and automatic change every 7 seconds.
// One timer for the whole app; it does nothing when the carousel is not on screen, and stops while it is hovered or focused.
(function () {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function go(box, n) {
        const slides = box.querySelectorAll('.hero-car-slide'), dots = box.querySelectorAll('.hero-car-dot');
        if (slides.length < 2) return;
        let cur = Array.prototype.findIndex.call(slides, s => s.classList.contains('is-on'));
        if (cur < 0) cur = 0;
        const next = ((n % slides.length) + slides.length) % slides.length;
        slides[cur].classList.remove('is-on'); slides[cur].setAttribute('aria-hidden', 'true');
        slides[next].classList.add('is-on'); slides[next].setAttribute('aria-hidden', 'false');
        dots.forEach((d, i) => d.classList.toggle('is-on', i === next));
        box.dataset.cur = String(next);
    }
    function cur(box) { return parseInt(box.dataset.cur || '0', 10); }
    document.addEventListener('click', e => {
        const btn = e.target.closest && e.target.closest('[data-car]');
        if (!btn) return;
        const box = btn.closest('#hero-car'); if (!box) return;
        const v = btn.dataset.car;
        go(box, v === 'next' ? cur(box) + 1 : v === 'prev' ? cur(box) - 1 : parseInt(v, 10));
        box.dataset.hold = String(Date.now());
    });
    let x0 = null;
    document.addEventListener('touchstart', e => { const box = e.target.closest && e.target.closest('#hero-car'); x0 = box ? e.touches[0].clientX : null; }, { passive: true });
    document.addEventListener('touchend', e => {
        if (x0 === null) return;
        const box = document.getElementById('hero-car'); const dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (box && Math.abs(dx) > 45) { go(box, cur(box) + (dx < 0 ? 1 : -1)); box.dataset.hold = String(Date.now()); }
    }, { passive: true });
    if (reduce) return;
    setInterval(() => {
        if (document.hidden) return;
        const box = document.getElementById('hero-car');
        if (!box || box.matches(':hover') || box.contains(document.activeElement)) return;
        if (Date.now() - parseInt(box.dataset.hold || '0', 10) < 9000) return;
        go(box, cur(box) + 1);
    }, 7000);
})();

// Routing Navigation core
function router() {
    let hash = window.location.hash.slice(1);
    if (!hash || hash === '') hash = '/';

    const navbar = document.getElementById('navbar');
    const footer = document.querySelector('.footer');
    
    // Hide footer and navbar when rendering inside admin/teacher/student/parent dashboard
    const onDashboard = hash.startsWith('/dashboard');
    document.querySelectorAll('.public-only').forEach(el => { el.style.display = onDashboard ? 'none' : ''; });
    if (onDashboard) {
        if (navbar) navbar.style.display = 'none';
        if (footer) footer.style.display = 'none';
    } else {
        if (navbar) navbar.style.display = 'block';
        if (footer) footer.style.display = 'block';
        applySiteSettingsToFooter();
        renderNoticeTicker();
    }

    // Going to a different page: remove the previous page at once so it can never show while the new one loads
    if (appContainer && window.__lastRoute !== hash) appContainer.innerHTML = '';
    window.__lastRoute = hash;

    const viewFunc = routes[hash];
    if (viewFunc) {
        viewFunc();
    } else {
        render(`
            <div class="section text-center" style="padding: 6rem 2rem; text-align: center;">
                <h2 style="font-size: 2.5rem; color: var(--primary-blue); margin-bottom: 1rem;"><i class="fas fa-exclamation-triangle" style="color: var(--primary-orange);"></i> 404 - View Not Found</h2>
                <p style="color: var(--gray); margin-bottom: 2rem;">The page you are looking for has been moved or doesn't exist.</p>
                <a href="#/" class="btn btn-primary">Return Home</a>
            </div>
        `);
    }
    window.scrollTo(0, 0);
}

// Bind load hooks
window.addEventListener('hashchange', router);

// Enhanced Mobile Navbar Toggle Listener & Responsive Navigation
document.addEventListener('DOMContentLoaded', () => {
    const mobileBtn = document.getElementById('mobile-menu-btn');
    const navMenu = document.getElementById('nav-links-menu');
    if (mobileBtn && navMenu) {
        mobileBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isActive = navMenu.classList.toggle('active');
            mobileBtn.setAttribute('aria-expanded', isActive ? 'true' : 'false');
        });
        navMenu.querySelectorAll('a').forEach(a => {
            a.addEventListener('click', () => {
                navMenu.classList.remove('active');
                mobileBtn.setAttribute('aria-expanded', 'false');
            });
        });
        document.addEventListener('click', (e) => {
            if (!navMenu.contains(e.target) && !mobileBtn.contains(e.target)) {
                navMenu.classList.remove('active');
                mobileBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }
});
window.addEventListener('load', () => {
    // Warm up the local storage seed database
    getLocalDB();
    router();
});

// Setup mobile collapsible nav menu
document.addEventListener('DOMContentLoaded', () => {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const navLinks = document.querySelector('.nav-links');
    if (menuBtn && navLinks) {
        menuBtn.addEventListener('click', () => {
            const currentDisplay = window.getComputedStyle(navLinks).display;
            if (currentDisplay === 'none') {
                navLinks.style.display = 'flex';
                navLinks.style.flexDirection = 'column';
                navLinks.style.position = 'absolute';
                navLinks.style.top = '100%';
                navLinks.style.left = '0';
                navLinks.style.width = '100%';
                navLinks.style.background = 'white';
                navLinks.style.padding = '1rem';
                navLinks.style.boxShadow = 'var(--shadow)';
            } else {
                navLinks.style.display = 'none';
            }
        });
    }
});

// ====================================
// DARK MODE LOGIC
// ====================================
document.addEventListener('DOMContentLoaded', () => {
    const themeToggleBtn = document.getElementById('theme-toggle');
    const isDarkMode = safeStorage.getItem('lefa_dark_mode') === 'true';
    
    if (isDarkMode) {
        document.body.classList.add('dark-mode');
        if (themeToggleBtn) {
            themeToggleBtn.innerHTML = '<i class="fas fa-sun"></i>';
        }
    }
    
    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            document.body.classList.toggle('dark-mode');
            const isDark = document.body.classList.contains('dark-mode');
            safeStorage.setItem('lefa_dark_mode', isDark);
            themeToggleBtn.innerHTML = isDark ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
        });
    }
});
