// ===== IMPORTS =====
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// ===== CONNECT =====
const db = new sqlite3.Database(
  path.join(__dirname, 'attendance.db'),
  (err) => {
    if (err) console.error(err.message);
    else console.log('Connected to SQLite DB');
  }
);

// ===== INIT TABLES =====
db.serialize(() => {

  // STUDENTS TABLE
  db.run(`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      name TEXT,
      password TEXT,
      role TEXT DEFAULT 'student',
      trustScore INTEGER DEFAULT 100
    )
  `);

  // ATTENDANCE TABLE
  db.run(`
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      studentId TEXT,
      sessionId TEXT,
      status TEXT,
      ip TEXT,
      device TEXT,
      flagged INTEGER,
      reasons TEXT,
      timestamp TEXT
    )
  `);

});

// ===== SEED STUDENTS (25 ENTRIES) =====
function seedStudents(){
  const students = [];

  for(let i = 1; i <= 25; i++){
    students.push([
      `S${i}`,
      `Student ${i}`,
      "1234", // default password
      "student"
    ]);
  }

  // Add teacher
  students.push(["T1", "Professor", "teacher123", "teacher"]);

  students.forEach(s => {
    db.run(`
      INSERT OR IGNORE INTO students (id, name, password, role)
      VALUES (?, ?, ?, ?)
    `, s);
  });

  console.log("Seeded 25 students + 1 teacher");
}

// Run seed once
seedStudents();

// ===== HELPER FUNCTIONS =====

// 🔹 Get all students
function getAllStudents(callback){
  db.all("SELECT id, name, trustScore FROM students", [], callback);
}

// 🔹 Get student by ID
function getStudent(id, callback){
  db.get("SELECT * FROM students WHERE id = ?", [id], callback);
}

// 🔹 Create new student (signup)
function createStudent({ id, name, password }, callback){
  db.run(`
    INSERT INTO students (id, name, password, role)
    VALUES (?, ?, ?, 'student')
  `, [id, name, password], callback);
}

// 🔹 Validate login
function loginUser({ id, password }, callback){
  db.get(`
    SELECT id, name, role, trustScore
    FROM students
    WHERE id = ? AND password = ?
  `, [id, password], callback);
}

// 🔹 Insert attendance
function insertAttendance(data, callback){
  const {
    studentId,
    sessionId,
    status,
    ip,
    device
  } = data;

  db.run(`
    INSERT INTO attendance 
    (studentId, sessionId, status, ip, device, flagged, reasons, timestamp)
    VALUES (?, ?, ?, ?, ?, 0, '', datetime('now'))
  `, [studentId, sessionId, status, ip, device], callback);
}

// OPTIONAL INDEX (performance)
db.run(`CREATE INDEX IF NOT EXISTS idx_session ON attendance(sessionId)`);

// 🔹 Get attendance by session
function getAttendance(sessionId, callback){
  db.all(`
    SELECT * FROM attendance WHERE sessionId = ?
  `, [sessionId], callback);
}

// 🔹 Update flags
function updateAttendanceFlag(id, flagged, reasons){
  db.run(`
    UPDATE attendance SET flagged = ?, reasons = ?
    WHERE id = ?
  `, [flagged, reasons, id]);
}

// 🔹 Update trust score
function updateTrust(studentId, newScore){
  db.run(`
    UPDATE students SET trustScore = ?
    WHERE id = ?
  `, [newScore, studentId]);
}

// ===== EXPORT =====
module.exports = {
  db,
  seedStudents,
  getAllStudents,
  getStudent,
  createStudent,
  loginUser,
  insertAttendance,
  getAttendance,
  updateAttendanceFlag,
  updateTrust
};