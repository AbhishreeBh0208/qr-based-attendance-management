const express = require('express');
const cors = require('cors');
const QRCode = require('qrcode');

const dbModule = require('./db');
const db = dbModule.db;
const BASE_URL = "http://10.250.145.152:5000"; // <-- replace with your IP

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

// ===== ACTIVE SESSION STORE =====
let activeSessions = {};

// ===== ENSURE DEFAULT TEACHER =====
db.run(`
  INSERT OR IGNORE INTO students (id, name, password, role)
  VALUES ('T1', 'Professor', 'teacher123', 'teacher')
`);


// ===== ROOT =====
app.get('/', (req, res) => {
  res.send("AttendEase Backend Running");
});


// ===== AUTH =====
app.post('/signup', (req, res) => {
  const { id, name, password } = req.body;

  if (!id || !name || !password) {
    return res.status(400).json({ error: "Missing fields" });
  }

  db.run(
    "INSERT INTO students (id, name, password, role) VALUES (?, ?, ?, 'student')",
    [id, name, password],
    function(err) {
      if (err) return res.status(500).json({ error: "User already exists" });
      res.json({ message: "Signup successful" });
    }
  );
});

app.post('/login', (req, res) => {
  const { id, password } = req.body;

  db.get(
    "SELECT id, name, role, trustScore FROM students WHERE id = ? AND password = ?",
    [id, password],
    (err, user) => {
      if (!user) return res.status(401).json({ error: "Invalid credentials" });
      res.json(user);
    }
  );
});


// ===== GET STUDENTS =====
app.get('/students', (req, res) => {
  db.all(
    "SELECT id, name, trustScore FROM students WHERE role = 'student'",
    [],
    (err, rows) => {
      if (err) return res.status(500).json(err);
      res.json(rows);
    }
  );
});


// ===== TODAY ATTENDANCE (FIX FOR FRONTEND) =====
app.get('/attendance/today', (req, res) => {

  db.all(`
    SELECT * FROM attendance 
    WHERE date(timestamp) = date('now')
  `, [], (err, rows) => {
    if (err) return res.status(500).json(err);
    res.json(rows);
  });
});


// ===== GET ATTENDANCE BY SESSION =====
app.get('/attendance/:sessionId', (req, res) => {
  const { sessionId } = req.params;

  db.all(
    "SELECT * FROM attendance WHERE sessionId = ?",
    [sessionId],
    (err, rows) => {
      if (err) return res.status(500).json(err);
      res.json(rows);
    }
  );
});


// ===== QR GENERATION (UPDATED TO URL FLOW) =====
app.get('/generate-qr', async (req, res) => {
  try {

    const sessionId = Date.now().toString();

    activeSessions[sessionId] = {
      createdAt: Date.now(),
      expiresAt: Date.now() + 3 * 60 * 1000
    };

    const qrData = `${BASE_URL}/scan?sessionId=${sessionId}`;

    const qr = await QRCode.toDataURL(qrData);

    res.json({ sessionId, qr });

  } catch (err) {
    res.status(500).json({ error: "QR failed" });
  }
});


// ===== QR PAGE (FORM) =====
app.get('/scan', (req, res) => {

  const { sessionId } = req.query;

  if (!sessionId || !activeSessions[sessionId]) {
    return res.send("<h2>Session Expired ⛔</h2>");
  }

  res.send(`
    <html>
    <body style="font-family:sans-serif;text-align:center;padding:40px;">
      <h2>Mark Attendance</h2>

      <form method="POST" action="/scan">
        <input type="hidden" name="sessionId" value="${sessionId}" />

        <input name="studentId" placeholder="Student ID" required />
        <input name="name" placeholder="Name" required />

        <button type="submit">Submit</button>
      </form>
    </body>
    </html>
  `);
});


