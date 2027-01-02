# Roadmap

- [x] Sesi peningkatan 1 Januari 2027: temuan pemeriksaan turun 570 → 495 (75 berkurang), tanpa melonggarkan pengaturan pemeriksaan. Komponen kalender, OTP, panel ukuran, toast, dan tipe opsional billing/cetak/filter/pembatalan disesuaikan. Tes cetak lama dipindahkan dari bun:test ke Vitest: 11 lulus. Halaman /auth diuji browser 1280×1800: Email, Password, tombol Masuk tampil dan input menerima ketikan; tidak mengirim login.
- [x] Sesi peningkatan 2 Januari 2027: temuan pemeriksaan turun 495 → 121 (commit tersimpan). Cara: properti opsional di src diberi `| undefined` (648 tempat), akses indeks yang mungkin kosong diberi penegasan `!` pada posisi galat (perilaku sama seperti sebelum peningkatan), akses kurung untuk dokuStatus. Pengaturan pemeriksaan tidak dilonggarkan.
- [ ] Kelanjutan migrasi: 121 temuan tersisa, harus diperbaiki manual (terbanyak DokuSettings 13, DataImport 9, LandingPageSettings 6, ProductUnitConversionTab 5 TS7030, Reports 5, PMSCalendar 5; juga TS2741 preconnect di auth-middleware.ts/client.server.ts, errorComponent di __root.tsx, ikon di Landing.tsx). 49 berkas tes lama masih memakai `bun:test` sehingga gagal dimuat di Vitest (2 berkas/12 tes lulus): pindahkan impor ke vitest. Build produksi belum dijalankan ulang; halaman setelah login dan notifikasi HP belum diuji. Klasifikasi 13 layanan dan peresmian migrasi belum berubah; aplikasi Android Anka Care menunggu migrasi selesai.

- [ ] Peningkatan proyek untuk aplikasi Android Anka Care (bertahap, batas 4 kredit per sesi; lanjut dengan pesan "lanjutkan peningkatan"). Selesai: kerangka baru, gaya ANKA (theme-port.json 59 entri), 15 halaman + __root.tsx, router-compat, inventaris pembungkus login = 0 wrapper (library custom), pustaka terpasang bersih, `bun run build` lulus (sebelum sesi 31 Des), klasifikasi 13 layanan di .lovable/migrate-to-tanstack/edge-function-classification.json (semua masih "left"). Sesi 31 Des: penyebab utama galat ditemukan = src/vite-env.d.ts terhapus sehingga VITE_SUPABASE_URL bertipe string|undefined dan tipe klien data rusak; berkas dibuat ulang dengan ImportMetaEnv (tipe database sudah sama dengan skema nyata), lalu 192 TS4111 diperbaiki otomatis dengan akses kurung (skrip: ganti .nama menjadi ["nama"] pada posisi galat). Galat turun 2.793 -> 570. Sisa: (1) Step 9 gate 2: TS2532/TS18048 (indeks mungkin undefined), TS2375/TS2379 (exactOptionalPropertyTypes), TS2345/TS2322, berkas stok ui (resizable.tsx, sonner, use-toast: resep di reference/edge-cases.md "Stock Classic files"), TS2741 preconnect di auth-middleware.ts/client.server.ts; dilarang @ts-nocheck/@ts-ignore; jalankan ulang `bun run build` setelahnya. (2) Gate 3 uji tiap halaman 200 dan gate 4 galat runtime. (3) Step 8: terjemahkan layanan internal-only (doku-webhook, push-notify, create-master-admin tetap). (4) Step 10 tulis .lovable/project.json dan record_migration_complete. Setelah itu: tambah aplikasi Expo Anka Care dengan suara notifikasi Android sendiri. /tmp hilang antar sesi: salin ulang skrip dan ulangi subagen inventaris.

- [x] Bersihkan ulang oleh petugas berbeda: peringatan nama petugas sebelumnya dengan Ya/Tidak diuji desktop/HP menggunakan respons simulasi; Tidak tanpa penyimpanan, Ya satu pengajuan pending. Uji transaksi kamar sementara memastikan tanpa konfirmasi ditolak, Ya menyimpan petugas baru, riwayat penolakan 2x dan tanggal lampau tetap, poin 0; seluruh data uji dibatalkan. 31 tes lulus; akses anonim dan fungsi internal ditolak. Persetujuan nyata dari tampilan ke data operasional tidak dilakukan.

