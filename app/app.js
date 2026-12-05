/* ==========================================================================
   Simulator CAT SKD
   Mesin ujian statis: tanpa server, tanpa login, progres di localStorage.
   Data bank soal dimuat dari ../data/*.json sesuai schema.json.
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   Konfigurasi ujian
   -------------------------------------------------------------------------- */

const BANK_FILES = {
  TWK: ["../data/twk.json"],
  TIU: ["../data/tiu-logic.json", "../data/tiu-visual.json"],
  TKP: ["../data/tkp.json"],
};

/* Struktur bagian. Durasi dalam detik.
   Mode reguler: total 100:00 (20 + 25 + 55).
   Mode adaptasi 130 menit untuk peserta netra: diperpanjang proporsional
   terhadap jumlah soal, total 130:00 (26:00 + 32:30 + 71:30). */
const STRUKTUR = [
  {
    nama: "Tes Wawasan Kebangsaan",
    kode: "TWK",
    jumlahSoal: 30,
    waktuReguler: 1200,   // 20:00
    waktuAdaptasi: 1560,  // 26:00
    batasLulus: 65,
    nilaiPerSoal: 5,
  },
  {
    nama: "Tes Intelegensia Umum",
    kode: "TIU",
    jumlahSoal: 35,
    waktuReguler: 1500,   // 25:00
    waktuAdaptasi: 1950,  // 32:30
    batasLulus: 80,
    nilaiPerSoal: 5,
  },
  {
    nama: "Tes Karakteristik Pribadi",
    kode: "TKP",
    jumlahSoal: 80,
    waktuReguler: 3300,   // 55:00
    waktuAdaptasi: 4290,  // 71:30
    batasLulus: 166,
    nilaiPerSoal: 5, // skor = jumlah bobot, rentang 80 sampai 400 pada bank penuh
  },
];

const BATAS_CUMULATIVE = 311;
const KUNCI_STORAGE = "skd-trainer-progres-v1";

/* --------------------------------------------------------------------------
   State global
   -------------------------------------------------------------------------- */

const bank = { TWK: [], TIU: [], TKP: [] };

let state = null; // diisi saat ujian dimulai atau dilanjutkan

function stateBaru(modeWaktu) {
  return {
    mode: modeWaktu, // "reguler" | "adaptasi"
    bagianAktif: 0,
    bagian: STRUKTUR.map((s, i) => ({
      soalSekarang: 0,
      jawaban: new Array(s.jumlahSoal).fill(null), // indeks pilihan atau null
      ragu: new Array(s.jumlahSoal).fill(false),
      waktuTerpakai: new Array(s.jumlahSoal).fill(0), // detik per soal
      sisaWaktu: modeWaktu === "adaptasi" ? s.waktuAdaptasi : s.waktuReguler,
    })),
    tabGrid: 0,
    dimulaiPada: Date.now(),
    selesai: false,
  };
}

/* --------------------------------------------------------------------------
   Utilitas
   -------------------------------------------------------------------------- */

function formatWaktu(detikTotal) {
  const d = Math.max(0, Math.floor(detikTotal));
  const m = Math.floor(d / 60);
  const s = d % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

function muatBank(file) {
  return fetch(file).then((r) => {
    if (!r.ok) throw new Error("Gagal memuat " + file);
    return r.json();
  });
}

/* Normalisasi file bank: terima array telanjang atau {version, items} */
function normalisasiBank(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.items)) return json.items;
  throw new Error("Bentuk file bank tidak dikenal");
}

/* Ambil soal secara acak dari bank satu bagian.
   Prioritaskan keragaman sub_material, lalu difficulty. */
function pilihSoalBagian(itemsBagian, jumlah) {
  const pool = itemsBagian.slice();
  const terpilih = [];
  const hitungSub = {};

  // Ronde 1: ambil satu per satu dari sub_material dengan hitungan paling sedikit
  while (terpilih.length < jumlah && pool.length > 0) {
    const sub = pool
      .filter((it) => (hitungSub[it.sub_material] || 0) === Math.min(...pool.map((p) => hitungSub[p.sub_material] || 0)))
      .sort(() => Math.random() - 0.5);
    const ambil = sub[0];
    terpilih.push(ambil);
    pool.splice(pool.indexOf(ambil), 1);
    hitungSub[ambil.sub_material] = (hitungSub[ambil.sub_material] || 0) + 1;
    if (terpilih.length >= jumlah) break;
  }
  return terpilih;
}