// ===== HANDLE FORM SUBMISSION =====
app.post('/scan', (req, res) => {

  const { studentId, name, sessionId } = req.body;

  if (!studentId || !sessionId) {
    return res.send("<h2>Invalid Input ❌</h2>");
  }

  if (!activeSessions[sessionId]) {
    return res.send("<h2>Session Expired ⛔</h2>");
  }

  const ip = req.ip;
  const device = req.headers['user-agent'];

  // 🔒 Prevent duplicate
  db.get(
    "SELECT * FROM attendance WHERE studentId = ? AND sessionId = ?",
    [studentId, sessionId],
    (err, row) => {

      if (row) {
        return res.send("<h2>Already Marked ⚠️</h2>");
      }

      db.run(`
        INSERT INTO attendance
        (studentId, sessionId, status, ip, device, flagged, reasons, timestamp)
        VALUES (?, ?, 'P', ?, ?, 0, '', datetime('now'))
      `,
      [studentId, sessionId, ip, device],
      function(err) {

        if (err) return res.send("<h2>Error ❌</h2>");

        res.send(`
          <h2>Attendance Marked ✅</h2>
          <p>${name}</p>
        `);
      });
    }
  );
});


// ===== EXISTING MARK API (UNCHANGED CORE LOGIC) =====
app.post('/mark-attendance', (req, res) => {

  const { studentId, sessionId, status } = req.body;

  const ip = req.ip;
  const device = req.headers['user-agent'];

  db.run(
    "DELETE FROM attendance WHERE studentId = ? AND sessionId = ?",
    [studentId, sessionId],
    () => {

      db.run(`
        INSERT INTO attendance
        (studentId, sessionId, status, ip, device, flagged, reasons, timestamp)
        VALUES (?, ?, ?, ?, ?, 0, '', datetime('now'))
      `,
      [studentId, sessionId, status, ip, device],
      function(err) {

        if (err) return res.status(500).json({ error: "Insert failed" });

        db.all(
          "SELECT * FROM attendance WHERE sessionId = ?",
          [sessionId],
          (err, rows) => {

            const ipMap = {};
            const deviceMap = {};

            rows.forEach(e => {
              ipMap[e.ip] = (ipMap[e.ip] || 0) + 1;
              deviceMap[e.device] = (deviceMap[e.device] || 0) + 1;
            });

            rows.forEach(e => {

              let flagged = 0;
              let reasons = [];

              if (ipMap[e.ip] > 2) {
                flagged = 1;
                reasons.push("Same IP");
              }

              if (deviceMap[e.device] > 1) {
                flagged = 1;
                reasons.push("Same Device");
              }

              db.run(
                "UPDATE attendance SET flagged = ?, reasons = ? WHERE id = ?",
                [flagged, reasons.join(','), e.id]
              );

              db.get(
                "SELECT trustScore FROM students WHERE id = ?",
                [e.studentId],
                (err, student) => {

                  if (!student) return;

                  let newScore = student.trustScore;

                  if (flagged) newScore -= 10;
                  else newScore += 2;

                  newScore = Math.max(0, Math.min(100, newScore));

                  db.run(
                    "UPDATE students SET trustScore = ? WHERE id = ?",
                    [newScore, e.studentId]
                  );
                }
              );
            });

            res.json({ message: "Attendance recorded ✅" });
          }
        );
      });
    }
  );
});

app.get('/analytics/weekly', (req,res)=>{
  db.all(`
    SELECT 
      date(timestamp) as day,
      COUNT(*) as total,
      SUM(CASE WHEN status='P' THEN 1 ELSE 0 END) as present
    FROM attendance
    GROUP BY day
    ORDER BY day DESC
    LIMIT 7
  `, [], (err, rows)=>{
    if(err) return res.status(500).json(err);

    const formatted = rows.map(r => ({
      day: r.day,
      percentage: Math.round((r.present / r.total) * 100)
    }));

    res.json(formatted.reverse());
  });
});

app.get('/student/:id', (req, res) => {

  const { id } = req.params;

  db.get(
    "SELECT trustScore FROM students WHERE id = ?",
    [id],
    (err, student) => {

      db.all(
        "SELECT status, sessionId, timestamp FROM attendance WHERE studentId = ?",
        [id],
        (err, rows) => {

          const history = rows.map(r => ({
            date: r.timestamp,
            status: r.status
          }));

          const today = rows.find(r =>
            r.sessionId === 'today'
          );

          const flags = rows
            .filter(r => r.flagged)
            .map(r => r.reasons);

          res.json({
            trustScore: student.trustScore,
            todayStatus: today ? today.status : null,
            history,
            flags
          });
        }
      );
    }
  );
});

app.post('/request-attendance', (req, res) => {

  const { studentId, reason } = req.body;

  console.log("Request:", studentId, reason);

  res.json({ message: "Request sent to teacher ✅" });
});


// ===== START =====
app.listen(5000, () => {
  console.log("Server running on http://localhost:5000");
});