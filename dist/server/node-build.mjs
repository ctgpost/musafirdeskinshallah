import * as path from "path";
import path__default, { join } from "path";
import * as express from "express";
import express__default, { Router } from "express";
import cors from "cors";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { v4 } from "uuid";
import jwt from "jsonwebtoken";
import { z } from "zod";
import * as os from "os";
import * as fs from "fs";
const dbPath = join(process.cwd(), "bd-ticketpro.db");
const db = new Database(dbPath);
db.pragma("foreign_keys = ON");
function migrateDatabase() {
  try {
    const tableExists = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='umrah_group_tickets'"
    ).get();
    if (tableExists) {
      const tableInfo = db.prepare("PRAGMA table_info(umrah_group_tickets)").all();
      const columnNames = tableInfo.map((col) => col.name);
      const newColumns = [
        { name: "departure_airline", type: "TEXT" },
        { name: "departure_flight_number", type: "TEXT" },
        { name: "departure_time", type: "TEXT" },
        { name: "departure_route", type: "TEXT" },
        { name: "return_airline", type: "TEXT" },
        { name: "return_flight_number", type: "TEXT" },
        { name: "return_time", type: "TEXT" },
        { name: "return_route", type: "TEXT" },
        { name: "remaining_tickets", type: "INTEGER NOT NULL DEFAULT 0" }
      ];
      for (const column of newColumns) {
        if (!columnNames.includes(column.name)) {
          console.log(`Adding column: ${column.name}`);
          db.exec(`ALTER TABLE umrah_group_tickets ADD COLUMN ${column.name} ${column.type}`);
        }
      }
      if (!columnNames.includes("remaining_tickets")) {
        db.exec(`
          UPDATE umrah_group_tickets
          SET remaining_tickets = ticket_count
          WHERE remaining_tickets = 0 OR remaining_tickets IS NULL
        `);
      }
    }
  } catch (error) {
    console.error("Migration error:", error);
  }
}
function initializeDatabase() {
  migrateDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'staff')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      last_login TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS countries (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      flag TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS airlines (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ticket_batches (
      id TEXT PRIMARY KEY,
      country_code TEXT NOT NULL,
      airline_name TEXT NOT NULL,
      flight_date TEXT NOT NULL,
      flight_time TEXT NOT NULL,
      buying_price INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      agent_name TEXT NOT NULL,
      agent_contact TEXT,
      agent_address TEXT,
      remarks TEXT,
      document_url TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (country_code) REFERENCES countries(code),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL,
      flight_number TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'booked', 'locked', 'sold')),
      selling_price INTEGER NOT NULL,
      aircraft TEXT,
      terminal TEXT,
      arrival_time TEXT,
      duration TEXT,
      available_seats INTEGER NOT NULL DEFAULT 1,
      total_seats INTEGER NOT NULL DEFAULT 1,
      locked_until TEXT,
      sold_by TEXT,
      sold_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (batch_id) REFERENCES ticket_batches(id),
      FOREIGN KEY (sold_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      agent_phone TEXT,
      agent_email TEXT,
      passenger_name TEXT NOT NULL,
      passenger_passport TEXT NOT NULL,
      passenger_phone TEXT NOT NULL,
      passenger_email TEXT,
      pax_count INTEGER NOT NULL DEFAULT 1,
      selling_price INTEGER NOT NULL,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('full', 'partial')),
      partial_amount INTEGER,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      payment_details TEXT, -- JSON string for card details, etc.
      comments TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
      created_by TEXT NOT NULL,
      confirmed_at TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT, -- JSON string
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS umrah_with_transport (
      id TEXT PRIMARY KEY,
      passenger_name TEXT NOT NULL,
      pnr TEXT NOT NULL,
      passport_number TEXT NOT NULL,
      flight_airline_name TEXT NOT NULL,
      departure_date TEXT NOT NULL,
      return_date TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      reference_agency TEXT NOT NULL,
      emergency_flight_contact TEXT NOT NULL,
      passenger_mobile TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS umrah_without_transport (
      id TEXT PRIMARY KEY,
      flight_departure_date TEXT NOT NULL,
      return_date TEXT NOT NULL,
      passenger_name TEXT NOT NULL,
      passport_number TEXT NOT NULL,
      entry_recorded_by TEXT NOT NULL,
      total_amount INTEGER NOT NULL,
      amount_paid INTEGER NOT NULL DEFAULT 0,
      remaining_amount INTEGER NOT NULL DEFAULT 0,
      last_payment_date TEXT,
      remarks TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS umrah_group_tickets (
      id TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      package_type TEXT NOT NULL CHECK (package_type IN ('with-transport', 'without-transport')),
      departure_date TEXT NOT NULL,
      return_date TEXT NOT NULL,
      ticket_count INTEGER NOT NULL DEFAULT 0,
      total_cost INTEGER NOT NULL DEFAULT 0,
      average_cost_per_ticket INTEGER NOT NULL DEFAULT 0,
      agent_name TEXT NOT NULL,
      agent_contact TEXT,
      purchase_notes TEXT,
      -- Flight Details
      departure_airline TEXT,
      departure_flight_number TEXT,
      departure_time TEXT,
      departure_route TEXT,
      return_airline TEXT,
      return_flight_number TEXT,
      return_time TEXT,
      return_route TEXT,
      -- System fields
      remaining_tickets INTEGER NOT NULL DEFAULT 0, -- Calculated field for available tickets
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS umrah_group_bookings (
      id TEXT PRIMARY KEY,
      group_ticket_id TEXT NOT NULL,
      passenger_id TEXT NOT NULL, -- References umrah_with_transport or umrah_without_transport
      passenger_type TEXT NOT NULL CHECK (passenger_type IN ('with-transport', 'without-transport')),
      assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      assigned_by TEXT NOT NULL,
      FOREIGN KEY (group_ticket_id) REFERENCES umrah_group_tickets(id),
      FOREIGN KEY (assigned_by) REFERENCES users(id)
    )
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tickets_batch_id ON tickets(batch_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_ticket_id ON bookings(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_created_by ON bookings(created_by);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON activity_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_umrah_with_transport_passenger_name ON umrah_with_transport(passenger_name);
    CREATE INDEX IF NOT EXISTS idx_umrah_with_transport_passport ON umrah_with_transport(passport_number);
    CREATE INDEX IF NOT EXISTS idx_umrah_with_transport_departure ON umrah_with_transport(departure_date);
    CREATE INDEX IF NOT EXISTS idx_umrah_without_transport_passenger_name ON umrah_without_transport(passenger_name);
    CREATE INDEX IF NOT EXISTS idx_umrah_without_transport_passport ON umrah_without_transport(passport_number);
    CREATE INDEX IF NOT EXISTS idx_umrah_without_transport_departure ON umrah_without_transport(flight_departure_date);
    CREATE INDEX IF NOT EXISTS idx_umrah_without_transport_remaining ON umrah_without_transport(remaining_amount);
    CREATE INDEX IF NOT EXISTS idx_umrah_group_tickets_package_type ON umrah_group_tickets(package_type);
    CREATE INDEX IF NOT EXISTS idx_umrah_group_tickets_departure ON umrah_group_tickets(departure_date);
    CREATE INDEX IF NOT EXISTS idx_umrah_group_tickets_group_name ON umrah_group_tickets(group_name);
    CREATE INDEX IF NOT EXISTS idx_umrah_group_bookings_group_ticket ON umrah_group_bookings(group_ticket_id);
    CREATE INDEX IF NOT EXISTS idx_umrah_group_bookings_passenger ON umrah_group_bookings(passenger_id, passenger_type);
  `);
  console.log("Database schema initialized successfully");
}
function seedDatabase() {
  try {
    const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get();
    if (userCount.count > 0) {
      console.log("Database already seeded");
      return;
    }
    const insertCountry = db.prepare(`
      INSERT INTO countries (code, name, flag) VALUES (?, ?, ?)
    `);
    const countries = [
      ["KSA", "Saudi Arabia", "🇸🇦"],
      ["UAE", "United Arab Emirates", "🇦🇪"],
      ["QAT", "Qatar", "🇶���"],
      ["KWT", "Kuwait", "🇰🇼"],
      ["OMN", "Oman", "🇴🇲"],
      ["BHR", "Bahrain", "🇧🇭"],
      ["JOR", "Jordan", "🇯🇴"],
      ["LBN", "Lebanon", "🇱🇧"]
    ];
    for (const country of countries) {
      insertCountry.run(...country);
    }
    const insertAirline = db.prepare(`
      INSERT INTO airlines (id, name, code) VALUES (?, ?, ?)
    `);
    const airlines = [
      [v4(), "Air Arabia", "G9"],
      [v4(), "Emirates", "EK"],
      [v4(), "Qatar Airways", "QR"],
      [v4(), "Saudi Airlines", "SV"],
      [v4(), "Flydubai", "FZ"],
      [v4(), "Kuwait Airways", "KU"],
      [v4(), "Oman Air", "WY"],
      [v4(), "Gulf Air", "GF"]
    ];
    for (const airline of airlines) {
      insertAirline.run(...airline);
    }
    const insertUser = db.prepare(`
      INSERT INTO users (id, username, password_hash, name, email, phone, role, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const defaultUsers = [
      {
        id: v4(),
        username: "admin",
        password: "admin123",
        name: "Admin User",
        email: "admin@bdticketpro.com",
        phone: "+8801234567890",
        role: "admin"
      },
      {
        id: v4(),
        username: "manager",
        password: "manager123",
        name: "Manager User",
        email: "manager@bdticketpro.com",
        phone: "+8801234567891",
        role: "manager"
      },
      {
        id: v4(),
        username: "staff",
        password: "staff123",
        name: "Staff User",
        email: "staff@bdticketpro.com",
        phone: "+8801234567892",
        role: "staff"
      }
    ];
    for (const user of defaultUsers) {
      const passwordHash = bcrypt.hashSync(user.password, 10);
      insertUser.run(
        user.id,
        user.username,
        passwordHash,
        user.name,
        user.email,
        user.phone,
        user.role,
        "active"
        // Explicitly set status to active
      );
    }
    const insertSetting = db.prepare(`
      INSERT INTO system_settings (key, value) VALUES (?, ?)
    `);
    const settings = [
      ["company_name", "BD TicketPro"],
      ["company_email", "info@bdticketpro.com"],
      ["company_phone", "+880-123-456-7890"],
      ["company_address", "Dhanmondi, Dhaka, Bangladesh"],
      ["default_currency", "BDT"],
      ["timezone", "Asia/Dhaka"],
      ["language", "en"],
      ["auto_backup", "true"],
      ["email_notifications", "true"],
      ["sms_notifications", "false"],
      ["booking_timeout", "24"]
    ];
    for (const setting of settings) {
      insertSetting.run(...setting);
    }
    console.log("✅ Essential data seeded successfully!");
    console.log(
      "💡 Dummy ticket data has been excluded - system ready for real tickets"
    );
    console.log("��� Essential data seeded successfully!");
    console.log("🎯 Database is clean and ready for real ticket data!");
    console.log("💼 You can now:");
    console.log("   - Add real ticket batches through Admin → Buy Tickets");
    console.log("   - Create real bookings through the booking system");
    console.log("   - Start managing real customer data");
    console.log("Database seeded successfully - ready for real ticket data");
  } catch (error) {
    console.error("Error seeding database:", error);
  }
}
class UserRepository {
  static findById(id) {
    return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  }
  static findByUsername(username) {
    return db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  }
  static findAll() {
    return db.prepare("SELECT * FROM users ORDER BY created_at DESC").all();
  }
  static create(userData) {
    const id = v4();
    const password_hash = bcrypt.hashSync(userData.password, 10);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO users (id, username, password_hash, name, email, phone, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      userData.username,
      password_hash,
      userData.name,
      userData.email,
      userData.phone,
      userData.role,
      userData.status,
      now,
      now
    );
    return this.findById(id);
  }
  static update(id, updates) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    updates.updated_at = now;
    const fields = Object.keys(updates).filter((key) => key !== "id").join(" = ?, ") + " = ?";
    const values = Object.values(updates).filter(
      (_, index) => Object.keys(updates)[index] !== "id"
    );
    const stmt = db.prepare(`UPDATE users SET ${fields} WHERE id = ?`);
    stmt.run(...values, id);
    return this.findById(id);
  }
  static updateLastLogin(id) {
    const stmt = db.prepare("UPDATE users SET last_login = ? WHERE id = ?");
    stmt.run((/* @__PURE__ */ new Date()).toISOString(), id);
  }
  static verifyPassword(password, hash) {
    return bcrypt.compareSync(password, hash);
  }
  static delete(id) {
    const stmt = db.prepare("DELETE FROM users WHERE id = ?");
    const result = stmt.run(id);
    return result.changes > 0;
  }
}
class CountryRepository {
  static findAll() {
    return db.prepare("SELECT * FROM countries ORDER BY name").all();
  }
  static findByCode(code) {
    return db.prepare("SELECT * FROM countries WHERE code = ?").get(code);
  }
}
class TicketBatchRepository {
  static findAll() {
    return db.prepare("SELECT * FROM ticket_batches ORDER BY created_at DESC").all();
  }
  static findById(id) {
    return db.prepare("SELECT * FROM ticket_batches WHERE id = ?").get(id);
  }
  static findByCountry(countryCode) {
    return db.prepare(
      "SELECT * FROM ticket_batches WHERE country_code = ? ORDER BY created_at DESC"
    ).all(countryCode);
  }
  static create(batchData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO ticket_batches (id, country_code, airline_name, flight_date, flight_time, buying_price, quantity, agent_name, agent_contact, agent_address, remarks, document_url, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      batchData.country_code,
      batchData.airline_name,
      batchData.flight_date,
      batchData.flight_time,
      batchData.buying_price,
      batchData.quantity,
      batchData.agent_name,
      batchData.agent_contact,
      batchData.agent_address,
      batchData.remarks,
      batchData.document_url,
      batchData.created_by,
      now
    );
    return this.findById(id);
  }
  static getStatsByCountry() {
    return db.prepare(
      `
      SELECT
        tb.country_code,
        COUNT(t.id) as total_tickets,
        SUM(CASE WHEN t.status = 'available' THEN 1 ELSE 0 END) as available_tickets
      FROM ticket_batches tb
      LEFT JOIN tickets t ON tb.id = t.batch_id
      GROUP BY tb.country_code
      HAVING COUNT(t.id) > 0
    `
    ).all();
  }
}
class TicketRepository {
  static findAll() {
    return db.prepare(
      `
      SELECT 
        t.*,
        tb.country_code, tb.airline_name, tb.flight_date, tb.flight_time, tb.buying_price, tb.agent_name,
        c.name as country_name, c.flag as country_flag
      FROM tickets t
      JOIN ticket_batches tb ON t.batch_id = tb.id
      JOIN countries c ON tb.country_code = c.code
      ORDER BY t.created_at DESC
    `
    ).all().map(this.mapTicketWithBatch);
  }
  static findById(id) {
    const result = db.prepare(
      `
      SELECT 
        t.*,
        tb.country_code, tb.airline_name, tb.flight_date, tb.flight_time, tb.buying_price, tb.agent_name,
        c.name as country_name, c.flag as country_flag
      FROM tickets t
      JOIN ticket_batches tb ON t.batch_id = tb.id
      JOIN countries c ON tb.country_code = c.code
      WHERE t.id = ?
    `
    ).get(id);
    return result ? this.mapTicketWithBatch(result) : void 0;
  }
  static findByCountry(countryCode) {
    return db.prepare(
      `
      SELECT 
        t.*,
        tb.country_code, tb.airline_name, tb.flight_date, tb.flight_time, tb.buying_price, tb.agent_name,
        c.name as country_name, c.flag as country_flag
      FROM tickets t
      JOIN ticket_batches tb ON t.batch_id = tb.id
      JOIN countries c ON tb.country_code = c.code
      WHERE tb.country_code = ?
      ORDER BY t.created_at DESC
    `
    ).all(countryCode).map(this.mapTicketWithBatch);
  }
  static create(ticketData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO tickets (id, batch_id, flight_number, status, selling_price, aircraft, terminal, arrival_time, duration, available_seats, total_seats, locked_until, sold_by, sold_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      ticketData.batch_id,
      ticketData.flight_number,
      ticketData.status,
      ticketData.selling_price,
      ticketData.aircraft,
      ticketData.terminal,
      ticketData.arrival_time,
      ticketData.duration,
      ticketData.available_seats,
      ticketData.total_seats,
      ticketData.locked_until,
      ticketData.sold_by,
      ticketData.sold_at,
      now,
      now
    );
    return db.prepare("SELECT * FROM tickets WHERE id = ?").get(id);
  }
  static updateStatus(id, status, soldBy) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let stmt;
    if (status === "sold" && soldBy) {
      stmt = db.prepare(
        "UPDATE tickets SET status = ?, sold_by = ?, sold_at = ?, updated_at = ? WHERE id = ?"
      );
      stmt.run(status, soldBy, now, now, id);
    } else if (status === "locked") {
      const lockedUntil = new Date(
        Date.now() + 24 * 60 * 60 * 1e3
      ).toISOString();
      stmt = db.prepare(
        "UPDATE tickets SET status = ?, locked_until = ?, updated_at = ? WHERE id = ?"
      );
      stmt.run(status, lockedUntil, now, id);
    } else {
      stmt = db.prepare(
        "UPDATE tickets SET status = ?, locked_until = NULL, updated_at = ? WHERE id = ?"
      );
      stmt.run(status, now, id);
    }
    return stmt.changes > 0;
  }
  static getDashboardStats() {
    const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    const todaysSales = db.prepare(
      `
      SELECT COUNT(*) as count, COALESCE(SUM(selling_price), 0) as amount
      FROM tickets
      WHERE status = 'sold' AND DATE(sold_at) = ?
    `
    ).get(today);
    const totalBookings = db.prepare(
      `
      SELECT COUNT(*) as count FROM bookings WHERE status = 'confirmed'
    `
    ).get();
    const totalTickets = db.prepare(
      `
      SELECT COUNT(*) as count FROM tickets
    `
    ).get();
    const availableTickets = db.prepare(
      `
      SELECT COUNT(*) as count FROM tickets WHERE status = 'available'
    `
    ).get();
    const lockedTickets = db.prepare(
      `
      SELECT COUNT(*) as count FROM tickets WHERE status = 'locked'
    `
    ).get();
    const soldTickets = db.prepare(
      `
      SELECT COUNT(*) as count FROM tickets WHERE status = 'sold'
    `
    ).get();
    const totalInventory = db.prepare(
      `
      SELECT COUNT(*) as count FROM tickets WHERE status IN ('available', 'locked')
    `
    ).get();
    const totalInvestment = db.prepare(
      `
      SELECT COALESCE(SUM(buying_price * quantity), 0) as investment
      FROM ticket_batches
    `
    ).get();
    const estimatedProfit = db.prepare(
      `
      SELECT COALESCE(SUM(t.selling_price - tb.buying_price), 0) as profit
      FROM tickets t
      JOIN ticket_batches tb ON t.batch_id = tb.id
      WHERE t.status = 'sold'
    `
    ).get();
    return {
      todaysSales,
      totalBookings: totalBookings.count,
      totalTickets: totalTickets.count,
      availableTickets: availableTickets.count,
      lockedTickets: lockedTickets.count,
      soldTickets: soldTickets.count,
      totalInventory: totalInventory.count,
      totalInvestment: totalInvestment.investment,
      estimatedProfit: estimatedProfit.profit
    };
  }
  static mapTicketWithBatch(row) {
    return {
      id: row.id,
      batch_id: row.batch_id,
      flight_number: row.flight_number,
      status: row.status,
      selling_price: row.selling_price,
      aircraft: row.aircraft,
      terminal: row.terminal,
      arrival_time: row.arrival_time,
      duration: row.duration,
      available_seats: row.available_seats,
      total_seats: row.total_seats,
      locked_until: row.locked_until,
      sold_by: row.sold_by,
      sold_at: row.sold_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      batch: {
        id: row.batch_id,
        country_code: row.country_code,
        airline_name: row.airline_name,
        flight_date: row.flight_date,
        flight_time: row.flight_time,
        buying_price: row.buying_price,
        quantity: 0,
        // Will be filled if needed
        agent_name: row.agent_name,
        created_by: "",
        created_at: ""
      },
      country: {
        code: row.country_code,
        name: row.country_name,
        flag: row.country_flag,
        created_at: ""
      }
    };
  }
}
class BookingRepository {
  static findAll() {
    return db.prepare("SELECT * FROM bookings ORDER BY created_at DESC").all();
  }
  // Transform booking data for frontend compatibility
  static transformForFrontend(booking) {
    return {
      ...booking,
      agentInfo: {
        name: booking.agent_name,
        phone: booking.agent_phone,
        email: booking.agent_email
      },
      passengerInfo: {
        name: booking.passenger_name,
        passportNo: booking.passenger_passport,
        phone: booking.passenger_phone,
        email: booking.passenger_email,
        paxCount: booking.pax_count
      }
    };
  }
  static findAllForFrontend() {
    const bookings = this.findAll();
    return bookings.map((booking) => this.transformForFrontend(booking));
  }
  static findById(id) {
    return db.prepare("SELECT * FROM bookings WHERE id = ?").get(id);
  }
  static findByUser(userId) {
    return db.prepare(
      "SELECT * FROM bookings WHERE created_by = ? ORDER BY created_at DESC"
    ).all(userId);
  }
  static create(bookingData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expiresAt = bookingData.payment_type === "partial" ? new Date(Date.now() + 24 * 60 * 60 * 1e3).toISOString() : void 0;
    const stmt = db.prepare(`
      INSERT INTO bookings (id, ticket_id, agent_name, agent_phone, agent_email, passenger_name, passenger_passport, passenger_phone, passenger_email, pax_count, selling_price, payment_type, partial_amount, payment_method, payment_details, comments, status, created_by, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      bookingData.ticket_id,
      bookingData.agent_name,
      bookingData.agent_phone,
      bookingData.agent_email,
      bookingData.passenger_name,
      bookingData.passenger_passport,
      bookingData.passenger_phone,
      bookingData.passenger_email,
      bookingData.pax_count,
      bookingData.selling_price,
      bookingData.payment_type,
      bookingData.partial_amount,
      bookingData.payment_method,
      bookingData.payment_details,
      bookingData.comments,
      bookingData.status,
      bookingData.created_by,
      expiresAt,
      now,
      now
    );
    return this.findById(id);
  }
  static updateStatus(id, status) {
    console.log("BookingRepository.updateStatus called with:", { id, status });
    const currentBooking = this.findById(id);
    if (!currentBooking) {
      console.log("Booking not found for status update:", id);
      return false;
    }
    console.log("Current booking status:", currentBooking.status);
    if (currentBooking.status === status) {
      console.log("Status is already set to:", status);
      return true;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let stmt;
    let result;
    try {
      if (status === "confirmed") {
        stmt = db.prepare(
          "UPDATE bookings SET status = ?, confirmed_at = ?, updated_at = ? WHERE id = ?"
        );
        result = stmt.run(status, now, now, id);
        console.log("Confirmed status update result:", result);
      } else {
        stmt = db.prepare(
          "UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?"
        );
        result = stmt.run(status, now, id);
        console.log("Status update result:", result);
      }
      console.log("Changes made:", result.changes);
      return result.changes > 0;
    } catch (error) {
      console.error("Error in BookingRepository.updateStatus:", error);
      throw error;
    }
  }
}
class SystemSettingsRepository {
  static findAll() {
    const settings = db.prepare("SELECT key, value FROM system_settings").all();
    return settings.reduce(
      (acc, setting) => {
        acc[setting.key] = setting.value;
        return acc;
      },
      {}
    );
  }
  static get(key) {
    const result = db.prepare("SELECT value FROM system_settings WHERE key = ?").get(key);
    return result?.value;
  }
  static set(key, value) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = ?
    `);
    stmt.run(key, value, now, value, now);
  }
  static setBatch(settings) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = ?
    `);
    const transaction = db.transaction(() => {
      for (const [key, value] of Object.entries(settings)) {
        stmt.run(key, value, now, value, now);
      }
    });
    transaction();
  }
}
class ActivityLogRepository {
  static create(logData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO activity_logs (id, user_id, action, entity_type, entity_id, details, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      logData.user_id,
      logData.action,
      logData.entity_type,
      logData.entity_id,
      logData.details,
      logData.ip_address,
      logData.user_agent,
      now
    );
    return db.prepare("SELECT * FROM activity_logs WHERE id = ?").get(id);
  }
  static findByUser(userId, limit = 50) {
    return db.prepare(
      "SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?"
    ).all(userId, limit);
  }
  static findRecent(limit = 100) {
    return db.prepare("SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?").all(limit);
  }
}
class UmrahWithTransportRepository {
  static findAll() {
    return db.prepare("SELECT * FROM umrah_with_transport ORDER BY created_at DESC").all();
  }
  static findById(id) {
    return db.prepare("SELECT * FROM umrah_with_transport WHERE id = ?").get(id);
  }
  static findByPassenger(passengerName) {
    return db.prepare(
      "SELECT * FROM umrah_with_transport WHERE passenger_name LIKE ? ORDER BY created_at DESC"
    ).all(`%${passengerName}%`);
  }
  static create(packageData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO umrah_with_transport (
        id, passenger_name, pnr, passport_number, flight_airline_name,
        departure_date, return_date, approved_by, reference_agency,
        emergency_flight_contact, passenger_mobile, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      packageData.passenger_name,
      packageData.pnr,
      packageData.passport_number,
      packageData.flight_airline_name,
      packageData.departure_date,
      packageData.return_date,
      packageData.approved_by,
      packageData.reference_agency,
      packageData.emergency_flight_contact,
      packageData.passenger_mobile,
      packageData.created_by,
      now,
      now
    );
    return this.findById(id);
  }
  static update(id, updateData) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const fields = Object.keys(updateData).map((key) => `${key} = ?`).join(", ");
    const values = Object.values(updateData);
    const stmt = db.prepare(`
      UPDATE umrah_with_transport
      SET ${fields}, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(...values, now, id);
    return this.findById(id);
  }
  static delete(id) {
    const stmt = db.prepare("DELETE FROM umrah_with_transport WHERE id = ?");
    const result = stmt.run(id);
    return result.changes > 0;
  }
  static search(searchTerm) {
    return db.prepare(
      `
        SELECT * FROM umrah_with_transport
        WHERE passenger_name LIKE ? OR pnr LIKE ? OR passport_number LIKE ?
        ORDER BY created_at DESC
      `
    ).all(
      `%${searchTerm}%`,
      `%${searchTerm}%`,
      `%${searchTerm}%`
    );
  }
}
class UmrahWithoutTransportRepository {
  static findAll() {
    return db.prepare("SELECT * FROM umrah_without_transport ORDER BY created_at DESC").all();
  }
  static findById(id) {
    return db.prepare("SELECT * FROM umrah_without_transport WHERE id = ?").get(id);
  }
  static findByPassenger(passengerName) {
    return db.prepare(
      "SELECT * FROM umrah_without_transport WHERE passenger_name LIKE ? ORDER BY created_at DESC"
    ).all(`%${passengerName}%`);
  }
  static findPendingPayments() {
    return db.prepare(
      "SELECT * FROM umrah_without_transport WHERE remaining_amount > 0 ORDER BY created_at DESC"
    ).all();
  }
  static create(packageData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const remainingAmount = packageData.total_amount - packageData.amount_paid;
    const stmt = db.prepare(`
      INSERT INTO umrah_without_transport (
        id, flight_departure_date, return_date, passenger_name, passport_number,
        entry_recorded_by, total_amount, amount_paid, remaining_amount,
        last_payment_date, remarks, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      packageData.flight_departure_date,
      packageData.return_date,
      packageData.passenger_name,
      packageData.passport_number,
      packageData.entry_recorded_by,
      packageData.total_amount,
      packageData.amount_paid,
      remainingAmount,
      packageData.last_payment_date,
      packageData.remarks,
      packageData.created_by,
      now,
      now
    );
    return this.findById(id);
  }
  static update(id, updateData) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (updateData.total_amount !== void 0 || updateData.amount_paid !== void 0) {
      const current = this.findById(id);
      if (current) {
        const totalAmount = updateData.total_amount ?? current.total_amount;
        const amountPaid = updateData.amount_paid ?? current.amount_paid;
        updateData.remaining_amount = totalAmount - amountPaid;
      }
    }
    const fields = Object.keys(updateData).map((key) => `${key} = ?`).join(", ");
    const values = Object.values(updateData);
    const stmt = db.prepare(`
      UPDATE umrah_without_transport
      SET ${fields}, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(...values, now, id);
    return this.findById(id);
  }
  static updatePayment(id, amountPaid, lastPaymentDate) {
    const current = this.findById(id);
    if (!current) return void 0;
    const newAmountPaid = current.amount_paid + amountPaid;
    const remainingAmount = current.total_amount - newAmountPaid;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      UPDATE umrah_without_transport
      SET amount_paid = ?, remaining_amount = ?, last_payment_date = ?, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(
      newAmountPaid,
      remainingAmount,
      lastPaymentDate || now.split("T")[0],
      // Use current date if not provided
      now,
      id
    );
    return this.findById(id);
  }
  static delete(id) {
    const stmt = db.prepare("DELETE FROM umrah_without_transport WHERE id = ?");
    const result = stmt.run(id);
    return result.changes > 0;
  }
  static search(searchTerm) {
    return db.prepare(
      `
        SELECT * FROM umrah_without_transport
        WHERE passenger_name LIKE ? OR passport_number LIKE ?
        ORDER BY created_at DESC
      `
    ).all(`%${searchTerm}%`, `%${searchTerm}%`);
  }
  static getPaymentSummary() {
    const result = db.prepare(
      `
        SELECT
          COUNT(*) as total_packages,
          SUM(total_amount) as total_amount,
          SUM(amount_paid) as total_paid,
          SUM(remaining_amount) as total_remaining,
          SUM(CASE WHEN remaining_amount > 0 THEN 1 ELSE 0 END) as pending_packages
        FROM umrah_without_transport
      `
    ).get();
    return {
      totalPackages: result.total_packages || 0,
      totalAmount: result.total_amount || 0,
      totalPaid: result.total_paid || 0,
      totalRemaining: result.total_remaining || 0,
      pendingPackages: result.pending_packages || 0
    };
  }
}
class UmrahGroupTicketRepository {
  static findAll() {
    return db.prepare(
      "SELECT * FROM umrah_group_tickets ORDER BY departure_date DESC, created_at DESC"
    ).all();
  }
  static findById(id) {
    return db.prepare("SELECT * FROM umrah_group_tickets WHERE id = ?").get(id);
  }
  static findByPackageType(packageType) {
    return db.prepare(
      "SELECT * FROM umrah_group_tickets WHERE package_type = ? ORDER BY departure_date DESC"
    ).all(packageType);
  }
  static findByDateRange(startDate, endDate) {
    return db.prepare(
      `
        SELECT * FROM umrah_group_tickets
        WHERE departure_date BETWEEN ? AND ?
        ORDER BY departure_date DESC
      `
    ).all(startDate, endDate);
  }
  static create(ticketData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO umrah_group_tickets (
        id, group_name, package_type, departure_date, return_date,
        ticket_count, total_cost, average_cost_per_ticket, agent_name,
        agent_contact, purchase_notes, departure_airline, departure_flight_number,
        departure_time, departure_route, return_airline, return_flight_number,
        return_time, return_route, remaining_tickets, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      ticketData.group_name,
      ticketData.package_type,
      ticketData.departure_date,
      ticketData.return_date,
      ticketData.ticket_count,
      ticketData.total_cost,
      ticketData.average_cost_per_ticket,
      ticketData.agent_name,
      ticketData.agent_contact || null,
      ticketData.purchase_notes || null,
      ticketData.departure_airline || null,
      ticketData.departure_flight_number || null,
      ticketData.departure_time || null,
      ticketData.departure_route || null,
      ticketData.return_airline || null,
      ticketData.return_flight_number || null,
      ticketData.return_time || null,
      ticketData.return_route || null,
      ticketData.remaining_tickets || ticketData.ticket_count,
      // Initially, remaining_tickets = ticket_count
      ticketData.created_by,
      now,
      now
    );
    return this.findById(id);
  }
  static update(id, updateData) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const fields = Object.keys(updateData).map((key) => `${key} = ?`).join(", ");
    const values = Object.values(updateData);
    const stmt = db.prepare(`
      UPDATE umrah_group_tickets
      SET ${fields}, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(...values, now, id);
    return this.findById(id);
  }
  static delete(id) {
    const stmt = db.prepare("DELETE FROM umrah_group_tickets WHERE id = ?");
    const result = stmt.run(id);
    return result.changes > 0;
  }
  static getGroupsByDateRange(packageType) {
    const groups = this.findByPackageType(packageType);
    const groupedByDates = groups.reduce(
      (acc, group) => {
        const key = `${group.departure_date}_${group.return_date}`;
        if (!acc[key]) {
          acc[key] = {
            departure_date: group.departure_date,
            return_date: group.return_date,
            group_count: 0,
            total_tickets: 0,
            total_cost: 0,
            groups: []
          };
        }
        acc[key].group_count++;
        acc[key].total_tickets += group.ticket_count;
        acc[key].total_cost += group.total_cost;
        acc[key].groups.push(group);
        return acc;
      },
      {}
    );
    return Object.values(groupedByDates);
  }
  static search(searchTerm) {
    return db.prepare(
      `
        SELECT * FROM umrah_group_tickets
        WHERE group_name LIKE ? OR agent_name LIKE ?
        ORDER BY departure_date DESC
      `
    ).all(`%${searchTerm}%`, `%${searchTerm}%`);
  }
  // Update remaining tickets when a booking is assigned
  static updateRemainingTickets(groupTicketId) {
    const assignedCount = db.prepare(
      "SELECT COUNT(*) as count FROM umrah_group_bookings WHERE group_ticket_id = ?"
    ).get(groupTicketId);
    const groupTicket = this.findById(groupTicketId);
    if (!groupTicket) return;
    const remainingTickets = groupTicket.ticket_count - assignedCount.count;
    db.prepare(
      "UPDATE umrah_group_tickets SET remaining_tickets = ? WHERE id = ?"
    ).run(remainingTickets, groupTicketId);
  }
  // Find available group tickets for auto-assignment
  static findAvailableGroupTickets(packageType, departureDate, returnDate) {
    return db.prepare(
      `
        SELECT * FROM umrah_group_tickets
        WHERE package_type = ?
          AND departure_date = ?
          AND return_date = ?
          AND remaining_tickets > 0
        ORDER BY created_at ASC
      `
    ).all(packageType, departureDate, returnDate);
  }
  // Auto-assign passenger to an available group ticket
  static autoAssignToGroupTicket(passengerId, passengerType, departureDate, returnDate, assignedBy) {
    const availableGroups = this.findAvailableGroupTickets(
      passengerType,
      departureDate,
      returnDate
    );
    if (availableGroups.length === 0) return null;
    const selectedGroup = availableGroups[0];
    const assignment = UmrahGroupBookingRepository.create({
      group_ticket_id: selectedGroup.id,
      passenger_id: passengerId,
      passenger_type: passengerType,
      assigned_by: assignedBy
    });
    this.updateRemainingTickets(selectedGroup.id);
    return assignment;
  }
  // Initialize remaining tickets for all existing group tickets
  static initializeRemainingTickets() {
    const allGroupTickets = this.findAll();
    for (const groupTicket of allGroupTickets) {
      this.updateRemainingTickets(groupTicket.id);
    }
  }
}
class UmrahGroupBookingRepository {
  static findAll() {
    return db.prepare("SELECT * FROM umrah_group_bookings ORDER BY assigned_at DESC").all();
  }
  static findByGroupTicketId(groupTicketId) {
    return db.prepare("SELECT * FROM umrah_group_bookings WHERE group_ticket_id = ?").all(groupTicketId);
  }
  static findByPassengerId(passengerId, passengerType) {
    return db.prepare(
      "SELECT * FROM umrah_group_bookings WHERE passenger_id = ? AND passenger_type = ?"
    ).get(passengerId, passengerType);
  }
  static create(bookingData) {
    const id = v4();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(`
      INSERT INTO umrah_group_bookings (
        id, group_ticket_id, passenger_id, passenger_type, assigned_at, assigned_by
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      bookingData.group_ticket_id,
      bookingData.passenger_id,
      bookingData.passenger_type,
      now,
      bookingData.assigned_by
    );
    return { ...bookingData, id, assigned_at: now };
  }
  static delete(id) {
    const stmt = db.prepare("DELETE FROM umrah_group_bookings WHERE id = ?");
    const result = stmt.run(id);
    return result.changes > 0;
  }
  static deleteByPassenger(passengerId, passengerType) {
    const stmt = db.prepare(
      "DELETE FROM umrah_group_bookings WHERE passenger_id = ? AND passenger_type = ?"
    );
    const result = stmt.run(passengerId, passengerType);
    return result.changes > 0;
  }
}
const JWT_SECRET = process.env.JWT_SECRET || "bd-ticketpro-secret-key-2024";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
function generateToken(user) {
  const payload = {
    userId: user.id,
    username: user.username,
    role: user.role
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}
function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
}
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.substring(7) : null;
  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Access token required"
    });
  }
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token"
    });
  }
  const user = UserRepository.findById(payload.userId);
  if (!user || user.status !== "active") {
    return res.status(401).json({
      success: false,
      message: "User not found or inactive"
    });
  }
  delete user.password_hash;
  req.user = user;
  next();
}
const PERMISSIONS = {
  admin: [
    "view_buying_price",
    "edit_batches",
    "delete_batches",
    "create_batches",
    "view_profit",
    "override_locks",
    "manage_users",
    "view_all_bookings",
    "confirm_bookings",
    "confirm_sales",
    "delete_bookings",
    "system_settings",
    "manage_umrah"
  ],
  manager: [
    "view_tickets",
    "create_bookings",
    "confirm_bookings",
    "confirm_sales",
    "view_all_bookings",
    "manage_umrah"
  ],
  staff: ["view_tickets", "create_bookings", "partial_payments"]
};
function hasPermission(role, permission) {
  return PERMISSIONS[role]?.includes(permission) || false;
}
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }
    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({
        success: false,
        message: `Permission '${permission}' required`
      });
    }
    next();
  };
}
const router$6 = Router();
const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required")
});
router$6.post("/login", async (req, res) => {
  try {
    const { username, password } = loginSchema.parse(req.body);
    const user = UserRepository.findByUsername(username);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }
    if (user.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Account is inactive"
      });
    }
    if (!UserRepository.verifyPassword(password, user.password_hash)) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }
    UserRepository.updateLastLogin(user.id);
    ActivityLogRepository.create({
      user_id: user.id,
      action: "login",
      entity_type: "auth",
      ip_address: req.ip || req.connection.remoteAddress,
      user_agent: req.get("User-Agent")
    });
    const token = generateToken(user);
    delete user.password_hash;
    res.json({
      success: true,
      message: "Login successful",
      data: {
        user,
        token
      }
    });
  } catch (error) {
    console.error("Login error:", error);
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$6.get("/me", authenticate, async (req, res) => {
  try {
    const user = req.user;
    res.json({
      success: true,
      message: "User profile retrieved",
      data: user
    });
  } catch (error) {
    console.error("Get profile error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$6.post("/logout", async (req, res) => {
  try {
    res.json({
      success: true,
      message: "Logout successful"
    });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
function calculateFinancialSummary() {
  const batches = db.prepare(
    `
    SELECT * FROM ticket_batches ORDER BY created_at DESC
  `
  ).all();
  const tickets = db.prepare(
    `
    SELECT 
      t.*,
      tb.buying_price as batch_buying_price,
      tb.country_code,
      tb.airline_name
    FROM tickets t
    JOIN ticket_batches tb ON t.batch_id = tb.id
  `
  ).all();
  const confirmedBookings = db.prepare(
    `
    SELECT 
      b.*,
      t.selling_price as ticket_selling_price,
      tb.buying_price as batch_buying_price
    FROM bookings b
    JOIN tickets t ON b.ticket_id = t.id
    JOIN ticket_batches tb ON t.batch_id = tb.id
    WHERE b.status = 'confirmed'
  `
  ).all();
  const totalInvestment = batches.reduce((sum, batch) => {
    return sum + batch.buying_price * batch.quantity;
  }, 0);
  const totalRevenue = confirmedBookings.reduce((sum, booking) => {
    return sum + booking.selling_price;
  }, 0);
  const totalProfit = confirmedBookings.reduce((sum, booking) => {
    return sum + (booking.selling_price - booking.batch_buying_price);
  }, 0);
  const ticketCounts = tickets.reduce(
    (counts, ticket) => {
      counts[ticket.status] = (counts[ticket.status] || 0) + 1;
      return counts;
    },
    {}
  );
  const totalTicketsBought = batches.reduce(
    (sum, batch) => sum + batch.quantity,
    0
  );
  const totalTicketsSold = ticketCounts.sold || 0;
  const totalTicketsAvailable = ticketCounts.available || 0;
  const totalTicketsBooked = ticketCounts.booked || 0;
  const totalTicketsLocked = ticketCounts.locked || 0;
  const profitMargin = totalRevenue > 0 ? totalProfit / totalRevenue * 100 : 0;
  const inventoryUtilization = totalTicketsBought > 0 ? totalTicketsSold / totalTicketsBought * 100 : 0;
  const averageBuyingPrice = totalTicketsBought > 0 ? totalInvestment / totalTicketsBought : 0;
  const averageSellingPrice = totalTicketsSold > 0 ? totalRevenue / totalTicketsSold : 0;
  const roi = totalInvestment > 0 ? totalProfit / totalInvestment * 100 : 0;
  return {
    totalInvestment: Math.round(totalInvestment),
    totalRevenue: Math.round(totalRevenue),
    totalProfit: Math.round(totalProfit),
    totalTicketsBought,
    totalTicketsSold,
    totalTicketsAvailable,
    totalTicketsBooked,
    totalTicketsLocked,
    profitMargin: Math.round(profitMargin * 100) / 100,
    inventoryUtilization: Math.round(inventoryUtilization * 100) / 100,
    averageBuyingPrice: Math.round(averageBuyingPrice),
    averageSellingPrice: Math.round(averageSellingPrice),
    roi: Math.round(roi * 100) / 100
  };
}
function calculateTodaysSales() {
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const todaySales = db.prepare(
    `
    SELECT 
      COUNT(*) as count,
      SUM(selling_price) as amount
    FROM bookings
    WHERE status = 'confirmed' 
    AND DATE(confirmed_at) = ?
  `
  ).get(today);
  return {
    amount: Math.round(todaySales.amount || 0),
    count: todaySales.count || 0
  };
}
function getLowStockCountries() {
  const countries = db.prepare(
    `
    SELECT 
      tb.country_code,
      SUM(CASE WHEN t.status = 'available' THEN 1 ELSE 0 END) as available,
      COUNT(*) as total
    FROM tickets t
    JOIN ticket_batches tb ON t.batch_id = tb.id
    GROUP BY tb.country_code
    HAVING (available * 1.0 / total) < 0.2 AND total > 0
  `
  ).all();
  return countries.map((c) => c.country_code);
}
function calculatePotentialProfit(ticketId, sellingPrice) {
  const ticketData = db.prepare(
    `
    SELECT tb.buying_price
    FROM tickets t
    JOIN ticket_batches tb ON t.batch_id = tb.id
    WHERE t.id = ?
  `
  ).get(ticketId);
  if (!ticketData) return 0;
  return Math.round(sellingPrice - ticketData.buying_price);
}
function getTopPerformingCountries(limit = 5) {
  const countries = db.prepare(
    `
    SELECT 
      tb.country_code,
      SUM(b.selling_price - tb.buying_price) as total_profit,
      COUNT(*) as tickets_sold,
      AVG(b.selling_price - tb.buying_price) as profit_per_ticket
    FROM bookings b
    JOIN tickets t ON b.ticket_id = t.id
    JOIN ticket_batches tb ON t.batch_id = tb.id
    WHERE b.status = 'confirmed'
    GROUP BY tb.country_code
    ORDER BY total_profit DESC
    LIMIT ?
  `
  ).all(limit);
  return countries.map((c) => ({
    ...c,
    total_profit: Math.round(c.total_profit),
    profit_per_ticket: Math.round(c.profit_per_ticket)
  }));
}
function calculateOptimalSellingPrice(buyingPrice, countryCode) {
  const countryAvg = db.prepare(
    `
    SELECT AVG(selling_price) as avg_price
    FROM bookings b
    JOIN tickets t ON b.ticket_id = t.id
    JOIN ticket_batches tb ON t.batch_id = tb.id
    WHERE tb.country_code = ? AND b.status = 'confirmed'
  `
  ).get(countryCode);
  if (!countryAvg?.avg_price) {
    return Math.round(buyingPrice * 1.3);
  }
  const minSellingPrice = Math.round(buyingPrice * 1.2);
  const historicalPrice = Math.round(countryAvg.avg_price);
  return Math.max(minSellingPrice, historicalPrice);
}
function validateBooking(ticketId, sellingPrice) {
  const ticket = db.prepare(
    `
    SELECT 
      t.*,
      tb.buying_price,
      tb.country_code,
      tb.airline_name
    FROM tickets t
    JOIN ticket_batches tb ON t.batch_id = tb.id
    WHERE t.id = ?
  `
  ).get(ticketId);
  if (!ticket) {
    return { valid: false, error: "Ticket not found" };
  }
  if (ticket.status !== "available") {
    return {
      valid: false,
      error: `Ticket is ${ticket.status}, not available for booking`
    };
  }
  if (sellingPrice <= 0) {
    return { valid: false, error: "Selling price must be positive" };
  }
  const minPrice = ticket.buying_price * 1.05;
  if (sellingPrice < minPrice) {
    return {
      valid: false,
      error: `Selling price too low. Minimum recommended: ৳${Math.round(minPrice)}`
    };
  }
  return { valid: true, ticketData: ticket };
}
const router$5 = Router();
router$5.use(authenticate);
router$5.get("/", async (req, res) => {
  try {
    const { country, status, airline, limit = 50, offset = 0 } = req.query;
    let tickets = TicketRepository.findAll();
    if (country) {
      tickets = tickets.filter(
        (ticket) => ticket.batch.country_code === country
      );
    }
    if (status) {
      tickets = tickets.filter((ticket) => ticket.status === status);
    }
    if (airline) {
      tickets = tickets.filter(
        (ticket) => ticket.batch.airline_name.toLowerCase().includes(airline.toLowerCase())
      );
    }
    const startIndex = parseInt(offset);
    const endIndex = startIndex + parseInt(limit);
    const paginatedTickets = tickets.slice(startIndex, endIndex);
    const userCanViewBuyingPrice = hasPermission(
      req.user.role,
      "view_buying_price"
    );
    if (!userCanViewBuyingPrice) {
      paginatedTickets.forEach((ticket) => {
        if (ticket.batch) {
          delete ticket.batch.buying_price;
        }
      });
    }
    res.json({
      success: true,
      message: "Tickets retrieved successfully",
      data: {
        tickets: paginatedTickets,
        total: tickets.length,
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  } catch (error) {
    console.error("Get tickets error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.get("/all", async (req, res) => {
  try {
    const { status, airline, limit = 1e3, offset = 0 } = req.query;
    let tickets = TicketRepository.findAll();
    if (status) {
      tickets = tickets.filter((ticket) => ticket.status === status);
    }
    if (airline) {
      tickets = tickets.filter(
        (ticket) => ticket.batch.airline_name.toLowerCase().includes(airline.toLowerCase())
      );
    }
    const startIndex = parseInt(offset);
    const endIndex = startIndex + parseInt(limit);
    const paginatedTickets = tickets.slice(startIndex, endIndex);
    const countries = CountryRepository.findAll();
    const ticketsWithCountryInfo = paginatedTickets.map((ticket) => {
      const country = countries.find(
        (c) => c.code === ticket.batch.country_code
      );
      return {
        ...ticket,
        country: country ? {
          code: country.code,
          name: country.name,
          flag: country.flag
        } : null,
        batch: {
          ...ticket.batch,
          airline: ticket.batch.airline_name,
          flight_date: ticket.batch.departure_date,
          departure_time: ticket.batch.departure_time,
          arrival_time: ticket.batch.arrival_time,
          origin: ticket.batch.origin_city || "Dhaka",
          destination: country?.name || "Unknown",
          flight_number: ticket.batch.flight_number || `${ticket.batch.airline_name}-${Math.floor(Math.random() * 1e3)}`
        }
      };
    });
    const userCanViewBuyingPrice = hasPermission(
      req.user.role,
      "view_buying_price"
    );
    if (!userCanViewBuyingPrice) {
      ticketsWithCountryInfo.forEach((ticket) => {
        if (ticket.batch) {
          delete ticket.batch.buying_price;
        }
        delete ticket.buying_price;
      });
    }
    res.json({
      success: true,
      message: "All tickets retrieved successfully",
      data: {
        tickets: ticketsWithCountryInfo,
        total: tickets.length,
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  } catch (error) {
    console.error("Get all tickets error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.get("/country/:countryCode", async (req, res) => {
  try {
    const { countryCode } = req.params;
    const { status, airline } = req.query;
    let tickets = TicketRepository.findByCountry(countryCode.toUpperCase());
    if (status) {
      tickets = tickets.filter((ticket) => ticket.status === status);
    }
    if (airline) {
      tickets = tickets.filter(
        (ticket) => ticket.batch.airline_name.toLowerCase().includes(airline.toLowerCase())
      );
    }
    const userCanViewBuyingPrice = hasPermission(
      req.user.role,
      "view_buying_price"
    );
    if (!userCanViewBuyingPrice) {
      tickets.forEach((ticket) => {
        if (ticket.batch) {
          delete ticket.batch.buying_price;
        }
      });
    }
    res.json({
      success: true,
      message: "Country tickets retrieved successfully",
      data: {
        tickets,
        country: countryCode,
        total: tickets.length
      }
    });
  } catch (error) {
    console.error("Get country tickets error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const ticket = TicketRepository.findById(id);
    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found"
      });
    }
    const userCanViewBuyingPrice = hasPermission(
      req.user.role,
      "view_buying_price"
    );
    if (!userCanViewBuyingPrice && ticket.batch) {
      delete ticket.batch.buying_price;
    }
    res.json({
      success: true,
      message: "Ticket retrieved successfully",
      data: { ticket }
    });
  } catch (error) {
    console.error("Get ticket error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.patch("/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!["available", "booked", "locked", "sold"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status"
      });
    }
    if (status === "sold" && !hasPermission(req.user.role, "confirm_sales")) {
      return res.status(403).json({
        success: false,
        message: "Permission required to mark tickets as sold"
      });
    }
    const ticket = TicketRepository.findById(id);
    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found"
      });
    }
    const success = TicketRepository.updateStatus(
      id,
      status,
      status === "sold" ? req.user.id : void 0
    );
    if (success) {
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "update_ticket_status",
        entity_type: "ticket",
        entity_id: id,
        details: JSON.stringify({
          old_status: ticket.status,
          new_status: status
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        message: "Ticket status updated successfully"
      });
    } else {
      res.status(500).json({
        success: false,
        message: "Failed to update ticket status"
      });
    }
  } catch (error) {
    console.error("Update ticket status error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.get("/countries/stats", async (req, res) => {
  try {
    console.log("📊 Countries stats API called");
    const countries = CountryRepository.findAll();
    console.log(`🌍 Found ${countries.length} countries:`, countries);
    const stats = TicketBatchRepository.getStatsByCountry();
    console.log(`📈 Ticket stats:`, stats);
    const countriesWithStats = countries.map((country) => {
      const countryStats = stats.find(
        (stat) => stat.country_code === country.code
      );
      const result = {
        ...country,
        totalTickets: countryStats?.total_tickets || 0,
        availableTickets: countryStats?.available_tickets || 0
      };
      console.log(
        `🏁 ${country.name} (${country.code}): ${result.totalTickets} total, ${result.availableTickets} available`
      );
      if (countryStats) {
        console.log(`   📈 Raw stats for ${country.code}:`, countryStats);
      } else {
        console.log(`   ⚠️  No stats found for ${country.code}`);
      }
      return result;
    });
    const grandTotal = countriesWithStats.reduce(
      (sum, c) => sum + c.totalTickets,
      0
    );
    const grandAvailable = countriesWithStats.reduce(
      (sum, c) => sum + c.availableTickets,
      0
    );
    console.log(
      `✅ Grand totals: ${grandTotal} total, ${grandAvailable} available`
    );
    console.log("✅ Sending countries response");
    res.json({
      success: true,
      message: "Countries with statistics retrieved successfully",
      data: {
        countries: countriesWithStats,
        totals: {
          total: grandTotal,
          available: grandAvailable
        }
      }
    });
  } catch (error) {
    console.error("❌ Get countries stats error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$5.get("/dashboard/stats", async (req, res) => {
  try {
    const financialSummary = calculateFinancialSummary();
    const todaysSales = calculateTodaysSales();
    const lowStockCountries = getLowStockCountries();
    const topCountries = getTopPerformingCountries(3);
    const currentTime = /* @__PURE__ */ new Date();
    const currentHour = currentTime.getHours();
    const dashboardData = {
      // Core financial metrics
      totalInvestment: financialSummary.totalInvestment,
      totalRevenue: financialSummary.totalRevenue,
      totalProfit: financialSummary.totalProfit,
      profitMargin: financialSummary.profitMargin,
      roi: financialSummary.roi,
      // Inventory metrics
      totalInventory: financialSummary.totalTicketsBought,
      totalSold: financialSummary.totalTicketsSold,
      totalAvailable: financialSummary.totalTicketsAvailable,
      totalBooked: financialSummary.totalTicketsBooked,
      totalLocked: financialSummary.totalTicketsLocked,
      inventoryUtilization: financialSummary.inventoryUtilization,
      // Pricing metrics
      averageBuyingPrice: financialSummary.averageBuyingPrice,
      averageSellingPrice: financialSummary.averageSellingPrice,
      // Today's performance
      todaysSales: {
        amount: todaysSales.amount,
        count: todaysSales.count
      },
      // Alerts and insights
      lowStockAlerts: lowStockCountries.length,
      lowStockCountries,
      // Top performers
      topPerformingCountry: topCountries[0]?.country_code || "N/A",
      topCountries,
      // Real-time data
      lastUpdated: currentTime.toISOString(),
      peakHour: `${currentHour}:00`,
      systemStatus: "operational",
      // Business insights
      insights: {
        mostProfitableCountry: topCountries[0]?.country_code || "N/A",
        averageProfitPerTicket: topCountries[0]?.profit_per_ticket || 0,
        inventoryHealthy: lowStockCountries.length === 0,
        profitabilityStatus: financialSummary.profitMargin > 20 ? "excellent" : financialSummary.profitMargin > 10 ? "good" : financialSummary.profitMargin > 0 ? "fair" : "poor"
      }
    };
    res.json({
      success: true,
      message: "Dashboard statistics retrieved successfully",
      data: dashboardData,
      timestamp: currentTime.toISOString()
    });
  } catch (error) {
    console.error("❌ Dashboard stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to load dashboard statistics",
      error: error instanceof Error ? error.message : "Unknown error"
    });
  }
});
router$5.get("/debug/counts", async (req, res) => {
  try {
    const allTickets = TicketRepository.findAll();
    console.log(`🔍 Debug: Found ${allTickets.length} tickets in database`);
    const stats = TicketBatchRepository.getStatsByCountry();
    console.log(`🔍 Debug: Countries stats:`, stats);
    const totalFromStats = stats.reduce(
      (sum, stat) => sum + stat.total_tickets,
      0
    );
    const availableFromStats = stats.reduce(
      (sum, stat) => sum + stat.available_tickets,
      0
    );
    const totalFromTickets = allTickets.length;
    const availableFromTickets = allTickets.filter(
      (t) => t.status === "available"
    ).length;
    const debugInfo = {
      fromStats: {
        total: totalFromStats,
        available: availableFromStats,
        breakdown: stats
      },
      fromTickets: {
        total: totalFromTickets,
        available: availableFromTickets,
        statusBreakdown: {
          available: allTickets.filter((t) => t.status === "available").length,
          booked: allTickets.filter((t) => t.status === "booked").length,
          locked: allTickets.filter((t) => t.status === "locked").length,
          sold: allTickets.filter((t) => t.status === "sold").length
        }
      },
      discrepancy: {
        total: totalFromTickets - totalFromStats,
        available: availableFromTickets - availableFromStats
      }
    };
    console.log("🔍 Debug info:", debugInfo);
    res.json({
      success: true,
      message: "Debug information retrieved",
      data: debugInfo
    });
  } catch (error) {
    console.error("Debug counts error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
const router$4 = Router();
router$4.use(authenticate);
const createBatchSchema = z.object({
  country: z.string().min(1, "Country is required"),
  airline: z.string().min(1, "Airline is required"),
  flightDate: z.string().min(1, "Flight date is required"),
  flightTime: z.string().min(1, "Flight time is required"),
  buyingPrice: z.number().min(0, "Buying price must be positive"),
  quantity: z.number().min(1, "Quantity must be at least 1"),
  agentName: z.string().min(1, "Agent name is required"),
  agentContact: z.string().optional(),
  agentAddress: z.string().optional(),
  remarks: z.string().optional()
});
router$4.get(
  "/",
  requirePermission("view_profit"),
  async (req, res) => {
    try {
      const { country, airline, dateFrom, dateTo } = req.query;
      let batches = TicketBatchRepository.findAll();
      if (country) {
        batches = batches.filter((batch) => batch.country_code === country);
      }
      if (airline) {
        batches = batches.filter(
          (batch) => batch.airline_name.toLowerCase().includes(airline.toLowerCase())
        );
      }
      if (dateFrom) {
        batches = batches.filter((batch) => batch.flight_date >= dateFrom);
      }
      if (dateTo) {
        batches = batches.filter((batch) => batch.flight_date <= dateTo);
      }
      const batchesWithStats = batches.map((batch) => {
        const tickets = TicketRepository.findAll().filter(
          (ticket) => ticket.batch_id === batch.id
        );
        const sold = tickets.filter(
          (ticket) => ticket.status === "sold"
        ).length;
        const locked = tickets.filter(
          (ticket) => ticket.status === "locked"
        ).length;
        const available = tickets.filter(
          (ticket) => ticket.status === "available"
        ).length;
        const soldTickets = tickets.filter(
          (ticket) => ticket.status === "sold"
        );
        const totalRevenue = soldTickets.reduce(
          (sum, ticket) => sum + ticket.selling_price,
          0
        );
        const totalCost = sold * batch.buying_price;
        const profit = totalRevenue - totalCost;
        return {
          ...batch,
          sold,
          locked,
          available,
          totalCost: batch.buying_price * batch.quantity,
          profit
        };
      });
      res.json({
        success: true,
        message: "Ticket batches retrieved successfully",
        data: {
          batches: batchesWithStats,
          total: batchesWithStats.length
        }
      });
    } catch (error) {
      console.error("Get ticket batches error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$4.get(
  "/:id",
  requirePermission("view_profit"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const batch = TicketBatchRepository.findById(id);
      if (!batch) {
        return res.status(404).json({
          success: false,
          message: "Ticket batch not found"
        });
      }
      const tickets = TicketRepository.findAll().filter(
        (ticket) => ticket.batch_id === id
      );
      res.json({
        success: true,
        message: "Ticket batch retrieved successfully",
        data: {
          batch,
          tickets
        }
      });
    } catch (error) {
      console.error("Get ticket batch error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$4.post(
  "/",
  requirePermission("create_batches"),
  async (req, res) => {
    try {
      const batchData = createBatchSchema.parse(req.body);
      const batch = TicketBatchRepository.create({
        country_code: batchData.country.toUpperCase(),
        airline_name: batchData.airline,
        flight_date: batchData.flightDate,
        flight_time: batchData.flightTime,
        buying_price: batchData.buyingPrice,
        quantity: batchData.quantity,
        agent_name: batchData.agentName,
        agent_contact: batchData.agentContact,
        agent_address: batchData.agentAddress,
        remarks: batchData.remarks,
        created_by: req.user.id
      });
      const createdTickets = [];
      for (let i = 1; i <= batchData.quantity; i++) {
        const airlineCode = batchData.airline === "Air Arabia" ? "G9" : batchData.airline === "Emirates" ? "EK" : batchData.airline === "Qatar Airways" ? "QR" : batchData.airline === "Saudi Airlines" ? "SV" : batchData.airline === "Flydubai" ? "FZ" : "XX";
        const flightNumber = `${airlineCode} ${Math.floor(Math.random() * 900) + 100}`;
        const sellingPrice = calculateOptimalSellingPrice(
          batchData.buyingPrice,
          batchData.country.toUpperCase()
        );
        const ticket = TicketRepository.create({
          batch_id: batch.id,
          flight_number: flightNumber,
          status: "available",
          selling_price: sellingPrice,
          aircraft: batchData.airline === "Air Arabia" ? "Airbus A320" : batchData.airline === "Emirates" ? "Boeing 777" : batchData.airline === "Qatar Airways" ? "Boeing 787" : "Airbus A321",
          terminal: `Terminal ${Math.floor(Math.random() * 3) + 1}`,
          arrival_time: "18:45",
          // Default arrival time
          duration: "4h 15m",
          // Default duration
          available_seats: 1,
          total_seats: 1
        });
        createdTickets.push(ticket);
      }
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "create_ticket_batch",
        entity_type: "ticket_batch",
        entity_id: batch.id,
        details: JSON.stringify({
          airline: batchData.airline,
          country: batchData.country,
          quantity: batchData.quantity,
          buying_price: batchData.buyingPrice
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
      res.status(201).json({
        success: true,
        message: "Ticket batch created successfully",
        data: {
          batch,
          ticketsCreated: createdTickets.length
        }
      });
    } catch (error) {
      console.error("Create ticket batch error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$4.put(
  "/:id",
  requirePermission("edit_batches"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const batch = TicketBatchRepository.findById(id);
      if (!batch) {
        return res.status(404).json({
          success: false,
          message: "Ticket batch not found"
        });
      }
      res.json({
        success: true,
        message: "Ticket batch updated successfully"
      });
    } catch (error) {
      console.error("Update ticket batch error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$4.delete(
  "/:id",
  requirePermission("delete_batches"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const batch = TicketBatchRepository.findById(id);
      if (!batch) {
        return res.status(404).json({
          success: false,
          message: "Ticket batch not found"
        });
      }
      const tickets = TicketRepository.findAll().filter(
        (ticket) => ticket.batch_id === id
      );
      const hasSoldTickets = tickets.some((ticket) => ticket.status === "sold");
      if (hasSoldTickets) {
        return res.status(400).json({
          success: false,
          message: "Cannot delete batch with sold tickets"
        });
      }
      res.json({
        success: true,
        message: "Ticket batch deleted successfully"
      });
    } catch (error) {
      console.error("Delete ticket batch error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
const router$3 = Router();
router$3.use(authenticate);
const createBookingSchema = z.object({
  ticketId: z.string().min(1, "Ticket ID is required"),
  agentInfo: z.object({
    name: z.string().min(1, "Agent name is required"),
    phone: z.string().optional(),
    email: z.string().email().optional()
  }),
  passengerInfo: z.object({
    name: z.string().min(1, "Passenger name is required"),
    passportNo: z.string().min(1, "Passport number is required"),
    phone: z.string().min(1, "Passenger phone is required"),
    paxCount: z.number().min(1).max(1, "Only 1 passenger allowed per ticket"),
    email: z.string().email().optional()
  }),
  sellingPrice: z.number().min(0, "Selling price must be positive"),
  paymentType: z.enum(["full", "partial"]),
  partialAmount: z.number().min(0).optional(),
  paymentMethod: z.string().default("cash"),
  paymentDetails: z.string().optional(),
  comments: z.string().optional()
});
router$3.get("/", async (req, res) => {
  try {
    const { status, limit = 50, offset = 0 } = req.query;
    let bookings;
    if (hasPermission(req.user.role, "view_all_bookings")) {
      bookings = BookingRepository.findAllForFrontend();
    } else {
      const userBookings = BookingRepository.findByUser(req.user.id);
      bookings = userBookings.map(
        (booking) => BookingRepository.transformForFrontend(booking)
      );
    }
    if (status) {
      bookings = bookings.filter((booking) => booking.status === status);
    }
    const startIndex = parseInt(offset);
    const endIndex = startIndex + parseInt(limit);
    const paginatedBookings = bookings.slice(startIndex, endIndex);
    res.json({
      success: true,
      message: "Bookings retrieved successfully",
      data: {
        bookings: paginatedBookings,
        total: bookings.length,
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  } catch (error) {
    console.error("Get bookings error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$3.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const booking = BookingRepository.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }
    const canViewAllBookings = hasPermission(
      req.user.role,
      "view_all_bookings"
    );
    if (!canViewAllBookings && booking.created_by !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }
    const ticket = TicketRepository.findById(booking.ticket_id);
    res.json({
      success: true,
      message: "Booking retrieved successfully",
      data: {
        booking,
        ticket
      }
    });
  } catch (error) {
    console.error("Get booking error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$3.post("/", async (req, res) => {
  try {
    const bookingData = createBookingSchema.parse(req.body);
    const validation = validateBooking(
      bookingData.ticketId,
      bookingData.sellingPrice
    );
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: validation.error
      });
    }
    const ticket = validation.ticketData;
    const potentialProfit = calculatePotentialProfit(
      bookingData.ticketId,
      bookingData.sellingPrice
    );
    console.log(
      `💰 Booking validation - Buying Price: ৳${ticket.buying_price}, Selling Price: ৳${bookingData.sellingPrice}, Potential Profit: ৳${potentialProfit}`
    );
    if (bookingData.passengerInfo.paxCount !== 1) {
      return res.status(400).json({
        success: false,
        message: `নিয়ম লঙ্ঘন: ১ জন যাত্রী = ১ টি টিকেট। ${bookingData.passengerInfo.paxCount} জন যাত্রীর জন্য ${bookingData.passengerInfo.paxCount} টি আলাদা টিকেট বুক করুন / Rule violation: 1 Passenger = 1 Ticket. Please book ${bookingData.passengerInfo.paxCount} separate tickets for ${bookingData.passengerInfo.paxCount} passengers`
      });
    }
    if (bookingData.paymentType === "partial") {
      if (!bookingData.partialAmount || bookingData.partialAmount <= 0) {
        return res.status(400).json({
          success: false,
          message: "Partial amount is required for partial payments"
        });
      }
      const totalAmount = bookingData.sellingPrice * bookingData.passengerInfo.paxCount;
      if (bookingData.partialAmount >= totalAmount) {
        return res.status(400).json({
          success: false,
          message: "Partial amount cannot be greater than or equal to total amount"
        });
      }
    }
    const booking = BookingRepository.create({
      ticket_id: bookingData.ticketId,
      agent_name: bookingData.agentInfo.name,
      agent_phone: bookingData.agentInfo.phone,
      agent_email: bookingData.agentInfo.email,
      passenger_name: bookingData.passengerInfo.name,
      passenger_passport: bookingData.passengerInfo.passportNo,
      passenger_phone: bookingData.passengerInfo.phone,
      passenger_email: bookingData.passengerInfo.email,
      pax_count: bookingData.passengerInfo.paxCount,
      selling_price: bookingData.sellingPrice,
      payment_type: bookingData.paymentType,
      partial_amount: bookingData.partialAmount,
      payment_method: bookingData.paymentMethod,
      payment_details: bookingData.paymentDetails,
      comments: bookingData.comments,
      status: bookingData.paymentType === "full" ? "confirmed" : "pending",
      created_by: req.user.id
    });
    const newTicketStatus = bookingData.paymentType === "full" ? "sold" : "locked";
    TicketRepository.updateStatus(
      bookingData.ticketId,
      newTicketStatus,
      bookingData.paymentType === "full" ? req.user.id : void 0
    );
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "create_booking",
      entity_type: "booking",
      entity_id: booking.id,
      details: JSON.stringify({
        ticket_id: bookingData.ticketId,
        passenger_name: bookingData.passengerInfo.name,
        payment_type: bookingData.paymentType,
        amount: bookingData.paymentType === "full" ? bookingData.sellingPrice * bookingData.passengerInfo.paxCount : bookingData.partialAmount
      }),
      ip_address: req.ip || req.connection.remoteAddress,
      user_agent: req.get("User-Agent")
    });
    res.status(201).json({
      success: true,
      message: "Booking created successfully",
      data: {
        booking,
        bookingId: booking.id
      }
    });
  } catch (error) {
    console.error("Create booking error:", error);
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$3.patch("/:id/status", async (req, res) => {
  try {
    console.log("Updating booking status:", {
      id: req.params.id,
      status: req.body.status
    });
    const { id } = req.params;
    const { status } = req.body;
    if (!["pending", "confirmed", "cancelled", "expired"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status"
      });
    }
    console.log("Finding booking with ID:", id);
    const booking = BookingRepository.findById(id);
    if (!booking) {
      console.log("Booking not found:", id);
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }
    console.log("Found booking:", {
      id: booking.id,
      current_status: booking.status
    });
    const canViewAllBookings = hasPermission(
      req.user.role,
      "view_all_bookings"
    );
    if (!canViewAllBookings && booking.created_by !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }
    if (status === "confirmed" && !hasPermission(req.user.role, "confirm_sales")) {
      return res.status(403).json({
        success: false,
        message: "Permission required to confirm bookings"
      });
    }
    console.log("Attempting to update booking status:", {
      id,
      from: booking.status,
      to: status
    });
    let success;
    try {
      success = BookingRepository.updateStatus(id, status);
      console.log("Booking status update result:", success);
    } catch (error) {
      console.error("Error updating booking status:", error);
      return res.status(500).json({
        success: false,
        message: "Database error updating booking status"
      });
    }
    if (success) {
      let newTicketStatus = "available";
      try {
        if (status === "confirmed") {
          newTicketStatus = "sold";
          TicketRepository.updateStatus(
            booking.ticket_id,
            newTicketStatus,
            req.user.id
          );
        } else if (status === "cancelled" || status === "expired") {
          newTicketStatus = "available";
          TicketRepository.updateStatus(booking.ticket_id, newTicketStatus);
        }
      } catch (error) {
        console.error("Error updating ticket status:", error);
      }
      try {
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "update_booking_status",
          entity_type: "booking",
          entity_id: id,
          details: JSON.stringify({
            old_status: booking.status,
            new_status: status,
            ticket_status: newTicketStatus
          }),
          ip_address: req.ip || "127.0.0.1",
          user_agent: req.get("User-Agent") || "Unknown"
        });
      } catch (activityError) {
        console.error("Activity logging failed:", activityError);
      }
      res.json({
        success: true,
        message: "Booking status updated successfully"
      });
    } else {
      res.status(500).json({
        success: false,
        message: "Failed to update booking status"
      });
    }
  } catch (error) {
    console.error("Update booking status error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$3.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const booking = BookingRepository.findById(id);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }
    const canViewAllBookings = hasPermission(
      req.user.role,
      "view_all_bookings"
    );
    if (!canViewAllBookings && booking.created_by !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }
    if (booking.status === "confirmed" && !hasPermission(req.user.role, "override_locks")) {
      return res.status(400).json({
        success: false,
        message: "Cannot cancel confirmed booking without override permission"
      });
    }
    BookingRepository.updateStatus(id, "cancelled");
    TicketRepository.updateStatus(booking.ticket_id, "available");
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "cancel_booking",
      entity_type: "booking",
      entity_id: id,
      details: JSON.stringify({
        reason: "manual_cancellation"
      }),
      ip_address: req.ip || req.connection.remoteAddress,
      user_agent: req.get("User-Agent")
    });
    res.json({
      success: true,
      message: "Booking cancelled successfully"
    });
  } catch (error) {
    console.error("Cancel booking error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
const router$2 = Router();
router$2.use(authenticate);
const createUserSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email").optional(),
  phone: z.string().optional(),
  role: z.enum(["admin", "manager", "staff"]),
  status: z.enum(["active", "inactive"]).default("active")
});
const updateUserSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  role: z.enum(["admin", "manager", "staff"]).optional(),
  status: z.enum(["active", "inactive"]).optional()
});
const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(6, "New password must be at least 6 characters"),
  confirmPassword: z.string().min(1, "Password confirmation is required")
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords don't match",
  path: ["confirmPassword"]
});
router$2.get(
  "/",
  requirePermission("manage_users"),
  async (req, res) => {
    try {
      const users = UserRepository.findAll();
      const safeUsers = users.map((user) => {
        const { password_hash, ...safeUser } = user;
        return safeUser;
      });
      res.json({
        success: true,
        message: "Users retrieved successfully",
        data: { users: safeUsers }
      });
    } catch (error) {
      console.error("Get users error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$2.get(
  "/:id",
  requirePermission("manage_users"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const user = UserRepository.findById(id);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }
      const { password_hash, ...safeUser } = user;
      res.json({
        success: true,
        message: "User retrieved successfully",
        data: { user: safeUser }
      });
    } catch (error) {
      console.error("Get user error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$2.post(
  "/",
  requirePermission("manage_users"),
  async (req, res) => {
    try {
      const userData = createUserSchema.parse(req.body);
      const existingUser = UserRepository.findByUsername(userData.username);
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: "Username already exists"
        });
      }
      const user = UserRepository.create(userData);
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "create_user",
        entity_type: "user",
        entity_id: user.id,
        details: JSON.stringify({
          username: userData.username,
          role: userData.role,
          created_by: req.user.name
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
      const { password_hash, ...safeUser } = user;
      res.status(201).json({
        success: true,
        message: "User created successfully",
        data: { user: safeUser }
      });
    } catch (error) {
      console.error("Create user error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$2.put(
  "/:id",
  requirePermission("manage_users"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const updates = updateUserSchema.parse(req.body);
      const user = UserRepository.findById(id);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }
      if (id === req.user.id && updates.role && updates.role !== "admin") {
        return res.status(400).json({
          success: false,
          message: "Cannot change your own admin role"
        });
      }
      const updatedUser = UserRepository.update(id, updates);
      if (updatedUser) {
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "update_user",
          entity_type: "user",
          entity_id: id,
          details: JSON.stringify({
            updates,
            updated_by: req.user.name
          }),
          ip_address: req.ip || req.connection.remoteAddress,
          user_agent: req.get("User-Agent")
        });
        const { password_hash, ...safeUser } = updatedUser;
        res.json({
          success: true,
          message: "User updated successfully",
          data: { user: safeUser }
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Failed to update user"
        });
      }
    } catch (error) {
      console.error("Update user error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$2.put("/profile/me", async (req, res) => {
  try {
    const updates = z.object({
      name: z.string().min(1).optional(),
      email: z.string().email().optional(),
      phone: z.string().optional()
    }).parse(req.body);
    const updatedUser = UserRepository.update(req.user.id, updates);
    if (updatedUser) {
      const { password_hash, ...safeUser } = updatedUser;
      res.json({
        success: true,
        message: "Profile updated successfully",
        data: { user: safeUser }
      });
    } else {
      res.status(500).json({
        success: false,
        message: "Failed to update profile"
      });
    }
  } catch (error) {
    console.error("Update profile error:", error);
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$2.put("/profile/password", async (req, res) => {
  try {
    const { currentPassword, newPassword } = updatePasswordSchema.parse(
      req.body
    );
    const user = UserRepository.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }
    if (!UserRepository.verifyPassword(currentPassword, user.password_hash)) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect"
      });
    }
    const bcrypt2 = require("bcryptjs");
    const newPasswordHash = bcrypt2.hashSync(newPassword, 10);
    UserRepository.update(req.user.id, { password_hash: newPasswordHash });
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "update_password",
      entity_type: "user",
      entity_id: req.user.id,
      ip_address: req.ip || req.connection.remoteAddress,
      user_agent: req.get("User-Agent")
    });
    res.json({
      success: true,
      message: "Password updated successfully"
    });
  } catch (error) {
    console.error("Update password error:", error);
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$2.delete(
  "/:id",
  requirePermission("manage_users"),
  async (req, res) => {
    try {
      const { id } = req.params;
      if (id === req.user.id) {
        return res.status(400).json({
          success: false,
          message: "Cannot delete your own account"
        });
      }
      const user = UserRepository.findById(id);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }
      const success = UserRepository.delete(id);
      if (success) {
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "delete_user",
          entity_type: "user",
          entity_id: id,
          details: JSON.stringify({
            deleted_username: user.username,
            deleted_by: req.user.name
          }),
          ip_address: req.ip || req.connection.remoteAddress,
          user_agent: req.get("User-Agent")
        });
        res.json({
          success: true,
          message: "User deleted successfully"
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Failed to delete user"
        });
      }
    } catch (error) {
      console.error("Delete user error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
const router$1 = Router();
router$1.use(authenticate);
router$1.use((req, res, next) => {
  console.log(`Settings route accessed: ${req.method} ${req.path}`);
  next();
});
router$1.get("/test", (req, res) => {
  console.log("Test endpoint called successfully!");
  res.json({
    success: true,
    message: "Settings route test successful",
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
});
const updateSettingsSchema = z.object({
  company_name: z.string().min(1).optional(),
  company_email: z.string().email().optional(),
  company_phone: z.string().optional(),
  company_address: z.string().optional(),
  default_currency: z.enum(["BDT", "USD", "EUR"]).optional(),
  timezone: z.string().optional(),
  language: z.enum(["en", "bn", "ar"]).optional(),
  auto_backup: z.boolean().optional(),
  email_notifications: z.boolean().optional(),
  sms_notifications: z.boolean().optional(),
  booking_timeout: z.number().min(1).max(48).optional()
});
router$1.get("/", async (req, res) => {
  try {
    const settingsRecord = SystemSettingsRepository.findAll();
    const settingsArray = Object.entries(settingsRecord).map(([key, value]) => ({
      key,
      value
    }));
    let filteredSettings = settingsArray;
    if (!req.user || !hasPermission(req.user.role, "system_settings")) {
      const allowedKeys = [
        "company_name",
        "company_email",
        "company_phone",
        "company_address",
        "default_currency",
        "timezone",
        "language"
      ];
      filteredSettings = settingsArray.filter(
        (setting) => allowedKeys.includes(setting.key)
      );
    }
    res.json({
      success: true,
      message: "System settings retrieved successfully",
      data: { settings: filteredSettings }
    });
  } catch (error) {
    console.error("Get settings error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$1.get("/:key", async (req, res) => {
  try {
    const { key } = req.params;
    const publicSettings = [
      "company_name",
      "default_currency",
      "timezone",
      "language",
      "booking_timeout"
    ];
    if (!publicSettings.includes(key) && req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }
    const value = SystemSettingsRepository.get(key);
    if (value === void 0) {
      return res.status(404).json({
        success: false,
        message: "Setting not found"
      });
    }
    res.json({
      success: true,
      message: "Setting retrieved successfully",
      data: { key, value }
    });
  } catch (error) {
    console.error("Get setting error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
});
router$1.put(
  "/",
  requirePermission("system_settings"),
  async (req, res) => {
    try {
      const updates = updateSettingsSchema.parse(req.body);
      const settingsToUpdate = {};
      for (const [key, value] of Object.entries(updates)) {
        if (value !== void 0) {
          settingsToUpdate[key] = typeof value === "boolean" ? value.toString() : value.toString();
        }
      }
      SystemSettingsRepository.setBatch(settingsToUpdate);
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "update_settings",
        entity_type: "system_settings",
        details: JSON.stringify({
          updates: settingsToUpdate,
          updated_by: req.user.name
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        message: "System settings updated successfully"
      });
    } catch (error) {
      console.error("Update settings error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$1.put(
  "/:key",
  requirePermission("system_settings"),
  async (req, res) => {
    try {
      const { key } = req.params;
      const { value } = req.body;
      if (value === void 0 || value === null) {
        return res.status(400).json({
          success: false,
          message: "Value is required"
        });
      }
      const validSettings = [
        "company_name",
        "company_email",
        "company_phone",
        "company_address",
        "default_currency",
        "timezone",
        "language",
        "auto_backup",
        "email_notifications",
        "sms_notifications",
        "booking_timeout"
      ];
      if (!validSettings.includes(key)) {
        return res.status(400).json({
          success: false,
          message: "Invalid setting key"
        });
      }
      const stringValue = typeof value === "boolean" ? value.toString() : value.toString();
      SystemSettingsRepository.set(key, stringValue);
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "update_setting",
        entity_type: "system_settings",
        details: JSON.stringify({
          key,
          old_value: SystemSettingsRepository.get(key),
          new_value: stringValue,
          updated_by: req.user.name
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        message: "Setting updated successfully"
      });
    } catch (error) {
      console.error("Update setting error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$1.get(
  "/export/data",
  requirePermission("system_settings"),
  async (req, res) => {
    try {
      const { format = "json" } = req.query;
      const exportData = {
        exported_at: (/* @__PURE__ */ new Date()).toISOString(),
        exported_by: req.user.name,
        version: "1.0",
        data: {
          settings: SystemSettingsRepository.findAll()
          // Add other data exports here
        }
      };
      if (format === "csv") {
        const csv = Object.entries(exportData.data.settings).map(([key, value]) => `${key},${value}`).join("\n");
        res.setHeader("Content-Type", "text/csv");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="bd-ticketpro-export.csv"'
        );
        res.send(`key,value
${csv}`);
      } else {
        res.setHeader("Content-Type", "application/json");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="bd-ticketpro-export.json"'
        );
        res.json(exportData);
      }
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "export_data",
        entity_type: "system",
        details: JSON.stringify({
          format,
          exported_by: req.user.name
        }),
        ip_address: req.ip || req.connection.remoteAddress,
        user_agent: req.get("User-Agent")
      });
    } catch (error) {
      console.error("Export data error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$1.get(
  "/logs/activity",
  requirePermission("system_settings"),
  async (req, res) => {
    try {
      const { limit = 100, user_id } = req.query;
      let logs;
      if (user_id) {
        logs = ActivityLogRepository.findByUser(
          user_id,
          parseInt(limit)
        );
      } else {
        logs = ActivityLogRepository.findRecent(parseInt(limit));
      }
      res.json({
        success: true,
        message: "Activity logs retrieved successfully",
        data: {
          logs,
          total: logs.length
        }
      });
    } catch (error) {
      console.error("Get activity logs error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error"
      });
    }
  }
);
router$1.get(
  "/system-info",
  async (req, res) => {
    console.log("System info route called");
    try {
      console.log("Building system info...");
      const systemInfo = {
        version: "1.0.0",
        uptime: formatUptime(os.uptime()),
        memory_usage: formatBytes(process.memoryUsage().heapUsed),
        cpu_usage: `${os.loadavg()[0].toFixed(2)}%`,
        disk_usage: await getDiskUsage(),
        active_sessions: 1,
        // You can implement session tracking
        total_users: 3,
        // Get from database
        total_bookings: 0,
        // Get from database
        database_size: await getDatabaseSize(),
        last_backup: getLastBackupTime()
      };
      console.log("System info built successfully:", systemInfo);
      res.json({
        success: true,
        message: "System information retrieved successfully",
        data: systemInfo
      });
    } catch (error) {
      console.error("Get system info error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  }
);
router$1.post(
  "/backup",
  requirePermission("system_settings"),
  async (req, res) => {
    try {
      const backupDir = path.join(process.cwd(), "backups");
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
      const timestamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
      const backupFile = path.join(backupDir, `backup-${timestamp}.db`);
      const dbPath2 = path.join(process.cwd(), "bd-ticketpro.db");
      if (fs.existsSync(dbPath2)) {
        fs.copyFileSync(dbPath2, backupFile);
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "create_backup",
          entity_type: "system",
          entity_id: "backup",
          details: `Database backup created: ${backupFile}`,
          ip_address: req.ip,
          user_agent: req.get("User-Agent") || ""
        });
        res.json({
          success: true,
          message: "Backup created successfully",
          data: {
            backup_file: backupFile,
            timestamp,
            size: fs.statSync(backupFile).size
          }
        });
      } else {
        res.status(404).json({
          success: false,
          message: "Database file not found"
        });
      }
    } catch (error) {
      console.error("Create backup error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to create backup"
      });
    }
  }
);
function formatUptime(uptime) {
  const days = Math.floor(uptime / 86400);
  const hours = Math.floor(uptime % 86400 / 3600);
  const minutes = Math.floor(uptime % 3600 / 60);
  return `${days}d ${hours}h ${minutes}m`;
}
function formatBytes(bytes) {
  const sizes = ["Bytes", "KB", "MB", "GB"];
  if (bytes === 0) return "0 Bytes";
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return Math.round(bytes / Math.pow(1024, i) * 100) / 100 + " " + sizes[i];
}
async function getDiskUsage() {
  try {
    return "Available";
  } catch {
    return "Unknown";
  }
}
async function getDatabaseSize() {
  try {
    const dbPath2 = path.join(process.cwd(), "bd-ticketpro.db");
    if (fs.existsSync(dbPath2)) {
      const stats = fs.statSync(dbPath2);
      return formatBytes(stats.size);
    }
    return "Unknown";
  } catch {
    return "Unknown";
  }
}
function getLastBackupTime() {
  try {
    const backupDir = path.join(process.cwd(), "backups");
    if (!fs.existsSync(backupDir)) {
      return "Never";
    }
    const files = fs.readdirSync(backupDir).filter(
      (file) => file.startsWith("backup-") && file.endsWith(".db")
    ).map((file) => {
      const filePath = path.join(backupDir, file);
      return {
        file,
        time: fs.statSync(filePath).mtime
      };
    }).sort((a, b) => b.time - a.time);
    if (files.length > 0) {
      return files[0].time.toLocaleString();
    }
    return "Never";
  } catch {
    return "Unknown";
  }
}
const router = Router();
const umrahWithTransportSchema = z.object({
  passenger_name: z.string().min(1, "Passenger name is required"),
  pnr: z.string().min(1, "PNR is required"),
  passport_number: z.string().min(1, "Passport number is required"),
  flight_airline_name: z.string().min(1, "Flight/Airline name is required"),
  departure_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  return_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  approved_by: z.string().min(1, "Approved by is required"),
  reference_agency: z.string().min(1, "Reference agency is required"),
  emergency_flight_contact: z.string().min(1, "Emergency contact is required"),
  passenger_mobile: z.string().min(1, "Passenger mobile is required"),
  group_ticket_id: z.string().optional()
  // For auto-deduction from group tickets
});
const umrahWithoutTransportSchema = z.object({
  flight_departure_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  return_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  passenger_name: z.string().min(1, "Passenger name is required"),
  passport_number: z.string().min(1, "Passport number is required"),
  entry_recorded_by: z.string().min(1, "Entry recorded by is required"),
  total_amount: z.number().positive("Total amount must be positive"),
  amount_paid: z.number().min(0, "Amount paid cannot be negative"),
  last_payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format").optional(),
  remarks: z.string().optional(),
  group_ticket_id: z.string().optional()
  // For auto-deduction from group tickets
});
const paymentUpdateSchema = z.object({
  amount: z.number().positive("Payment amount must be positive"),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format").optional()
});
const umrahGroupTicketSchema = z.object({
  group_name: z.string().min(1, "Group name is required"),
  package_type: z.literal("with-transport").default("with-transport"),
  // Only with-transport allowed
  departure_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  return_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  ticket_count: z.number().positive("Ticket count must be positive"),
  total_cost: z.number().min(0, "Total cost cannot be negative"),
  agent_name: z.string().min(1, "Agent name is required"),
  agent_contact: z.string().optional(),
  purchase_notes: z.string().optional(),
  // Flight Details
  departure_airline: z.string().optional(),
  departure_flight_number: z.string().optional(),
  departure_time: z.string().optional(),
  departure_route: z.string().optional(),
  return_airline: z.string().optional(),
  return_flight_number: z.string().optional(),
  return_time: z.string().optional(),
  return_route: z.string().optional()
});
const groupBookingSchema = z.object({
  group_ticket_id: z.string().min(1, "Group ticket ID is required"),
  passenger_id: z.string().min(1, "Passenger ID is required"),
  passenger_type: z.enum(["with-transport", "without-transport"])
});
router.get("/with-transport", authenticate, (req, res) => {
  try {
    const { search } = req.query;
    let packages;
    if (search && typeof search === "string") {
      packages = UmrahWithTransportRepository.search(search);
    } else {
      packages = UmrahWithTransportRepository.findAll();
    }
    res.json({
      success: true,
      data: packages
    });
  } catch (error) {
    console.error("Error fetching umrah with transport packages:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch packages"
    });
  }
});
router.get("/with-transport/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const umrahPackage = UmrahWithTransportRepository.findById(id);
    if (!umrahPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found"
      });
    }
    res.json({
      success: true,
      data: umrahPackage
    });
  } catch (error) {
    console.error("Error fetching umrah with transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch package"
    });
  }
});
router.post("/with-transport", authenticate, (req, res) => {
  try {
    const validatedData = umrahWithTransportSchema.parse(req.body);
    const departureDate = new Date(validatedData.departure_date);
    const returnDate = new Date(validatedData.return_date);
    if (returnDate <= departureDate) {
      return res.status(400).json({
        success: false,
        message: "Return date must be after departure date"
      });
    }
    const umrahPackage = UmrahWithTransportRepository.create({
      ...validatedData,
      created_by: req.user.id
    });
    let groupAssignment = null;
    try {
      if (validatedData.group_ticket_id) {
        const groupTicket = UmrahGroupTicketRepository.findById(
          validatedData.group_ticket_id
        );
        if (!groupTicket) {
          return res.status(400).json({
            success: false,
            message: "Selected group ticket not found"
          });
        }
        if (groupTicket.remaining_tickets <= 0) {
          return res.status(400).json({
            success: false,
            message: "Selected group ticket has no remaining tickets"
          });
        }
        groupAssignment = UmrahGroupBookingRepository.create({
          group_ticket_id: validatedData.group_ticket_id,
          passenger_id: umrahPackage.id,
          passenger_type: "with-transport",
          assigned_by: req.user.id
        });
        UmrahGroupTicketRepository.updateRemainingTickets(
          validatedData.group_ticket_id
        );
      } else {
        groupAssignment = UmrahGroupTicketRepository.autoAssignToGroupTicket(
          umrahPackage.id,
          "with-transport",
          validatedData.departure_date,
          validatedData.return_date,
          req.user.id
        );
      }
    } catch (autoAssignError) {
      console.warn("Group ticket assignment failed:", autoAssignError);
    }
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "CREATE",
      entity_type: "umrah_with_transport",
      entity_id: umrahPackage.id,
      details: JSON.stringify({
        passenger_name: validatedData.passenger_name,
        pnr: validatedData.pnr,
        auto_assigned_to_group: groupAssignment ? groupAssignment.group_ticket_id : null
      }),
      ip_address: req.ip,
      user_agent: req.get("User-Agent")
    });
    res.status(201).json({
      success: true,
      data: umrahPackage,
      groupAssignment,
      message: groupAssignment ? "Umrah with transport package created and auto-assigned to group ticket" : "Umrah with transport package created successfully"
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    console.error("Error creating umrah with transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create package"
    });
  }
});
router.put("/with-transport/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const validatedData = umrahWithTransportSchema.partial().parse(req.body);
    const existingPackage = UmrahWithTransportRepository.findById(id);
    if (!existingPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found"
      });
    }
    if (validatedData.departure_date || validatedData.return_date) {
      const departureDate = new Date(
        validatedData.departure_date || existingPackage.departure_date
      );
      const returnDate = new Date(
        validatedData.return_date || existingPackage.return_date
      );
      if (returnDate <= departureDate) {
        return res.status(400).json({
          success: false,
          message: "Return date must be after departure date"
        });
      }
    }
    const updatedPackage = UmrahWithTransportRepository.update(
      id,
      validatedData
    );
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "UPDATE",
      entity_type: "umrah_with_transport",
      entity_id: id,
      details: JSON.stringify(validatedData),
      ip_address: req.ip,
      user_agent: req.get("User-Agent")
    });
    res.json({
      success: true,
      data: updatedPackage,
      message: "Package updated successfully"
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    console.error("Error updating umrah with transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update package"
    });
  }
});
router.delete(
  "/with-transport/:id",
  authenticate,
  requirePermission("delete_bookings"),
  (req, res) => {
    try {
      const { id } = req.params;
      const existingPackage = UmrahWithTransportRepository.findById(id);
      if (!existingPackage) {
        return res.status(404).json({
          success: false,
          message: "Package not found"
        });
      }
      const success = UmrahWithTransportRepository.delete(id);
      if (success) {
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "DELETE",
          entity_type: "umrah_with_transport",
          entity_id: id,
          details: JSON.stringify({
            passenger_name: existingPackage.passenger_name,
            pnr: existingPackage.pnr
          }),
          ip_address: req.ip,
          user_agent: req.get("User-Agent")
        });
        res.json({
          success: true,
          message: "Package deleted successfully"
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Failed to delete package"
        });
      }
    } catch (error) {
      console.error("Error deleting umrah with transport package:", error);
      res.status(500).json({
        success: false,
        message: "Failed to delete package"
      });
    }
  }
);
router.get("/without-transport", authenticate, (req, res) => {
  try {
    const { search, pending_only } = req.query;
    let packages;
    if (pending_only === "true") {
      packages = UmrahWithoutTransportRepository.findPendingPayments();
    } else if (search && typeof search === "string") {
      packages = UmrahWithoutTransportRepository.search(search);
    } else {
      packages = UmrahWithoutTransportRepository.findAll();
    }
    res.json({
      success: true,
      data: packages
    });
  } catch (error) {
    console.error("Error fetching umrah without transport packages:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch packages"
    });
  }
});
router.get("/without-transport/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const umrahPackage = UmrahWithoutTransportRepository.findById(id);
    if (!umrahPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found"
      });
    }
    res.json({
      success: true,
      data: umrahPackage
    });
  } catch (error) {
    console.error("Error fetching umrah without transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch package"
    });
  }
});
router.post("/without-transport", authenticate, (req, res) => {
  try {
    const validatedData = umrahWithoutTransportSchema.parse(req.body);
    const departureDate = new Date(validatedData.flight_departure_date);
    const returnDate = new Date(validatedData.return_date);
    if (returnDate <= departureDate) {
      return res.status(400).json({
        success: false,
        message: "Return date must be after departure date"
      });
    }
    if (validatedData.amount_paid > validatedData.total_amount) {
      return res.status(400).json({
        success: false,
        message: "Amount paid cannot exceed total amount"
      });
    }
    const umrahPackage = UmrahWithoutTransportRepository.create({
      ...validatedData,
      created_by: req.user.id
    });
    let groupAssignment = null;
    try {
      if (validatedData.group_ticket_id) {
        const groupTicket = UmrahGroupTicketRepository.findById(
          validatedData.group_ticket_id
        );
        if (!groupTicket) {
          return res.status(400).json({
            success: false,
            message: "Selected group ticket not found"
          });
        }
        if (groupTicket.remaining_tickets <= 0) {
          return res.status(400).json({
            success: false,
            message: "Selected group ticket has no remaining tickets"
          });
        }
        groupAssignment = UmrahGroupBookingRepository.create({
          group_ticket_id: validatedData.group_ticket_id,
          passenger_id: umrahPackage.id,
          passenger_type: "without-transport",
          assigned_by: req.user.id
        });
        UmrahGroupTicketRepository.updateRemainingTickets(
          validatedData.group_ticket_id
        );
      } else {
        groupAssignment = UmrahGroupTicketRepository.autoAssignToGroupTicket(
          umrahPackage.id,
          "without-transport",
          validatedData.flight_departure_date,
          validatedData.return_date,
          req.user.id
        );
      }
    } catch (autoAssignError) {
      console.warn("Group ticket assignment failed:", autoAssignError);
    }
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "CREATE",
      entity_type: "umrah_without_transport",
      entity_id: umrahPackage.id,
      details: JSON.stringify({
        passenger_name: validatedData.passenger_name,
        total_amount: validatedData.total_amount,
        amount_paid: validatedData.amount_paid,
        auto_assigned_to_group: groupAssignment ? groupAssignment.group_ticket_id : null
      }),
      ip_address: req.ip,
      user_agent: req.get("User-Agent")
    });
    res.status(201).json({
      success: true,
      data: umrahPackage,
      groupAssignment,
      message: groupAssignment ? "Umrah without transport package created and auto-assigned to group ticket" : "Umrah without transport package created successfully"
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    console.error("Error creating umrah without transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create package"
    });
  }
});
router.put("/without-transport/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const validatedData = umrahWithoutTransportSchema.partial().parse(req.body);
    const existingPackage = UmrahWithoutTransportRepository.findById(id);
    if (!existingPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found"
      });
    }
    if (validatedData.flight_departure_date || validatedData.return_date) {
      const departureDate = new Date(
        validatedData.flight_departure_date || existingPackage.flight_departure_date
      );
      const returnDate = new Date(
        validatedData.return_date || existingPackage.return_date
      );
      if (returnDate <= departureDate) {
        return res.status(400).json({
          success: false,
          message: "Return date must be after departure date"
        });
      }
    }
    if (validatedData.total_amount !== void 0 || validatedData.amount_paid !== void 0) {
      const totalAmount = validatedData.total_amount ?? existingPackage.total_amount;
      const amountPaid = validatedData.amount_paid ?? existingPackage.amount_paid;
      if (amountPaid > totalAmount) {
        return res.status(400).json({
          success: false,
          message: "Amount paid cannot exceed total amount"
        });
      }
    }
    const updatedPackage = UmrahWithoutTransportRepository.update(
      id,
      validatedData
    );
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "UPDATE",
      entity_type: "umrah_without_transport",
      entity_id: id,
      details: JSON.stringify(validatedData),
      ip_address: req.ip,
      user_agent: req.get("User-Agent")
    });
    res.json({
      success: true,
      data: updatedPackage,
      message: "Package updated successfully"
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    console.error("Error updating umrah without transport package:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update package"
    });
  }
});
router.post("/without-transport/:id/payment", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const validatedData = paymentUpdateSchema.parse(req.body);
    const existingPackage = UmrahWithoutTransportRepository.findById(id);
    if (!existingPackage) {
      return res.status(404).json({
        success: false,
        message: "Package not found"
      });
    }
    const newTotalPaid = existingPackage.amount_paid + validatedData.amount;
    if (newTotalPaid > existingPackage.total_amount) {
      return res.status(400).json({
        success: false,
        message: "Payment amount exceeds remaining balance"
      });
    }
    const updatedPackage = UmrahWithoutTransportRepository.updatePayment(
      id,
      validatedData.amount,
      validatedData.payment_date
    );
    ActivityLogRepository.create({
      user_id: req.user.id,
      action: "PAYMENT",
      entity_type: "umrah_without_transport",
      entity_id: id,
      details: JSON.stringify({
        payment_amount: validatedData.amount,
        payment_date: validatedData.payment_date,
        new_amount_paid: newTotalPaid,
        remaining_amount: existingPackage.total_amount - newTotalPaid
      }),
      ip_address: req.ip,
      user_agent: req.get("User-Agent")
    });
    res.json({
      success: true,
      data: updatedPackage,
      message: "Payment recorded successfully"
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: error.errors
      });
    }
    console.error("Error recording payment:", error);
    res.status(500).json({
      success: false,
      message: "Failed to record payment"
    });
  }
});
router.delete(
  "/without-transport/:id",
  authenticate,
  requirePermission("delete_bookings"),
  (req, res) => {
    try {
      const { id } = req.params;
      const existingPackage = UmrahWithoutTransportRepository.findById(id);
      if (!existingPackage) {
        return res.status(404).json({
          success: false,
          message: "Package not found"
        });
      }
      const success = UmrahWithoutTransportRepository.delete(id);
      if (success) {
        ActivityLogRepository.create({
          user_id: req.user.id,
          action: "DELETE",
          entity_type: "umrah_without_transport",
          entity_id: id,
          details: JSON.stringify({
            passenger_name: existingPackage.passenger_name,
            total_amount: existingPackage.total_amount
          }),
          ip_address: req.ip,
          user_agent: req.get("User-Agent")
        });
        res.json({
          success: true,
          message: "Package deleted successfully"
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Failed to delete package"
        });
      }
    } catch (error) {
      console.error("Error deleting umrah without transport package:", error);
      res.status(500).json({
        success: false,
        message: "Failed to delete package"
      });
    }
  }
);
router.get(
  "/payment-summary",
  authenticate,
  requirePermission("view_profit"),
  (req, res) => {
    try {
      const summary = UmrahWithoutTransportRepository.getPaymentSummary();
      res.json({
        success: true,
        data: summary
      });
    } catch (error) {
      console.error("Error fetching payment summary:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch payment summary"
      });
    }
  }
);
router.get("/stats", authenticate, (req, res) => {
  try {
    const withTransportPackages = UmrahWithTransportRepository.findAll();
    const withoutTransportPackages = UmrahWithoutTransportRepository.findAll();
    const paymentSummary = UmrahWithoutTransportRepository.getPaymentSummary();
    const stats = {
      total_with_transport: withTransportPackages.length,
      total_without_transport: withoutTransportPackages.length,
      total_packages: withTransportPackages.length + withoutTransportPackages.length,
      payment_summary: paymentSummary
    };
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error("Error fetching umrah stats:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch statistics"
    });
  }
});
router.get("/group-tickets", authenticate, (req, res) => {
  try {
    const { package_type, search } = req.query;
    let groupTickets;
    if (search && typeof search === "string") {
      groupTickets = UmrahGroupTicketRepository.search(search);
    } else if (package_type && (package_type === "with-transport" || package_type === "without-transport")) {
      groupTickets = UmrahGroupTicketRepository.findByPackageType(package_type);
    } else {
      groupTickets = UmrahGroupTicketRepository.findAll();
    }
    res.json({
      success: true,
      data: groupTickets
    });
  } catch (error) {
    console.error("Error fetching group tickets:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch group tickets"
    });
  }
});
router.get("/group-tickets/by-dates/:packageType", authenticate, (req, res) => {
  try {
    const { packageType } = req.params;
    if (packageType !== "with-transport") {
      return res.status(400).json({
        success: false,
        message: "Group tickets by dates are only available for with-transport packages"
      });
    }
    const groupedTickets = UmrahGroupTicketRepository.getGroupsByDateRange(packageType);
    res.json({
      success: true,
      data: groupedTickets
    });
  } catch (error) {
    console.error("Error fetching grouped tickets:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch grouped tickets"
    });
  }
});
router.get("/group-tickets/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const groupTicket = UmrahGroupTicketRepository.findById(id);
    if (!groupTicket) {
      return res.status(404).json({
        success: false,
        message: "Group ticket not found"
      });
    }
    const assignments = UmrahGroupBookingRepository.findByGroupTicketId(id);
    res.json({
      success: true,
      data: {
        groupTicket,
        assignments,
        assignedCount: assignments.length,
        remainingTickets: groupTicket.ticket_count - assignments.length
      }
    });
  } catch (error) {
    console.error("Error fetching group ticket:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch group ticket"
    });
  }
});
router.post(
  "/group-tickets",
  authenticate,
  requirePermission("manage_umrah"),
  (req, res) => {
    try {
      const validatedData = umrahGroupTicketSchema.parse(req.body);
      const departureDate = new Date(validatedData.departure_date);
      const returnDate = new Date(validatedData.return_date);
      if (returnDate <= departureDate) {
        return res.status(400).json({
          success: false,
          message: "Return date must be after departure date"
        });
      }
      const averageCostPerTicket = validatedData.total_cost / validatedData.ticket_count;
      const groupTicket = UmrahGroupTicketRepository.create({
        ...validatedData,
        average_cost_per_ticket: Math.round(averageCostPerTicket),
        created_by: req.user.id
      });
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "CREATE",
        entity_type: "umrah_group_ticket",
        entity_id: groupTicket.id,
        details: JSON.stringify({
          group_name: validatedData.group_name,
          package_type: validatedData.package_type,
          ticket_count: validatedData.ticket_count,
          total_cost: validatedData.total_cost
        }),
        ip_address: req.ip,
        user_agent: req.get("User-Agent")
      });
      res.status(201).json({
        success: true,
        data: groupTicket,
        message: "Group ticket purchase created successfully"
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      console.error("Error creating group ticket:", error);
      res.status(500).json({
        success: false,
        message: "Failed to create group ticket"
      });
    }
  }
);
router.put(
  "/group-tickets/:id",
  authenticate,
  requirePermission("manage_umrah"),
  (req, res) => {
    try {
      const { id } = req.params;
      const validatedData = umrahGroupTicketSchema.partial().parse(req.body);
      const existingTicket = UmrahGroupTicketRepository.findById(id);
      if (!existingTicket) {
        return res.status(404).json({
          success: false,
          message: "Group ticket not found"
        });
      }
      if (validatedData.ticket_count || validatedData.total_cost) {
        const ticketCount = validatedData.ticket_count || existingTicket.ticket_count;
        const totalCost = validatedData.total_cost || existingTicket.total_cost;
        validatedData.average_cost_per_ticket = Math.round(
          totalCost / ticketCount
        );
      }
      const updatedTicket = UmrahGroupTicketRepository.update(
        id,
        validatedData
      );
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "UPDATE",
        entity_type: "umrah_group_ticket",
        entity_id: id,
        details: JSON.stringify(validatedData),
        ip_address: req.ip,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        data: updatedTicket,
        message: "Group ticket updated successfully"
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      console.error("Error updating group ticket:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update group ticket"
      });
    }
  }
);
router.delete(
  "/group-tickets/:id",
  authenticate,
  requirePermission("manage_umrah"),
  (req, res) => {
    try {
      const { id } = req.params;
      const { force } = req.query;
      const assignments = UmrahGroupBookingRepository.findByGroupTicketId(id);
      if (assignments.length > 0 && !force) {
        const passengerDetails = assignments.map((assignment) => {
          if (assignment.passenger_type === "with-transport") {
            const passenger = UmrahWithTransportRepository.findById(
              assignment.passenger_id
            );
            return {
              type: "with-transport",
              name: passenger?.passenger_name || "Unknown",
              pnr: passenger?.pnr || "N/A"
            };
          } else {
            const passenger = UmrahWithoutTransportRepository.findById(
              assignment.passenger_id
            );
            return {
              type: "without-transport",
              name: passenger?.passenger_name || "Unknown",
              passport: passenger?.passport_number || "N/A"
            };
          }
        });
        return res.status(400).json({
          success: false,
          message: "Cannot delete group ticket with assigned passengers",
          canForceDelete: true,
          // Indicate that force delete is possible
          details: {
            assignedCount: assignments.length,
            passengers: passengerDetails
          }
        });
      }
      if (force && assignments.length > 0) {
        for (const assignment of assignments) {
          UmrahGroupBookingRepository.deleteByPassenger(
            assignment.passenger_id,
            assignment.passenger_type
          );
        }
      }
      const deleted = UmrahGroupTicketRepository.delete(id);
      if (!deleted) {
        return res.status(404).json({
          success: false,
          message: "Group ticket not found"
        });
      }
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "DELETE",
        entity_type: "umrah_group_ticket",
        entity_id: id,
        details: JSON.stringify({ deleted: true }),
        ip_address: req.ip,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        message: "Group ticket deleted successfully"
      });
    } catch (error) {
      console.error("Error deleting group ticket:", error);
      res.status(500).json({
        success: false,
        message: "Failed to delete group ticket"
      });
    }
  }
);
router.post(
  "/group-bookings",
  authenticate,
  requirePermission("manage_umrah"),
  (req, res) => {
    try {
      const validatedData = groupBookingSchema.parse(req.body);
      const groupTicket = UmrahGroupTicketRepository.findById(
        validatedData.group_ticket_id
      );
      if (!groupTicket) {
        return res.status(404).json({
          success: false,
          message: "Group ticket not found"
        });
      }
      const existingAssignment = UmrahGroupBookingRepository.findByPassengerId(
        validatedData.passenger_id,
        validatedData.passenger_type
      );
      if (existingAssignment) {
        return res.status(400).json({
          success: false,
          message: "Passenger is already assigned to a group"
        });
      }
      const currentAssignments = UmrahGroupBookingRepository.findByGroupTicketId(
        validatedData.group_ticket_id
      );
      if (currentAssignments.length >= groupTicket.ticket_count) {
        return res.status(400).json({
          success: false,
          message: "No available slots in this group"
        });
      }
      if (validatedData.passenger_type !== groupTicket.package_type) {
        return res.status(400).json({
          success: false,
          message: "Passenger type must match group ticket package type"
        });
      }
      const assignment = UmrahGroupBookingRepository.create({
        ...validatedData,
        assigned_by: req.user.id
      });
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "CREATE",
        entity_type: "umrah_group_booking",
        entity_id: assignment.id,
        details: JSON.stringify({
          group_ticket_id: validatedData.group_ticket_id,
          passenger_id: validatedData.passenger_id,
          passenger_type: validatedData.passenger_type
        }),
        ip_address: req.ip,
        user_agent: req.get("User-Agent")
      });
      res.status(201).json({
        success: true,
        data: assignment,
        message: "Passenger assigned to group successfully"
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: error.errors
        });
      }
      console.error("Error creating group booking:", error);
      res.status(500).json({
        success: false,
        message: "Failed to assign passenger to group"
      });
    }
  }
);
router.delete(
  "/group-bookings/:id",
  authenticate,
  requirePermission("manage_umrah"),
  (req, res) => {
    try {
      const { id } = req.params;
      const deleted = UmrahGroupBookingRepository.delete(id);
      if (!deleted) {
        return res.status(404).json({
          success: false,
          message: "Group booking not found"
        });
      }
      ActivityLogRepository.create({
        user_id: req.user.id,
        action: "DELETE",
        entity_type: "umrah_group_booking",
        entity_id: id,
        details: JSON.stringify({ deleted: true }),
        ip_address: req.ip,
        user_agent: req.get("User-Agent")
      });
      res.json({
        success: true,
        message: "Passenger removed from group successfully"
      });
    } catch (error) {
      console.error("Error removing group booking:", error);
      res.status(500).json({
        success: false,
        message: "Failed to remove passenger from group"
      });
    }
  }
);
router.get(
  "/group-tickets/available/:packageType/:departureDate/:returnDate",
  authenticate,
  (req, res) => {
    try {
      const { packageType, departureDate, returnDate } = req.params;
      if (packageType !== "with-transport") {
        return res.status(400).json({
          success: false,
          message: "Group tickets are only available for with-transport packages"
        });
      }
      const availableGroups = UmrahGroupTicketRepository.findAvailableGroupTickets(
        packageType,
        departureDate,
        returnDate
      );
      res.json({
        success: true,
        data: availableGroups,
        totalAvailableTickets: availableGroups.reduce(
          (sum, group) => sum + (group.remaining_tickets || 0),
          0
        )
      });
    } catch (error) {
      console.error("Error fetching available group tickets:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch available group tickets"
      });
    }
  }
);
router.get("/debug/group-ticket/:id", authenticate, (req, res) => {
  try {
    const { id } = req.params;
    const groupTicket = UmrahGroupTicketRepository.findById(id);
    if (!groupTicket) {
      return res.status(404).json({
        success: false,
        message: "Group ticket not found"
      });
    }
    const assignments = UmrahGroupBookingRepository.findByGroupTicketId(id);
    res.json({
      success: true,
      data: {
        groupTicket,
        assignments,
        calculatedRemaining: groupTicket.ticket_count - assignments.length,
        currentRemaining: groupTicket.remaining_tickets
      }
    });
  } catch (error) {
    console.error("Error in debug endpoint:", error);
    res.status(500).json({
      success: false,
      message: "Debug endpoint failed"
    });
  }
});
function createServer() {
  const app2 = express__default();
  try {
    initializeDatabase();
    seedDatabase();
    console.log("Database initialized and seeded successfully");
  } catch (error) {
    console.error("Database initialization error:", error);
  }
  app2.use(
    cors({
      origin: (process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean),
      // Development origins
      credentials: true
    })
  );
  app2.use(express__default.json({ limit: "10mb" }));
  app2.use(express__default.urlencoded({ extended: true, limit: "10mb" }));
  app2.use((req, res, next) => {
    console.log(`${(/* @__PURE__ */ new Date()).toISOString()} - ${req.method} ${req.path}`);
    next();
  });
  app2.get("/api/ping", (_req, res) => {
    res.json({
      message: "BD TicketPro API Server",
      status: "healthy",
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      version: "1.0.0"
    });
  });
  app2.use("/api/auth", router$6);
  app2.use("/api/tickets", router$5);
  app2.use("/api/ticket-batches", router$4);
  app2.use("/api/bookings", router$3);
  app2.use("/api/users", router$2);
  app2.use("/api/settings", router$1);
  app2.use("/api/umrah", router);
  app2.use(
    (err, req, res, next) => {
      console.error("Global error handler:", err);
      res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error",
        ...false
      });
    }
  );
  app2.use("/api/*", (req, res) => {
    res.status(404).json({
      success: false,
      message: "API endpoint not found",
      path: req.path
    });
  });
  return app2;
}
const app = createServer();
const port = process.env.PORT || 3e3;
const __dirname = import.meta.dirname;
const distPath = path__default.join(__dirname, "../spa");
app.use(express.static(distPath));
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/health")) {
    return res.status(404).json({ error: "API endpoint not found" });
  }
  res.sendFile(path__default.join(distPath, "index.html"));
});
app.listen(port, () => {
  console.log(`🚀 Fusion Starter server running on port ${port}`);
  console.log(`📱 Frontend: http://localhost:${port}`);
  console.log(`🔧 API: http://localhost:${port}/api`);
});
process.on("SIGTERM", () => {
  console.log("🛑 Received SIGTERM, shutting down gracefully");
  process.exit(0);
});
process.on("SIGINT", () => {
  console.log("🛑 Received SIGINT, shutting down gracefully");
  process.exit(0);
});
//# sourceMappingURL=node-build.mjs.map