- [x] Peringatan petugas lama/pengganti dan persetujuan atomik dashboard tanggal dipilih: tampilan Admin/User desktop dan HP diuji; 36 tes lulus. Akun Fauzan menyetujui kamar sementara tanggal 23 lewat tampilan nyata tanpa password: petugas pengganti, pemeriksa, riwayat pengaju dan 0,5 poin tersimpan; tanggal 24 tetap Aktif. Pemeriksa tidak berwenang dan data stale ditolak dalam uji transaksi. User dengan password pemeriksa diuji tampilan simulasi dan delegasi penyimpanan, bukan login password nyata; data kamar uji dihapus.

- [x] Pilihan petugas Set Ready per kriteria tanpa pilihan umum: desktop/HP diuji pada kamar sementara, petugas wajib untuk semua centang, dua petugas tersimpan terpisah; Setujui menjadi Ready dan Kirim Konfirmasi tetap Kotor/pending. 53 tes lulus; data uji dihapus. Jalur User dengan password pemeriksa tidak diuji langsung.

- [x] Popup kalender: Belum Bersih per kriteria, ganti petugas berwenang, status Koreksi hingga disetujui. Kamar sementara diuji nyata: ganti petugas, penolakan, Perlu Dibersihkan, konfirmasi parsial tetap Kotor, ajukan ulang tetap Koreksi dan konfirmasi akhir Ready; 48 tes lulus. Jalur User dengan password dan kalender per jam belum diuji langsung.

- [x] Tambah/hapus kamar booking grup: tambah menjadi 3 kamar, hapus kamar utama dengan alasan, simpan/buka ulang menjadi 2 lalu 1 kamar aktif diuji nyata desktop/HP. Pembayaran Rp100.000 tetap satu kali dan status lunas sesuai total; hapus seluruh kamar ditolak server tanpa perubahan. 12 tes lulus; kamar/varian/booking/grup uji dihapus. Kamar check-in/out tidak dapat dihapus dan perubahan anggota saat invoice DOKU aktif diblokir; invoice aktif asli tidak diuji.

- [x] Pembersihan parsial multi-petugas: kriteria tersisa tetap di Perlu Dibersihkan, pengajuan di Konfirmasi/Proses; identitas, poin dan penolakan per kriteria. 48 tes lulus; kamar sementara diuji nyata desktop/HP: pengajuan, konfirmasi parsial, penolakan, reload, ajukan ulang, Ready akhir, profil, kueri laporan, pengajuan lama, dan Set Ready. Permintaan kosong/stale/ganda ditolak; data uji dihapus. Dua petugas berbeda diuji melalui tes perhitungan, bukan dua sesi nyata bersamaan.

- [x] Kinerja memakai pilihan bulan/tahun: bulan awal berjalan WIB, tahun berjalan sampai bulan ini, tahun lampau lengkap, tanpa tahun mendatang. Periode laporan dan Excel sama; 10 tes lulus, browser desktop/HP memverifikasi pilih Februari 2025, reload, URL dan batas tahun.

- [x] Tampilkan Belum Bersih untuk pemeriksa Set Ready termasuk Super Admin dan tanggal lampau; pilih kriteria, simpan tanggal asli, dan pertahankan proses ulang historis. 24 tes lulus; browser memeriksa alur dengan respons simulasi, tanpa mengubah kamar nyata. Aturan Cloud diperbarui; penolakan nyata pada akun Fauzan belum dicoba.

- [x] Semua tab dashboard menggunakan navigasi bersama seperti Pengaturan: panah pulse dan gradasi kiri/kanan, scroll halus, satu baris tanpa label terpotong. Pengaturan/Laporan diuji 1280, 932 dan 390px; Transaksi, DOKU, Profil Pengguna dan Manajemen Pengguna diuji di HP. Isi, izin dan pemuatan panel dipertahankan; build OK. Tab nested lainnya memakai komponen yang sama, tidak dibuka satu per satu.

- [x] Set Ready tanggal lampau dan Kirim Konfirmasi: pengajuan tanggal 12/13 Desember tampil Proses untuk User dan Konfirmasi untuk pemeriksa pada 14 Desember; Admin/Leader menyetujui tanpa password, tersimpan Ready dengan 0,5 poin. User tanpa password ditolak untuk persetujuan langsung oleh formulir dan server, tetapi berhasil Kirim Konfirmasi; RPC langsung dan pemalsuan penanda ditolak. 49 tes lulus, tampilan HP diperiksa; kamar, kriteria, status, role dan akses uji dibersihkan. Super Admin memakai jalur identitas terverifikasi yang sama, bukan akun nyata yang diambil alih.

- [x] Set Ready memakai pilihan petugas/kriteria manual dan persetujuan email/password Admin, Leader atau Super Admin pada kalender/ringkasan/jadwal. Akun uji terverifikasi: password salah tetap Kotor/0 poin; password Leader benar menjadi Ready dengan petugas terpilih, pemeriksa berbeda, 0,5 poin, dan rincian tetap terbaca setelah reload. RPC tanpa password dan update langsung Kotor ke Ready ditolak; tampilan HP diperiksa, 37 tes lulus; kamar/kriteria/pemeriksa/akses uji dihapus melalui sesi akun uji.

