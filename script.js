// ===== GLOBAL STATE =====
let students = [];
let attendance = {};
let user = null;
let lastMarkedStudents = new Set();
let isPaused = false;

let trendChart = null;
let gaugeChart = null;
let sessionLocked = false;
let currentQR = null;

const API_URL = "http://localhost:5000";

// SESSION STATE
let activeSession = localStorage.getItem("activeSession");
let sessionEndTime = parseInt(localStorage.getItem("sessionEndTime"));
let timerInterval = null;

window.onload = () => {

  const savedUser = localStorage.getItem("user");

  if(savedUser){
    initApp(JSON.parse(savedUser));
  }

  const savedSession = localStorage.getItem("activeSession");
  const savedEndTime = localStorage.getItem("sessionEndTime");
  currentQR = localStorage.getItem("currentQR");

  if(savedSession && savedEndTime){

    activeSession = savedSession;
    sessionEndTime = parseInt(savedEndTime);

    console.log("Restored session:", activeSession);

    startTimer();
    updateSessionUI();
    updateQRVisibility(); 

    if(currentQR){
  document.getElementById("qrBox").innerHTML =
    `<img src="${currentQR}" width="200" />`;
}
  }
};

// ===== AUTH =====
async function login(){

  const id = document.getElementById("loginId").value;
  const password = document.getElementById("loginPass").value;

  const res = await fetch(`${API_URL}/login`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({ id, password })
  });

  const data = await res.json();

  if(data.error){
    alert(data.error);
    return;
  }

  // ✅ STORE USER
  localStorage.setItem("user", JSON.stringify(data));

  initApp(data);
}

async function signup(){
  const name = document.getElementById("signupName").value;
  const id = document.getElementById("signupId").value;
  const password = document.getElementById("signupPass").value;

  const res = await fetch(`${API_URL}/signup`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({ id, name, password })
  });

  alert(res.ok ? "Signup successful" : "Signup failed");
}


// ===== INIT =====
function initApp(user){

  console.log("INIT APP:", user);

  const auth = document.getElementById("authScreen");
  const teacher = document.getElementById("teacherApp");
  const student = document.getElementById("studentApp");

  if(auth) auth.style.display = "none";
  if(teacher) teacher.style.display = "none";
  if(student) student.style.display = "none";

  if(!user) return;

  if(user.role === "teacher"){
    if(teacher) teacher.style.display = "block";
    loadData();
    startLiveTracking(); // 🔥 FIXED
  } else {
    if(student) student.style.display = "block";
    loadStudentDashboard();
  }
}


// ===== LOAD DATA =====
async function loadData(){
  try{
    const [studentsRes] = await Promise.all([
      fetch(`${API_URL}/students`)
    ]);

    students = await studentsRes.json();
    render();

  } catch(err){
    console.error("Load failed:", err);
  }
}


// ===== MARK =====
async function markSingle(id, status){
  await fetch(`${API_URL}/mark-attendance`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      studentId: id,
      sessionId: activeSession,
      status
    })
  });
}


// ===== RENDER =====
function renderList(list){
  const container = document.getElementById("students");
  if(!container) return;

  container.innerHTML = list.map(s => {
    const e = attendance[s.id] || {};

    let trustClass = "trust-high";
    if(s.trustScore < 50) trustClass = "trust-low";
    else if(s.trustScore < 80) trustClass = "trust-mid";

    return `
      <div class="student-row ${e.flagged ? 'flagged-card' : ''}">
        <div class="left">
          <div class="name">${s.name}</div>

          <div class="meta">
            <span class="trust ${trustClass}">
              ${s.trustScore}%
            </span>

            ${e.flagged ? `
              <span class="flag">⚠ ${e.reasons.join(', ')}</span>
            ` : ''}
          </div>
        </div>

        <div class="actions">
          <button onclick="markSingle('${s.id}','P')" class="btn-present">P</button>
          <button onclick="markSingle('${s.id}','A')" class="btn-absent">A</button>
        </div>
      </div>
    `;
  }).join('');
}

function render(){
  let present = 0;
  let absent = 0;

  students.forEach(s => {
    const e = attendance[s.id];
    if(e?.status === 'P') present++;
    if(e?.status === 'A') absent++;
  });

  const integrity = getIntegrity();

  document.getElementById("present").innerText = present;
  document.getElementById("absent").innerText = absent;
  document.getElementById("integrityScore").innerText = integrity + "%";

  renderList(students);
  renderCharts(integrity);
}


// ===== FILTER =====
function applyFilters(){
  const search = document.getElementById("searchInput")?.value.toLowerCase() || "";
  const filter = document.getElementById("filterSelect")?.value;

  const filtered = students.filter(s => {
    const e = attendance[s.id] || {};

    const matchesSearch = s.name.toLowerCase().includes(search);

    let matchesFilter = true;

    if(filter === "present") matchesFilter = e.status === 'P';
    if(filter === "absent") matchesFilter = e.status === 'A';
    if(filter === "flagged") matchesFilter = e.flagged === true;

    return matchesSearch && matchesFilter;
  });

  renderList(filtered);
}


