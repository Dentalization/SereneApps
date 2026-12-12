import { getAccessToken } from '../utils/auth/tokenStorage';
import { API_BASE_URL } from '../config/api';

export async function getDentistPatients({ search = '', limit = 20, offset = 0 } = {}) {
  const params = new URLSearchParams();
  if (search) params.set('q', search);
  params.set('limit', String(limit));
  params.set('offset', String(offset));

  const token = getAccessToken();
  const response = await fetch(`${API_BASE_URL}/api/v1/patients?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const err = new Error('Gagal memuat daftar pasien.');
    err.response = { status: response.status };
    throw err;
  }

  const data = await response.json();
  const raw = Array.isArray(data) ? data : data.patients || data.items || [];
  const patients = raw.map((p) => ({
    ...p,
    name: p.full_name || p.name || 'Pasien tanpa nama',
    patientCode: p.mrn || p.external_patient_ref || String(p.id),
    code: p.mrn || String(p.id),
  }));

  return { patients, total: data.total ?? patients.length };
}
