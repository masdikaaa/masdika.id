<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Masdika Cloud: Standard Architectural Guidelines & Service Lifecycle

Dokumen ini adalah acuan mutlak (**Single Source of Truth**) untuk seluruh AI Agent dan developer ketika membuat atau memodifikasi layanan apa pun di Masdika Cloud (Cloud VPS, Managed Database, Managed Applications, File CDN, API Hub, dan layanan baru di masa mendatang seperti Object Storage, GPU Cloud, Load Balancer, dll.).

Setiap layanan yang ada atau yang baru dibuat **WAJIB** menerapkan lifecycle, billing, pemantauan PAYG, kontrol fisik infrastruktur, dan notifikasi email yang **100% konsisten**.

---

## 1. Skema Database Standar (`schema.prisma`)

Setiap model layanan baru (misal: `NewService`) **wajib** memiliki kolom-kolom standar berikut:

```prisma
model NewService {
  id              Int       @id @default(autoincrement())
  userId          Int
  name            String
  
  // Resource Specs
  planName        String
  cpuShares       Float     @default(1.0)
  memoryMb        Int       @default(1024)
  storageGb       Int       @default(10)
  
  // Billing Fields
  billingMode     String    @default("PAYG") // "PAYG" | "MONTHLY"
  monthlyPrice    Int       @default(20000)
  hourlyRate      Int       @default(28)
  accumulatedCost Int       @default(0)
  lastBilledAt    DateTime?
  
  // Lifecycle Management
  status          String    @default("PROVISIONING") // "PROVISIONING", "RUNNING", "STOPPED", "SUSPENDED", "TERMINATED"
  suspendReason   String?
  terminationDate DateTime? // Digunakan untuk deadline Grace Period 3 Hari (72 jam)
  
  // Physical / Infrastructure Reference
  // Contoh: Proxmox (vmid, node) atau Kubernetes (k8sNamespace, k8sDeployment, k8sService, k8sPvc, k8sIngress)
  node            String?
  k8sNamespace    String?
  k8sDeployment   String?
  
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  user            User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([status])
}
```

---

## 2. Alur Billing & PAYG Lifecycle (Grace Period 3 Hari & Auto-Terminate)

Semua layanan PAYG maupun Monthly wajib diintegrasikan ke cron job billing yang sama:

### A. Cron Hourly Billing (`apps/web/src/app/api/cron/hourly-billing/route.ts`)
1. **Deduction:** Setiap jam, potong saldo user sesuai `hourlyRate`.
2. **Saldo Kurang (Insufficient Balance) -> Suspend:**
   * Jika saldo tidak cukup, status layanan diubah menjadi `SUSPENDED`.
   * Simpan alasan: `suspendReason: 'Insufficient balance for hourly billing'`.
   * Berikan tenggat waktu terminasi **3 Hari (72 Jam)**: `terminationDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)`.
   * **Kontrol Fisik:** Wajib matikan container/VM di infrastruktur (scale K8s replicas ke 0 atau panggil Proxmox `stopVm`).
   * **Notifikasi:**
     * Kirim email customer: `sendAppSuspendedGracePeriodEmail` atau `sendVpsSuspendedGracePeriodEmail` atau `sendPaygSuspendedEmail`.
     * Kirim email admin: `sendAdminServiceSuspendedEmail`.
3. **Masa Tenggang Habis (Grace Period Expired) -> Auto-Terminate:**
   * Jika status sudah `SUSPENDED` dan `now > terminationDate`:
     * Ubah status menjadi `TERMINATED`.
     * Hapus permanen resource compute/pod dari Kubernetes / Proxmox.
     * Kirim email terminasi: `sendTerminationEmail(user.email, user.name, planName, serviceName)`.

### B. Auto-Unsuspend (Reaktivasi Otomatis Saat Top Up)
File: `apps/web/src/lib/auto-unsuspend.ts`
* Saat user berhasil melakukan Top Up saldo atau saat self-healing dijalankan:
  * Sistem mengecek apakah saldo user sudah cukup untuk komitmen layanan.
  * Jika cukup:
    * **Kontrol Fisik:** Hidupkan kembali container/VM (scale K8s replicas ke 1 atau panggil Proxmox `startVm`).
    * Ubah status kembali menjadi `RUNNING` atau `ACTIVE`.
    * Kosongkan `suspendReason: null` dan `terminationDate: null`.
    * Kirim email customer: `sendReactivatedEmail`.
    * Kirim email admin: `sendAdminServiceReactivatedEmail`.