- [x] Tampilkan kriteria bersih yang dipertahankan, nama petugas dan poin per kriteria pada popup ulang serta rincian semua akun tanpa mengubah hak tindakan atau poin tersimpan. Akun uji terverifikasi setelah reload: Make Up Room, Dibersihkan oleh Abi Uji, Point Abi Uji 0,5 tetap muncul bersama Kamar Mandi yang perlu diulang; rincian selesai menampilkan kedua kriteria, total 1 poin. 27 tes lulus, tanpa error halaman; data uji dibersihkan.

- [x] Belum Bersih memilih kriteria kotor saja; bagian bersih tetap tersimpan, petugas hanya mengulang pilihan pemeriksa. Alur nyata akun uji: pilih Kamar Mandi, reload tetap menyimpan Make Up Room, ajukan ulang hanya Kamar Mandi, konfirmasi menghasilkan dua kriteria dan 1,5 poin; 27 tes lulus, tanpa error halaman. Kamar, kriteria, status dan akses uji dibersihkan.

- [x] Tambahkan Belum Bersih pada pengajuan konfirmasi; Kotor kembali ke proses petugas semula, poin nol dan nama pemeriksa tersimpan. Alur nyata kamar uji, reload, pengajuan ulang, kriteria kosong dan tampilan HP terverifikasi; User ditolak melalui RPC maupun perubahan langsung, 20 tes lulus, build OK; kamar/kriteria/status uji dihapus.

- [x] Tampilkan nama pengguna pada kriteria yang dicentang, pengajuan konfirmasi, dan rincian kamar selesai. Centang/hapus centang, simpan, reload, dan konfirmasi pada kamar uji mempertahankan nama petugas; 23 tes lulus, build OK; kamar, kriteria, dan status uji dihapus.

- [x] Tambahkan pengaturan suara di Profil untuk kamar kotor dan pengajuan konfirmasi: dua audio bawaan dari pengguna, unggahan MP3/WAV/OGG/M4A/AAC maksimal 5 MB per akun, coba suara, nonaktifkan, dan kembali ke bawaan. Unggahan tersimpan setelah reload; kejadian nyata kamar kotor dan pengajuan Admin memutar audio yang benar tanpa reload, 31 tes lulus, build OK, tampilan HP tanpa luapan. Kamar dan audio uji dihapus.

- [x] Kriteria pembersihan kosong saat dibuka; User mengajukan ke Proses tanpa Ready/poin, Leader/Admin/Akuntan melihat Konfirmasi, persetujuan menjadi Selesai dan memberikan 0,5 poin uji. Penolakan RPC dan perubahan langsung User teruji; reload mempertahankan pengajuan/persetujuan, 27 tes lulus; kamar, kriteria dan akses uji dibersihkan.

- [x] Perbarui kamar kotor otomatis tanpa reload: sambungan INSERT/UPDATE terbatas kamar outlet dibagi antar tampilan, pembaruan digabung dan tidak tumpang tindih, pemulihan saat tersambung/kembali ke halaman. Kamar uji nyata muncul Kotor dan hilang saat Aktif tanpa reload; 0 pembacaan saat idle, 1 saat online kembali, tanpa error. 16 tes lulus, build OK; kamar/status uji dihapus. Tidak memakai AI atau polling berkala.

- [x] Percepat hapus pengguna dengan satu prosedur database dan tambahkan pilihan semua outlet atau hanya outlet aktif pada Manajemen Pengguna dan Profil Pengguna. Hapus hanya OAK terverifikasi 0,839 detik dengan akun dan akses SAFA tetap ada; hapus permanen multi-outlet terverifikasi 0,840 detik di Manajemen Pengguna dan 0,823 detik di Profil Pengguna. Semua akun uji tidak ditemukan lagi setelah reload dan pemeriksaan Auth/profil; 20 tes terkait lulus, build OK.

- [x] Ganti indikator lingkaran loading dengan penanda ANKA pada reload, halaman, dan tombol; reload desktop/HP berhasil menampilkan ANKA tanpa spinner, 13 tes terkait lulus.
- [x] Sesuaikan penanda loading dengan referensi unggahan: tulisan ANKA tanpa lingkaran, berlaku pada halaman dan indikator proses.

- [x] Perbaiki pembagian Total Biaya/Jumlah Bayar booking grup pada laporan: OTA-STR-20261020-001 terverifikasi setelah reload dengan kamar 208/311/312/310 masing-masing Rp145.530 dan total Rp582.120; Excel sesuai, pembayaran tersimpan tidak diubah. Tarif historis valid tetap dipertahankan, kelompok dimuat lengkap sebelum pembagian.

