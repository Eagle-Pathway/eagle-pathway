import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { supabase } from './supabase';
import {
  normalizeEthiopianPhone,
  validatePhone,
  type Company,
  type CompanyApplicantDossier,
  type CompanyOrganizationType,
} from '@eagle-pathway/shared';

const MAX_COMPANY_FILE_BYTES = 5 * 1024 * 1024;

export interface CompanyVacancyRow {
  id: string;
  created_at: string;
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  application_deadline?: string | null;
  place: string;
  grade: string;
  mode?: string | null;
  subjects: string[];
  session_hours: number;
  days_per_week: number;
  start_time: string;
  hourly_rate: number;
  notes?: string | null;
  status: 'submitted' | 'verified' | 'open' | 'paused' | 'hired' | 'closed';
  applicant_count?: number;
  hired_count?: number;
}

export interface CompanyProfileInput {
  company_name: string;
  organization_type: CompanyOrganizationType;
  representative_name: string;
  representative_title?: string | null;
  contact_phone: string;
  contact_email: string;
  telegram_username?: string | null;
  telegram_channel_url?: string | null;
  city_location: string;
  overview: string;
  focus_subjects: string[];
  logo_url?: string | null;
  has_formal_registration: boolean;
  tin_number?: string | null;
  business_license_url?: string | null;
  tin_certificate_url?: string | null;
}

export interface CompanyVacancyInput {
  vacancy_title: string;
  employment_type: string;
  positions_count: number;
  place: string;
  grade: string;
  mode: string;
  subjects: string[];
  session_hours: number;
  days_per_week: number;
  start_time: string;
  hourly_rate: number;
  application_deadline?: string | null;
  notes?: string | null;
}

export interface CompanyActivationPaymentRow {
  id: string;
  amount: number;
  method: string;
  transaction_id: string | null;
  status: string;
  admin_notes?: string | null;
  created_at: string;
}

export function normalizeTelegramHandle(value?: string | null): string | null {
  const clean = (value || '').trim().replace(/^@+/, '');
  return clean || null;
}

export function validateCompanyPositionsCount(positionsCount: number, hiredCount = 0): number {
  const parsed = Math.max(1, Math.floor(Number(positionsCount) || 1));
  if (parsed < hiredCount) {
    throw new Error(`Positions count cannot be lower than the ${hiredCount} already hired tutor(s).`);
  }
  return parsed;
}