---

## 3. Monitoring & Low Balance Alert (Peringatan Saldo Menipis)

### A. Low Balance Alert Engine (`apps/web/src/lib/low-balance-alert.ts`)
* Setiap jam, cron menghitung total konsumsi per jam dari seluruh layanan aktif (`Cloud VPS`, `Managed Database`, `Managed Apps`, `Subscriptions`, dan layanan baru).
* `hoursRemaining = currentBalance / totalHourlyBurnRate`.
* Jika sisa saldo `<= 24 jam`:
  * Kirim email peringatan `sendLowBalanceAlertEmail` dengan rincian layanan, badge warna-warni, serta estimasi sisa jam agar user sempat top-up sebelum layanan mati.

### B. Admin Pay-As-You-Go Monitor (`apps/web/src/app/api/admin/payg-monitor/route.ts` & Dashboard)
* Setiap layanan baru **wajib** dimasukkan ke dalam query `payg-monitor` agar admin dapat memantau:
  * Hostname / nama instance.
  * Status (RUNNING, SUSPENDED, dll.).
  * Biaya per jam (`hourlyRate`).
  * Total akumulasi biaya.

---

## 4. Admin Panel & Kontrol Fisik Infrastruktur

Setiap layanan baru **wajib** didaftarkan di halaman profil admin customer (`/admin/customers/[id]`):

### A. Detail Customer Admin (`apps/web/src/app/api/admin/users/[id]/route.ts`)
* Tambahkan relasi layanan baru di `prisma.user.findUnique({ include: { ... } })`.
* Pada fungsi `DELETE` (penghapusan user oleh admin), wajib bersihkan resource fisik di cluster Kubernetes / Proxmox terlebih dahulu sebelum record user dihapus dari database.

### B. Tabel "All Products & Services" (`apps/web/src/app/(admin)/admin/customers/[id]/ClientProfile.tsx`)
* Daftarkan layanan baru ke dalam array `allServices`:
  * `category`: Nama kategori (misal: 'Managed Database', 'Managed App', 'Cloud VPS', 'File CDN', 'API Hub').
  * `type`: Identifier route API (misal: 'database', 'apps', 'vps', 'subscriptions', 'apikeys').
  * `name`, `detail`, `icon`, `status`, `suspendReason`.
* Tombol aksi **Suspend / Unsuspend**, **Terminate**, dan **Delete** akan otomatis menangani layanan ini.

### C. Route Suspend / Unsuspend (`apps/web/src/app/api/admin/services/[type]/[id]/status/route.ts`)
Wajib menambahkan `case '<serviceType>':` dengan perilaku:
* **Suspend:**
  1. Kontrol fisik: Scale pod ke 0 replicas atau matikan VM di Proxmox.
  2. Update database: `status: 'SUSPENDED'`, `suspendReason: reason || 'Suspended by Administrator'`, `terminationDate: now + 3 days`.
  3. Kirim email grace period ke customer dan email suspensi ke admin.
* **Unsuspend:**
  1. Kontrol fisik: Scale pod kembali ke 1 replica atau nyalakan VM di Proxmox.
  2. Update database: `status: 'RUNNING'`, `suspendReason: null`, `terminationDate: null`.
  3. Kirim email reaktivasi ke customer dan email reaktivasi ke admin.

### D. Route Terminate & Delete (`apps/web/src/app/api/admin/services/[type]/[id]/route.ts`)
Wajib menambahkan `case '<serviceType>':` dengan perilaku:
* **Soft Terminate:**
  1. Bersihkan seluruh pod, deployment, ingress, service, dan storage di cluster.
  2. Update status: `status: 'TERMINATED'`, `terminationDate: new Date()`.
  3. Kirim email: `sendTerminationEmail`.