/* --------------------------------------------------------------------------
   DOM helpers
   -------------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);

function tampilkanLayar(nama) {
  ["mulai", "ujian", "hasil"].forEach((l) => {
    $( "layar-" + l).hidden = l !== nama;
  });
}

/* --------------------------------------------------------------------------
   Alur: mulai ujian
   -------------------------------------------------------------------------- */

async function mulaiUjian() {
  const tombol = $("tombol-mulai");
  tombol.disabled = true;
  tombol.textContent = "Memuat bank soal...";

  try {
    for (const kode of ["TWK", "TIU", "TKP"]) {
      if (bank[kode].length === 0) {
        const berkas = await Promise.all(BANK_FILES[kode].map(muatBank));
        for (const json of berkas) {
          bank[kode] = bank[kode].concat(normalisasiBank(json));
        }
      }
    }
    for (const kode of ["TWK", "TIU", "TKP"]) {
      if (bank[kode].length === 0) {
        throw new Error("Bank soal " + kode + " kosong atau belum tersedia");
      }
    }
  } catch (err) {
    tombol.disabled = false;
    tombol.textContent = "Mulai Ujian";
    alert("Tidak bisa memulai ujian: " + err.message + ". Pastikan file bank soal ada di folder data/.");
    return;
  }

  const modeWaktu = document.querySelector('input[name="mode-waktu"]:checked').value;
  state = stateBaru(modeWaktu);

  // Acak dan pilih soal tiap bagian
  state.daftarSoal = STRUKTUR.map((s, i) => {
    const pool = bank[s.kode];
    if (pool.length < s.jumlahSoal) {
      throw new Error("Bank " + s.kode + " hanya berisi " + pool.length + " soal, butuh " + s.jumlahSoal);
    }
    return pilihSoalBagian(pool, s.jumlahSoal);
  });

  tampilkanLayar("ujian");
  mulaiTimer();
  renderSoal();
  renderGrid();
  simpanProgres();
}

/* --------------------------------------------------------------------------
   Timer per bagian
   -------------------------------------------------------------------------- */

let handleTimer = null;
let waktuMulaiSoal = Date.now();

function mulaiTimer() {
  hentikanTimer();
  waktuMulaiSoal = Date.now();
  handleTimer = setInterval(tickDetik, 1000);
  renderWaktu();
}

function hentikanTimer() {
  if (handleTimer) {
    clearInterval(handleTimer);
    handleTimer = null;
  }
}

function tickDetik() {
  if (!state || state.selesai) return;
  const b = state.bagian[state.bagianAktif];

  // Kurangi 1 detik dari waktu bagian
  b.sisaWaktu -= 1;

  // Catat waktu pada soal yang sedang tampil
  const idx = b.soalSekarang;
  b.waktuTerpakai[idx] += 1;

  if (b.sisaWaktu <= 60) {
    const pembantu = $("sisa-waktu-pembantu");
    pembantu.textContent = "Waktu sisa " + formatWaktu(b.sisaWaktu);
  }

  renderWaktu();

  if (b.sisaWaktu <= 0) {
    // Waktu bagian habis: kirim jawaban bagian ini, lanjut ke bagian berikutnya.
    // Jika bagian terakhir, kirim seluruh ujian otomatis.
    if (state.bagianAktif < STRUKTUR.length - 1) {
      lanjutBagian();
    } else {
      kirimJawaban(true);
    }
  }
}

function lanjutBagian() {
  hentikanTimer();
  state.bagianAktif += 1;
  state.tabGrid = state.bagianAktif;
  waktuMulaiSoal = Date.now();
  handleTimer = setInterval(tickDetik, 1000);
  renderWaktu();
  renderSoal();
  renderGrid();
  simpanProgres();
}

/* --------------------------------------------------------------------------
   Render waktu dan indikator laju
   -------------------------------------------------------------------------- */