- [x] Ganti kolom No. Rekening menjadi Deskripsi di tabel Transaksi Pengeluaran: tiap baris menampilkan deskripsi BID-nya. 660 baris SAFA terbaca nyata (pembelian gas, kabel, cuci ac 4 kamar) dan build OK.

- [x] Perbaiki akses ulang outlet kedaluwarsa: ABI BISMA ternyata mendapat penugasan Super Admin; hanya identitas Fauzan kini diakui server, penugasan lainnya menjadi Admin, OAK LAWANG dinonaktifkan. Cache tidak membuka dashboard sebelum pemeriksaan server; sesi diperiksa ulang saat kembali ke halaman. Akun ABI BISMA ditolak pada dashboard/reload/profil meski cache dipalsukan aktif, OAK tidak dapat dipilih, SAFA tetap dapat dibuka; 24 tes lulus. Perubahan hak dan status langsung berlaku pada Cloud; pembaruan tampilan menunggu publikasi pengguna.

- [x] Batasi outlet kedaluwarsa hanya untuk Super Admin: pilihan outlet, login, cache, dan dashboard langsung memeriksa tanggal akhir langganan; Admin, Akuntan, dan User melihat informasi pembayaran, sedangkan Super Admin tetap membuka operasional. Diuji pada OAK LAWANG (aktif tetapi berakhir 1 Desember 2026) dengan akun nyata tiap peran; 19 tes langganan lulus dan data akses uji dibersihkan.

- [x] Perbaiki QRIS baru yang memakai nominal invoice lama: renewal memakai nominal formulir terbaru atau sisa tagihan tersimpan, QR lama disembunyikan saat nominal berubah, respons booking lama diabaikan. 23 tes lulus; akun aktif membuat QR Rp75.000 lalu klik Buat QR baru Rp320.000 pada booking uji, invoice/URL baru dan nominal DOKU Rp320.000 terbaca nyata; data uji dihapus, build OK. Pembayaran bank fisik tidak dilakukan.

- [x] Samakan cetak booking/POS, pemasukan, pengeluaran, deposit dan invoice draft dengan preview menggunakan gambar pada lebar area cetak; kertas pengguna 80 mm. Nota asli berhasil dikirim sebagai bitmap 576 titik tanpa tab baru; pemasukan/pengeluaran/invoice berhasil, render deposit tidak mengubah print_count, printer diputus membuka tab preview. 15 tes lulus; gambar kiriman diperiksa, printer fisik tidak tersedia. Cetak stok/barcode sudah menggunakan tampilan halaman melalui browser; tidak ditemukan fungsi server/job cetak nota.

- [x] Perbaiki alur cetak nota: saat printer terhubung ke website langsung mencetak tanpa membuka tab baru, dan saat tidak terhubung atau gagal terhubung otomatis membuka tab baru halaman nota. Berlaku di semua tombol Print (booking, POS, deposit, pemasukan, pengeluaran, laporan). 10 tes cetak langsung + 4 skenario Playwright (tidak terhubung, terhubung via LAN bridge, bridge offline, dan setelah Putuskan) terverifikasi lulus; pencetakan ke perangkat Bluetooth/USB/Serial fisik tidak diuji.

- [x] Samakan pengaturan langganan tiap fitur dengan dialog PMS: mulai/akhir sendiri, perpanjangan +1/+2/+3 bulan dan nominal masing-masing. POS berhasil disimpan/dibaca ulang setelah reload tanpa mengubah PMS; nilai uji dikembalikan, dialog HP terverifikasi, 14 tes lulus.

- [x] Tambahkan Pembayaran Langganan dari ikon kalender centang di header: masa aktif PMS dan fitur bulanan per outlet, biaya, tagihan terdekat, dan riwayat sesuai referensi. Bayar Sekarang menampilkan rekening BCA PMS tanpa WhatsApp/DOKU; SAFA menagih PMS + POS Rp300.000 pada tanggal sama, POS tetap Rp150.000 dan Akuntansi nonaktif tidak ditagihkan. Salin rekening, kembali, tampilan HP, formulir Super Admin, RLS riwayat, serta 150 tes lulus; data uji riwayat dihapus.

