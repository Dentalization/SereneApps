import React, { useCallback, useEffect, useState } from 'react';
import AppIcon from '../../components/AppIcon';
import SideBar from '../dentist-portal/ui/SideBar';
import { API_BASE_URL } from '../../config/api';
import { getAccessToken } from '../../utils/auth/tokenStorage';
import { useToast } from '../../contexts/ToastContext';

const EMPTY_FORM = {
  full_name: '',
  mrn: '',
  date_of_birth: '',
  gender: '',
  phone: '',
  email: '',
  external_patient_ref: '',
  notes: '',
};

export default function PatientsPage() {
  const toast = useToast();
  const [patients, setPatients] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [quota, setQuota] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const authHeaders = useCallback(
    () => ({
      Authorization: `Bearer ${getAccessToken()}`,
      'Content-Type': 'application/json',
    }),
    [],
  );

  const loadPatients = useCallback(
    async (search = '') => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (search.trim()) params.set('q', search.trim());
        const res = await fetch(`${API_BASE_URL}/api/v1/patients?${params.toString()}`, {
          headers: { Authorization: `Bearer ${getAccessToken()}` },
        });
        if (res.ok) {
          const data = await res.json();
          setPatients(data.patients || []);
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const loadQuota = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/storage/quota`, {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
      if (res.ok) setQuota(await res.json());
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => loadPatients(query), query ? 200 : 0);
    return () => clearTimeout(t);
  }, [query, loadPatients]);

  useEffect(() => {
    loadQuota();
  }, [loadQuota]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (patient) => {
    setEditingId(patient.id);
    setForm({
      full_name: patient.full_name || '',
      mrn: patient.mrn || '',
      date_of_birth: patient.date_of_birth || '',
      gender: patient.gender || '',
      phone: patient.phone || '',
      email: patient.email || '',
      external_patient_ref: patient.external_patient_ref || '',
      notes: patient.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        mrn: form.mrn.trim() || null,
        date_of_birth: form.date_of_birth || null,
        gender: form.gender || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        external_patient_ref: form.external_patient_ref.trim() || null,
        notes: form.notes.trim() || null,
      };
      const url = editingId
        ? `${API_BASE_URL}/api/v1/patients/${editingId}`
        : `${API_BASE_URL}/api/v1/patients`;
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan data pasien.');
      }
      toast.success(editingId ? 'Data pasien diperbarui.' : 'Pasien baru ditambahkan.');
      setModalOpen(false);
      loadPatients(query);
    } catch (err) {
      toast.error(err.message || 'Gagal menyimpan pasien.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (patient) => {
    if (!window.confirm(`Hapus pasien "${patient.full_name}"?`)) return;
    const res = await fetch(`${API_BASE_URL}/api/v1/patients/${patient.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    if (res.ok || res.status === 204) {
      toast.success('Pasien dihapus.');
      loadPatients(query);
    } else {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error || 'Tidak dapat menghapus pasien.');
    }
  };

  const formatGb = (bytes) => `${((Number(bytes) || 0) / (1024 ** 3)).toFixed(2)} GB`;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      <div className="relative z-50 flex-shrink-0" style={{ width: 'var(--sidebar-width, 20rem)' }}>
        <SideBar />
      </div>

      <main className="flex-1 overflow-y-auto p-6 md:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">Manajemen Pasien X-Core</h1>
              <p className="mt-1 text-sm text-slate-400">
                Daftar pasien mandiri untuk Study Gallery dan Analysis Cases.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {quota && (
                <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-slate-300">
                  <AppIcon name="HardDrive" size={14} className="text-cyan-400" />
                  <span>
                    {formatGb(quota.usage)} / {formatGb(quota.limit)} ({quota.percent}%)
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={openCreate}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-cyan-600 px-4 text-sm font-semibold text-white transition hover:bg-cyan-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <AppIcon name="UserPlus" size={16} />
                <span>Tambah Pasien</span>
              </button>
            </div>
          </header>

          <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5">
            <AppIcon name="Search" size={16} className="text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama pasien, MRN, atau external patient ref..."
              className="min-h-[36px] flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Nama Pasien</th>
                  <th className="px-5 py-3.5">MRN</th>
                  <th className="px-5 py-3.5">External Ref</th>
                  <th className="px-5 py-3.5">Telepon</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-slate-400">
                      Memuat daftar pasien...
                    </td>
                  </tr>
                ) : patients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-slate-400">
                      Belum ada pasien. Klik &ldquo;Tambah Pasien&rdquo; untuk memulai.
                    </td>
                  </tr>
                ) : (
                  patients.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-800/40">
                      <td className="px-5 py-3.5 font-medium text-white">{p.full_name}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-300">{p.mrn || '—'}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-400">
                        {p.external_patient_ref || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-slate-300">{p.phone || '—'}</td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-red-300 hover:border-red-500/50 hover:bg-red-500/10"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editingId ? 'Edit Pasien' : 'Tambah Pasien Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <AppIcon name="X" size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">MRN / No. RM</label>
                  <input
                    type="text"
                    value={form.mrn}
                    onChange={(e) => setForm((f) => ({ ...f, mrn: e.target.value }))}
                    className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">External Patient Ref</label>
                  <input
                    type="text"
                    value={form.external_patient_ref}
                    onChange={(e) => setForm((f) => ({ ...f, external_patient_ref: e.target.value }))}
                    placeholder="Opsional (integrasi EMR)"
                    className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={form.date_of_birth}
                    onChange={(e) => setForm((f) => ({ ...f, date_of_birth: e.target.value }))}
                    className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Telepon</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">Catatan</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-slate-700 px-4 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] rounded-xl bg-cyan-600 px-5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
