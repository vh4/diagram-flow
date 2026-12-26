# PRD & Technical Specification (MVP): Broiler Farm Management System

**Versi:** 1.0 (MVP)

**Target Pengguna:** Pemilik Farm (Owner), Manajer Operasional/PPL (Penyuluh Lapangan), Anak Kandang (Farm Worker), Admin Gudang/Keuangan, Sales/Buyer Panen.

**Domain Inti:** Siklus *batch* (periode) ayam broiler dari persiapan kandang hingga rekonsiliasi penjualan dan perhitungan FCR (Feed Conversion Ratio) & IP (Indeks Performa).

---

## 1. Product Requirements Document (PRD — MVP)

### 1.1 Problem Statement & Goal

Peternakan ayam broiler umumnya mencatat mortalitas, pakan, vaksinasi, dan panen secara terpisah (buku tulis/spreadsheet), sehingga kebocoran stok, keterlambatan deteksi penyakit, dan kesalahan hitung HPP/IP baru ketahuan di akhir siklus.

**Tujuan MVP:** Menyatukan pencatatan operasional harian *offline-first* (untuk kandang dengan sinyal lemah) ke satu *source of truth* berbasis **Batch / Siklus** dengan validasi stok otomatis, perhitungan KPI biologis (*Mortality Rate*, *FCR*, *ADG*, *IP*), dan pelacakan panen/penjualan.

### 1.2 Role-Based Access Control (RBAC)

| Role | Hak Akses Utama |
| --- | --- |
| **Owner / Executive** | Dashboard multi-farm, ROI/HPP per batch, approval harga jual/PO, audit log. |
| **Farm Manager / PPL** | Buat/tutup batch, set jadwal pakan & vaksin, review anomali mortalitas/berat, approval penyesuaian stok. |
| **Anak Kandang (Operator)** | Input log harian (mortalitas, pakan, air, suhu/kelembapan, sampling bobot), checklist sanitasi. |
| **Admin Gudang & Finance** | PO DOC/pakan/obat, *goods receipt*, mutasi antar kandang, invoice penjualan & pembayaran. |
| **Buyer / Bakul (Portal Terbatas)** | Lihat jadwal panen/DO, konfirmasi timbang DO, unduh nota timbang. |

### 1.3 Core Features (MVP Scope)

1. **Manajemen Farm, Kandang & Batch**
* CRUD Farm, Kandang (kapasitas, tipe *closed/open house*), dan *Batch* (target populasi, tanggal *chick-in*, status: `DRAFT`, `PREP`, `ACTIVE`, `HARVESTING`, `CLOSED`).


2. **Persiapan Kandang (*Brooding & Sanitation Prep*)**
* Template checklist (dekontaminasi, kapur/desinfeksi, *litter*, pemanas, tirai, *feeder/drinker*).
* Blokir *chick-in* DOC jika item kritis belum `PASSED` (atau butuh override Manager).


3. **Pembelian & Penerimaan DOC**
* Pencatatan PO DOC, *Goods Receipt* (jumlah tiba, *DOA/Dead on Arrival*, *cull*, berat rata-rata awal), otomatis membuat populasi aktif & *initial cost* batch.


4. **Pemeliharaan Harian & Monitoring Pertumbuhan**
* Input harian per kandang: mortalitas (terpisah dengan *culling*), konsumsi pakan, konsumsi air, suhu min/max, kelembapan.
* *Weight sampling* berkala (mis. hari ke-7, 14, 21, 28, 35) untuk menghitung *Average Daily Gain* (ADG) dan deviasi vs standar *strain*.
* Alert otomatis jika mortalitas harian melebihi ambang (mis. > 0.5%/hari atau kumulatif anomali).


5. **Manajemen Pakan (*Feed Inventory & Feeding*)**
* Multi-fase pakan (Pre-Starter, Starter, Finisher), FIFO/FEFO stok gudang & silo.
* Pencatatan *transfer* gudang ke kandang dan konsumsi harian; hitung **FCR berjalan** dan **sisa estimasi pakan**.


6. **Obat, Vaksin & Vitamin (*Health & Biosecurity*)**
* Jadwal vaksinasi/vitamin berbasis umur DOC (DPI / *Day Post-Placement*).
* Log aplikasi obat (kode batch obat, *withdrawal period* / masa henti obat sebelum panen, dosis).


7. **Masa Panen (*Harvest & Weighing*)**
* Pencatatan *Delivery Order* (DO) panen, *weighing ticket* (jumlah ekor terangkut, berat bruto/tara/netto, susut perjalanan).
* Pengurangan populasi aktif secara atomik & pencegahan *over-harvest* melebihi populasi tersedia.