- [x] Periksa akses /profil: website terbit masih versi lama dan menampilkan 404; halaman pratinjau tersedia dengan login wajib. Samakan Housekeeping dengan status hari ini kalender: 315 tidak tampil kotor, 317 dan 208 tetap tampil; reload dan 12 tes terkait lulus tanpa mengubah data kamar.
- [x] Periksa seluruh pembaca status kamar dan tindakan pembersihan: kalender, jadwal, ringkasan, checkout/detail/edit/daftar booking, laporan petugas, pindai kamar, fungsi database dan penghapusan pengguna. Batasi housekeeping_action hanya ke tanggal hari ini WIB; 13 tes lulus termasuk penolakan start/complete pada 315 tanggal 21 November dengan riwayat tetap utuh. Tidak ada tabel cron.job pada database; fungsi Booking Request lama tidak digunakan kembali.
- [ ] Terapkan halaman /profil pada website terbit — menunggu publikasi versi terbaru oleh pengguna.

- [x] Wajibkan login untuk /profil; login email/Google mempertahankan tujuan melalui pilihan outlet. Akses tanpa sesi menuju login, akun aktif kembali ke /profil dan membaca 3 kamar kotor, reload tetap berfungsi; 11 tes terkait lulus. Persetujuan Google eksternal tidak diselesaikan otomatis.

- [x] Buat /profil Housekeeping: daftar kamar kotor, mulai/selesai pembersihan, progres harian, pilihan outlet, dan sinkronisasi status kalender. Alur kamar uji nyata berhasil dimulai, diselesaikan, dan terbaca ulang setelah reload; kamar uji dihapus. 7 tes Housekeeping lulus, tampilan HP tanpa luapan dan tanpa error aplikasi.

- [x] Jadikan semua izin submenu Pengaturan dapat dipilih dan berlaku untuk User, termasuk Nota. Akun User hanya dengan izin Nota membuka dan menyimpan pengaturan (204), lalu berhasil membaca ulang. Izin WhatsApp/Printer/Kamar dipilih dan disimpan dari panel permission, lalu keempat submenu muncul dan terbuka pada User. 126 tes umum dan 2 tes akses nyata lulus; akses PPN tanpa izin dan Nota outlet lain ditolak. Printer fisik tidak diuji.

- [x] Sesuaikan kelompok permission dengan menu/submenu dashboard; Cetak menjadi Nota, Pengguna dan Log terpisah, semua nama izin tersimpan tetap utuh. 112 tes lulus; tampilan dan pilihan Nota diuji dengan data akun aktif tanpa menyimpan hak akses. Navigasi tab admin tidak teruji karena sesi aktif Akuntan; pemeriksaan tampilan memakai komponen langsung.

- [x] Ubah judul kalender menjadi hari/tanggal dan rasio kamar terisi/jumlah kamar hotel; riwayat CO tetap dihitung tanpa mengubah kartu Ready. Kalender akun aktif SAFA terverifikasi Jum 20: 8/20 termasuk 3 kamar CO dan Sab 21: 16/20, sesuai hitungan data tersimpan; 110 tes lulus.

- [x] Tambahkan menu Settlement seperti laporan DOKU: ringkasan per tanggal uang masuk, detail transaksi berhasil, pencarian/filter/export, dan akses laporan batch resmi DOKU tanpa menganggap pembayaran success sebagai dana yang sudah masuk bank. Data nyata SAFA menampilkan 6 pembayaran Rp700.001 dalam 3 tanggal; Detail, pencarian, dan dua Export terverifikasi, 104 tes lulus.
- [ ] Samakan kolom dan tampilan batch Settlement resmi lebih detail — terhambat: menunggu tangkapan layar menu Settlement pada dashboard DOKU asli dari pengguna.

- [x] Cocokkan status dan waktu transaksi DOKU dengan data resmi, termasuk invoice ANKA-b024166d-6f97-4de0-b0c9-f1e38cb5a0a7; DOKU asli dan tabel akun aktif terverifikasi SUCCESS Rp200.000 pada 18 Nov 2026 21:06:37 WIB, sinkronisasi berulang tidak menambah pembayaran; 16 tes lulus. Status QR diganti dipisahkan dari status resmi, tombol Sinkronkan memeriksa seluruh transaksi terpilih.

- [x] Tambahkan tombol Custom di katalog POS dan formulir nama/nominal; 11 tes lulus, dua item Rp25.000/Rp10.000 tampil dengan total Rp35.000 dan berhasil dibuka kembali dari draft menggunakan akun aktif, tanpa transaksi pembayaran.

- [x] Kunci harga jual, HPP/laba produk, dan tarif kamar pada transaksi; perubahan master hanya berlaku untuk transaksi berikutnya. Snapshot database lulus skenario Rp15.000/HPP Rp12.944/laba Rp2.056, lalu harga Rp16.000/laba Rp3.056 tanpa mengubah transaksi lama, HPP baru hanya untuk item berikutnya, dan kamar lama tetap Rp250.000 saat master menjadi Rp280.000; 22 item POS dengan referensi produk/varian yang sudah terhapus tetap tanpa HPP yang dapat dipulihkan.