* **Hard Delete:**
  1. Bersihkan fisik di cluster.
  2. Hapus permanen record dari database via Prisma.

### E. Route Edit Admin (`apps/web/src/app/api/admin/services/route.ts`)
* Daftarkan update handler untuk layanan baru jika admin mengedit status atau tanggal berakhir.

---

## 5. Pre-Flight Capacity Check & Rollback Order Safeguard

Sebelum layanan dibuat atau dideploy:
1. **Capacity Pre-Flight Check:**
   * Cek kapasitas CPU, RAM, storage, dan ketersediaan NodePort di cluster Kubernetes atau node Proxmox.
   * Jika kapasitas tidak mencukupi, **TOLAK ORDER SEBELUM MEMBUAT APAPUN DI DATABASE** dengan pesan error yang jelas (misal: *"Cluster capacity full"*).
2. **Provisioning Rollback:**
   * Jika terjadi kegagalan di tengah-tengah provisioning (misal: gagal koneksi API Kubernetes atau timeout deploy), **JANGAN TINGGALKAN RECORD SAMPAH / ORPHAN**.
   * Rollback transaksi database, refund saldo upfront jika ada, dan hapus resource setengah jadi yang sempat terbuat di cluster.

---

## 6. Customer Billing Dashboard (`/dashboard/billing`)

File: `apps/web/src/app/api/user/billing/route.ts` dan `apps/web/src/app/(dashboard)/dashboard/billing/page.tsx`
* Tampilkan layanan baru di tabel layanan aktif.
* Jika layanan dalam kondisi `SUSPENDED`, tampilkan badge **`Suspended (Grace Period 3 Hari)`** lengkap dengan tombol cepat Top Up.
* Sertakan biaya layanan ke dalam kalkulasi *Active Services Commitment*.

---

## 7. Matriks Email Notifikasi Masdika Cloud

File: `apps/web/src/lib/email.ts`

| Kejadian / Event | Fungsi Email Customer | Fungsi Email Admin |
| :--- | :--- | :--- |
| **Saldo Kurang (Suspend)** | `sendPaygSuspendedEmail` / `sendAppSuspendedGracePeriodEmail` / `sendVpsSuspendedGracePeriodEmail` | `sendAdminServiceSuspendedEmail` |
| **Admin Manual Suspend** | `sendAppSuspendedGracePeriodEmail` / `sendVpsSuspendedGracePeriodEmail` | `sendAdminServiceSuspendedEmail` |
| **Top Up / Unsuspend** | `sendReactivatedEmail` | `sendAdminServiceReactivatedEmail` |
| **Grace Period Habis / Terminate** | `sendTerminationEmail` | - |
| **Sisa Saldo <= 24 Jam** | `sendLowBalanceAlertEmail` | - |
| **Order Layanan Baru** | `sendCustomerPaymentSuccessEmail` / `sendCustomerInvoiceEmail` | `sendAdminNewOrderEmail` |

---

## 8. Standar Invoice, Sinkronisasi PAYG, Detail Paket & Bahasa UI

Setiap layanan baru **wajib** menghasilkan dan menampilkan invoice yang 100% konsisten dengan layanan lain:

### A. Penamaan & Pembuatan Invoice Saat Order (`apps/web/src/lib/payg-invoice.ts`)
* Gunakan helper terpusat `createServiceOrderInvoice` di dalam `$transaction` order layanan baru:
  * **PAYG:** Nomor invoice wajib menggunakan prefix `INV-PAYG-...`, `status: 'PAID'`, `paymentMethod: 'Account Balance'`, dan `reference: 'PAYG_RUNNING'`. Jangan membuat prefix custom seperti `INV-S3-...` atau `status: 'PAYG_RUNNING'`.
  * **Monthly:** Nomor invoice menggunakan prefix `INV-ORD-...`, `status: 'PAID'`, `paymentMethod: 'Account Balance'`, dan `reference: 'MONTHLY_PAID'`.
* **Wajib isi metadata paket di `details` (JSON):** Sertakan `<serviceIdField>`, `name`, `planName`, `billingMode`, serta spesifikasi resource (`storageGb`, `cpuShares`, `memoryMb`, `appType`/`appName`, `dbType`, `version`, dll.) agar detail paket selalu jelas terbaca.