8. **Penjualan & Rekonsiliasi Keuangan Batch**
* Harga per kg (kontrak/kemitraan atau pasar bebas), potongan/bonus, status pembayaran (`UNPAID`, `PARTIAL`, `PAID`).
* Laporan penutupan batch: Total Biaya (DOC + Pakan + Obat + Operasional), Pendapatan, Laba/Rugi, **FCR**, dan **Index Performance (IP)**.



### 1.4 Non-Functional Requirements (MVP)

* **Offline-first mobile sync:** Antrean mutasi lokal dengan `client_event_id` (idempotency key) dan resolusi konflik *server-authoritative* untuk stok/populasi.
* **Auditability:** *Append-only* untuk transaksi stok & mortalitas; koreksi menggunakan jurnal penyesuaian (*adjustment*), bukan hapus paksa.
* **Multi-tenant ready:** Isolasi data berdasarkan `tenant_id` / `farm_id`.

---

## 2. Diagram Flow (End-to-End Lifecycle & System Flow)

```mermaid
flowchart TD
    A[Mulai Siklus] --> B[Persiapan Kandang & Checklist]
    B -->|Lolos / Override| C[PO & Penerimaan DOC]
    C --> D[Batch ACTIVE: Populasi Awal & Biaya DOC]

    subgraph LOOP[Siklus Pemeliharaan Harian]
        D --> E[Input Log Harian: Mortalitas, Pakan, Air, Iklim]
        E --> F[Pemberian Obat, Vitamin & Vaksin]
        F --> G[Weight Sampling & Kalkulasi FCR / IP]
        G -->|Alert Anomali| H[Notifikasi PPL / Manager]
        H --> E
    end

    G -->|Siap Panen| I[Buat DO Panen & Penimbangan]
    I --> J[Update Populasi & Cek Withdrawal Period]
    J -->|Masih Ada Sisa Ayam| E
    J -->|Panen Selesai| K[Invoice & Pembayaran Buyer]
    K --> L[Rekonsiliasi HPP, FCR & IP Final]
    L --> M[Close Batch]

```

---

## 3. Sequence Diagram Flow

### 3.1 Alur Penerimaan DOC & Aktivasi Batch

```mermaid
sequenceDiagram
    actor Admin as Admin Gudang
    participant App as Mobile/Web Client
    participant API as Farm API
    participant Inv as Inventory Service
    participant DB as PostgreSQL

    Admin->>App: Submit Goods Receipt DOC (qty, DOA, avg_weight)
    App->>API: POST /api/v1/batches/{batchId}/doc-receipts (Idempotency-Key)
    API->>DB: Begin TX & Lock Batch
    API->>DB: Verify prep_checklist_status == PASSED
    API->>Inv: Create initial population & DOC cost ledger
    Inv->>DB: Insert stock_movements (DOC_IN) & update batches.current_population
    API->>DB: Update batches.status = ACTIVE
    API-->>App: 201 Created (receipt, updated_batch)

```

### 3.2 Alur Input Log Harian & Kalkulasi KPI (Offline Sync)

```mermaid
sequenceDiagram
    actor Worker as Anak Kandang
    participant Mobile as Mobile App (SQLite Queue)
    participant API as Telemetry/Ops API
    participant Stock as Inventory Ledger
    participant Alert as Alert Worker

    Worker->>Mobile: Input mortalitas, pakan, suhu (offline)
    Mobile->>Mobile: Simpan ke local outbox + UUID client_event_id
    Note over Mobile,API: Koneksi pulih
    Mobile->>API: POST /api/v1/batches/{batchId}/daily-logs/sync
    API->>Stock: Deduplicate via client_event_id
    alt Sudah pernah diproses
        API-->>Mobile: 200 OK (idempotent replay)
    else Event baru
        API->>Stock: Deduct feed stock (FIFO) & update alive_birds
        API->>Alert: Evaluate mortality_rate & withdrawal_period
        Alert-->>API: Trigger anomaly flag (if threshold exceeded)
        API-->>Mobile: 201 Created (computed_fcr, alerts)
    end

```

### 3.3 Alur Panen (DO), Timbang & Penjualan

```mermaid
sequenceDiagram
    actor PPL as Manajer / PPL
    participant API as Harvest & Sales API
    participant DB as PostgreSQL
    actor Buyer as Buyer / Bakul

    PPL->>API: POST /api/v1/batches/{batchId}/harvest-orders
    API->>DB: Check active withdrawal_period alerts
    API->>DB: Create harvest_order (status=SCHEDULED)
    PPL->>API: POST /api/v1/harvest-orders/{doId}/weighing-tickets
    API->>DB: Lock batch & verify harvested_birds <= current_population
    API->>DB: Deduct current_population & record revenue draft
    API->>DB: Generate sales_invoice
    Buyer->>API: POST /api/v1/invoices/{invoiceId}/payments
    API->>DB: Update payment_status (PARTIAL/PAID)

```

