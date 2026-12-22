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
  gender_preference?: string | null;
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
  gender_preference?: 'both' | 'female' | 'male';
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
  const raw = Number(positionsCount);
  if (!Number.isFinite(raw) || Math.floor(raw) < 1) {
    throw new Error('Positions count must be between 1 and 50.');
  }
  const parsed = Math.floor(raw);
  if (parsed < hiredCount) {
    throw new Error(`Positions count cannot be lower than the ${hiredCount} already hired tutor(s).`);
  }
  if (parsed > 50) {
    throw new Error('Positions count cannot exceed 50 per vacancy.');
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
    const ordered = supabase
      .from('payments')
      .select('id, amount, method, transaction_id, status, admin_notes, created_at')
      .eq('user_id', userId)
      .eq('payment_type', 'company_listing')
      .order('created_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(20)
      : ordered);

    if (error) throw error;
    return (data as CompanyActivationPaymentRow[]) || [];
  },

  async getCompanyVacancies(userId: string): Promise<CompanyVacancyRow[]> {
    const ordered = supabase
      .from('tutor_job_posts')
      .select('*')
      .eq('posted_by', userId)
      .eq('poster_type', 'company')
      .order('created_at', { ascending: false });
    const { data: jobs, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(50)
      : ordered);

    if (error) throw error;

    const rawJobs = (jobs as CompanyVacancyRow[]) || [];
    if (rawJobs.length === 0) return [];

    const jobIds = rawJobs.map((j) => j.id);
    const totalMap = new Map<string, number>();
    const hiredMap = new Map<string, number>();

    let countedViaRpc = false;
    if (typeof supabase.rpc === 'function') {
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
          p_job_ids: jobIds,
        });
        if (!rpcErr && Array.isArray(rpcRows)) {
          countedViaRpc = true;
          for (const row of rpcRows as Array<Record<string, any>>) {
            const id = row.job_post_id;
            if (!id) continue;
            totalMap.set(id, Number(row.total_count ?? row.applicant_count ?? row.count ?? 0));
            hiredMap.set(id, Number(row.hired_count ?? 0));
          }
        }
      } catch {
        countedViaRpc = false;
      }
    }

    if (!countedViaRpc) {
      const { data: appRows } = await supabase
        .from('tutor_job_applications')
        .select('id, job_post_id, status')
        .in('job_post_id', jobIds);

      for (const a of (appRows as Array<{ job_post_id: string; status: string }>) || []) {
        totalMap.set(a.job_post_id, (totalMap.get(a.job_post_id) || 0) + 1);
        if (a.status === 'hired') {
          hiredMap.set(a.job_post_id, (hiredMap.get(a.job_post_id) || 0) + 1);
        }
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

    const hourlyRate = Number(input.hourly_rate);
    if (!Number.isFinite(hourlyRate) || hourlyRate < 100) {
      throw new Error('Hourly rate must be at least 100 ETB.');
    }

    const daysPerWeek = Number(input.days_per_week);
    if (!Number.isFinite(daysPerWeek) || !Number.isInteger(daysPerWeek) || daysPerWeek < 1 || daysPerWeek > 7) {
      throw new Error('Days per week must be a whole number between 1 and 7.');
    }

    const sessionHours = Number(input.session_hours);
    if (!Number.isFinite(sessionHours) || sessionHours < 0.5 || sessionHours > 12) {
      throw new Error('Hours per session must be between 0.5 and 12.');
    }

    let parsedDeadline: string | null = null;
    const rawDeadline = input.application_deadline?.trim();
    if (rawDeadline) {
      const m = rawDeadline.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) {
        throw new Error('Please enter Application Deadline in YYYY-MM-DD format (e.g. 2026-12-30) or leave it blank.');
      }
      const year = Number(m[1]);
      const month = Number(m[2]);
      const day = Number(m[3]);
      const d = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
      if (
        Number.isNaN(d.getTime()) ||
        d.getUTCFullYear() !== year ||
        d.getUTCMonth() + 1 !== month ||
        d.getUTCDate() !== day
      ) {
        throw new Error('Please enter a valid calendar date for Application Deadline.');
      }
      parsedDeadline = d.toISOString();
    }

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
      session_hours: sessionHours,
      days_per_week: daysPerWeek,
      start_time: input.start_time.trim() || 'Flexible',
      hourly_rate: hourlyRate,
      gender_preference: input.gender_preference || 'both',
      application_deadline: parsedDeadline,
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
    const primary = await supabase.rpc('get_job_applicants_for_poster', {
      p_job_id: jobId,
    });
    if (!primary.error) {
      return (primary.data as CompanyApplicantDossier[]) || [];
    }
    const { data, error } = await supabase.rpc('get_company_vacancy_applicants', {
      p_job_id: jobId,
    });
    if (error) throw error;
    return (data as CompanyApplicantDossier[]) || [];
  },

  async openJobDiscussion(
    applicationId: string,
    shortlistIfPending = true
  ): Promise<{ conversation_id: string; job_post_id: string; application_id: string; status: string }> {
    const { data, error } = await supabase.rpc('open_job_discussion', {
      p_application_id: applicationId,
      p_shortlist_if_pending: shortlistIfPending,
    });
    if (error) throw error;
    return data as { conversation_id: string; job_post_id: string; application_id: string; status: string };
  },

  async updateApplicantStatus(
    applicationId: string,
    nextStatus: 'contacted' | 'rejected'
  ): Promise<void> {
    const primary = await supabase.rpc('poster_update_application_status', {
      p_application_id: applicationId,
      p_next_status: nextStatus,
    });
    if (!primary.error) return;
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
    const primary = await supabase.rpc('poster_hire_applicant', {
      p_job_id: jobId,
      p_application_id: applicationId,
    });
    if (!primary.error) {
      return (primary.data as { hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean }) || null;
    }
    const { data, error } = await supabase.rpc('company_hire_applicant', {
      p_job_id: jobId,
      p_application_id: applicationId,
    });
    if (error) throw error;
    return (data as { hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean }) || null;
  },
};