function renderWaktu() {
  const s = STRUKTUR[state.bagianAktif];
  const b = state.bagian[state.bagianAktif];
  const el = $("sisa-waktu");
  el.textContent = formatWaktu(b.sisaWaktu);
  el.classList.toggle("waktu-mepet", b.sisaWaktu <= 60);
  el.setAttribute("aria-label", "Sisa waktu bagian " + s.nama + ": " + formatWaktu(b.sisaWaktu));

  // Indikator laju: bandingkan porsi waktu habis vs porsi soal sudah dilihat
  const totalWaktu = state.mode === "adaptasi" ? s.waktuAdaptasi : s.waktuReguler;
  const terpakai = totalWaktu - b.sisaWaktu;
  const soalDilihat = b.waktuTerpakai.filter((t) => t > 0).length;
  const laju = $("indikator-laju");

  if (terpakai <= 2 || soalDilihat === 0) {
    laju.textContent = "Laju sesuai";
    laju.className = "laju laju-aman";
  } else {
    // Laju ideal: waktu terpakai / total waktu vs progres soal
    const progresWaktu = terpakai / totalWaktu;
    const progresSoal = soalDilihat / s.jumlahSoal;
    const tertinggal = progresWaktu - progresSoal;
    if (tertinggal > 0.08) {
      laju.textContent = "Laju tertinggal";
      laju.className = "laju laju-tertinggal";
    } else {
      laju.textContent = "Laju sesuai";
      laju.className = "laju laju-aman";
    }
  }
}

/* --------------------------------------------------------------------------
   Render soal
   -------------------------------------------------------------------------- */

function renderSoal() {
  const struktur = STRUKTUR[state.bagianAktif];
  const b = state.bagian[state.bagianAktif];
  const daftar = state.daftarSoal[state.bagianAktif];
  const soal = daftar[b.soalSekarang];

  $("nomor-bagian").textContent = String(state.bagianAktif + 1);
  $("nama-bagian").textContent = struktur.nama;
  $("posisi-soal").textContent = "Soal " + (b.soalSekarang + 1) + " dari " + daftar.length;
  $("teks-soal").textContent = soal.prompt;

  // Pembaca layar: umumkan soal baru
  const pembantu = $("sisa-waktu-pembantu");
  pembantu.textContent =
    struktur.nama + ", soal " + (b.soalSekarang + 1) + " dari " + daftar.length + ". " + soal.prompt;

  const wrap = $("daftar-pilihan");
  wrap.innerHTML = "";
  const huruf = ["A", "B", "C", "D", "E"];

  soal.options.forEach((teks, i) => {
    const label = document.createElement("label");
    label.className = "pilihan" + (b.jawaban[b.soalSekarang] === i ? " terpilih" : "");
    label.setAttribute("for", "pilihan-" + i);

    const input = document.createElement("input");
    input.type = "radio";
    input.name = "jawaban";
    input.id = "pilihan-" + i;
    input.value = String(i);
    input.checked = b.jawaban[b.soalSekarang] === i;
    input.setAttribute(
      "aria-label",
      "Pilihan " + huruf[i] + ": " + teks
    );
    input.addEventListener("change", () => pilihJawaban(i));

    const spanHuruf = document.createElement("span");
    spanHuruf.className = "huruf-pilihan";
    spanHuruf.textContent = huruf[i] + ".";
    spanHuruf.setAttribute("aria-hidden", "true");

    const spanTeks = document.createElement("span");
    spanTeks.textContent = teks;

    label.append(input, spanHuruf, spanTeks);
    wrap.appendChild(label);
  });

  // Status tombol tandai ragu
  const tombolRagu = $("tombol-ragu");
  const ragu = b.ragu[b.soalSekarang];
  tombolRagu.setAttribute("aria-pressed", String(ragu));
  tombolRagu.classList.toggle("tombol-ragu-aktif", ragu);
  tombolRagu.textContent = ragu ? "Hapus Tanda Ragu (F)" : "Tandai Ragu (F)";

  $("tombol-sebelumnya").disabled = b.soalSekarang === 0;

  waktuMulaiSoal = Date.now();
}

function pilihJawaban(indeks) {
  const b = state.bagian[state.bagianAktif];
  b.jawaban[b.soalSekarang] = indeks;
  document.querySelectorAll("#daftar-pilihan .pilihan").forEach((el, i) => {
    el.classList.toggle("terpilih", i === indeks);
  });
  renderGrid();
  simpanProgres();
}

function pindahSoal(langkah) {
  const b = state.bagian[state.bagianAktif];
  const baru = b.soalSekarang + langkah;
  if (baru < 0 || baru >= state.daftarSoal[state.bagianAktif].length) return;
  b.soalSekarang = baru;
  waktuMulaiSoal = Date.now();
  renderSoal();
  renderGrid();
  simpanProgres();
}