- [x] Izinkan simpan booking dengan Total Bayar 0 tanpa bukti; kewajiban bukti manual mengikuti nominal tiap slot dan DOKU tetap opsional. 14 tes lulus; simulasi akun aktif menolak Transfer Bank Rp60.000 tanpa bukti lalu berhasil menyimpan Rp0 tanpa bukti dan kembali ke kalender, tanpa menulis booking nyata.

- [x] Semua pembayaran DOKU pada Tambah/Ubah Booking dan popup Pembayaran dapat menyimpan BID tanpa bukti bayar; metode manual tetap wajib unggah. 17 tes lulus dan simulasi Virtual Account menyimpan BID dengan bukti kosong tanpa menulis transaksi nyata.

- [x] Samakan penjualan Keseluruhan dan Jumlah Bayar Penjualan SAFA Oktober: pemotongan ulang Rp160.000 dihapus; kedua tampilan akun aktif terverifikasi Rp41.715.558 untuk 229 transaksi, dengan 13 tes lulus.

- [x] Perbaiki QRIS DOKU pembayaran pertama/kedua: QR lanjutan dan pencatatan otomatis dengan invoice masing-masing; QR nyata Rp139.999 pada BO-STR-20261110-029 berhasil dibuat dan dibuka ulang tanpa mengganti pembayaran pertama Rp1; pembayaran baru tidak dilakukan.

- [x] QRIS booking: verifikasi invoice, BID/outlet dan nominal tersimpan; isi No. Reff, bunyikan suara hanya saat lunas, lalu tutup formulir otomatis ke kalender. 11 tes lulus; akun aktif membaca pelunasan asli BO-STR-20261110-004 dengan halaman QR simulasi, referensi cocok, pemutaran suara satu kali dan semua popup tertutup; tidak melakukan pembayaran baru.

- [x] Tampilkan tanggal dan pukul uang DOKU diterima berdasarkan `paid_at`, pada Riwayat Aktivitas booking dan transaksi DOKU dalam WIB; 4 tes lulus dan invoice ANKA-e851551c-c778-4e72-9520-e524132d6892 terverifikasi 9 Nov 2026 08:36 WIB.

- [x] Sinkronkan status pembayaran DOKU yang sukses tetapi notifikasinya terlewat melalui Check Status resmi dengan verifikasi invoice dan nominal; invoice ANKA-e851551c-c778-4e72-9520-e524132d6892 terverifikasi Success dan booking lunas sesuai total Rp1 setelah diskon.

- [x] Tampilkan transaksi DOKU POS dan booking dengan outlet, BID, invoice, waktu GMT+7, metode, nominal, dan status; 3 tes lulus, data asli, pencarian BID, dan export CSV terverifikasi.

- [x] Tombol Pembayaran booking langsung membuka QRIS DOKU aktif dengan nominal dan invoice yang sama, tanpa pilihan metode ulang; 3 tes aturan lulus dan buka-tutup popup diuji dua kali dengan respons DOKU simulasi.

- [x] Tampilkan QRIS DOKU inline saat dipilih di booking sesuai arahan terbaru; simpan tagihan belum lunas dan gunakan konfirmasi DOKU untuk pembayaran tanpa pembayaran ganda.

- [x] Tambahkan pilihan pembayaran DOKU di Tambah Booking hanya sesuai channel aktif outlet; 11 tes lulus, pilihan utama/kedua diuji dengan akun aktif untuk QRIS saja, QRIS bersama Virtual Account, dan DOKU nonaktif menggunakan simulasi pengaturan tanpa menyimpan booking.

- [x] Samakan durasi, tanggal keluar, dan total nota dengan detail booking BO-STR-20261023-032; 5 tes lulus dan nota asli 4 BID teruji, termasuk tarif bulanan, harian, dan varian jam dalam kalender PMS, tanpa mengubah transaksi tersimpan.

- [x] Tampilkan halaman pembayaran QRIS DOKU langsung di panel kanan saat metode dipilih, dengan muat ulang, cek status, dan buka di tab baru; 6 tes lulus, alur akun aktif diuji memakai respons pembayaran simulasi tanpa menulis transaksi sungguhan.
- [x] Verifikasi QRIS asli dan sematan halaman DOKU dalam panel dengan tagihan sungguhan (FBSTR20261023003): halaman muat, QR dan nominal terbaca, status tetap belum lunas sampai notifikasi DOKU.
- [x] Sembunyikan header branding DOKU (logo, nama outlet pemilik Client ID, pemilih bahasa) di panel QRIS sehingga kasir langsung melihat QR, dengan hitung mundur QR milik ANKA; 6 tes tata letak lulus dan alur nyata POS teruji pada lebar 873px.

