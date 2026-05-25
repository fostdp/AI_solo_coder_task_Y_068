const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3002;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database('./soil_profiles.db', (err) => {
  if (err) {
    console.error('数据库连接失败:', err.message);
  } else {
    console.log('已连接到SQLite数据库');
    initDatabase();
  }
});

function initDatabase() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS climate_params (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rainfall REAL,
      temperature REAL,
      parent_rock TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS profile_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      climate_id INTEGER,
      layer_data TEXT,
      years_simulated INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (climate_id) REFERENCES climate_params(id)
    )`);
  });
}

app.post('/api/climate', (req, res) => {
  const { rainfall, temperature, parent_rock } = req.body;
  db.run(
    'INSERT INTO climate_params (rainfall, temperature, parent_rock) VALUES (?, ?, ?)',
    [rainfall, temperature, parent_rock],
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ id: this.lastID, rainfall, temperature, parent_rock });
    }
  );
});

app.get('/api/climate', (req, res) => {
  db.all('SELECT * FROM climate_params ORDER BY created_at DESC LIMIT 10', [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.post('/api/snapshot', (req, res) => {
  const { climate_id, layer_data, years_simulated, coupling_metadata } = req.body;
  
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');
    
    const stmt = db.prepare(
      'INSERT INTO profile_snapshots (climate_id, layer_data, years_simulated) VALUES (?, ?, ?)'
    );
    
    const fullLayerData = {
      version: '1.0.0',
      algorithm: 'coupled-parallel',
      timestamp: Date.now(),
      layer_data: {
        O: { ...layer_data.O, thickness: Math.max(0, layer_data.O.thickness) },
        A: { ...layer_data.A, thickness: Math.max(0, layer_data.A.thickness) },
        B: { ...layer_data.B, thickness: Math.max(0, layer_data.B.thickness) },
        C: { ...layer_data.C, thickness: Math.max(0, layer_data.C.thickness) }
      },
      coupling_metadata
    };
    
    stmt.run(climate_id, JSON.stringify(fullLayerData), years_simulated, function(err) {
      if (err) {
        db.run('ROLLBACK');
        res.status(500).json({ error: err.message, status: 'failed' });
        return;
      }
      
      const snapshotId = this.lastID;
      
      db.all(`
        SELECT COUNT(*) as count FROM profile_snapshots WHERE climate_id = ?
      `, [climate_id], (err, rows) => {
        if (err) {
          db.run('ROLLBACK');
          res.status(500).json({ error: err.message });
          return;
        }
        
        if (rows[0].count > 10) {
          db.run(`
            DELETE FROM profile_snapshots 
            WHERE id IN (
              SELECT id FROM profile_snapshots 
              WHERE climate_id = ? 
              ORDER BY created_at ASC 
              LIMIT ?
            )
          `, [climate_id, rows[0].count - 10], (deleteErr) => {
            if (deleteErr) {
              db.run('ROLLBACK');
              res.status(500).json({ error: deleteErr.message });
              return;
            }
            commitSnapshot();
          });
        } else {
          commitSnapshot();
        }
      });
      
      function commitSnapshot() {
        db.run('COMMIT', (commitErr) => {
          if (commitErr) {
            res.status(500).json({ error: commitErr.message, status: 'failed' });
            return;
          }
          res.json({ 
            id: snapshotId, 
            climate_id, 
            layer_data: fullLayerData.layer_data, 
            years_simulated,
            coupling_metadata,
            algorithm: 'coupled-parallel',
            version: '1.0.0',
            status: 'committed'
          });
        });
      }
    });
    
    stmt.finalize();
  });
});

app.get('/api/snapshots', (req, res) => {
  db.all(`
    SELECT ps.*, cp.rainfall, cp.temperature, cp.parent_rock
    FROM profile_snapshots ps
    JOIN climate_params cp ON ps.climate_id = cp.id
    ORDER BY ps.created_at DESC LIMIT 10
  `, [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    rows.forEach(row => {
      const parsed = JSON.parse(row.layer_data);
      if (parsed.layer_data) {
        row.layer_data = parsed.layer_data;
        row.version = parsed.version;
        row.algorithm = parsed.algorithm;
        row.coupling_metadata = parsed.coupling_metadata;
      } else {
        row.layer_data = parsed;
      }
    });
    res.json(rows);
  });
});

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