function toggleRagu() {
  const b = state.bagian[state.bagianAktif];
  b.ragu[b.soalSekarang] = !b.ragu[b.soalSekarang];
  const ragu = b.ragu[b.soalSekarang];
  const tombolRagu = $("tombol-ragu");
  tombolRagu.setAttribute("aria-pressed", String(ragu));
  tombolRagu.classList.toggle("tombol-ragu-aktif", ragu);
  tombolRagu.textContent = ragu ? "Hapus Tanda Ragu (F)" : "Tandai Ragu (F)";
  renderGrid();
  simpanProgres();
}

/* --------------------------------------------------------------------------
   Grid navigasi
   -------------------------------------------------------------------------- */

function renderGrid() {
  // Sinkronkan tab aktif dengan bagian berjalan
  document.querySelectorAll(".tab-bagian button").forEach((btn) => {
    const aktif = Number(btn.dataset.bagian) === state.tabGrid;
    btn.classList.toggle("tab-aktif", aktif);
    btn.setAttribute("aria-selected", String(aktif));
  });

  const grid = $("grid-soal");
  grid.innerHTML = "";
  const bi = state.tabGrid;
  const b = state.bagian[bi];
  const jumlah = STRUKTUR[bi].jumlahSoal;

  for (let i = 0; i < jumlah; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    const terjawab = b.jawaban[i] !== null;
    const ragu = b.ragu[i];
    let cls = "kotak-soal";
    if (terjawab) cls += " kotak-terjawab";
    else if (ragu) cls += " kotak-ragu";
    if (bi === state.bagianAktif && i === b.soalSekarang) cls += " kotak-aktif";
    btn.className = cls;
    btn.textContent = String(i + 1);
    btn.setAttribute(
      "aria-label",
      "Soal " + (i + 1) +
      (terjawab ? ", terjawab" : ", belum dijawab") +
      (ragu ? ", ditandai ragu" : "")
    );
    btn.addEventListener("click", () => lompatKeSoal(bi, i));
    grid.appendChild(btn);
  }
}

function lompatKeSoal(bagian, indeksSoal) {
  // Grid hanya alat navigasi dalam bagian berjalan; bagian lain dikunci
  if (bagian !== state.bagianAktif) {
    const pembantu = $("sisa-waktu-pembantu");
    pembantu.textContent = "Anda hanya bisa mengerjakan bagian " + STRUKTUR[state.bagianAktif].nama + " saat ini.";
    return;
  }
  const b = state.bagian[bagian];
  b.soalSekarang = indeksSoal;
  waktuMulaiSoal = Date.now();
  renderSoal();
  renderGrid();
  simpanProgres();
}

/* --------------------------------------------------------------------------
   Pintasan papan ketik
   -------------------------------------------------------------------------- */

document.addEventListener("keydown", (e) => {
  if (!state || state.selesai) return;
  if ($("layar-ujian").hidden) return;
  // Jangan ganggu ketika focus ada di dialog
  if ($("dialog-kirim").open) return;

  const target = e.target;
  const tag = target.tagName;

  if (e.key >= "1" && e.key <= "5") {
    const soal = state.daftarSoal[state.bagianAktif][state.bagian[state.bagianAktif].soalSekarang];
    const idx = Number(e.key) - 1;
    if (idx < soal.options.length) {
      e.preventDefault();
      pilihJawaban(idx);
      const input = document.getElementById("pilihan-" + idx);
      if (input) input.focus();
    }
  } else if (e.key === "ArrowRight") {
    if (tag === "BUTTON" && target.closest(".panel-grid")) return;
    e.preventDefault();
    pindahSoal(+1);
  } else if (e.key === "ArrowLeft") {
    if (tag === "BUTTON" && target.closest(".panel-grid")) return;
    e.preventDefault();
    pindahSoal(-1);
  } else if (e.key === "f" || e.key === "F") {
    e.preventDefault();
    toggleRagu();
  }
});

/* --------------------------------------------------------------------------
   Kirim jawaban
   -------------------------------------------------------------------------- */

