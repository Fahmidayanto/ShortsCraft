# Plan Perbaikan UI: Jumlah Cabang Phase Progress (`Worker Clips` & `Remotion Subs`)

> **Status:** Planned  
> **Lingkup:** `frontend/src/components/studio/StudioClip.jsx`  
> **Aturan UI:** Seluruh label/teks di `frontend/` wajib 100% **English**.  
> **Target:** Membuat jumlah node cabang (`C1..CN`) dan counter `X of N Done` pada Phase `4. Worker Clips` serta `5. Remotion Subs` selalu akurat mengikuti jumlah klip yang dipilih/dikerjakan (termasuk `1` atau `2` klip), bukan dipaksa minimal `3`.

---

## 1. Akar Masalah (Hasil Audit `StudioClip.jsx`)

1. **Hardcode Clamp Minimal `3` pada `targetClipCount` (baris `475`):**
   ```jsx
   return Math.max(3, Math.min(12, resolved));
   ```
   Walaupun user memilih **1 klip** (atau backend mengembalikan `clipProgress.total = 1`), UI selalu memaksa `targetClipCount >= 3`, sehingga muncul cabang `C1`, `C2`, `C3` dan teks `0 of 3 Done`.
2. **Prioritas Sumber `targetClipCount` Belum Menghormati `jobSettings.target_clips` & Nilai Aktual (baris `458–475`):**
   - `jobSettings?.target_clips` tidak masuk daftar prioritas.
   - `Math.max(detectedFromLogs, progressTotal, rankedClips.length, val)` membuat fallback `4` menang melawan `progressTotal = 1` jika `media?.targetClips` kosong saat reload/re-run.
3. **Clamp Minimal `4` pada Popover Re-run `3. AI Analysis` (baris `482` & `514`):**
   - `phaseOverrides.targetClips` memakai `Math.max(4, Math.min(12, ...))`, sehingga input re-run tidak bisa menampilkan atau menyetel `1–3` klip.
4. **Label Range untuk 1 Klip (`C1–C1`):**
   - Pada dropdown scope Phase 4 & 5 (`baris 1764, 1821`), saat `targetClipCount === 1`, teks `Rebuild C1–C1` kurang rapi dibanding `Rebuild C1` (tetap Bahasa Inggris).

---

## 2. Desain Perubahan (`frontend/src/components/studio/StudioClip.jsx`)

### A. Perbaiki Resolusi `targetClipCount` (Min `1`, Max `12`)
1. Prioritaskan sumber angka yang paling otoritatif secara berurutan:
   - `progressTotal` (`Number(clipProgress?.total || 0)`) jika `> 0` (jumlah klip aktual dari backend/job).
   - `rankedClips.length` jika `> 0` dan job sudah punya klip.
   - `Number(jobSettings?.target_clips || 0)` jika `> 0`.
   - `Number(media?.targetClips || media?.clipCount || media?.payload?.targetClips || media?.payload?.clipCount || 0)` jika `> 0`.
   - `detectedFromLogs` jika `> 0`.
   - Fallback terakhir: `1` (atau `3` hanya saat `status === 'idle'` dan tidak ada sumber di atas).
2. Jika `progressTotal > 0` atau `rankedClips.length > 0`, ambil nilai aktual (`Math.max(progressTotal, rankedClips.length, detectedFromLogs)`) tanpa memaksa fallback `4` menimpa nilai `1` atau `2`.
3. Ubah batas clamp akhir di baris `475` menjadi:
   ```jsx
   return Math.max(1, Math.min(12, resolved));
   ```
4. Tambahkan `jobSettings?.target_clips` ke dependency array `useMemo` `targetClipCount`.

### B. Verifikasi Layout Cabang untuk `1` dan `2` Klip
- `topCount = Math.ceil(targetClipCount / 2)`:
  - `targetClipCount = 1` → `topSatellites = [C1]`, `bottomSatellites = []` (1 cabang `C1` simetris di atas node; `getWingLayout(1)` & `getWingLayout(0)` sudah mendukungnya).
  - `targetClipCount = 2` → `topSatellites = [C1]`, `bottomSatellites = [C2]` (1 cabang atas, 1 cabang bawah).
- Pastikan container `bottomSatellites` tidak merender elemen kosong/ruang berlebih bila `stageData.bottomSatellites.length === 0`.

### C. Perbaiki Clamp & Label Popover Re-run (English Only)
1. Di baris `482` & `514`, ubah `Math.max(4, Math.min(12, ...))` menjadi `Math.max(1, Math.min(12, ...))` (dan pastikan input `<input type="number" min={1} max={12}>` / opsi pilihan mengizinkan `1–12`).
2. Pada dropdown scope Phase 4 & 5:
   - Jika `targetClipCount === 1`: `All clips (Rebuild C1)` / `All clips (Re-render C1)`.
   - Jika `targetClipCount > 1`: `All clips (Rebuild C1–C${targetClipCount})` / `All clips (Re-render C1–C${targetClipCount})`.

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `frontend/src/components/studio/StudioClip.jsx` | Perbaiki `targetClipCount` (clamp min `1`, hormati `jobSettings.target_clips` & `clipProgress.total`), skip render wing bawah saat kosong, ubah clamp `phaseOverrides.targetClips` ke min `1`, dan rapikan label `C1` vs `C1–CN`. |

---

## 4. Validasi Ringan Lokal

```powershell
# Build produksi Vite untuk memastikan tidak ada syntax/import error (< 10 detik)
cd frontend
npm run build
```

> **Cek Manual di Browser:** Pilih `1` klip lalu jalankan job → Phase `4. Worker Clips` & `5. Remotion Subs` hanya menampilkan **1 cabang (`C1`)** dan counter **`0 of 1 Done` → `1 of 1 Done`**. Uji juga dengan `2` klip (`C1` atas, `C2` bawah) dan `4` klip (`C1–C2` atas, `C3–C4` bawah).

---

## 5. Definition of Done

- [ ] Memilih `1` klip hanya menampilkan `1` cabang (`C1`) dan `0 of 1 Done`.
- [ ] Memilih `2` klip menampilkan `2` cabang (`C1`, `C2`) dan `0 of 2 Done`.
- [ ] Popover re-run `3. AI Analysis` mengizinkan `1–12` klip.
- [ ] Seluruh label UI tetap 100% Bahasa Inggris.
- [ ] `cd frontend; npm run build` lulus tanpa error.