// ===== INTEGRITY =====
function getIntegrity(){
  const vals = Object.values(attendance);
  if(!vals.length) return 100;

  const clean = vals.filter(v => !v.flagged).length;
  return Math.round((clean / vals.length) * 100);
}


// ===== GENERATE QR =====
function updateQRVisibility() {
  const qrBox = document.getElementById("qrBox");
  const generateBtn = document.getElementById("generateBtn");

  if (activeSession) {
    qrBox.style.display = "block";
    generateBtn.style.display = "none";
  } else {
    qrBox.style.display = "none";
    generateBtn.style.display = "block";
  }
}

async function generateQR() {

  if (activeSession) return;

  const res = await fetch(`${API_URL}/generate-qr`);
  const data = await res.json();
  currentQR = data.qr;

  activeSession = data.sessionId;
  sessionLocked = true;
  localStorage.setItem("activeSession", activeSession);
  localStorage.setItem("currentQR", data.qr);

  sessionEndTime = Date.now() + 3 * 60 * 1000;
  localStorage.setItem("sessionEndTime", sessionEndTime);

  isPaused = false;
  lastMarkedStudents = new Set();

  document.getElementById("qrBox").innerHTML =
    `<img src="${data.qr}" width="200" />`;

  document.getElementById("sessionStatus").innerText = "Session Active";

  updateSessionUI();
  updateQRVisibility();
  startTimer();
}

function ensureQRVisible(){

  const qrBox = document.getElementById("qrBox");

  if(activeSession && !isPaused && currentQR){

  if(qrBox && qrBox.innerHTML.trim() === ""){
    qrBox.innerHTML = `<img src="${currentQR}" width="200" />`;
  }
}
}