function hitungJawaban(bagianIndeks) {
  const struktur = STRUKTUR[bagianIndeks];
  const b = state.bagian[bagianIndeks];
  const daftar = state.daftarSoal[bagianIndeks];
  let nilai = 0;
  let benar = 0;

  daftar.forEach((soal, i) => {
    const jawab = b.jawaban[i];
    if (jawab === null) return; // kosong = 0
    if (struktur.kode === "TKP") {
      nilai += soal.tkp_weights[jawab];
      if (jawab === soal.key) benar += 1;
    } else {
      if (jawab === soal.key) {
        nilai += struktur.nilaiPerSoal;
        benar += 1;
      }
    }
  });

  return { nilai, benar };
}

function bukaDialogKirim() {
  const totalTerjawab = state.bagian.reduce(
    (acc, b) => acc + b.jawaban.filter((j) => j !== null).length, 0);
  const totalRagu = state.bagian.reduce(
    (acc, b) => acc + b.ragu.filter(Boolean).length, 0);
  $("ringkasan-dialog").textContent =
    "Anda sudah menjawab " + totalTerjawab + " dari 145 soal, dengan " +
    totalRagu + " soal ditandai ragu. Jawaban yang kosong dihitung nol. " +
    "Jawaban tidak bisa diubah setelah dikirim.";
  $("dialog-kirim").showModal();
}

function kirimJawaban(otomatis) {
  if (!state || state.selesai) return;
  state.selesai = true;
  hentikanTimer();
  if ($("dialog-kirim").open) $("dialog-kirim").close();

  const perBagian = STRUKTUR.map((_, i) => hitungJawaban(i));
  const cumulative = perBagian.reduce((a, p) => a + p.nilai, 0);
  const gerbang = STRUKTUR.map((s, i) => ({
    nama: s.nama,
    kode: s.kode,
    nilai: perBagian[i].nilai,
    batas: s.batasLulus,
    lulus: perBagian[i].nilai >= s.batasLulus,
    selisih: perBagian[i].nilai - s.batasLulus,
  }));
  const lulusCumulative = cumulative >= BATAS_CUMULATIVE;

  hapusProgres();
  renderHasil(perBagian, cumulative, gerbang, lulusCumulative, otomatis);
  tampilkanLayar("hasil");
  $("judul-hasil").focus?.();
}

/* --------------------------------------------------------------------------
   Render hasil
   -------------------------------------------------------------------------- */

