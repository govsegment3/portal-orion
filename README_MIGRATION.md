# Orion CRM v1.4 — Firestore Customers (pilot)

Paket ini dibuat dari portal_orion_v1.3.zip. Tujuan: memindahkan Customers dan hubungan dengan Tickets ke Cloud Firestore tanpa membangun ulang tampilan. Kode asli, Firebase project config, dan master data yang sudah ada dipertahankan.

## 1. Pasang di project lokal (Windows)

1. Di terminal VS Code untuk project lama, jalankan `git status` dan pastikan v1.3 sudah disimpan/di-commit. Cadangkan folder tersebut. Jangan hapus folder .git.
2. Extract ZIP ini ke folder sementara, kemudian copy **isi** ZIP ke root `C:\Users\Rehana\Documents\Project_Orion\portal_orion`, pilih Replace jika ditanya. Jangan membuat folder portal_orion bertingkat.
3. Di Firebase Console project orion-crm-e91ca, buka Firestore > Rules. Salin rules lama sebagai backup. Bandingkan rules yang aktif dengan file `firestore.rules` (jika pernah berubah sejak snapshot v1.3, review sebelum Publish). Ganti dengan isi lengkap file ini, lalu Publish. Jika validation error, jangan publish dan kirim pesan error.
4. Di Data, periksa bahwa customers/CUS-1001 hanya berisi ringkasan (id, name, segment, serta city/since jika ada). Jangan menyimpan email, telepon, alamat atau catatan di collection customers; gunakan customerDetails dengan ID dokumen yang sama. Tidak perlu membuat collection customerDetails manual; akan dibuat saat penulisan pertama.
5. Jalankan Live Server dari file portal_logincrm_orion.html. Hard refresh (Ctrl+Shift+R), login Agent Dewi. Gunakan data fiktif untuk pengujian.

## 2. Pengujian acceptance

| Role | Test | Hasil yang diharapkan |
|---|---|---|
| Agent | Customers > New customer, isi nama Customer Test v1.4, segment Regular, kota Jakarta, email test@example.invalid; simpan | Profil terbuka, dua dokumen dengan ID yang sama muncul di customers dan customerDetails |
| Agent | Refresh halaman, edit nama dan simpan | Perubahan tetap ada, ID tidak berubah |
| Agent | Tickets > New ticket; pilih Customer Test v1.4, Delivery, Medium, department Logistics atau Returns | Dropdown membaca Firebase, tiket tersimpan dengan customerId yang benar |
| Agent | Customers > profil > tickets, Customer Journey | Tiket terbaru dan event yang sudah didukung tampil, interaksi belum dimigrasikan |
| Agent | Search global berdasarkan nama test | Customer/ticket dari Firebase ditemukan |
| Backroom | Login Hendra, Tickets dan Ticket log | Tiket baru tampil di departemen yang ditugaskan; nama customer berasal dari Firebase |
| Backroom | Di console Chrome, jalankan query di bawah | permission-denied (informasi kontak tidak tersedia) |
| Supervisor | Login Ratna > Customers | Customer test dan detail dapat dibaca; tidak dapat mengedit |
| Signed out | Akses Firestore dari klien yang belum login | permission-denied |

Query pengujian Backroom (F12 > Console, pada web yang sedang login):
```js
window.OrionFirebase.db.collection("customerDetails").limit(1)
  .get({source:"server"})
  .then(()=>console.error("FAIL: access allowed"))
  .catch(e=>console.log("Expected:",e.code));
```

Untuk status tiket, ulangi alur yang lama: Backroom On Progress > Resolved, Agent Verify > Closed. Cek daftar/history dan refresh dari browser berbeda.

## 3. Keputusan dan batasan

- Pengisian dan edit Customers: Agent; baca lengkap: Agent/Supervisor; Backroom dapat membaca ringkasan nama/segmen/kota/ID, bukan telepon/email/alamat/catatan. Admin tidak mendapatkan akses customer dari klien. Ini lebih ketat dari prototipe lama untuk Backroom dan bisa ditinjau sesuai kebutuhan.
- ID baru CUS- + 20 karakter Firestore. CUS-1001 tetap kompatibel. Tidak mengimpor 24 dummy customers, 84 dummy tickets atau riwayat simulasi. Jangan hapus dokumen uji yang lama sebelum memeriksa relasinya.
- Form create ticket tetap pilot manual Agent; department Logistics/Returns. Child ticket, ticket dari interaction, kategori lanjutan, dan tindakan tiket yang belum dimigrasikan tidak dianggap siap produksi.
- Dashboard, omnichannel inbox, Tasks, Contacts, approvals, QA, chat, notifikasi, sebagian audit/metrics, dan pengaturan admin masih lokal/simulasi atau read-only. Global search admin lama tetap lokal; search operasional hanya customer dan ticket Firestore. Customer Journey menampilkan event tiket yang didukung, bukan interaksi.
- Ini bukan versi production-ready. Jangan masukkan data pelanggan sungguhan atau membuka akses publik sebelum semua rules dan alur lintas role diuji. Pilot memuat collection berdasarkan role dan belum memakai pagination/realtime listener; hindari deployment skala besar.
- Validasi offline: seluruh JavaScript dicek syntax, mock customer service lulus. Rules dan UI pada project Firebase asli belum diuji dari sini. Tidak ada perubahan atau deploy ke Firebase/GitHub oleh paket ini.

Setelah semua pengujian berhasil:
```powershell
git status --short
Get-ChildItem .\js -Recurse -Filter *.js -File | ForEach-Object { node --check $_.FullName }
node .\tests\customer-service.test.js
git add .
git commit -m "Integrate Firestore customers and ticket relationships"
git tag v1.4-firestore-customers
```
Jangan commit local credentials, file service account, atau data nyata. Firebase web configuration yang sudah ada bukan service account credential.
