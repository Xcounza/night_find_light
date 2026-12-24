"""SQLite 存取。所有寫入都帶任務 ID，方便從 log 追到資料。"""
import json
import sqlite3
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS missions(
  id INTEGER PRIMARY KEY, started REAL NOT NULL, ended REAL, result TEXT,
  rescuer_hard INTEGER NOT NULL, victim_hard INTEGER, word TEXT, unit TEXT, bearing REAL,
  seconds REAL, wrong INTEGER NOT NULL DEFAULT 0,
  simulated INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS attempts(
  id INTEGER PRIMARY KEY, mission_id INTEGER NOT NULL REFERENCES missions(id), ts REAL NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('light','answer')), text TEXT NOT NULL, ok INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS commands(
  id TEXT PRIMARY KEY, mission_id INTEGER REFERENCES missions(id), ts REAL NOT NULL, name TEXT NOT NULL,
  status TEXT NOT NULL, latency_ms REAL);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, mission_id INTEGER REFERENCES missions(id), ts REAL NOT NULL,
  source TEXT NOT NULL, name TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS env_readings(
  id INTEGER PRIMARY KEY, mission_id INTEGER REFERENCES missions(id), ts REAL NOT NULL,
  temperature REAL NOT NULL, humidity REAL NOT NULL, fog INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS events_mission ON events(mission_id);
"""


class Database:
    def __init__(self, path):
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.con = sqlite3.connect(path, check_same_thread=False)
        self.con.row_factory = sqlite3.Row
        self.con.execute("PRAGMA foreign_keys=ON")
        self.con.executescript(SCHEMA)

    def insert(self, table, **values):
        columns = ",".join(values)
        marks = ",".join("?" * len(values))
        with self.con:
            return self.con.execute(f"INSERT INTO {table}({columns}) VALUES({marks})", list(values.values())).lastrowid

    def update(self, table, row_id, **values):
        sets = ",".join(f"{column}=?" for column in values)
        with self.con:
            self.con.execute(f"UPDATE {table} SET {sets} WHERE id=?", [*values.values(), row_id])

    def rows(self, sql, *args):
        return [dict(row) for row in self.con.execute(sql, args)]

    def event(self, mission_id, source, name, **detail):
        self.insert("events", mission_id=mission_id, ts=time.time(), source=source, name=name,
                    detail=json.dumps(detail, ensure_ascii=False))

    def missions(self, limit=30):
        return self.rows("SELECT * FROM missions WHERE ended IS NOT NULL ORDER BY id DESC LIMIT ?", limit)

    def mission_log(self, mission_id):
        return {
            table: self.rows(f"SELECT * FROM {table} WHERE mission_id=? ORDER BY ts", mission_id)
            for table in ("events", "attempts", "commands", "env_readings")
        }

    def close_unfinished(self):
        """後端上次異常結束時留下的任務，啟動時標記為中斷。"""
        with self.con:
            self.con.execute("UPDATE missions SET ended=?, result='interrupted' WHERE ended IS NULL", [time.time()])