function renderHasil(perBagian, cumulative, gerbang, lulusCumulative, otomatis) {
  const lulusSemua = gerbang.every((g) => g.lulus) && lulusCumulative;

  $("ringkasan-hasil").textContent = otomatis
    ? "Waktu habis. Jawaban dikirim otomatis."
    : "Jawaban berhasil dikirim.";
  $("ringkasan-hasil").textContent += lulusSemua
    ? " Selamat, Anda lulus pada seluruh gerbang kelulusan."
    : " Berikut rincian kelulusan Anda per gerbang.";

  // Tabel nilai
  const tbody = $("tabel-nilai").querySelector("tbody");
  tbody.innerHTML = "";
  STRUKTUR.forEach((s, i) => {
    const g = gerbang[i];
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = s.kode + " (" + s.nama + ")";
    const tdBenar = document.createElement("td");
    tdBenar.textContent = String(perBagian[i].benar);
    const tdNilai = document.createElement("td");
    tdNilai.textContent = String(g.nilai);
    const tdBatas = document.createElement("td");
    tdBatas.textContent = ">= " + g.batas;
    const tdStatus = document.createElement("td");
    tdStatus.innerHTML = g.lulus
      ? '<span class="teks-lulus">Lulus</span>'
      : '<span class="teks-gagal">Tidak lulus, kurang ' + Math.abs(g.selisih) + " poin</span>";
    tr.append(th, tdBenar, tdNilai, tdBatas, tdStatus);
    tbody.appendChild(tr);

    // Baris cumulative
    if (i === STRUKTUR.length - 1) {
      const trC = document.createElement("tr");
      const thC = document.createElement("th");
      thC.scope = "row";
      thC.textContent = "Kumulatif";
      const tdC1 = document.createElement("td");
      tdC1.textContent = String(perBagian.reduce((a, p) => a + p.benar, 0));
      const tdC2 = document.createElement("td");
      tdC2.textContent = String(cumulative);
      const tdC3 = document.createElement("td");
      tdC3.textContent = ">= " + BATAS_CUMULATIVE;
      const tdC4 = document.createElement("td");
      tdC4.innerHTML = lulusCumulative
        ? '<span class="teks-lulus">Lulus</span>'
        : '<span class="teks-gagal">Tidak lulus, kurang ' + (BATAS_CUMULATIVE - cumulative) + " poin</span>";
      trC.append(thC, tdC1, tdC2, tdC3, tdC4);
      tbody.appendChild(trC);
    }
  });

  // Daftar gerbang
  const ul = $("daftar-gerbang");
  ul.innerHTML = "";
  gerbang.forEach((g) => {
    const li = document.createElement("li");
    li.className = g.lulus ? "gerbang-lulus" : "gerbang-gagal";
    li.textContent = g.lulus
      ? g.kode + " Lulus: nilai " + g.nilai + ", melewati batas " + g.batas + " sebanyak " + g.selisih + " poin."
      : g.kode + " TIDAK Lulus: nilai " + g.nilai + ", kurang " + Math.abs(g.selisih) + " poin dari batas " + g.batas + ".";
    ul.appendChild(li);
  });
  const liC = document.createElement("li");
  liC.className = lulusCumulative ? "gerbang-lulus" : "gerbang-gagal";
  liC.textContent = lulusCumulative
    ? "Kumulatif Lulus: total " + cumulative + ", melewati batas " + BATAS_CUMULATIVE + " sebanyak " + (cumulative - BATAS_CUMULATIVE) + " poin."
    : "Kumulatif TIDAK Lulus: total " + cumulative + ", kurang " + (BATAS_CUMULATIVE - cumulative) + " poin dari batas " + BATAS_CUMULATIVE + ".";
  ul.appendChild(liC);

  // Sepuluh soal paling mahal waktunya
  const log = [];
  STRUKTUR.forEach((s, bi) => {
    const b = state.bagian[bi];
    state.daftarSoal[bi].forEach((soal, i) => {
      log.push({
        bagian: s.kode,
        nomor: i + 1,
        detik: b.waktuTerpakai[i],
        prompt: soal.prompt,
      });
    });
  });
  log.sort((a, b) => b.detik - a.detik);
  const top10 = log.slice(0, 10);

  const ol = $("daftar-waktu");
  ol.innerHTML = "";
  top10.forEach((entry) => {
    const li = document.createElement("li");
    const potong = entry.prompt.length > 90 ? entry.prompt.slice(0, 90) + "..." : entry.prompt;
    li.textContent = entry.bagian + " soal " + entry.nomor + " (" + entry.detik + " detik): " + potong;
    ol.appendChild(li);
  });
}

/* --------------------------------------------------------------------------
   Progres: localStorage
   -------------------------------------------------------------------------- */

function simpanProgres() {
  if (!state || state.selesai) return;
  try {
    const payload = {
      mode: state.mode,
      bagianAktif: state.bagianAktif,
      tabGrid: state.tabGrid,
      dimulaiPada: state.dimulaiPada,
      daftarSoalIds: state.daftarSoal.map((d) => d.map((s) => s.id)),
      bagian: state.bagian.map((b) => ({
        soalSekarang: b.soalSekarang,
        jawaban: b.jawaban,
        ragu: b.ragu,
        waktuTerpakai: b.waktuTerpakai,
        sisaWaktu: b.sisaWaktu,
      })),
    };
    localStorage.setItem(KUNCI_STORAGE, JSON.stringify(payload));
  } catch (_) {
    // Penyimpanan penuh atau diblokir: abaikan, ujian tetap jalan di memori
  }
}

function hapusProgres() {
  try {
    localStorage.removeItem(KUNCI_STORAGE);
  } catch (_) {}
}