### B. Sinkronisasi Nominal PAYG Setiap Jam (`hourly-billing/route.ts`) & Anti-Duplikat
* Di dalam `$transaction` pemotongan saldo per jam pada `apps/web/src/app/api/cron/hourly-billing/route.ts`, **wajib** memanggil `upsertPaygRunningInvoice` agar nominal invoice `PAYG_RUNNING` selalu bertambah sesuai biaya per jam dan memiliki *safety net* (`fallbackAmount: accumulatedCost + costThisHour`) jika ada instance aktif yang belum memiliki invoice.
* **1 Instance = 1 Invoice `PAYG_RUNNING`:** Daftarkan layanan baru ke `reconcileUserPaygInvoices` di `apps/web/src/lib/payg-invoice.ts` serta pastikan `serviceIdField` pada `details` JSON konsisten (`<serviceName>ServiceId`) agar tidak pernah tercipta invoice ganda.

### C. Tampilan Paket & Enrichment di UI Invoice
* Daftarkan tipe layanan baru ke:
  1. `apps/web/src/lib/invoice-display.ts` (`getInvoiceDisplayInfo`): pastikan judul, subtitle, deskripsi paket (misal: `Object Storage • 1 GB (ono-test)`, `File CDN • 1 GB`, `Managed App • 9Router (starter)`), dan badge spesifikasi tampil seragam.
  2. `apps/web/src/lib/invoice-enrichment.ts` (`enrichInvoicesWithServiceDetails`): lengkapi invoice lama yang belum memiliki metadata paket di JSON `details`.
  3. `apps/web/src/components/invoice/InvoiceServiceIcon.tsx` (`getInvoiceServiceIcon` & `InvoiceItemDescription`): pastikan ikon dan ringkasan paket tampil konsisten di `/dashboard/billing`, `/admin/invoices`, dan `/invoice/[id]`.

### D. Standar Bahasa UI (English Only)
* Seluruh teks UI customer dan admin (judul halaman, modal, tombol CTA, deskripsi invoice, badge status, dan toast/notifikasi UI) **wajib menggunakan Bahasa Inggris** yang profesional dan konsisten dengan keseluruhan antarmuka Masdika Cloud.

### E. Standar Frontend Publik, Edge CDN Caching, Proteksi DDoS & Retensi Log 30 Hari
* **Konsistensi Jarak Halaman Publik (`apps/web/src/app/(public)/`):**
  * Seluruh halaman publik **wajib** memakai jarak section `py-10 sm:py-14` (termasuk `FaqSection`).
  * Wrapper terluar memakai `pt-28 sm:pt-36 md:pt-40 pb-10 sm:pb-14`, dan `<section>` paling bawah (sebelum Footer) **wajib** memakai `pt-10 sm:pt-14 pb-0` agar jarak ke Footer selalu konsisten (`40px` mobile / `56px` desktop) seperti halaman Home.
* **Edge CDN Caching (`apps/web/next.config.ts`):**
  * Halaman publik baru otomatis mendapat `s-maxage=300, stale-while-revalidate=3600` dari aturan wildcard; jangan menonaktifkan cache pada halaman marketing publik. Konten dinamis dari Admin Panel (`/blog`, `/series`, `/events`, `/vacancies`, `/community`, `/portfolio`, `/opportunities`) memakai tier cepat `s-maxage=15, stale-while-revalidate=60`.
  * Route `/api/*`, `/dashboard/*`, `/admin/*`, `/invoice/*`, dan halaman auth wajib tetap private.
* **Proteksi Ingress & Middleware (`k8s/app/ingress.yaml` & `apps/web/src/proxy.ts`):**
  * Halaman publik read-only baru yang tidak menerima `POST`/`PUT`/`DELETE`/`PATCH` sebaiknya didaftarkan ke `IngressRoute` `masdika-block-public-writes` di `k8s/app/ingress.yaml` agar flood method invalid ditolak `403` langsung di Traefik.
  * Endpoint machine-to-machine / webhook baru wajib masuk ke `isMachineApi` di `apps/web/src/proxy.ts` jika memakai client non-browser (seperti `Go-http-client` / `curl`).