function resolveMimeType(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

export const companyService = {
  async getMyCompany(userId: string): Promise<Company | null> {
    const { data, error } = await supabase
      .from('companies')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return (data as Company) || null;
  },

  async uploadCompanyFile(
    userId: string,
    target: 'logo' | 'business_license' | 'tin_certificate',
    fileUri: string,
    fileName: string,
    fileSize?: number
  ): Promise<{ path: string; publicUrl?: string }> {
    if (fileSize && fileSize > MAX_COMPANY_FILE_BYTES) {
      throw new Error('Please select a file smaller than 5 MB.');
    }

    const ext = fileName.split('.').pop()?.toLowerCase() || 'png';
    const bucket = target === 'logo' ? 'company-logos' : 'company-documents';
    const path = `${userId}/${target}-${Date.now()}.${ext}`;

    const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });
    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .upload(path, decode(base64), {
        contentType: resolveMimeType(fileName),
        upsert: true,
      });

    if (uploadError) throw uploadError;

    if (target === 'logo') {
      const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
      return { path, publicUrl: pub.publicUrl };
    }
    return { path };
  },

  async upsertCompanyProfile(userId: string, input: CompanyProfileInput): Promise<Company> {
    if (
      !input.company_name.trim() ||
      !input.representative_name.trim() ||
      !input.contact_phone.trim() ||
      !input.contact_email.trim() ||
      !input.city_location.trim() ||
      !input.overview.trim()
    ) {
      throw new Error('Please fill in all mandatory organization details before saving.');
    }

    if (!validatePhone(input.contact_phone)) {
      throw new Error('Please enter a valid Ethiopian contact phone number.');
    }

    const normalizedPhone = normalizeEthiopianPhone(input.contact_phone);
    const payload = {
      user_id: userId,
      company_name: input.company_name.trim(),
      organization_type: input.organization_type,
      representative_name: input.representative_name.trim(),
      representative_title: input.representative_title?.trim() || null,
      contact_phone: normalizedPhone,
      contact_email: input.contact_email.trim().toLowerCase(),
      telegram_username: normalizeTelegramHandle(input.telegram_username),
      telegram_channel_url: input.telegram_channel_url?.trim() || null,
      city_location: input.city_location.trim(),
      overview: input.overview.trim(),
      focus_subjects: input.focus_subjects || [],
      logo_url: input.logo_url || null,
      has_formal_registration: Boolean(input.has_formal_registration),
      tin_number: input.tin_number?.trim() || null,
      business_license_url: input.business_license_url || null,
      tin_certificate_url: input.tin_certificate_url || null,
    };

    const { data: saved, error } = await supabase
      .from('companies')
      .upsert(payload, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw error;

    await supabase
      .from('users')
      .update({
        full_name: payload.company_name,
        phone: normalizedPhone,
        city: payload.city_location,
      })
      .eq('id', userId);

    return saved as Company;
  },

  async getActivationPayments(userId: string): Promise<CompanyActivationPaymentRow[]> {
    const { data, error } = await supabase
      .from('payments')
      .select('id, amount, method, transaction_id, status, admin_notes, created_at')
      .eq('user_id', userId)
      .eq('payment_type', 'company_listing')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data as CompanyActivationPaymentRow[]) || [];
  },

  async getCompanyVacancies(userId: string): Promise<CompanyVacancyRow[]> {
    const { data: jobs, error } = await supabase
      .from('tutor_job_posts')
      .select('*')
      .eq('posted_by', userId)
      .eq('poster_type', 'company')
      .order('created_at', { ascending: false });

    if (error) throw error;

    const rawJobs = (jobs as CompanyVacancyRow[]) || [];
    if (rawJobs.length === 0) return [];

    const { data: appRows } = await supabase
      .from('tutor_job_applications')
      .select('id, job_post_id, status')
      .in(
        'job_post_id',
        rawJobs.map((j) => j.id)
      );

    const totalMap = new Map<string, number>();
    const hiredMap = new Map<string, number>();
    for (const a of (appRows as Array<{ job_post_id: string; status: string }>) || []) {
      totalMap.set(a.job_post_id, (totalMap.get(a.job_post_id) || 0) + 1);
      if (a.status === 'hired') {
        hiredMap.set(a.job_post_id, (hiredMap.get(a.job_post_id) || 0) + 1);
      }
    }

    return rawJobs.map((j) => ({
      ...j,
      applicant_count: totalMap.get(j.id) || 0,
      hired_count: hiredMap.get(j.id) || 0,
    }));
  },

  async saveVacancy(
    userId: string,
    company: Company,
    input: CompanyVacancyInput,
    editingJob?: CompanyVacancyRow | null
  ): Promise<{ id: string; status: string; isEdit: boolean }> {
    if (
      !input.vacancy_title.trim() ||
      !input.place.trim() ||
      !input.grade.trim() ||
      !input.subjects ||
      input.subjects.length === 0
    ) {
      throw new Error('Please enter Vacancy Title, City/Location, Grade Level, and at least one Subject.');
    }

    const parsedPositions = validateCompanyPositionsCount(
      input.positions_count,
      editingJob?.hired_count || 0
    );

    const payload = {
      poster_type: 'company',
      company_id: company.id,
      posted_by: userId,
      vacancy_title: input.vacancy_title.trim(),
      employment_type: input.employment_type || 'part_time',
      positions_count: parsedPositions,
      place: input.place.trim(),
      grade: input.grade.trim(),
      mode: input.mode || 'Hybrid',
      subjects: input.subjects,
      session_hours: Math.max(0.5, Number(input.session_hours) || 2),
      days_per_week: Math.max(1, Math.floor(Number(input.days_per_week) || 3)),
      start_time: input.start_time.trim() || 'Flexible',
      hourly_rate: Math.max(100, Number(input.hourly_rate) || 500),
      application_deadline: input.application_deadline
        ? new Date(input.application_deadline).toISOString()
        : null,
      notes: input.notes?.trim() || null,
    };

    if (editingJob) {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update(payload)
        .eq('id', editingJob.id);
      if (error) throw error;
      return { id: editingJob.id, status: editingJob.status, isEdit: true };
    }

    const initialStatus = company.can_direct_publish ? 'open' : 'submitted';
    const { data: created, error } = await supabase
      .from('tutor_job_posts')
      .insert({
        ...payload,
        status: initialStatus,
      })
      .select('id, status')
      .single();

    if (error) throw error;

    if (created?.status === 'open') {
      supabase.functions
        .invoke('notify-open-job', { body: { job_post_id: created.id } })
        .catch(() => {});
    }

    return { id: created.id, status: created.status, isEdit: false };
  },

  async updateVacancyStatus(
    jobId: string,
    nextStatus: 'paused' | 'open' | 'closed',
    previousStatus: string
  ): Promise<void> {
    const { error } = await supabase
      .from('tutor_job_posts')
      .update({ status: nextStatus })
      .eq('id', jobId);
    if (error) throw error;

    if (nextStatus === 'open' && (previousStatus === 'hired' || previousStatus === 'closed')) {
      supabase.functions
        .invoke('notify-open-job', { body: { job_post_id: jobId } })
        .catch(() => {});
    }
  },

  async getVacancyApplicants(jobId: string): Promise<CompanyApplicantDossier[]> {
    const { data, error } = await supabase.rpc('get_company_vacancy_applicants', {
      p_job_id: jobId,
    });
    if (error) throw error;
    return (data as CompanyApplicantDossier[]) || [];
  },

  async updateApplicantStatus(
    applicationId: string,
    nextStatus: 'contacted' | 'rejected'
  ): Promise<void> {
    const { error } = await supabase.rpc('company_update_application_status', {
      p_application_id: applicationId,
      p_next_status: nextStatus,
    });
    if (error) throw error;
  },

  async hireApplicant(
    jobId: string,
    applicationId: string
  ): Promise<{ hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean } | null> {
    const { data, error } = await supabase.rpc('company_hire_applicant', {
      p_job_id: jobId,
      p_application_id: applicationId,
    });
    if (error) throw error;
    return (data as { hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean }) || null;
  },
};