// ===== TIMER =====
function startTimer() {

  clearInterval(timerInterval);

  timerInterval = setInterval(() => {

    if (!activeSession) return;

    const remaining = sessionEndTime - Date.now();

    if (remaining <= 0) {
      endSession();
      return;
    }

    const min = Math.floor(remaining / 60000);
    const sec = Math.floor((remaining % 60000) / 1000);

    document.getElementById("timer").innerText =
      `${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;

  }, 1000);
}


// ===== UI CONTROL =====
function updateSessionUI(){

  const controls = document.getElementById("sessionControls");
  const generateBtn = document.getElementById("generateBtn");

  if(!controls || !generateBtn) return;

  if(!activeSession && !sessionLocked){
    generateBtn.style.display = "block";
    controls.innerHTML = "";
    return;
  }

  // hide generate button
  console.log("UI UPDATE → activeSession:", activeSession);
  generateBtn.style.display = "none";

  if(isPaused){
    controls.innerHTML = `
      <button class="btn-success" onclick="resumeSession()">Resume</button>
      <button class="btn-danger" onclick="endSession()">End</button>
    `;
  } else {
    controls.innerHTML = `
      <button class="btn-warning" onclick="togglePause()">Pause</button>
      <button class="btn-danger" onclick="endSession()">End</button>
    `;
  }

  ensureQRVisible();
}


// ===== PAUSE =====
function togglePause(){

  if(!activeSession) return;

  isPaused = true;

  document.getElementById("qrBox").innerHTML = "";
  document.getElementById("sessionStatus").innerText = "⏸ Session paused — QR disabled";

  updateSessionUI();
}


// ===== RESUME (NEW QR, SAME SESSION) =====
async function resumeSession(){

  if (!activeSession) return;

  isPaused = false;

  currentQR = data.qr; 
  const res = await fetch(`${API_URL}/generate-qr?sessionId=${activeSession}`);
  const data = await res.json();

  document.getElementById("qrBox").innerHTML =
    `<img src="${data.qr}" width="200" />`;

  document.getElementById("sessionStatus").innerText = "Session Active";

  updateQRVisibility();
  updateSessionUI();
}


// ===== END =====
function endSession(){

  clearInterval(timerInterval);

  activeSession = null;
  isPaused = false;
  sessionLocked = false;

  localStorage.removeItem("activeSession");
  localStorage.removeItem("sessionEndTime");

  document.getElementById("qrBox").innerHTML = "";
  document.getElementById("timer").innerText = "00:00";
  document.getElementById("sessionStatus").innerText = "Attendance Closed";
  document.getElementById("liveCount").innerText = "0 students marked";

  updateSessionUI();
  updateQRVisibility();
}


// ===== LIVE TRACKING =====
let liveInterval = null;

function startLiveTracking(){
  if(liveInterval) clearInterval(liveInterval);

  liveInterval = setInterval(loadLiveAttendance, 2000);
}

function stopLiveTracking(){
  if(liveInterval) clearInterval(liveInterval);
}

async function loadLiveAttendance() {

  if (!activeSession || isPaused) return;

  const res = await fetch(`${API_URL}/attendance/${activeSession}`);
  const data = await res.json();

  const newSet = new Set();

  data.forEach(e => {

    newSet.add(e.studentId);

    if (!lastMarkedStudents.has(e.studentId)) {
      showPopup(e.studentId, e.status);
    }
  });

  lastMarkedStudents = newSet;

  attendance = {};

  data.forEach(e => {
    attendance[e.studentId] = {
      status: e.status,
      flagged: !!e.flagged,
      reasons: e.reasons ? e.reasons.split(',') : []
    };
  });

  updateStats(data);
  ensureQRVisible();
  renderList(students);
}


// ===== POPUP =====
function showPopup(studentId, status){

  const popup = document.createElement("div");

  popup.className = "live-popup";

  popup.innerText =
    `${studentId} marked ${status === 'P' ? 'Present' : 'Absent'}`;

  document.body.appendChild(popup);

  requestAnimationFrame(() => popup.classList.add("show"));

  setTimeout(() => {
    popup.classList.remove("show");
    setTimeout(() => popup.remove(), 300);
  }, 2000);
}


// ===== STATS =====
function updateStats(data){

  const present = data.filter(e => e.status === 'P').length;

  const liveCountEl = document.getElementById("liveCount");
  const statusEl = document.getElementById("sessionStatus");

  if(liveCountEl){
    liveCountEl.innerText = `${present} students marked`;
  }

  if(activeSession && !isPaused && statusEl){
    statusEl.innerText = "Session Active";
  }
}


// ===== CHARTS =====
function renderCharts(integrity){
  const ctx1 = document.getElementById("trendChart")?.getContext("2d");
  const ctx2 = document.getElementById("gaugeChart")?.getContext("2d");

  if(!ctx1 || !ctx2) return;

  if(trendChart) trendChart.destroy();
  if(gaugeChart) gaugeChart.destroy();

  trendChart = new Chart(ctx1, {
    type: 'line',
    data: {
      labels: ['Mon','Tue','Wed','Thu','Today'],
      datasets: [{
        label: 'Attendance %',
        data: [60, 70, 75, 80, integrity],
        borderColor: '#6c8ef7',
        tension: 0.4
      }]
    }
  });

  gaugeChart = new Chart(ctx2, {
    type: 'doughnut',
    data: {
      datasets: [{
        data: [integrity, 100 - integrity],
        backgroundColor: ['#34d399', '#f87171']
      }]
    },
    options: {
      cutout: '75%',
      plugins: { legend: { display: false } }
    }
  });
}


// ===== LOGOUT =====
function logout(){

  console.log("LOGOUT");

  stopLiveTracking();
  clearInterval(timerInterval);

  localStorage.clear();

  activeSession = null;
  isPaused = false;

  const auth = document.getElementById("authScreen");
  const teacher = document.getElementById("teacherApp");
  const student = document.getElementById("studentApp");

  if(teacher) teacher.style.display = "none";
  if(student) student.style.display = "none";
  if(auth) auth.style.display = "flex";
}


// ===== NAV =====
function switchTab(tab){
  document.getElementById("dashboardTab").style.display =
    tab === "dashboard" ? "block" : "none";

  document.getElementById("attendanceTab").style.display =
    tab === "attendance" ? "block" : "none";
}

//==========loading student data========
async function loadStudentDashboard(){

  const res = await fetch(`${API_URL}/student/${currentUser.id}`);
  const data = await res.json();

  document.getElementById("studentTrust").innerText =
    data.trustScore + "%";

  document.getElementById("todayStatus").innerText =
    data.todayStatus || "Not Marked";

  renderHistory(data.history);
  renderFlags(data.flags);
}

//=====RENDER HISTORY=====
function renderHistory(history){

  const container = document.getElementById("historyList");

  container.innerHTML = history.map(h => `
    <div class="history-row">
      <span>${h.date}</span>
      <span class="${h.status === 'P' ? 'green' : 'red'}">
        ${h.status}
      </span>
    </div>
  `).join('');
}

//=====RENDER FLAGS=====
function renderFlags(flags){

  const box = document.getElementById("flagBox");
  const container = document.getElementById("flagList");

  if(!flags || flags.length === 0){
    box.style.display = "none";
    return;
  }

  box.style.display = "block";

  container.innerHTML = flags.map(f => `
    <div class="flag-item">
      ⚠ ${f}
    </div>
  `).join('');
}

// ===== SEND MANUAL REQUEST =====
async function sendRequest(){

  const reason = document.getElementById("requestReason").value;

  if(!reason){
    alert("Enter a valid reason");
    return;
  }

  const res = await fetch(`${API_URL}/request-attendance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      studentId: currentUser.id,
      reason
    })
  });

  const data = await res.json();

  alert(data.message);
}