---

## 4. Database Relation (ERD & Schema Design)

### 4.1 Entity Relationship Diagram

```mermaid
erDiagram
    FARMS ||--o{ COOPS : has
    COOPS ||--o{ BATCHES : hosts
    BATCHES ||--o| PREP_CHECKLISTS : requires
    BATCHES ||--o{ DOC_RECEIPTS : receives
    BATCHES ||--o{ DAILY_LOGS : records
    BATCHES ||--o{ WEIGHT_SAMPLES : measures
    BATCHES ||--o{ HEALTH_TREATMENTS : receives
    BATCHES ||--o{ STOCK_MOVEMENTS : consumes
    BATCHES ||--o{ HARVEST_ORDERS : produces
    BATCHES ||--o| BATCH_CLOSURES : finalizes

    ITEMS ||--o{ INVENTORY_BATCHES : lots
    INVENTORY_BATCHES ||--o{ STOCK_MOVEMENTS : ledger

    HARVEST_ORDERS ||--o{ WEIGHING_TICKETS : weighed_by
    BUYERS ||--o{ HARVEST_ORDERS : buys
    HARVEST_ORDERS ||--o| SALES_INVOICES : bills
    SALES_INVOICES ||--o{ PAYMENTS : settled_by

    USERS ||--o{ DAILY_LOGS : submits
    USERS ||--o{ STOCK_MOVEMENTS : authorizes

```

### 4.2 Tabel Inti & Kolom Kunci

* **`farms`**: `id`, `tenant_id`, `name`, `address`, `timezone`.
* **`coops`**: `id`, `farm_id`, `name`, `type` (`OPEN`, `CLOSED`), `capacity_birds`.
* **`batches`**: `id`, `coop_id`, `code`, `strain`, `target_population`, `current_population`, `start_date`, `end_date`, `status` (`DRAFT`, `PREP`, `ACTIVE`, `HARVESTING`, `CLOSED`).
* **`prep_checklists`**: `id`, `batch_id`, `items_json`, `status` (`PENDING`, `PASSED`, `OVERRIDDEN`), `verified_by`, `verified_at`.
* **`doc_receipts`**: `id`, `batch_id`, `supplier_name`, `ordered_qty`, `received_qty`, `doa_qty`, `cull_qty`, `avg_weight_g`, `unit_cost`, `received_at`.
* **`daily_logs`**: `id`, `batch_id`, `log_date`, `mortality_qty`, `cull_qty`, `feed_consumed_kg`, `water_consumed_l`, `temp_min_c`, `temp_max_c`, `humidity_pct`, `client_event_id` *(UNIQUE)*, `created_by`.
* **`weight_samples`**: `id`, `batch_id`, `sample_date`, `age_days`, `sample_count`, `total_weight_g`, `avg_weight_g`.
* **`items`**: `id`, `tenant_id`, `sku`, `name`, `category` (`FEED`, `MEDICINE`, `VACCINE`, `VITAMIN`, `SUPPLY`), `unit`, `withdrawal_days`.
* **`inventory_batches`**: `id`, `farm_id`, `item_id`, `lot_number`, `expiry_date`, `qty_on_hand`, `unit_cost`.
* **`stock_movements`**: `id`, `farm_id`, `batch_id` *(nullable)*, `inventory_batch_id`, `movement_type` (`PURCHASE_IN`, `TRANSFER_OUT`, `CONSUME`, `ADJUSTMENT`), `qty_delta`, `occurred_at`, `reference_id`.
* **`health_treatments`**: `id`, `batch_id`, `item_id`, `treatment_date`, `dosage`, `route`, `withdrawal_until_date`, `notes`.
* **`buyers`**: `id`, `tenant_id`, `name`, `phone`, `credit_limit`.
* **`harvest_orders`**: `id`, `batch_id`, `buyer_id`, `scheduled_date`, `price_per_kg`, `status` (`SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`).
* **`weighing_tickets`**: `id`, `harvest_order_id`, `crate_count`, `gross_kg`, `tare_kg`, `net_kg`, `birds_count`, `weighed_at`.
* **`sales_invoices` & `payments`**: `invoice_id`, `harvest_order_id`, `total_amount`, `paid_amount`, `status` (`UNPAID`, `PARTIAL`, `PAID`), `paid_at`.
* **`batch_closures`**: `batch_id` *(PK/FK)*, `total_cost`, `total_revenue`, `net_profit`, `final_fcr`, `ip_score`, `closed_at`, `closed_by`.