function bacaProgres() {
  try {
    const raw = localStorage.getItem(KUNCI_STORAGE);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

async function lanjutkanUjian() {
  const progres = bacaProgres();
  if (!progres) return;

  const tombol = $("tombol-lanjutkan");
  tombol.disabled = true;
  tombol.textContent = "Memuat bank soal...";

  try {
    for (const kode of ["TWK", "TIU", "TKP"]) {
      const berkas = await Promise.all(BANK_FILES[kode].map(muatBank));
      for (const json of berkas) {
        bank[kode] = bank[kode].concat(normalisasiBank(json));
      }
    }
    const byId = new Map();
    for (const kode of ["TWK", "TIU", "TKP"]) {
      for (const item of bank[kode]) byId.set(item.id, item);
    }
    const daftarSoal = progres.daftarSoalIds.map((ids) =>
      ids.map((id) => {
        const it = byId.get(id);
        if (!it) throw new Error("Soal dengan id " + id + " tidak ditemukan di bank");
        return it;
      })
    );

    state = stateBaru(progres.mode);
    state.daftarSoal = daftarSoal;
    state.bagianAktif = progres.bagianAktif;
    state.tabGrid = progres.tabGrid;
    state.dimulaiPada = progres.dimulaiPada;
    state.bagian = progres.bagian.map((b) => ({
      soalSekarang: b.soalSekarang,
      jawaban: b.jawaban,
      ragu: b.ragu,
      waktuTerpakai: b.waktuTerpakai,
      sisaWaktu: b.sisaWaktu,
    }));
  } catch (err) {
    tombol.disabled = false;
    tombol.textContent = "Lanjutkan Ujian yang Tersimpan";
    alert("Tidak bisa melanjutkan: " + err.message);
    hapusProgres();
    $("tombol-lanjutkan").hidden = true;
    return;
  }

  tampilkanLayar("ujian");
  mulaiTimer();
  renderSoal();
  renderGrid();
}

/* --------------------------------------------------------------------------
   Pemasangan event
   -------------------------------------------------------------------------- */

document.addEventListener("DOMContentLoaded", () => {
  $("tombol-mulai").addEventListener("click", mulaiUjian);
  $("tombol-lanjutkan").addEventListener("click", lanjutkanUjian);
  $("tombol-sebelumnya").addEventListener("click", () => pindahSoal(-1));
  $("tombol-berikutnya").addEventListener("click", () => pindahSoal(+1));
  $("tombol-ragu").addEventListener("click", toggleRagu);
  $("tombol-kirim").addEventListener("click", bukaDialogKirim);
  $("tombol-batal-kirim").addEventListener("click", () => $("dialog-kirim").close());
  $("tombol-kirim-yakin").addEventListener("click", () => kirimJawaban(false));
  $("tombol-ulangi").addEventListener("click", () => {
    state = null;
    tampilkanLayar("mulai");
    $("tombol-lanjutkan").hidden = true;
  });

  document.querySelectorAll(".tab-bagian button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tabGrid = Number(btn.dataset.bagian);
      renderGrid();
    });
  });

  // Tawarkan melanjutkan jika ada progres tersimpan
  if (bacaProgres()) {
    $("tombol-lanjutkan").hidden = false;
  }
});
/* --------------------------------------------------------------------------
   Hook pengujian (verifier): window.__skd
   Dipakai oleh run_all.py untuk menguji auto-submit dan skor tanpa menunggu
   100 menit. Tidak dipakai oleh alur ujian normal.
   -------------------------------------------------------------------------- */

window.__skd = {
  struktur: STRUKTUR,
  batasCumulative: BATAS_CUMULATIVE,
  kunciStorage: KUNCI_STORAGE,

  getState() {
    return state;
  },

  getBank() {
    return bank;
  },

  async mulai(modeWaktu) {
    await mulaiUjian();
  },

  setBank(twk, tiu, tkp) {
    if (twk) bank.TWK = twk;
    if (tiu) bank.TIU = tiu;
    if (tkp) bank.TKP = tkp;
  },

  // Percepat waktu bagian berjalan sebesar n detik tanpa menunggu clock nyata.
  // Memanggil tickDetik n kali; jika waktu habis, auto-advance/auto-submit terjadi.
  percepatWaktu(n) {
    for (let i = 0; i < n && state && !state.selesai; i++) {
      tickDetik();
    }
    renderWaktu();
  },

  // Kirim jawaban langsung (setara tombol kirim meyakinkan)
  kirim() {
    kirimJawaban(false);
  },

  // Hitung ulang nilai tanpa mengirim, untuk perbandingan golden vector
  hitung() {
    if (!state) return null;
    const perBagian = STRUKTUR.map((_, i) => hitungJawaban(i));
    const cumulative = perBagian.reduce((a, p) => a + p.nilai, 0);
    return { perBagian, cumulative };
  },

  // Jawab soal: set jawaban bagian/soal ke indeks pilihan
  jawab(bagian, soalIndeks, pilihan) {
    state.bagian[bagian].jawaban[soalIndeks] = pilihan;
  },

  kosongkanSemuaJawaban() {
    state.bagian.forEach((b) => {
      b.jawaban = b.jawaban.map(() => null);
    });
  },

  hapusProgres() {
    hapusProgres();
  },
};