* **Retensi Log 30 Hari (`apps/web/src/app/api/cron/cleanup/route.ts`):**
  * Setiap tabel log / telemetri bervolume tinggi baru (setara `EmailDeliveryLog`, `WhatsAppDeliveryLog`, `AiUsageLog`) **wajib** didaftarkan ke cron `/api/cron/cleanup` untuk pembersihan otomatis data `> 30 hari`.

---

## 9. Checklist Verifikasi Saat Membuat Fitur/Layanan Baru

Sebelum menandai pembuatan layanan baru selesai, pastikan checklist ini terpenuhi:
- [ ] Model Prisma memiliki kolom status, billing, suspendReason, dan terminationDate.
- [ ] Order layanan membuat invoice seragam via `createServiceOrderInvoice` (`INV-PAYG-...` / `INV-ORD-...`) lengkap dengan metadata paket di `details`.
- [ ] Deduct saldo di `hourly-billing/route.ts` memanggil `upsertPaygRunningInvoice` dan mengimplementasikan logic grace period 3 hari.
- [ ] Terdaftar di `invoice-display.ts`, `invoice-enrichment.ts`, dan `InvoiceServiceIcon.tsx` sehingga detail paket tampil jelas di semua halaman invoice.
- [ ] Seluruh teks UI (termasuk modal, badge, dan deskripsi invoice) menggunakan Bahasa Inggris yang konsisten.
- [ ] Halaman publik baru memakai jarak section `py-10 sm:py-14` & jarak akhir ke Footer `pt-10 sm:pt-14 pb-0` (+ `pb-10 sm:pb-14` wrapper), serta terdaftar di `masdika-block-public-writes` jika read-only.
- [ ] Tabel log/telemetri baru sudah memiliki retensi otomatis 30 hari di `api/cron/cleanup/route.ts`.
- [ ] Auto-unsuspend di `auto-unsuspend.ts` saat saldo cukup.
- [ ] Masuk ke perhitungan kalkulasi burn rate di `low-balance-alert.ts`.
- [ ] Masuk ke query dan tampilan `payg-monitor`.
- [ ] Tersedia di profil admin `/admin/customers/[id]` dan tabel `allServices`.
- [ ] Handler `PUT .../status` untuk suspend (scale 0 / stop) & unsuspend (scale 1 / start).
- [ ] Handler `DELETE ...` untuk soft-terminate & hard-delete.
- [ ] Pembersihan resource fisik saat user di-delete oleh admin.
- [ ] Pre-flight capacity check & order rollback error handling.
- [ ] Tampil di customer `/dashboard/billing` dengan badge Grace Period jika suspended.
- [ ] Terdaftar di `IamServiceKey` & `IAM_SERVICES` (`apps/web/src/lib/iam.ts`) serta mencatat mutasi ke `WorkspaceAuditLog`.
- [ ] Terdaftar di `CostServiceCategory` & `COST_SERVICE_CATALOG` (`apps/web/src/lib/cost-explorer.ts`) untuk breakdown biaya & Budget Guard.
- [ ] Semua email notifikasi terkirim simetris.
- [ ] `npx tsc --noEmit` lulus tanpa error.
- [ ] Seluruh unit test vitest lulus.

---

## 10. Standar Menambah / Update OS Template NAT VPS

Setiap kali menambah atau memperbarui OS template NAT VPS (`apps/web/src/lib/nat-vps-plans.ts`):

1. **Wajib Pakai Pre-Built Image di Docker Hub (`andikaferdialvianto/nat-vps:<os-id>`):**
   * **JANGAN** pakai base image mentah (`ubuntu:xx`, `debian:xx`, `almalinux:xx`, dll.) langsung di `NAT_VPS_OS_TEMPLATES`, karena install `openssh-server` saat boot di pod kecil (`512 MB` RAM) memakan waktu 3–5+ menit.
   * Daftarkan OS baru ke matrix `.github/workflows/nat-vps-images.yml` dengan `dockerfile` yang sesuai (`docker/nat-vps/Dockerfile.apt` / `Dockerfile.dnf` / `Dockerfile.apk` / `Dockerfile.pacman`).
   * Image wajib sudah berisi `openssh`/`openssh-server`, `sudo`, `curl`, `ca-certificates` (apt), `iproute2`/`iproute`, `procps`/`procps-ng`, `nano`, `shadow`/`shadow-utils` (`chpasswd`), serta **menghapus `/etc/ssh/ssh_host_*`** agar tiap VM membuat SSH host key unik saat boot pertama.