---

## 5. API Contract (REST v1)

**Base URL:** `/api/v1`

**Auth:** `Authorization: Bearer <JWT>` (mengandung `tenant_id`, `user_id`, `roles`).

**Idempotency:** Header `Idempotency-Key: <uuid>` wajib untuk mutasi finansial, penerimaan stok, panen, dan *offline sync*.

### 5.1 Endpoint Ringkas

| Method | Endpoint | Deskripsi | Role |
| --- | --- | --- | --- |
| `POST` | `/batches` | Buat batch baru & inisialisasi checklist prep | Manager, Owner |
| `PATCH` | `/batches/{batchId}/prep-checklist` | Update item sanitasi/brooding & status `PASSED` | Operator, Manager |
| `POST` | `/batches/{batchId}/doc-receipts` | Catat penerimaan DOC & aktifkan batch | Admin Gudang, Manager |
| `POST` | `/batches/{batchId}/daily-logs/sync` | Batch sync log harian (idempotent) | Operator, Manager |
| `POST` | `/batches/{batchId}/weight-samples` | Input sampling bobot ayam | Operator, PPL |
| `POST` | `/batches/{batchId}/health-treatments` | Catat pemberian obat/vitamin/vaksin | PPL, Manager |
| `GET` | `/batches/{batchId}/kpis` | Ambil FCR, mortalitas kumulatif, ADG, estimasi IP | All internal |
| `POST` | `/batches/{batchId}/harvest-orders` | Buat DO panen | Manager, Admin |
| `POST` | `/harvest-orders/{doId}/weighing-tickets` | Input hasil timbang panen & potong populasi | PPL, Admin |
| `POST` | `/invoices/{invoiceId}/payments` | Catat pembayaran buyer | Admin Finance |
| `POST` | `/batches/{batchId}/close` | Tutup batch & simpan snapshot HPP/IP | Manager, Owner |

### 5.2 Contoh Request & Response

#### A. Sync Log Harian (`POST /batches/{batchId}/daily-logs/sync`)

**Request:**

```json
{
  "events": [
    {
      "client_event_id": "550e8400-e29b-41d4-a716-446655440000",
      "log_date": "2026-12-26",
      "mortality_qty": 12,
      "cull_qty": 3,
      "feed_consumptions": [
        { "item_id": "itm_feed_starter", "qty_kg": 420.5 }
      ],
      "water_consumed_l": 890.0,
      "temp_min_c": 26.5,
      "temp_max_c": 31.2,
      "humidity_pct": 68
    }
  ]
}

```

**Response (`201 Created`):**

```json
{
  "results": [
    {
      "client_event_id": "550e8400-e29b-41d4-a716-446655440000",
      "status": "APPLIED",
      "daily_log_id": "dlog_9012",
      "batch_snapshot": {
        "current_population": 9835,
        "cumulative_mortality_pct": 1.65,
        "running_fcr": 1.42
      },
      "alerts": []
    }
  ]
}

```

#### B. Input Tiket Timbang Panen (`POST /harvest-orders/{doId}/weighing-tickets`)

**Request:**

```json
{
  "ticket_number": "WT-20261226-01",
  "birds_count": 2150,
  "crate_count": 215,
  "gross_kg": 4890.0,
  "tare_kg": 645.0,
  "weighed_at": "2026-12-26T06:30:00+07:00"
}

```

**Response (`201 Created`):**

```json
{
  "id": "wt_441",
  "harvest_order_id": "do_77",
  "net_kg": 4245.0,
  "avg_weight_kg": 1.974,
  "estimated_amount": 89145000,
  "batch_remaining_population": 7685,
  "withdrawal_warning": false
}

```

#### C. Standard Error Format (`409 Conflict` / `422 Unprocessable Entity`)

```json
{
  "error": {
    "code": "INSUFFICIENT_POPULATION",
    "message": "Jumlah ekor panen (2150) melebihi populasi aktif (1800).",
    "details": { "batch_id": "bch_12", "current_population": 1800 }
  }
}

```

---

## 6. Rekomendasi Stack & Langkah Implementasi Awal

* **Backend:** Modular monolith (Node.js/NestJS atau Go) agar transaksi ledger stok & populasi konsisten tanpa kompleksitas *distributed transaction* sejak hari pertama.
* **Database:** PostgreSQL + Redis (caching KPI/dashboard & *rate limiting*).
* **Mobile:** Flutter atau React Native dengan SQLite/WatermelonDB untuk antrean *offline sync*.