- [x] Perbaiki laporan item POS OAK LAWANG: hapus pembacaan relasi produk yang tidak tersedia, muat HPP terpisah per outlet, dan tampilkan pesan jika gagal; 1.224 rincian item semua waktu dan 7 item hari ini teruji muncul, 10 tes lulus.

- [x] Judul POS menampilkan BID transaksi item tambahan saat item ada, dan “Pesanan Baru” saat kosong; teruji membuka draft ber-BID dan menghapus seluruh item.

- [x] Tambahkan ikon + di POS: pesanan aktif menjadi draft per akun/outlet pada browser yang sama; pesanan kosong dan lanjutkan draft setelah muat ulang teruji.

- [x] Perjelas menu HP dengan latar solid, teks kontras, tombol nyaman, dan submenu yang tetap terbaca; buka/tutup dan submenu diuji dengan akun aktif.

- [x] Konfirmasi petugas saat klik Pembayaran POS, lalu tampilkan metode dan bukti pembayaran di panel kanan seperti referensi; pilihan metode, kembali, dan batal teruji.

- [x] Pindahkan fitur POS ke sidebar sebagai menu "POS Kasir" pertama di bawah tombol menu; hapus tombol POS dari header.


- [x] Tambahkan menu DOKU di bawah Pengaturan dengan logo, halaman Transaksi dan Pengaturan; verifikasi navigasi serta penyimpanan pengaturan outlet.
- [x] Aktifkan pembayaran otomatis DOKU di POS: metode DOKU aktif sesuai channel outlet, simpan transaksi sebagai belum lunas, buat tagihan lewat fungsi doku-checkout, dan buka halaman pembayaran DOKU; notifikasi doku-webhook melunaskan transaksi tanpa duplikasi; menu Transaksi DOKU menampilkan data nyata; teruji dengan sesi pengguna (403 untuk order outlet lain, tombol dan panduan tampil).
- [ ] Uji pembayaran DOKU ujung-ke-ujung dengan akun DOKU pengguna — terhambat: memerlukan Client ID/Secret Key asli di Pengaturan DOKU dan Notification URL yang dipasang di dashboard DOKU oleh pengguna.
- [x] Izinkan pengguna memasukkan Client ID dan Secret Key langsung di Pengaturan DOKU ANKA seperti Treebox, tanpa formulir melalui chat; simpan terenkripsi dan jangan tampilkan kembali Secret Key.

- [x] Tambahkan dan uji filter kolom yang sama pada laporan pembelian dan penjualan; total, pagination, dan export mengikuti pilihan.

- [x] Tambahkan dan uji filter centang per kolom laporan pengeluaran: pencarian, pilih semua/kosongkan, urutan, Oke/Batal, total dan export mengikuti filter.

- [x] Perjelas pesan kegagalan pembuatan/reset akun dan longgarkan syarat kombinasi password tanpa menonaktifkan perlindungan password bocor.
- [x] Gunakan penanganan pesan ramah pengguna pada alur manajemen akun dan jadikan aturan untuk perubahan berikutnya.

- [x] Tambahkan popup pembayaran detail booking, bukti bayar dan referensi; tampilkan animasi LUNAS serta suara laci hanya setelah pelunasan berhasil.

- [x] Satukan billing dan edit pembayaran semua kamar dalam satu BID, tanpa menyatukan status check-in/check-out.

- [x] Perbaiki Total Biaya sebelum diskon dan Jumlah Bayar aktual pada laporan penjualan tanpa pemotongan diskon ganda.

- [x] Nomor kalender hitam dengan ikon WhatsApp, pesan sesuai status, dan submenu Pesan WhatsApp per outlet.

- [x] Percepat semua menu laporan: kurangi pemuatan ulang, siapkan halaman sebelum dipilih, dan verifikasi pergantian menu.

- [x] Wajibkan popup konfirmasi dan alasan pembatalan untuk semua transaksi ber-BID.

- [x] Tampilkan titik ribuan saat mengetik dan stabilkan perubahan Billing/Nota pada formulir booking di seluruh dashboard.

- [x] Stabilkan pengetikan Total Bayar tanpa menghilangkan sinkronisasi dua arah, dan samakan font dengan Total Bayar OTA.