2. **Urutan Deploy Wajib (Anti `ImagePullBackOff`):**
   * Commit & push perubahan `.github/workflows/nat-vps-images.yml` (dan Dockerfile jika ada) terlebih dahulu, lalu tunggu workflow **Build NAT VPS OS Images** selesai meng-upload `andikaferdialvianto/nat-vps:<os-id>` ke Docker Hub.
   * Baru ubah/tambahkan entry di `NAT_VPS_OS_TEMPLATES` pada `apps/web/src/lib/nat-vps-plans.ts` (`image: 'andikaferdialvianto/nat-vps:<os-id>'`).
   * *(Disarankan)* Jalankan `k3s crictl pull andikaferdialvianto/nat-vps:<os-id>` di node cluster NAT VPS (`192.168.79.24`) agar order pertama langsung boot dari cache lokal (< 1 menit).
3. **Standar Resource & Isolasi (`apps/web/src/lib/k8s-nat-vps.ts`):**
   * Pastikan container OS baru mendukung POSIX `/bin/sh`, `awk`, `base64`, `du` untuk `nat-vps-resource-shims.ts` (`nproc`, `lscpu`, `free`, `df`, `systemctl`).
   * Seluruh limit CPU & RAM memakai **Pod-level `spec.resources`** (`PodLevelResources` k3s) agar container `vps` & `dind` berbagi 100% kuota paket tanpa terpotong masing-masing.
   * PVC baru wajib memakai `StorageClass: nat-vps-xfs` (XFS `prjquota` untuk hard limit disk kernel `No space left on device` tanpa suspend).

---

## 11. Standar Workspace IAM (RBAC) & Cost Explorer / Budget Guard (FinOps)

Setiap layanan baru **wajib** terintegrasi dengan sistem **Workspace IAM** dan **Cost Explorer & Budget Guard**:

### A. Workspace IAM (`apps/web/src/lib/iam.ts`)
* Daftarkan layanan baru ke union type `IamServiceKey` dan katalog `IAM_SERVICES` (level akses: `NONE`, `READ`, `WRITE`, `ADMIN`) serta preset role (`ADMINISTRATOR`, `DEVELOPER`, `OPERATOR`, `BILLING`, `VIEWER`, `CUSTOM`).
* Endpoint customer `/api/user/*` wajib memvalidasi izin workspace aktif dan mencatat aksi mutasi/admin ke `WorkspaceAuditLog` (dengan retensi otomatis **30 hari** di `/api/cron/cleanup/route.ts`).
* Undangan anggota memakai alur IAM Identity Center (`/dashboard/team` + popup modal otomatis di `DashboardLayoutClient.tsx` untuk pending invite, serta hapus permanen untuk status `REVOKED`). Operasi sensitif (wallet balance transfer & 2FA) tetap **strictly Owner-only**.
* Admin monitoring tersedia di `/admin/iam` (`/api/admin/iam`).

### B. Cost Explorer & Budget Guard (`apps/web/src/lib/cost-explorer.ts`)
* Daftarkan layanan baru ke `CostServiceCategory` dan `COST_SERVICE_CATALOG` agar muncul di grafik breakdown biaya per layanan, proyeksi burn rate 7 hari terakhir, dan estimasi saldo habis (`/dashboard/cost-explorer` & `/admin/cost-explorer`).
* **Kebijakan Hard Stop Budget:** Hard Stop otomatis hanya berlaku untuk **AI Gateway** (`ai_gateway` atau `ALL` scope untuk request AI Gateway) ketika batas bulanan tercapai. Layanan compute/storage/DB tetap hanya mengirim peringatan email (`sendBudgetGuardAlertEmail`) karena infrastruktur tetap terhitung biaya meski dihentikan.