- [x] Buat katalog publik `/shop` berisi produk aktif tiap outlet.
- [x] Tambahkan pencarian, filter outlet/kategori, dan tampilan produk/varian.
- [x] Pastikan akses publik aman dan halaman berfungsi pada desktop/mobile.
- [x] Samakan preview Tampilan Website di dashboard dengan halaman toko publik outlet.
- [x] Rapikan halaman toko: hapus bar atas, tampilkan logo outlet, dan bawa nama kamar dari QR.
- [x] Tampilkan booking Checked Out khusus FunFury di kalender dengan kartu abu-abu.
- [x] Tambahkan dropdown status Booking, Check In, dan Check Out pada kartu kalender FunFury.
- [x] Tampilkan status booking saat ini sebagai teks tombol dropdown FunFury.
- [x] Tambahkan booking beberapa kamar sekaligus untuk outlet selain FunFury, dengan pelanggan dan tanggal sama serta harga per kamar.
- [x] Samakan tampilan Kamar 1 dengan kamar tambahan dan pisahkan rincian harga setiap kamar pada Billing.
- [x] Pisahkan seluruh database, pencarian, CRM, dan nomor telepon pelanggan berdasarkan outlet.
- [x] Tampilkan BID saat tambah booking dan satukan booking beberapa kamar dalam satu BID.
- [x] Hitung harga setiap kamar berdasarkan jumlah malam pada booking beberapa kamar.
- [x] Pertahankan data lengkap dan sumber Walk-in/OTA saat booking diedit dari menu Transaksi, sambil tetap mengizinkan perubahan sumber secara manual.
- [x] Izinkan tanggal bulan sebelah dipilih dari kalender booking dan pindahkan kalender otomatis ke bulan tersebut.
- [x] Tampilkan BID dan ikon salin di samping nama pelanggan pada setiap kartu kalender booking di semua outlet.
- [x] Tampilkan BID beserta tombol salin pada judul formulir tambah dan ubah booking di semua outlet.
- [x] Wajibkan konfirmasi dan alasan sebelum setiap pembatalan booking.
- [x] Perbaiki pembayaran booking multi-kamar agar nominal dibayar tidak berubah menjadi total penuh dan status lunas mengikuti sisa pembayaran.
- [x] Bagi otomatis total bayar booking OTA baru secara rata ke seluruh kamar yang dipilih.
- [x] Haluskan input Total Bayar dengan menjaga tinggi Billing tetap stabil saat angka diketik.
- [x] Pisahkan pengetikan Total Bayar dari hitung ulang formulir dan jalankan perhitungan sekali setelah pengguna selesai mengetik.
- [x] Samakan tampilan dashboard dengan referensi, termasuk logo dan nama outlet di kiri atas.
- [x] Verifikasi harga kamar tersimpan pada booking lama dan identifikasi riwayat perubahan harga kamar.
- [x] Sinkronkan Total Bayar OTA di atas daftar kamar dengan Total Bayar pada bagian pembayaran.
- [x] Pertahankan pembagian otomatis Total Bayar OTA saat kamar dipilih dan gunakan font input yang lebih modern.
- [x] Tambahkan Profil Pengguna di bawah DOKU untuk Admin, Super Admin dan Leader; tampilkan profil serta Housekeeping pengguna outlet tanpa mengambil alih akun.
- [x] Tambahkan tampilan Profil Saya / Profil Pengguna sesuai referensi: kartu profil, Statistik Pembersihan (Hari Ini, Minggu Ini, Bulan Ini, Total Keseluruhan), pesan penyemangat, dan Riwayat Pembersihan dengan filter periode, dapat dibuka dari `/profil` maupun menu Profil Pengguna. 15 tes unit lulus; data nyata ZidaneHK SAFA (126 total, 3 minggu ini) terverifikasi di desktop dan HP tanpa luapan.
- [x] Tambahkan hapus pengguna permanen dari Profil Pengguna, konfirmasi email, dan pemeriksaan hak server; 14 tes lulus, akun uji dihapus lewat halaman dan Auth/profil/role/akses/izin diverifikasi 0 baris setelah reload.
- [x] Tutup formulir Tambah Pengguna setelah klik Tambah, tampilkan progres 1–100%, lalu tampilkan pesan berhasil hanya setelah proses selesai; kegagalan dapat diperiksa tanpa kehilangan isi formulir. 3 tes lulus; alur Playwright dengan respons simulasi memverifikasi progres awal 1%, formulir tertutup, 100% dan pesan berhasil, serta pemulihan isi setelah kegagalan tanpa membuat akun nyata.
- [x] Aplikasi Anka Care: kartu di /profil dengan Pasang Anka Care (buka /profil), Aktifkan/Coba/Matikan Notifikasi, pengirim `push-notify` untuk kamar kotor dan konfirmasi, perangkat dihapus saat logout. Teruji: kunci publik, penolakan token salah/tanpa sesi, tampilan kartu. Belum teruji: notifikasi nyata di HP (browser uji tidak punya layanan push). Logo khusus Anka Care belum diterima (memakai logo ANKA).

- [x] Suara kamar kotor: berbunyi juga di Dashboard dan untuk perubahan yang terlewat saat aplikasi di latar belakang; notifikasi kamar kotor juga dikirim ke pengguna yang menandainya. 15 tes lulus; belum diuji di HP nyata.
